import { ruleBoolean } from "./propertyAdapters";
import { plainPropertyText, type DetailProperty } from "../../ownerPropertyDetails";
export type HouseRuleKey = "checkIn"|"checkOut"|"pets"|"smoking"|"quiet"|"visitors"|"electricity"|"payments"|"cancellation";
export type HouseRuleView = {key:HouseRuleKey;label:string;value:string|null;defaulted?:boolean};
export function houseRulesView(p:DetailProperty) {
  const r=p.draft.houseRules;
  const window=(from:string|undefined,to:string|undefined,kind:"arrival"|"departure"|"quiet")=>from&&to?`${from} – ${to}`:from?`${kind==="departure"?"By":"From"} ${from}`:to?`${kind==="departure"?"By":"Until"} ${to}`:null;
  const pets=p.monthly?ruleBoolean(p.monthlyTerms.residencyRules?.petsAllowed):r.petsAllowed;
  const smoking=r.smokingPolicy?({none:"Not allowed",outside:"Outside only",allowed:"Allowed"} as Record<string,string>)[r.smokingPolicy]:r.smokingNotAllowed==null?null:r.smokingNotAllowed?"Not allowed":"Allowed";
  let rawRules=p.raw.houseRules || p.services.houseRules || {};
  if(typeof rawRules === "string"){try{rawRules=JSON.parse(rawRules);}catch{rawRules={};}}
  const electricity=rawRules.electricity;
  const units=Number(electricity?.freeUnitsPerDay);
  const payments:Record<string,string>={CASH:"Cash",CARD:"Card",MOBILE_MONEY:"Mobile money",BANK:"Bank transfer"};
  const rules:HouseRuleView[]=[
    ...(!p.monthly?[{key:"checkIn" as const,label:"Check-in",value:window(r.checkInFrom,r.checkInTo,"arrival")},{key:"checkOut" as const,label:"Check-out",value:window(r.checkOutFrom,r.checkOutTo,"departure")}]:[]),
    {key:"pets",label:"Pets",value:typeof pets==="boolean"?pets?"Allowed":"Not allowed":null},
    {key:"smoking",label:"Smoking",value:smoking||null},
    {key:"quiet",label:"Quiet hours",value:window(r.quietFrom,r.quietTo,"quiet")},
    {key:"visitors",label:"Overnight visitors",value:r.overnightGuests==="limited"?(Number.isInteger(Number(rawRules.overnightNights))&&Number(rawRules.overnightNights)>0?`${rawRules.overnightNights} nights per month`:"Limited · add permitted nights"):r.overnightGuests==="allowed"?"Allowed":r.overnightGuests==="none"?"Not allowed":null},
    ...(!p.monthly?[{key:"electricity" as const,label:"Electricity",defaulted:!electricity?.mode,value:electricity?.mode==="INCLUDED"?"Included in the stay":electricity?.mode==="GUEST_PAYS"?"Guest buys electricity tokens":electricity?.mode==="LIMITED"?(Number.isFinite(units)&&units>0?`${units} units/day included; guest tops up extra`:"Limited allowance · add daily units"):"Included in nightly price (standard)"}]:[]),
    {key:"payments",label:"Payment methods",value:p.draft.paymentModes.length?p.draft.paymentModes.map(mode=>payments[mode]||mode.replaceAll("_"," ").toLowerCase()).join(" · "):null},
    {key:"cancellation",label:"Cancellation",value:r.cancellationPolicy==="FREE"?"Free cancellation offered":r.cancellationPolicy==="STANDARD"?"Standard booking terms":null}
  ];
  return {rules,configured:rules.filter(rule=>rule.value!=null&&!rule.defaulted).length,notes:[r.petsNote,r.other].filter(Boolean).map(plainPropertyText)};
}
