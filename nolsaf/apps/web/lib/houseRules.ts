export function ruleObject(value: unknown): Record<string, any> | null {
  if(typeof value==="string"){try{return ruleObject(JSON.parse(value));}catch{return null;}}
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,any>:null;
}
export function ruleBoolean(...values:unknown[]):boolean|null{
  for(const value of values){if(typeof value==="boolean")return value;if(value==="true")return true;if(value==="false")return false;}return null;
}
export function splitRuleTime(value:unknown):[string,string]{
  const text=String(value??"").trim();
  if(/^(by|until)\s+/i.test(text))return["",text.replace(/^(by|until)\s+/i,"").trim()];
  const parts=text.replace(/^from\s+/i,"").split(/\s*[–—-]\s*|\s+to\s+/i);
  return[parts[0]?.trim()||"",parts[1]?.trim()||""];
}
/** Read canonical saved rules and legacy form keys without replacing missing rules with defaults. */
export function normalizeHouseRules(value:unknown): (Record<string,any> & {checkInFrom:string;checkInTo:string;checkOutFrom:string;checkOutTo:string;petsAllowed:boolean|null;petsNote:string;smokingPolicy:string;smokingNotAllowed:boolean|null;quietFrom:string;quietTo:string;other:string}) | null {
  const raw=ruleObject(value);if(!raw)return null;
  const arrival=splitRuleTime(raw.checkIn),departure=splitRuleTime(raw.checkOut),quiet=splitRuleTime(raw.quietHours);
  const smokingPolicy=["none","outside","allowed"].includes(raw.smokingPolicy)?raw.smokingPolicy as string:"";
  return {...raw,
    checkInFrom:String(raw.checkInFrom??arrival[0]),checkInTo:String(raw.checkInTo??arrival[1]),
    checkOutFrom:String(raw.checkOutFrom??departure[0]),checkOutTo:String(raw.checkOutTo??departure[1]),
    petsAllowed:ruleBoolean(raw.petsAllowed,raw.pets),petsNote:String(raw.petsNote??""),
    smokingPolicy,smokingNotAllowed:smokingPolicy?smokingPolicy!=="allowed":ruleBoolean(raw.smokingNotAllowed,raw.smoking),
    quietFrom:String(raw.quietFrom??quiet[0]),quietTo:String(raw.quietTo??quiet[1]),other:String(raw.other??"")
  };
}
export function readPropertyHouseRules(property:unknown){
  const p=ruleObject(property);if(!p)return null;
  return normalizeHouseRules(p.houseRules) ?? normalizeHouseRules(ruleObject(p.services)?.houseRules);
}
/** Keep modern rules and unknown policy extensions when the web edits its basic fields. */
export function serializeHouseRules(value:unknown):Record<string,unknown>|null{
  const rules=normalizeHouseRules(value);if(!rules)return null;
  const out:Record<string,unknown>={...rules};
  for(const key of ["checkInFrom","checkInTo","checkOutFrom","checkOutTo","petsAllowed","smokingNotAllowed","quietFrom","quietTo","checkIn","checkOut","pets","smoking","petsNote","other","quietHours"])delete out[key];
  const window=(from:string,to:string)=>from&&to?`${from} - ${to}`:from?`From ${from}`:to?`Until ${to}`:"";
  const arrival=window(rules.checkInFrom,rules.checkInTo),departure=window(rules.checkOutFrom,rules.checkOutTo);
  if(arrival)out.checkIn=arrival;if(departure)out.checkOut=departure;
  if(rules.petsAllowed!=null)out.pets=rules.petsAllowed;
  if(rules.smokingPolicy)out.smokingPolicy=rules.smokingPolicy;else delete out.smokingPolicy;
  if(rules.smokingNotAllowed!=null)out.smoking=rules.smokingNotAllowed;
  if(rules.petsNote.trim())out.petsNote=rules.petsNote.trim();if(rules.other.trim())out.other=rules.other.trim();
  if(rules.quietFrom&&rules.quietTo)out.quietHours=`${rules.quietFrom} to ${rules.quietTo}`;
  return Object.keys(out).length?out:null;
}

/** Extra public policies come from the same persisted fields the app reads. */
export function houseRuleExtras(property:unknown){
 const p=ruleObject(property),rules=readPropertyHouseRules(property),services=ruleObject(p?.services);
 if(!p)return [];
 const rows:{label:string;value:string}[]=[];
 if(rules?.quietFrom&&rules.quietTo)rows.push({label:"Quiet hours",value:`${rules.quietFrom} – ${rules.quietTo}`});
 if(rules?.overnightGuests)rows.push({label:"Overnight visitors",value:rules.overnightGuests==="limited"?Number(rules.overnightNights)>0?`${rules.overnightNights} nights per month`:"Limited":rules.overnightGuests==="none"?"Not allowed":"Allowed"});
 if(p.rentalMode!=="LONG_STAY"){
   const power=ruleObject(rules?.electricity),units=Number(power?.freeUnitsPerDay);
   const value=power?.mode==="GUEST_PAYS"?"Guest buys electricity tokens":power?.mode==="LIMITED"?Number.isFinite(units)&&units>0?`${units} units/day included; guest tops up extra`:"Limited allowance":"Included in nightly price (standard)";
   rows.push({label:"Electricity",value});
 }
 const methods=Array.isArray(services?.paymentModes)?services.paymentModes:Array.isArray(services?.tags)?services.tags.filter((v:unknown)=>typeof v==="string"&&v.startsWith("Payment: ")).map((v:string)=>v.slice(9)):[];
 const labels:Record<string,string>={CASH:"Cash",CARD:"Card",MOBILE_MONEY:"Mobile money",BANK:"Bank transfer"};
 if(methods.length)rows.push({label:"Payment methods",value:methods.map((v:unknown)=>labels[String(v)]||String(v).replaceAll("_"," ")).join(" · ")});
 const cancellation=ruleBoolean(services?.freeCancellation);
 if(cancellation!=null)rows.push({label:"Cancellation",value:cancellation?"Free cancellation offered":"Standard booking terms"});
 return rows;
}
