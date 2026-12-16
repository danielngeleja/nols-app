import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({session:{findMany:vi.fn()},agent:{findMany:vi.fn()},notification:{findMany:vi.fn()},pushDevice:{findMany:vi.fn()},pushCursor:{findUnique:vi.fn(),update:vi.fn()},pushDelivery:{findMany:vi.fn(),createMany:vi.fn(),update:vi.fn()},$transaction:vi.fn()}));
vi.mock("@nolsaf/prisma",()=>({prisma:h}));vi.mock("../lib/securitySettings.js",()=>({getSessionIdleMinutes:async()=>180,getRoleSessionMaxMinutes:async(role:string)=>role==="AGENT"?180:60}));
import { enqueueNewNotifications, sendPending, validSessionKeys } from "./mobilePush.js";
const session=(id:string,userId:number,role:string,age=10)=>({id,userId,createdAt:new Date(Date.now()-age*60000),lastSeenAt:new Date(),user:{role,isDisabled:false,suspendedAt:null,deletedAt:null,tokensValidAfter:null}});
beforeEach(()=>{vi.clearAllMocks();h.session.findMany.mockResolvedValue([session("s7",7,"AGENT")]);h.agent.findMany.mockResolvedValue([{userId:7}]);h.$transaction.mockImplementation((work:any)=>work(h));});
it("uses operator session limits and excludes suspended or disabled users",async()=>{
 h.session.findMany.mockResolvedValue([session("agent",7,"AGENT",90),session("customer",8,"CUSTOMER",90),{...session("disabled",9,"AGENT"),user:{...session("x",9,"AGENT").user,isDisabled:true}},session("inactive",10,"AGENT")]);
 expect(await validSessionKeys(["agent","customer","disabled","inactive"])).toEqual(new Set(["agent:7"]));expect(h.session.findMany.mock.calls[0][0].where.revokedAt).toBeNull();
});
it("queues only role-scoped operator updates, never property-owner notices",async()=>{
 h.pushCursor.findUnique.mockResolvedValue({lastNotificationId:0,activatedAt:new Date(0)});
 const notices=[{id:1,userId:7,type:"agent",meta:{notificationKind:"agent_booking_paid"},createdAt:new Date(),user:{role:"AGENT",notificationPrefs:{}}},{id:2,userId:7,type:"system",meta:{notificationKind:"property_approved"},createdAt:new Date(),user:{role:"AGENT",notificationPrefs:{}}}];
 h.notification.findMany.mockResolvedValueOnce(notices).mockResolvedValueOnce([]).mockResolvedValueOnce([{id:1}]);h.pushDevice.findMany.mockResolvedValue([{id:11,userId:7,sessionId:"s7",active:true,createdAt:new Date(0)}]);
 await enqueueNewNotifications();expect(h.pushDelivery.createMany).toHaveBeenCalledWith({data:[{notificationId:1,deviceId:11}],skipDuplicates:true});expect(h.notification.findMany.mock.calls[2][0].where.AND).toBeTruthy();
});
it("cancels a pending push when its scope or authenticated session no longer permits delivery",async()=>{
 h.pushDelivery.findMany.mockResolvedValue([{id:5,notificationId:2,device:{active:true,userId:7,sessionId:"s7"},notification:{userId:7,user:{role:"AGENT",notificationPrefs:{}},type:"system",meta:{}}}]);h.notification.findMany.mockResolvedValue([]);
 await sendPending();expect(h.pushDelivery.update).toHaveBeenCalledWith({where:{id:5},data:{status:"CANCELLED"}});
});
