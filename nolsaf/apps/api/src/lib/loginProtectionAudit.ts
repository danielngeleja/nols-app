import { createHash } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { getRedis } from "./redis.js";
import { normalizeEmailForAuth, normalizePhoneForAuth } from "./authDestination.js";
import { auditRetentionFields } from "./auditRetention.js";
type Context={identifier:string;ip:string;userAgent?:string;client?:string;requestId?:string};
type Protection={action:"LOGIN_RATE_LIMITED"|"LOGIN_ACCOUNT_LOCKED";until:number;attempts?:number;limit?:number};
const seen=new Map<string,number>();
/** Account-targeted protection events are not additional checked-password failures. No credentials are stored. */
export async function recordLoginProtection(context:Context,event:Protection):Promise<void>{
 const raw=typeof context.identifier==="string"?context.identifier.trim():"";
 if(!raw||raw.length>320||!Number.isFinite(event.until)||event.until<=Date.now())return;
 const email=raw.includes("@")?normalizeEmailForAuth(raw):null,phone=!raw.includes("@")?normalizePhoneForAuth(raw):null;
 if(!email&&(!phone||!/^\+\d{6,18}$/.test(phone)))return;
 const identity=email||phone!,ip=String(context.ip||"unknown").slice(0,100),key="login-protection:"+createHash("sha256").update(`${event.action}:${identity}:${event.action==="LOGIN_RATE_LIMITED"?ip:"account"}`).digest("hex");
 const ttl=Math.max(1,Math.ceil(event.until-Date.now()));let redis:any=null,claimed=false;
 try{
  for(const[k,until]of seen)if(until<=Date.now())seen.delete(k);
  redis=getRedis();if(redis){try{claimed=await redis.set(key,"1","PX",ttl,"NX")==="OK";if(!claimed)return;}catch{redis=null;}}
  if(!redis){if((seen.get(key)||0)>Date.now())return;if(seen.size>=10000)seen.delete(seen.keys().next().value!);seen.set(key,event.until);claimed=true;}
  const user=await prisma.user.findFirst({where:email?{email}:{phone:phone!},select:{id:true}});
  if(!user)return;
  const createdAt=new Date();
  await prisma.auditLog.create({data:{actorId:null,actorRole:null,entity:"USER",entityId:user.id,action:event.action,ip,ua:String(context.userAgent||"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,255)||null,createdAt,afterJson:{scope:event.action==="LOGIN_RATE_LIMITED"?"ip":"account",credentialChecked:false,cooldownUntil:new Date(event.until).toISOString(),retryAfterSeconds:Math.ceil(ttl/1000),...(Number.isSafeInteger(event.attempts)?{attempts:event.attempts}:{}),...(Number.isSafeInteger(event.limit)?{limit:event.limit}:{}),client:String(context.client||"").replace(/[\x00-\x1f\x7f]/g," ").slice(0,80)||null,requestId:String(context.requestId||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,64)||null},...auditRetentionFields(event.action,"USER",createdAt)}});
 }catch{
  if(claimed){seen.delete(key);if(redis)await redis.del(key).catch(()=>{});}
  // Logging failure must never bypass or change the authentication restriction.
  console.warn("[login-protection] Could not persist the protection event.");
 }
}
