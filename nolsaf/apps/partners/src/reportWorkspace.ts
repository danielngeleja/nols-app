import { fetchOwnerReport, type OwnerReportData, type OwnerReportFilters, type OwnerReportTab } from "./ownerReports";
const arrays:Record<OwnerReportTab,string[]>={overview:["series","status","topProperties"],revenue:["series","byProperty","table"],bookings:["series","stacked","table"],stays:["series","bookings","external","groupStays","auctionClaims"],occupancy:["heat","byProperty"],customers:["byNationality","topCustomers"]};
export async function readReportTab(token:string|null,tab:OwnerReportTab,filters:OwnerReportFilters):Promise<NonNullable<OwnerReportData[OwnerReportTab]>>{
  const data=await fetchOwnerReport<Record<string,any>>({token,tab,filters});
  if(!data||data.error)throw new Error(data?.message||data?.error||"Report data is unavailable.");
  if(!arrays[tab].every(key=>Array.isArray(data[key]))||(tab==="overview"&&!data.kpis)||(tab==="stays"&&!data.stats))throw new Error("The report response is incomplete. Please try again.");
  return data;
}
export function reportCacheKey(token:string|null,filters:OwnerReportFilters){return JSON.stringify([token,filters.from,filters.to,filters.propertyId??null,filters.groupBy]);}
export function reportChartPeriod(keys:(string|undefined)[]){const values=keys.filter(Boolean);return values.length?`${values[0]} → ${values[values.length-1]}`:undefined;}
