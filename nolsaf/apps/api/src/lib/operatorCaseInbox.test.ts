import { expect, it, vi } from "vitest";
import { loadOperatorCaseInbox, operatorCaseWhere } from "./operatorCaseInbox.js";
it("applies ownership, payment and delivered-case scope before server pagination",async()=>{
 const db={tourCase:{findMany:vi.fn().mockResolvedValue([{id:4,events:[{type:"OPERATOR_NOTIFIED"}],booking:{id:9,title:"Safari"}}]),count:vi.fn().mockResolvedValue(301)}};
 const result=await loadOperatorCaseInbox(db,3,{page:11,pageSize:25,q:"Safari",view:"all"});
 expect(db.tourCase.findMany.mock.calls[0][0]).toMatchObject({skip:250,take:25,where:{AND:expect.arrayContaining([{booking:{operatorAgentId:3,paymentStatus:{in:["PAID","REFUNDED"]}}},{events:{some:{type:{in:expect.arrayContaining(["OPERATOR_NOTIFIED"])}}}}])}});
 expect(result).toMatchObject({total:301,hasMore:true,page:11});expect(result.cases[0].booking.ref).toMatch(/^tr_/);expect(result.cases[0].operatorReceiptStatus).toBe("AWAITING_RECEIPT");
});
it("keeps reconciliation and approval separate from closed and awaiting response buckets",()=>{
 expect(operatorCaseWhere(3,"","refund").AND).toContainEqual({status:"APPROVED"});
 expect(JSON.stringify(operatorCaseWhere(3,"","closed"))).toContain('"NOT"');
 expect(JSON.stringify(operatorCaseWhere(3,"","attention"))).toContain('"not":"APPROVED"');
});
