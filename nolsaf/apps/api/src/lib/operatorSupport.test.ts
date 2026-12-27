import { beforeEach, expect, it, vi } from "vitest";
const notices=vi.hoisted(()=>({create:vi.fn(),publish:vi.fn()}));
vi.mock("./notifications.js",()=>({createUserNotification:notices.create,publishUserNotification:notices.publish}));
import { attachOperatorSupport, changeOperatorSupport, openOperatorSupport, operatorSupportContext, operatorSupportThread, supportChannel } from "./operatorSupport.js";
const seed={requestId:11,agentId:3,userId:7,topic:"Payout & account",reference:"TOUR-ABC",channel:"partners_app",channelEvidence:"client_header",receivedAt:"2026-12-12T10:00:00Z"};
const conversation=()=>({id:22,userId:7,sessionId:"partner-support:11:random-secret",language:"en",status:"AWAITING_AGENT",assignedToId:null,updatedAt:new Date("2026-12-12T10:00:00Z"),createdAt:new Date("2026-12-12T10:00:00Z"),resolvedAt:null});
function db(){const data:any={agent:{findUnique:vi.fn().mockResolvedValue({id:3,userId:7,status:"ACTIVE",operatorProfile:{companyName:"Safari Company"},user:{fullName:"Operator Person",email:"operator@example.test",phone:"+255700000000"}})},notification:{findFirst:vi.fn(),update:vi.fn(),updateMany:vi.fn(),create:vi.fn()},chatbotConversation:{findFirst:vi.fn(),findUnique:vi.fn().mockResolvedValue(conversation()),create:vi.fn().mockImplementation(async({data}:any)=>({...data,id:22})),updateMany:vi.fn().mockResolvedValue({count:1})},chatbotMessage:{findFirst:vi.fn().mockResolvedValue({content:JSON.stringify(seed)}),create:vi.fn().mockResolvedValue({id:40,role:"agent",content:"We are reviewing your payment.",createdAt:new Date()})},tourBooking:{findFirst:vi.fn().mockResolvedValue(null),findMany:vi.fn()},auditLog:{create:vi.fn(),findMany:vi.fn().mockResolvedValue([])}};data.$transaction=vi.fn(async(fn:any)=>fn(data));return data;}
const req={user:{id:90,role:"ADMIN"},headers:{},socket:{remoteAddress:"127.0.0.1"}};
beforeEach(()=>{vi.clearAllMocks();notices.create.mockResolvedValue({id:991,userId:7,type:"agent",title:"Support reply",body:"Open request",createdAt:new Date()});});
it("captures reported client channel separately from authenticated sender identity",()=>{
 expect(supportChannel({headers:{"x-nolsaf-client":"PARTNERS_APP"}})).toMatchObject({channel:"partners_app",channelEvidence:"client_header"});
 expect(supportChannel({headers:{origin:"https://nolsaf.com"}})).toMatchObject({channel:"web",channelEvidence:"request_origin"});
 expect(supportChannel({headers:{origin:"https://outside.test"}}).channel).toBe("unknown");
});
it("creates an actual human TWIGA hand-off with a durable context record and unguessable session suffix",async()=>{
 const data=db();data.chatbotConversation.findFirst.mockResolvedValue(null);const result=await attachOperatorSupport(data,{id:11,userId:null,ownerId:null,title:"Support",body:"Please check payout",createdAt:new Date(seed.receivedAt),meta:{category:"partner_support",agentId:3,agentUserId:7,supportCategory:seed.topic,bookingReference:seed.reference,supportChannel:"partners_app"}});
 expect(result.id).toBe(22);const creation=data.chatbotConversation.create.mock.calls[0][0].data;expect(creation).toMatchObject({userId:7,status:"AWAITING_AGENT",needsFollowUp:true});expect(creation.sessionId).toMatch(/^partner-support:11:[a-f0-9-]{36}$/);expect(JSON.parse(creation.messages.create[0].content)).toMatchObject({requestId:11,userId:7,channel:"partners_app"});expect(data.notification.update.mock.calls[0][0].data.meta.href).toBe("/admin/agents/ai?supportRequest=11");
});
it("does not relink a request to another account and reuses the existing owned conversation",async()=>{
 const data=db();const notice={id:11,userId:null,ownerId:null,meta:{category:"partner_support",agentId:3,agentUserId:999}};await expect(attachOperatorSupport(data,notice)).rejects.toMatchObject({status:409});expect(data.chatbotConversation.create).not.toHaveBeenCalled();
 data.chatbotConversation.findFirst.mockResolvedValue(conversation());await attachOperatorSupport(data,{...notice,meta:{...notice.meta,agentUserId:7}});expect(data.chatbotConversation.create).not.toHaveBeenCalled();
});
it("shows verified sender and flags an unmatched reference without opening another operator’s booking",async()=>{
 const data=db();const result=await operatorSupportContext(data,conversation());expect(result?.sender).toMatchObject({userId:7,agentId:3,name:"Operator Person",company:"Safari Company"});expect(result?.referenceVerified).toBe(false);expect(result?.flags.map(flag=>flag.key)).toContain("unmatched_reference");expect(data.tourBooking.findFirst.mock.calls[0][0].where).toMatchObject({operatorAgentId:3,bookingCode:"TOUR-ABC"});expect(result?.booking).toBeNull();
});
it("saves admin replies, notification and audit together without touching bookings or money",async()=>{
 const data=db();await changeOperatorSupport(data,req,22,"REPLY","We are reviewing your payment.");expect(data.chatbotMessage.create.mock.calls[0][0].data).toMatchObject({conversationId:22,role:"agent",authorId:90});expect(notices.create).toHaveBeenCalledWith(data,7,"agent_support_reply",{supportRequestId:11,supportConversationId:22});expect(data.auditLog.create.mock.calls[0][0].data).toMatchObject({actorId:90,action:"OPERATOR_SUPPORT_REPLY",entityId:22});expect(notices.publish).toHaveBeenCalledTimes(1);expect(data.tourBooking.findFirst).not.toHaveBeenCalled();
});
it("requires a resolution note and keeps internal close-out notes out of operator replies",async()=>{
 const data=db();await expect(changeOperatorSupport(data,req,22,"RESOLVE","")).rejects.toMatchObject({status:400});expect(data.chatbotConversation.updateMany).not.toHaveBeenCalled();await changeOperatorSupport(data,req,22,"RESOLVE","Private administrative review complete.");expect(data.chatbotConversation.updateMany.mock.calls[0][0].data.followUpNotes).toMatch(/Private/);expect(notices.create.mock.calls[0][3]).not.toHaveProperty("notes");expect(data.notification.updateMany.mock.calls[0][0].data.resolvedById).toBe(90);
});
it("rejects stale concurrent actions before saving replies or sending notices",async()=>{
 const data=db();data.chatbotConversation.updateMany.mockResolvedValue({count:0});await expect(changeOperatorSupport(data,req,22,"REPLY","Review this")).rejects.toMatchObject({status:409});expect(data.chatbotMessage.create).not.toHaveBeenCalled();expect(notices.create).not.toHaveBeenCalled();
});
it("keeps support history after alert retention and filters private context and close-out notes",async()=>{
 const data=db();data.chatbotConversation.findFirst.mockResolvedValue({...conversation(),followUpNotes:"Private admin notes",messages:[{id:1,role:"user",content:"Question",createdAt:new Date()},{id:2,role:"agent",content:"Answer",createdAt:new Date()}]});const result=await operatorSupportThread(data,7,11);expect(result.requestId).toBe(11);expect(result).not.toHaveProperty("followUpNotes");expect(data.chatbotConversation.findFirst.mock.calls[0][0].where.userId).toBe(7);expect(data.chatbotConversation.findFirst.mock.calls[0][0].include.messages.where.role.in).not.toContain("support_context");
 data.notification.findFirst.mockResolvedValue(null);const opened=await openOperatorSupport(data,req,11);expect(opened.id).toBe(22);
});
it("retries a rolled-back opening conflict and loads the thread created by the winning request",async()=>{
 const data=db();data.notification.findFirst.mockResolvedValue(null);data.chatbotConversation.findFirst.mockResolvedValue(conversation());
 data.$transaction.mockRejectedValueOnce(Object.assign(new Error("Transaction conflict"),{code:"P2034"}));
 expect((await openOperatorSupport(data,req,11)).id).toBe(22);
 expect(data.$transaction).toHaveBeenCalledTimes(2);expect(data.chatbotConversation.create).not.toHaveBeenCalled();expect(data.auditLog.create).toHaveBeenCalledTimes(1);
});
it("bounds opening retries and never retries sender verification errors",async()=>{
 const data=db();data.$transaction.mockRejectedValue(Object.assign(new Error("Transaction conflict"),{code:"P2034"}));
 await expect(openOperatorSupport(data,req,11)).rejects.toMatchObject({code:"P2034"});expect(data.$transaction).toHaveBeenCalledTimes(3);
 data.$transaction.mockClear().mockImplementation(async(fn:any)=>fn(data));data.notification.findFirst.mockResolvedValue(null);data.chatbotConversation.findFirst.mockResolvedValue(conversation());data.chatbotMessage.findFirst.mockResolvedValue(null);
 await expect(openOperatorSupport(data,req,11)).rejects.toMatchObject({status:409});expect(data.$transaction).toHaveBeenCalledTimes(1);
});
