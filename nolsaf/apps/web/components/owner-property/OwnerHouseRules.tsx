import { Pencil, ShieldCheck } from "lucide-react";
import { readPropertyHouseRules, ruleObject, ruleBoolean, houseRuleExtras } from "@/lib/houseRules";
export function OwnerHouseRules({property,onEdit}:{property:Record<string,any>;onEdit:()=>void}) {
  const rules=readPropertyHouseRules(property),monthly=property.rentalMode==="LONG_STAY";
  const terms=ruleObject(property.longStay);
  const window=(from:string|undefined,to:string|undefined,checkout=false)=>from&&to?`${from} – ${to}`:from?`${checkout?"By":"From"} ${from}`:to?`${checkout?"By":"Until"} ${to}`:null;
  const pets=monthly?ruleBoolean(ruleObject(terms?.residencyRules)?.petsAllowed):rules?.petsAllowed;
  const items=[
    ...(!monthly?[{label:"Check-in",value:window(rules?.checkInFrom,rules?.checkInTo)},{label:"Check-out",value:window(rules?.checkOutFrom,rules?.checkOutTo,true)}]:[]),
    {label:"Pets",value:typeof pets==="boolean"?pets?"Allowed":"Not allowed":null},
    {label:"Smoking",value:rules?.smokingPolicy==="outside"?"Outside only":rules?.smokingNotAllowed==null?null:rules.smokingNotAllowed?"Not allowed":"Allowed"},
    ...houseRuleExtras(property)
  ];
  return <section className="rounded-lg border border-solid border-slate-200 bg-white p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><h2 className="m-0 flex items-center gap-2 text-lg font-bold text-slate-900"><ShieldCheck className="h-5 w-5 text-[#02665e]"/>House rules</h2><button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-md border-0 bg-emerald-50 px-3 py-2 text-xs font-bold text-[#02665e]"><Pencil className="h-3.5 w-3.5"/>Add / edit</button></div><dl className="m-0 mt-4 grid gap-x-6 sm:grid-cols-2">{items.map(item=><div key={item.label} className="border-0 border-b border-solid border-slate-100 py-3"><dt className="text-xs text-slate-500">{item.label}</dt><dd className="m-0 mt-1 text-sm font-medium text-slate-800">{item.value||<button type="button" onClick={onEdit} className="border-0 bg-transparent p-0 text-sm font-medium text-[#02665e]">Add details</button>}</dd></div>)}</dl>{rules?.petsNote?<p className="mb-0 text-sm text-slate-600">{rules.petsNote}</p>:null}{rules?.other?<p className="mb-0 whitespace-pre-wrap text-sm text-slate-600">{rules.other}</p>:null}</section>;
}
