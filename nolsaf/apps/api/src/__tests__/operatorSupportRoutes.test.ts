import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({notice:null as any,conversation:null as any,messages:[] as any[],notification:{create:vi.fn(),findFirst:vi.fn(),update:vi.fn(),updateMany:vi.fn()},agent:{findUnique:vi.fn()},chatbotConversation:{create:vi.fn(),findFirst:vi.fn(),findUnique:vi.fn(),updateMany:vi.fn()},chatbotMessage:{findFirst:vi.fn(),create:vi.fn()},auditLog:{create:vi.fn()},$transaction:vi.fn(),notify:vi.fn(),publish:vi.fn()}));
vi.mock("@nolsaf/prisma",()=>({prisma:h}));
vi.mock("../middleware/auth.js",()=>({requireAuth:(_q:any,_s:any,next:any)=>next(),requireRole:(role:string)=>(req:any,res:any,next:any)=>req.user.role===role?next():res.status(403).json({error:"Forbidden"}),blockImpersonated:(_q:any,_s:any,next:any)=>next()}));
vi.mock("../middleware/rateLimit.js",()=>({limitAgentPortalRead:(_q:any,_s:any,n:any)=>n(),limitAgentNotifyAdmin:(_q:any,_s:any,n:any)=>n(),limitAgentProfileWrite:(_q:any,_s:any,n:any)=>n(),limitAgentRevenueClaim:(_q:any,_s:any,n:any)=>n()}));
vi.mock("../lib/notifications.js",()=>({createUserNotification:h.notify,publishUserNotification:h.publish,notifyUser:vi.fn(),notifyAdmins:vi.fn()}));
import operatorRouter from "../routes/agent.assignments.js";
import twigaRouter from "../routes/admin.chatbot.js";
import notificationRouter from "../routes/admin.notifications.js";
import supportRouter from "../routes/admin.support.js";
function app(){const a=express();a.use(express.json());a.use((req:any,_res,next)=>{req.user=req.headers["x-test-role"]==="ADMIN"?{id:90,role:"ADMIN"}:{id:7,role:"AGENT"};next();});a.use("/api/agent",operatorRouter);a.use("/api/admin/chatbot",twigaRouter);a.use("/api/admin/notifications",notificationRouter);a.use("/api/admin/support",supportRouter);return a;}
beforeEach(()=>{vi.clearAllMocks();h.notice=null;h.conversation=null;h.messages=[];h.agent.findUnique.mockResolvedValue({id:3,userId:7,status:"ACTIVE",user:{id:7,name:"Operator",fullName:"Operator Person",email:"operator@example.test"}});h.notification.create.mockImplementation(async({data}:any)=>h.notice={id:11,createdAt:new Date(),...data});h.notification.findFirst.mockImplementation(async()=>h.notice);h.notification.update.mockImplementation(async({data}:any)=>Object.assign(h.notice,data));h.$transaction.mockImplementation(async(fn:any)=>fn(h));h.chatbotConversation.findFirst.mockImplementation(async()=>h.conversation?{...h.conversation,messages:h.messages.filter(row=>["user","agent"].includes(row.role))}:null);h.chatbotConversation.findUnique.mockImplementation(async()=>h.conversation?{...h.conversation}:null);h.chatbotConversation.create.mockImplementation(async({data}:any)=>{h.messages=data.messages.create.map((message:any,index:number)=>({...message,id:index+1,createdAt:new Date()}));h.conversation={...data,id:22,updatedAt:new Date()};return{...h.conversation};});h.chatbotConversation.updateMany.mockImplementation(async({data}:any)=>{Object.assign(h.conversation,data);return{count:1};});h.chatbotMessage.findFirst.mockImplementation(async()=>h.messages.find(row=>row.role==="support_context")||null);h.chatbotMessage.create.mockImplementation(async({data}:any)=>{const row={...data,id:h.messages.length+1,createdAt:new Date()};h.messages.push(row);return row;});h.notify.mockResolvedValue({id:99,userId:7,type:"agent",title:"Support",body:"Open your request",createdAt:new Date()});});
const submit=()=>request(app()).post("/api/agent/notify-admin").set("X-NoLSAF-Client","PARTNERS_APP").send({title:"Operator support · Payout & account",body:"Please review this payout request.",meta:{category:"partner_support",supportCategory:"Payout & account",bookingReference:"TOUR-ABC",agentUserId:999}});
it("receives the alert in notifications, handles it in TWIGA and returns replies to the exact operator request",async()=>{
 const sent=await submit();expect(sent.status).toBe(200);expect(sent.body).toMatchObject({id:11,conversationId:22});expect(h.notice.meta).toMatchObject({agentUserId:7,supportChannel:"partners_app",supportConversationId:22});
 const direct=await request(app()).post("/api/admin/notifications/11/resolve").set("x-test-role","ADMIN").send({});expect(direct.status).toBe(409);expect(h.notification.updateMany).not.toHaveBeenCalled();
 const reply=await request(app()).post("/api/admin/chatbot/conversations/22/reply").set("x-test-role","ADMIN").send({content:"Your payout is being reviewed."});expect(reply.status).toBe(200);expect(reply.body.message.content).toMatch(/being reviewed/);expect(h.notify).toHaveBeenCalledWith(h,7,"agent_support_reply",{supportRequestId:11,supportConversationId:22});
 const thread=await request(app()).get("/api/agent/support-requests/11");expect(thread.status).toBe(200);expect(thread.body.thread.messages).toHaveLength(2);expect(JSON.stringify(thread.body)).not.toContain("support_context");
 const resolved=await request(app()).post("/api/admin/chatbot/conversations/22/resolve").set("x-test-role","ADMIN").send({notes:"Support guidance supplied; finance decisions remain separate."});expect(resolved.status).toBe(200);expect(h.notification.updateMany.mock.calls.at(-1)?.[0].data.resolvedById).toBe(90);expect(h.conversation.status).toBe("RESOLVED");
});
it("rejects operator access to TWIGA handling endpoints and requires a close-out note",async()=>{
 await submit();expect((await request(app()).post("/api/admin/chatbot/conversations/22/claim")).status).toBe(403);
 expect((await request(app()).post("/api/admin/chatbot/conversations/22/resolve").set("x-test-role","ADMIN").send({})).status).toBe(400);expect(h.conversation.status).toBe("AWAITING_AGENT");
});
it("opens the same support thread after a serialization conflict without sending another operator notification",async()=>{
 await submit();h.chatbotConversation.create.mockClear();h.notify.mockClear();
 h.$transaction.mockRejectedValueOnce(Object.assign(new Error("Serialization conflict"),{code:"P2034"}));
 const opened=await request(app()).post("/api/admin/support/operator-requests/11/open").set("x-test-role","ADMIN").send({});
 expect(opened.status).toBe(200);expect(opened.body).toEqual({ok:true,conversationId:22});expect(h.chatbotConversation.create).not.toHaveBeenCalled();expect(h.notify).not.toHaveBeenCalled();
});
