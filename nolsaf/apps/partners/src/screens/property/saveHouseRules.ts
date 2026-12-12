import { apiRequest } from "@nolsaf/native-ui";
import { normalizePropertyDetails } from "../../ownerPropertyDetails";
import { hydrateProperty, validateHouseRules } from "./propertyContract";
import type { PropertyDraft } from "./types";

const object=(value:unknown):Record<string,any>=>{
  if(typeof value==="string"){try{return object(JSON.parse(value));}catch{throw new Error("The saved listing data could not be read. Please refresh.");}}
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,any>:{};
};
function list(value:unknown):unknown[]{
  if(typeof value==="string"){try{return list(JSON.parse(value));}catch{throw new Error("The saved listing inventory could not be read. Please refresh.");}}
  if(value==null)return [];
  if(!Array.isArray(value))throw new Error("The saved listing inventory could not be read. Please refresh.");
  return value;
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
type Group={key:string;fields:string[];value:(d:PropertyDraft)=>unknown;write:(rules:Record<string,any>,d:PropertyDraft)=>void};
const groups:Group[]=[
  ...(["checkIn","checkOut"] as const).map(key=>({key,fields:[key,`${key}From`,`${key}To`],value:(d:PropertyDraft)=>[d.houseRules[`${key}From`],d.houseRules[`${key}To`]],write:(rules:Record<string,any>,d:PropertyDraft)=>{
    const from=d.houseRules[`${key}From`],to=d.houseRules[`${key}To`];
    if(from||to){rules[`${key}From`]=from;rules[`${key}To`]=to;rules[key]=from&&to?`${from} - ${to}`:from?`From ${from}`:`Until ${to}`;}
  }})),
  {key:"pets",fields:["pets","petsAllowed"],value:d=>d.houseRules.petsAllowed,write:(rules,d)=>{if(typeof d.houseRules.petsAllowed==="boolean")rules.pets=d.houseRules.petsAllowed;}},
  {key:"petsNote",fields:["petsNote"],value:d=>d.houseRules.petsNote.trim(),write:(rules,d)=>{if(d.houseRules.petsNote.trim())rules.petsNote=d.houseRules.petsNote.trim();}},
  {key:"smoking",fields:["smoking","smokingNotAllowed","smokingPolicy"],value:d=>d.houseRules.smokingPolicy|| (d.houseRules.smokingNotAllowed==null?"":d.houseRules.smokingNotAllowed?"none":"allowed"),write:(rules,d)=>{
    const policy=d.houseRules.smokingPolicy||(d.houseRules.smokingNotAllowed==null?"":d.houseRules.smokingNotAllowed?"none":"allowed");
    if(policy){rules.smokingPolicy=policy;rules.smoking=policy!=="allowed";}
  }},
  {key:"visitors",fields:["overnightGuests","overnightNights"],value:d=>[d.houseRules.overnightGuests||"",d.houseRules.overnightGuests==="limited"?d.houseRules.overnightNights:null],write:(rules,d)=>{if(d.houseRules.overnightGuests){rules.overnightGuests=d.houseRules.overnightGuests;if(d.houseRules.overnightGuests==="limited")rules.overnightNights=d.houseRules.overnightNights;}}},
  {key:"quiet",fields:["quietHours","quietFrom","quietTo"],value:d=>[d.houseRules.quietFrom||"",d.houseRules.quietTo||""],write:(rules,d)=>{if(d.houseRules.quietFrom&&d.houseRules.quietTo){rules.quietHours=`${d.houseRules.quietFrom} to ${d.houseRules.quietTo}`;rules.quietFrom=d.houseRules.quietFrom;rules.quietTo=d.houseRules.quietTo;}}},
  {key:"electricity",fields:["electricity"],value:d=>d.houseRules.electricity||null,write:(rules,d)=>{if(d.houseRules.electricity?.mode&&d.houseRules.electricity.mode!=="INCLUDED")rules.electricity={...d.houseRules.electricity};}},
  {key:"other",fields:["other"],value:d=>d.houseRules.other.trim(),write:(rules,d)=>{if(d.houseRules.other.trim())rules.other=d.houseRules.other.trim();}}
];
const powerValue=(d:PropertyDraft)=>{
  const rule=d.houseRules.electricity;
  return !rule||rule.mode==="INCLUDED"?{mode:"INCLUDED"}:{mode:rule.mode,perDayTzs:rule.perDayTzs||null,freeUnitsPerDay:rule.mode==="LIMITED"?rule.freeUnitsPerDay||null:null};
};

/** Merge only edited rule groups onto a fresh listing; retain unrelated web edits. */
export async function saveHouseRules(token:string,id:number,draft:PropertyDraft,baseline?:PropertyDraft) {
  const invalid=validateHouseRules(draft);if(invalid)throw new Error(invalid);
  const property=normalizePropertyDetails(await apiRequest(`/api/owner/properties/${id}`,{token}));
  if(property.id!==id)throw new Error("The API returned a different property. Please refresh.");
  const raw=property.raw, original=baseline||hydrateProperty(raw);
  if(original.rentalMode!==draft.rentalMode||property.monthly!==(draft.rentalMode==="LONG_STAY"))throw new Error("The listing stay type changed. Reopen house rules before saving.");
  const changed=groups.filter(group=>!(property.monthly&&["checkIn","checkOut","electricity"].includes(group.key))&&!equal(group.value(original),group.value(draft)));
  const paymentsChanged=!equal(original.paymentModes,draft.paymentModes);
  const cancellationChanged=(original.houseRules.cancellationPolicy||"")!==(draft.houseRules.cancellationPolicy||"");
  if(!changed.length&&!paymentsChanged&&!cancellationChanged)return id;
  const current=property.draft;
  for(const group of changed){
    if(!equal(group.value(original),group.value(current))&&!equal(group.value(draft),group.value(current)))throw new Error("A house rule changed after this editor opened. Reopen the rules before saving over that change.");
  }
  if(paymentsChanged&&!equal(original.paymentModes,current.paymentModes)&&!equal(draft.paymentModes,current.paymentModes))throw new Error("Payment methods changed after this editor opened. Reopen the rules before saving.");
  if(cancellationChanged&&(original.houseRules.cancellationPolicy||"")!==(current.houseRules.cancellationPolicy||"")&&(draft.houseRules.cancellationPolicy||"")!==(current.houseRules.cancellationPolicy||""))throw new Error("The cancellation policy changed after this editor opened. Reopen the rules before saving.");
  const services=Array.isArray(raw.services)?{tags:raw.services}:object(raw.services);
  const rules={...object(raw.houseRules??services.houseRules)};
  for(const group of changed){group.fields.forEach(key=>delete rules[key]);group.write(rules,draft);}
  const updatedServices:Record<string,any>={...services,houseRules:rules};
  if(paymentsChanged){
    const tags=Array.isArray(services.tags)?services.tags.filter((tag:unknown)=>typeof tag==="string"&&!/^Payment:\s*/i.test(tag)):[];
    updatedServices.paymentModes=[...new Set(draft.paymentModes)];
    updatedServices.tags=[...tags,...draft.paymentModes.map(mode=>`Payment: ${mode}`)];
  }
  if(cancellationChanged){
    delete updatedServices.freeCancellation;
    if(draft.houseRules.cancellationPolicy)updatedServices.freeCancellation=draft.houseRules.cancellationPolicy==="FREE";
    if(Array.isArray(updatedServices.tags))updatedServices.tags=updatedServices.tags.filter((tag:unknown)=>tag!=="Free cancellation");
  }
  // The API uses whole-listing PUT. Copy its saved scalar fields rather than form defaults.
  const body:Record<string,unknown>={services:updatedServices,houseRules:rules,roomsSpec:list(raw.roomsSpec),photos:list(raw.photos)};
  for(const key of ["title","type","description","buildingType","totalFloors","regionId","regionName","district","ward","street","apartment","city","zip","country","latitude","longitude","totalBedrooms","totalBathrooms","maxGuests","photoAreas","currency","tourismSiteId","parkPlacement"]){
    if(raw[key]!==undefined && !(raw[key]===null && ["regionId","regionName","district","city","zip","country"].includes(key)))body[key]=raw[key];
  }
  if(typeof raw.currency!=="string"||!raw.currency.trim())throw new Error("The listing currency is missing. Refresh the listing before saving rules.");
  body.basePrice=raw.basePrice==null?null:Number(raw.basePrice);
  const stars:Record<string,number>={basic:1,simple:2,moderate:3,high:4,luxury:5};
  body.hotelStar=raw.hotelStar==null?null:stars[String(raw.hotelStar)]||Number(raw.hotelStar);
  if(property.monthly&&changed.some(group=>group.key==="pets")){
    if(typeof draft.houseRules.petsAllowed!=="boolean")throw new Error("Choose whether pets are allowed for the long-stay lease.");
    const terms=object(raw.longStay);
    body.rentalMode="LONG_STAY";body.longStay={...terms,residencyRules:{...object(terms.residencyRules),petsAllowed:draft.houseRules.petsAllowed}};
  }
  const result=await apiRequest<{id?:number;ok?:boolean;error?:unknown}>(`/api/owner/properties/${id}`,{token,method:"PUT",body});
  if(result?.error||result?.ok===false||Number(result?.id)!==id)throw new Error("The server did not confirm this property's rules. Refresh before trying again.");
  const saved=normalizePropertyDetails(await apiRequest(`/api/owner/properties/${id}`,{token}));
  if(saved.id!==id)throw new Error("The saved property could not be verified. Refresh before trying again.");
  const actual=saved.draft;
  for(const group of changed){
    const expected=group.key==="electricity"?powerValue(draft):group.value(draft);
    const received=group.key==="electricity"?powerValue(actual):group.value(actual);
    if(!equal(expected,received))throw new Error("The server returned different house rules. Your changes remain in this editor; refresh the property before retrying.");
  }
  if(paymentsChanged&&!equal([...new Set(draft.paymentModes)].sort(),[...new Set(actual.paymentModes)].sort()))throw new Error("The saved payment methods could not be verified. Please refresh.");
  if(cancellationChanged&&(draft.houseRules.cancellationPolicy||"")!==(actual.houseRules.cancellationPolicy||""))throw new Error("The saved cancellation policy could not be verified. Please refresh.");
  return id;
}
