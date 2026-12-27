import { randomUUID } from "node:crypto";
import { auditOrThrow } from "./audit.js";
import { createUserNotification, publishUserNotification } from "./notifications.js";
import { isCustomerRecordReference, matchesCustomerRecordReference } from "./customerBookingReference.js";
const object=(value:any):Record<string,any>=>value&&typeof value==="object"&&!Array.isArray(value)?value:{};
const text=(value:any,max=150)=>typeof value==="string"?value.trim().slice(0,max):"";
const failure=(status:number,message:string)=>Object.assign(new Error(message),{status});
export const isPartnerSupport=(row:any)=>object(row?.meta).category==="partner_support"||object(row?.meta).notificationKind==="operator_support_request";
export const supportHref=(id:number)=>`/admin/agents/ai?supportRequest=${id}`;
export function supportChannel(req:any){const client=text(req.headers?.["x-nolsaf-client"],80);let origin="";try{origin=new URL(req.headers?.origin||req.headers?.referer||"").hostname;}catch{}
 return {channel:client==="PARTNERS_APP"?"partners_app":client==="WEB_APP"||["nolsaf.com","www.nolsaf.com","localhost","127.0.0.1"].includes(origin)?"web":"unknown",channelEvidence:client?"client_header":origin?"request_origin":"not_recorded",client:client||null};
}
/** Existing conversation/message tables preserve the support record after inbox-alert retention. */
export async function attachOperatorSupport(db:any,notice:any){
 if(!isPartnerSupport(notice)||notice.userId!=null||notice.ownerId!=null)throw failure(404,"Operator support request not found.");
 const meta=object(notice.meta);if(!Number.isSafeInteger(Number(meta.agentId))||Number(meta.agentId)<=0)throw failure(409,"Sender identifier is missing from this support record.");const agent=await db.agent.findUnique({where:{id:Number(meta.agentId)},include:{user:true}});
 if(!agent||!agent.userId||meta.agentUserId&&Number(meta.agentUserId)!==agent.userId)throw failure(409,"The signed-in sender record could not be verified.");
 const prefix=`partner-support:${notice.id}:`;
 let conversation=await db.chatbotConversation.findFirst({where:{sessionId:{startsWith:prefix},userId:agent.userId}});
 if(conversation){const existingSeed=await supportSeed(db,conversation);if(!existingSeed||existingSeed.agentId!==agent.id)throw failure(409,"Existing support thread identity could not be verified.");}
 if(!conversation){
  const seed={requestId:notice.id,agentId:agent.id,userId:agent.userId,topic:text(meta.supportCategory)||"Support request",reference:text(meta.bookingReference,100)||text(String(notice.body||"").match(/^Booking (?:or reference|or payout reference):\s*([^\n]+)/i)?.[1],100)||null,channel:meta.supportChannel||"unknown",channelEvidence:meta.supportChannelEvidence||"not_recorded",client:meta.supportClient||null,receivedAt:notice.createdAt instanceof Date?notice.createdAt.toISOString():notice.createdAt};
  conversation=await db.chatbotConversation.create({data:{sessionId:prefix+randomUUID(),userId:agent.userId,language:"en",status:"AWAITING_AGENT",needsFollowUp:true,handoffReason:`Operator support · ${seed.topic}`.slice(0,160),handoffAt:new Date(),messages:{create:[{role:"support_context",content:JSON.stringify(seed),language:"en"},{role:"user",content:notice.body,language:"en"}]}}});
 }
 await db.notification.update({where:{id:notice.id},data:{requiresAction:true,meta:{...meta,category:"partner_support",notificationKind:"operator_support_request",supportConversationId:conversation.id,href:supportHref(notice.id)}}});
 return conversation;
}
export async function openOperatorSupport(db:any,req:any,id:number){
 // Opening only attaches/reuses a thread and records access. Serializable
 // conflicts roll the whole operation back, so retry that operation only.
 for(let attempt=0;;attempt++){
 try{return await db.$transaction(async(tx:any)=>{
  const notice=await tx.notification.findFirst({where:{id,userId:null,ownerId:null}});
  let existing=await tx.chatbotConversation.findFirst({where:{sessionId:{startsWith:`partner-support:${id}:`}}});
  const meta=object(notice?.meta);
  if(!existing&&isPartnerSupport(notice)&&Number.isSafeInteger(meta.supportConversationId)){
   const linked=await tx.chatbotConversation.findUnique({where:{id:meta.supportConversationId}}),seed=await supportSeed(tx,linked);
   if(seed&&seed.userId===Number(meta.agentUserId)&&seed.agentId===Number(meta.agentId))existing=linked;
  }
  if(!notice&&!existing)throw failure(404,"Support request not found.");
  if(existing&&!await supportSeed(tx,existing))throw failure(409,"Support thread context could not be verified.");
  const conversation=existing||await attachOperatorSupport(tx,notice);
  await auditOrThrow(tx,req,"OPERATOR_SUPPORT_OPENED","CHATBOT_CONVERSATION",null,{requestId:id},conversation.id);
  return conversation;
 },{isolationLevel:"Serializable"});}
 catch(error:any){
  if(error?.code!=="P2034"||attempt>=2)throw error;
  await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));
 }
 }
}

export async function supportSeed(db:any,conversation:any){
 if(!String(conversation?.sessionId||"").startsWith("partner-support:"))return null;
 const message=await db.chatbotMessage.findFirst({where:{conversationId:conversation.id,role:"support_context"},orderBy:{id:"asc"},select:{content:true}});
 try{const seed=JSON.parse(message?.content||"null");return seed?.userId===conversation.userId&&Number.isSafeInteger(seed.requestId)&&Number.isSafeInteger(seed.agentId)?seed:null;}catch{return null;}
}
export async function operatorSupportContext(db:any,conversation:any){
 const seed=await supportSeed(db,conversation);if(!seed)return null;
 const agent=await db.agent.findUnique({where:{id:seed.agentId},include:{user:true}});
 if(!agent||agent.userId!==conversation.userId)throw failure(409,"Support sender ownership no longer matches this thread.");
 let booking:any=null;
 if(seed.reference){let where:any={operatorAgentId:agent.id,bookingCode:seed.reference};if(isCustomerRecordReference(seed.reference,"tour")){const candidates=await db.tourBooking.findMany({where:{operatorAgentId:agent.id},select:{id:true}});const match=candidates.find((item:any)=>matchesCustomerRecordReference(seed.reference,"tour",item.id));where={operatorAgentId:agent.id,id:match?.id||-1};}
  booking=await db.tourBooking.findFirst({where,select:{id:true,bookingCode:true,title:true,status:true,paymentStatus:true,payoutStatus:true,currency:true,grossAmount:true,operatorPayoutAmount:true,_count:{select:{cases:{where:{status:{in:["OPEN","ACKNOWLEDGED","ESCALATED","UNDER_REVIEW","ELIGIBLE"]}}}}}}});
 }
 const flags:{key:string;label:string;tone:"attention"|"info"}[]=[];
 if(/payout|account/i.test(seed.topic))flags.push({key:"financial_request",label:"Financial or account request: verify the relevant record before acting.",tone:"attention"});
 if(seed.reference&&!booking)flags.push({key:"unmatched_reference",label:"Reference does not match this operator’s tour bookings. Treat it as unverified context.",tone:"attention"});
 if(booking?.payoutStatus==="HELD"||booking?.payoutStatus==="RECOVERY_PENDING")flags.push({key:"payout_restricted",label:`Payout record is ${booking.payoutStatus.toLowerCase().replace(/_/g," ")}.`,tone:"attention"});
 if(booking?._count?.cases)flags.push({key:"open_cases",label:`${booking._count.cases} open booking case(s). Review those decisions separately.`,tone:"attention"});
 if(agent.status!=="ACTIVE")flags.push({key:"account_state",label:`Operator account is ${String(agent.status).toLowerCase()}.`,tone:"attention"});
 return {requestId:seed.requestId,topic:seed.topic,receivedAt:seed.receivedAt,channel:seed.channel,channelEvidence:seed.channelEvidence,client:seed.client,sender:{userId:agent.userId,agentId:agent.id,name:agent.user?.fullName||agent.user?.name||null,email:agent.user?.email||null,phone:agent.user?.phone||null,company:object(agent.operatorProfile).companyName||null,status:agent.status},reference:seed.reference,referenceVerified:!!booking,booking:booking?{id:booking.id,code:booking.bookingCode,title:booking.title,status:booking.status,paymentStatus:booking.paymentStatus,payoutStatus:booking.payoutStatus,currency:booking.currency,guestPayment:Number(booking.grossAmount),operatorPayout:Number(booking.operatorPayoutAmount),openCases:booking._count?.cases||0}:null,flags,history:await db.auditLog.findMany({where:{entity:"CHATBOT_CONVERSATION",entityId:conversation.id,action:{startsWith:"OPERATOR_SUPPORT_"}},select:{action:true,actorId:true,createdAt:true},orderBy:{createdAt:"desc"},take:20}),actions:[{label:"Operator account",href:`/admin/agents/${agent.id}`},{label:"Tour booking records",href:booking?`/admin/agents/tour-bookings?booking=${encodeURIComponent(booking.bookingCode)}`:"/admin/agents/tour-bookings"}],boundary:"Resolving support does not approve a refund, release money, change a booking or close a dispute."};
}
/** Every support action records the human actor; internal close-out notes never reach the operator. */
export async function changeOperatorSupport(db:any,req:any,id:number,action:"CLAIM"|"REPLY"|"RESOLVE"|"REOPEN"|"ESCALATE",content=""){
 const existing=await db.chatbotConversation.findUnique({where:{id}});const seed=await supportSeed(db,existing);if(!seed){if(String(existing?.sessionId||"").startsWith("partner-support:"))throw failure(409,"Support context could not be verified. Refresh before handling this request.");return null;}
 if((action==="REPLY"&&existing.status==="RESOLVED"))throw failure(409,"Reopen this support request before replying.");
 if(["RESOLVE","ESCALATE"].includes(action)&&content.trim().length<5)throw failure(400,"Add a handling note of at least five characters.");
 if(action==="RESOLVE"&&existing.status==="RESOLVED")return {conversation:{id,status:existing.status,resolvedAt:existing.resolvedAt},message:null};
 const adminId=req.user.id;let notice:any=null;
 const result=await db.$transaction(async(tx:any)=>{
  const now=new Date();const data:any=action==="ESCALATE"?{status:"AWAITING_AGENT",assignedToId:null,needsFollowUp:true,resolvedAt:null,handoffAt:now,handoffReason:content.trim().slice(0,160)}:action==="RESOLVE"?{status:"RESOLVED",resolvedAt:now,needsFollowUp:false,followedUpAt:now,followedUpBy:adminId,followUpNotes:content.trim()}:action==="REOPEN"?{status:"AWAITING_AGENT",resolvedAt:null,needsFollowUp:true}:{status:"AGENT_ACTIVE",assignedToId:action==="CLAIM"?adminId:existing.assignedToId||adminId,needsFollowUp:false,resolvedAt:null};
  const changed=await tx.chatbotConversation.updateMany({where:{id,updatedAt:existing.updatedAt},data:{...data,updatedAt:now}});if(changed.count!==1)throw failure(409,"Another admin updated this request. Refresh before acting.");
  const message=action==="REPLY"?await tx.chatbotMessage.create({data:{conversationId:id,role:"agent",content:content.trim(),language:existing.language,authorId:adminId}}):null;
  await tx.notification.updateMany({where:{userId:null,ownerId:null,type:"agent",OR:[{id:seed.requestId},{meta:{path:"$.supportConversationId",equals:id}}]},data:action==="RESOLVE"?{unread:false,readAt:now,readById:adminId,resolvedAt:now,resolvedById:adminId}:["REOPEN","ESCALATE"].includes(action)?{unread:false,resolvedAt:null,resolvedById:null,requiresAction:true}:{unread:false,readAt:now,readById:adminId}});
  await auditOrThrow(tx,req,`OPERATOR_SUPPORT_${action}`,"CHATBOT_CONVERSATION",{status:existing.status,assignedToId:existing.assignedToId},{requestId:seed.requestId,...data,...(message?{messageId:message.id}:{})},id);
  if(action==="REPLY"||action==="RESOLVE")notice=await createUserNotification(tx,existing.userId,action==="REPLY"?"agent_support_reply":"agent_support_resolved",{supportRequestId:seed.requestId,supportConversationId:id});
  return {conversation:{id,...data},message:message?{id:message.id,role:message.role,content:message.content,authorId:message.authorId,timestamp:message.createdAt}:null};
 });
 if(notice)publishUserNotification(notice);return result;
}
export async function operatorSupportThread(db:any,userId:number,requestId:number){
 const conversation=await db.chatbotConversation.findFirst({where:{userId,sessionId:{startsWith:`partner-support:${requestId}:`}},include:{messages:{where:{role:{in:["user","agent","assistant"]}},orderBy:[{createdAt:"asc"},{id:"asc"}]}}});
 if(!conversation)throw failure(404,"This support request is not available for your account.");
 return {id:conversation.id,requestId,status:conversation.status,createdAt:conversation.createdAt,resolvedAt:conversation.resolvedAt,messages:conversation.messages.filter((message:any)=>["user","agent","assistant"].includes(message.role)).map((message:any)=>({id:message.id,role:message.role,content:message.content,createdAt:message.createdAt}))};
}

export async function replyOperatorSupport(db:any,req:any,requestId:number,content:string){
 const current=await db.chatbotConversation.findFirst({where:{userId:req.user.id,sessionId:{startsWith:`partner-support:${requestId}:`}}});
 const seed=await supportSeed(db,current);if(!current||!seed)throw failure(404,"Support request not found for your account.");
 return db.$transaction(async(tx:any)=>{
  const now=new Date(),updated=await tx.chatbotConversation.updateMany({where:{id:current.id,userId:req.user.id,updatedAt:current.updatedAt},data:{status:"AWAITING_AGENT",needsFollowUp:true,resolvedAt:null,handoffAt:now,updatedAt:now}});
  if(updated.count!==1)throw failure(409,"This support request changed. Reload before replying.");
  const message=await tx.chatbotMessage.create({data:{conversationId:current.id,role:"user",content,language:current.language}});
  await tx.notification.create({data:{userId:null,ownerId:null,type:"agent",unread:true,requiresAction:true,title:`Operator support update · ${seed.topic}`,body:content,meta:{category:"partner_support",notificationKind:"operator_support_request",agentId:seed.agentId,agentUserId:req.user.id,supportRequestId:requestId,supportConversationId:current.id,href:`/admin/agents/ai?conversation=${current.id}`}}});
  await auditOrThrow(tx,req,"OPERATOR_SUPPORT_OPERATOR_REPLY","CHATBOT_CONVERSATION",{status:current.status},{requestId,messageId:message.id},current.id);
  return {id:message.id};
 });
}
