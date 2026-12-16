import { v2 as cloudinary } from "cloudinary";
import { createHash } from "node:crypto";
import { classifyOperatorCaseResponsibility } from "./tourCaseResponsibility.js";
const fail=(status:number,message:string)=>Object.assign(new Error(message),{status});
export async function loadOperatorCasePreview(db:any, agentId:number, bookingId:number, caseId:number, eventId:number, index:number, page:number) {
  const report=await db.tourCase.findFirst({where:{id:caseId,tourBookingId:bookingId,booking:{operatorAgentId:agentId}},include:{booking:{select:{operatorAgentId:true,paymentStatus:true,customerId:true}},events:true}});
  if(!report)throw fail(404,"Case not found.");
  const responsibility=classifyOperatorCaseResponsibility({bookingOperatorAgentId:report.booking.operatorAgentId,requestingAgentId:agentId,paymentStatus:report.booking.paymentStatus,eventTypes:report.events.map((event:any)=>event.type)});
  if(!responsibility.visible)throw fail(403,"This case has not been delivered to your company.");
  const event=report.events.find((row:any)=>row.id===eventId), field=event?.type==="OPERATOR_COST_EVIDENCE"?"items":event?.type==="TRAVELER_EVIDENCE_SUBMITTED"?"documents":null;
  const doc=field&&Array.isArray(event.data?.[field])?event.data[field][index]:null;
  if(!doc)throw fail(404,"Evidence file not found in this case.");
  let url:URL;try{url=new URL(doc.url||doc.evidenceUrl);}catch{throw fail(400,"Evidence file has no secure location.");}
  const parts=decodeURIComponent(url.pathname).split("/").filter(Boolean), cloud=parts.shift(), resourceType=parts.shift(), delivery=parts.shift();
  if(url.protocol!=="https:"||url.hostname!=="res.cloudinary.com"||url.username||url.password||cloud!==process.env.CLOUDINARY_CLOUD_NAME||!["image","raw"].includes(resourceType||"")||!["upload","authenticated","private"].includes(delivery||""))throw fail(400,"Evidence storage could not be verified.");
  if(/^s--/.test(parts[0]||""))parts.shift();if(/^v\d+$/.test(parts[0]||""))parts.shift();
  let publicId=parts.join("/");if(resourceType==="image")publicId=publicId.replace(/\.[a-z0-9]+$/i,"");
  if(!/^(agent-documents\/tour-(cases|advances)|traveller-documents|agent-traveller-documents)\/[a-zA-Z0-9_./-]+$/.test(publicId)||publicId.includes(".."))throw fail(400,"Evidence file is outside supported document storage.");
  const resource=await cloudinary.api.resource(publicId,{resource_type:resourceType,type:delivery,context:true,pages:true});
  if(delivery!=="upload"){
    const uploader=String((resource.context as any)?.custom?.uploadedByUserId||"");
    const allowed=[report.booking.customerId,event.actorUserId].filter(Boolean).map(String);
    const owned=uploader?allowed.includes(uploader):await db.userDocument.findFirst({where:{userId:{in:allowed.map(Number)},url:url.toString()},select:{id:true}});
    if(!owned)throw fail(403,"Private evidence upload ownership could not be verified.");
  }
  const pdf=resource.format==="pdf",pageCount=pdf?Number.isSafeInteger(resource.pages)&&resource.pages>0?resource.pages:null:1;
  if(pageCount!=null&&page>pageCount)throw fail(400,"This page is outside the evidence file.");
  const options={secure:true,sign_url:delivery!=="upload",type:delivery,resource_type:resourceType};
  return {originalUrl:cloudinary.url(publicId,{...options,...(resourceType==="image"&&resource.format?{format:resource.format}:{})}),previewUrl:resourceType==="image"?cloudinary.url(publicId,{...options,...(pdf?{page,format:"jpg"}:{format:resource.format})}):null,page,pageCount,format:resource.format||"file",fileName:doc.fileName||doc.label||doc.description||"Case evidence",revisionToken:createHash("sha256").update(JSON.stringify([event.id,index,doc])).digest("hex")};
}
