import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "@nolsaf/native-ui";
import { caseBucket, caseCostProblem, fetchOperatorCases, submitCaseCost, type InboxCase } from "./operatorCases";
const request=vi.mocked(apiRequest), ref="tr_abcdefghijklmnopqrstuv";
const report=(): InboxCase=>({id:4,title:"Cancellation",description:"Changed travel plan",type:"CANCELLATION",status:"OPEN",operatorReceiptStatus:"RECEIVED",events:[],booking:{id:9,ref,title:"Safari",status:"CONFIRMED",currency:"USD"}});
const cost={kind:"SUPPLIER_COMMITTED",description:"Lodge reservation",amount:100,evidenceUrl:"https://res.cloudinary.com/demo/supplier.pdf",disclosedBeforePayment:true};
beforeEach(()=>request.mockReset());
it("keeps reconciliation out of closed cases and separates review from refunds",()=>{
 expect(caseBucket({...report(),status:"REJECTED",booking:{...report().booking,status:"REFUNDED"}})).toBe("reconciliation");
 expect(caseBucket({...report(),status:"REJECTED"})).toBe("closed");
 expect(caseBucket({...report(),status:"APPROVED"})).toBe("refund");
 expect(caseBucket({...report(),status:"UNDER_REVIEW"})).toBe("review");
 expect(caseBucket({...report(),operatorReceiptStatus:"AWAITING_RECEIPT"})).toBe("attention");
});
it("loads the real company-wide inbox and refuses duplicate or unrouteable records",async()=>{
 request.mockResolvedValueOnce({ok:true,cases:[report()]});expect(await fetchOperatorCases("session")).toHaveLength(1);
 expect(request).toHaveBeenLastCalledWith("/api/agent/tour-cases",{token:"session"});
 request.mockResolvedValueOnce({ok:true,cases:[report(),report()]});await expect(fetchOperatorCases("session")).rejects.toThrow(/verified/);
 request.mockResolvedValueOnce({ok:true,cases:[{...report(),booking:{id:9}}]});await expect(fetchOperatorCases("session")).rejects.toThrow(/verified/);
});
it("rejects arbitrary URLs, invalid cost types, nonfinite and sub-cent amounts",()=>{
 expect(caseCostProblem(cost)).toBeNull();
 for(const bad of [{amount:Infinity},{amount:1.234},{amount:-1},{kind:"FAKE"},{evidenceUrl:"https://outside.test/receipt"}])expect(caseCostProblem({...cost,...bad})).toBeTruthy();
});
it("blocks evidence until acknowledged and refuses closed or changed cases",async()=>{
 for(const change of [{operatorReceiptStatus:"AWAITING_RECEIPT"},{status:"RESOLVED"},{status:"APPROVED"},{type:"ISSUE"}]){
 request.mockResolvedValueOnce({ok:true,cases:[{...report(),...change}]});await expect(submitCaseCost("session",ref,4,cost,"")).rejects.toThrow();
 }
 expect(request.mock.calls.every(([,options])=>!options?.method)).toBe(true);
});
it("posts evidence to the booking case and confirms it through shared history",async()=>{
 const saved={...report(),status:"UNDER_REVIEW",events:[{id:1,type:"OPERATOR_COST_EVIDENCE",createdAt:"2026-12-12T10:00:00Z",data:{items:[cost]}}]};
 request.mockResolvedValueOnce({ok:true,cases:[report()]}).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:true,cases:[saved]});
 expect((await submitCaseCost("session",ref,4,cost,"Supplier paid"))[0].status).toBe("UNDER_REVIEW");
 expect(request.mock.calls[1]).toEqual([`/api/agent/tour-bookings/${ref}/cases/4/cost-evidence`,{token:"session",method:"POST",body:{items:[cost],message:"Supplier paid"}}]);
});
it("reuses an existing identical cost after an ambiguous save without a duplicate POST",async()=>{
 request.mockResolvedValueOnce({ok:true,cases:[{...report(),events:[{id:1,type:"OPERATOR_COST_EVIDENCE",createdAt:"2026-12-12T10:00:00Z",data:{items:[cost]}}]}]});
 await submitCaseCost("session",ref,4,cost,"");expect(request).toHaveBeenCalledTimes(1);
});
it("does not retry a failed evidence POST or claim success when readback is missing",async()=>{
 request.mockResolvedValueOnce({ok:true,cases:[report()]}).mockRejectedValueOnce(new Error("Connection lost"));
 await expect(submitCaseCost("session",ref,4,cost,"")).rejects.toThrow("Connection lost");expect(request).toHaveBeenCalledTimes(2);
 request.mockReset().mockResolvedValueOnce({ok:true,cases:[report()]}).mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:true,cases:[report()]});
 await expect(submitCaseCost("session",ref,4,cost,"")).rejects.toThrow(/readback/);
});
