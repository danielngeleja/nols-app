import type { Prisma } from "@prisma/client";
import { customerRecordReference } from "./customerBookingReference.js";
const received = ["OPERATOR_RECEIVED","ACKNOWLEDGE","ESCALATE","OPERATOR_COST_EVIDENCE"];
const closed = ["RESOLVED","REJECTED","CLOSED","WITHDRAWN"];
export const caseViews = ["all","attention","review","refund","reconciliation","closed"] as const;
export type CaseView = typeof caseViews[number];
export function operatorCaseWhere(agentId: number, q: string, view: CaseView): Prisma.TourCaseWhereInput {
  const reconciliation: Prisma.TourCaseWhereInput = { status:"REJECTED", OR:[{booking:{status:{in:["CANCELED","CANCELLED","REFUNDED"]}}},{booking:{payoutStatus:"HELD"}}] };
  const awaiting: Prisma.TourCaseWhereInput = { events:{none:{type:{in:received}}}, status:{not:"APPROVED"} };
  const buckets: Record<CaseView, Prisma.TourCaseWhereInput> = {
    all:{}, reconciliation,
    attention:{AND:[{NOT:reconciliation},{OR:[awaiting,{status:{notIn:[...closed,"APPROVED","ACKNOWLEDGED","ESCALATED","UNDER_REVIEW"]}}]}]},
    review:{status:{in:["ACKNOWLEDGED","ESCALATED","UNDER_REVIEW"]},events:{some:{type:{in:received}}}},
    refund:{status:"APPROVED"},
    closed:{AND:[{status:{in:closed}},{NOT:reconciliation},{events:{some:{type:{in:received}}}}]},
  };
  return {AND:[{booking:{operatorAgentId:agentId,paymentStatus:{in:["PAID","REFUNDED"]}}},{events:{some:{type:{in:["OPERATOR_NOTIFIED",...received]}}}},buckets[view],...(q?[{OR:[{title:{contains:q}},{description:{contains:q}},{booking:{bookingCode:{contains:q}}},{booking:{title:{contains:q}}},{booking:{guestName:{contains:q}}},...(/^\d+$/.test(q)&&Number.isSafeInteger(Number(q))?[{id:Number(q)}]:[])]}]:[])]};
}
export async function loadOperatorCaseInbox(db: any, agentId: number, query: {page:number;pageSize:number;q:string;view:CaseView}) {
  const [cases,total,counts] = await Promise.all([
    db.tourCase.findMany({where:operatorCaseWhere(agentId,query.q,query.view),include:{booking:{select:{id:true,bookingCode:true,title:true,guestName:true,status:true,payoutStatus:true,currency:true,startDate:true}},events:{select:{type:true}}},orderBy:[{createdAt:"desc"},{id:"desc"}],skip:(query.page-1)*query.pageSize,take:query.pageSize}),
    db.tourCase.count({where:operatorCaseWhere(agentId,query.q,query.view)}),
    Promise.all(caseViews.map(async view=>[view,await db.tourCase.count({where:operatorCaseWhere(agentId,query.q,view)})])),
  ]);
  return {ok:true,page:query.page,pageSize:query.pageSize,total,hasMore:query.page*query.pageSize<total,counts:Object.fromEntries(counts),cases:cases.map((item:any)=>({...item,events:undefined,operatorReceiptStatus:item.events.some((event:any)=>received.includes(event.type))?"RECEIVED":"AWAITING_RECEIPT",booking:{...item.booking,ref:customerRecordReference("tour",item.booking.id)}}))};
}
