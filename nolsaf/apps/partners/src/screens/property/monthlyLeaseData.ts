type RecordData = Record<string, any>;
const missing = "Not recorded";
const number = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number.isFinite(Number(v)) ? Number(v) : null : null;
const months = (v: unknown) => { const n = number(v); return n !== null && Number.isInteger(n) && n > 0 ? `${n} ${n === 1 ? "month" : "months"}` : missing; };
function date(value: unknown): string {
  if(typeof value!=="string"||!value.trim())return missing;
  const parsed=new Date(value); if(!Number.isFinite(parsed.getTime()))return missing;
  if(/^\d{4}-\d{2}-\d{2}$/.test(value)&&parsed.toISOString().slice(0,10)!==value)return missing;
  return parsed.toLocaleDateString("en-GB",{timeZone:"Africa/Dar_es_Salaam",day:"numeric",month:"short",year:"numeric"});
}
/** Read-only lease display uses the returned terms, never the draft form's defaults. */
export function monthlyLeaseDetails(terms: RecordData, availability?: RecordData | null, inspection?: RecordData | null) {
  const rent=number(terms.monthlyRent);const currency=typeof terms.currency==="string"&&/^[A-Z]{3}$/.test(terms.currency.trim().toUpperCase())?terms.currency.trim().toUpperCase():null;
  const deposit=number(terms.securityDepositMonths);const notice=number(terms.noticePeriodDays);const occupants=number(terms.residencyRules?.maxOccupants);
  const availableFrom=date(availability?.availableFrom || terms.availableFrom);
  const discounts=([ ["m6","6 months or longer"],["m12","12 months or longer"] ] as const).flatMap(([key,label])=>{const value=number(terms.discounts?.[key]);return value!==null&&value>0?[{label,value:`${value}%` }]:[];});
  const methodNames:Record<string,string>={BANK:"Bank transfer",MOBILE_MONEY:"Mobile money"};
  const payments=Array.isArray(terms.balanceMethods)?[...new Set<string>(terms.balanceMethods.filter((v:unknown):v is string=>typeof v==="string").map((v:string)=>methodNames[v]||v.replaceAll("_"," ")))]:[];
  return {
    rent:rent!==null&&rent>0&&currency?`${currency==="TZS"?"TSh":currency} ${rent.toLocaleString("en-GB",{maximumFractionDigits:currency==="TZS"?0:2})}`:missing,
    minimum:months(terms.minTermMonths),upfront:months(terms.upfrontMonths),
    deposit:deposit===0?"No deposit":months(deposit),
    maximum:terms.maxTermMonths===null?"No maximum":months(terms.maxTermMonths),
    furnished:({FURNISHED:"Furnished",SEMI:"Semi furnished",UNFURNISHED:"Unfurnished"} as Record<string,string>)[terms.furnished]||missing,
    notice:notice!==null&&Number.isInteger(notice)&&notice>0?`${notice} ${notice===1?"day":"days"}`:missing,
    occupants:occupants!==null&&Number.isInteger(occupants)&&occupants>0?`${occupants} ${occupants===1?"person":"people"}`:missing,
    pets:terms.residencyRules?.petsAllowed===true?"Allowed":terms.residencyRules?.petsAllowed===false?"Not allowed":missing,
    availableFrom,
    availability:availability?.reserved===true?"Reserved":availability?.availableNow===true?"Available now":availability?.availableNow===false&&availableFrom!==missing?"Available from the listed date":missing,
    inspection:typeof inspection?.status==="string"?inspection.status.replaceAll("_"," ").toLowerCase().replace(/^./,(c:string)=>c.toUpperCase()):null,
    discounts,payments:payments.length?payments.join(" · "):missing
  };
}
