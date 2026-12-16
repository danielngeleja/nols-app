import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({resource:vi.fn(),url:vi.fn()}));vi.mock("cloudinary",()=>({v2:{api:{resource:h.resource},url:h.url}}));
import { loadOperatorCasePreview } from "./operatorCasePreview.js";
const file={description:"Lodge booking",evidenceUrl:"https://res.cloudinary.com/test/image/upload/v1/agent-documents/tour-cases/receipt.pdf"};
const report=()=>({id:4,booking:{operatorAgentId:3,paymentStatus:"REFUNDED",customerId:7},events:[{id:1,type:"OPERATOR_NOTIFIED"},{id:2,type:"OPERATOR_COST_EVIDENCE",actorUserId:8,data:{items:[file]}}]});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("CLOUDINARY_CLOUD_NAME","test");h.resource.mockResolvedValue({format:"pdf",pages:3});h.url.mockReturnValue("https://res.cloudinary.com/test/signed-preview.jpg");});
it("resolves the file by owned booking, case and event, never by a client URL",async()=>{
 const db={tourCase:{findFirst:vi.fn().mockResolvedValue(report())}};
 const preview=await loadOperatorCasePreview(db,3,9,4,2,0,2);expect(preview).toMatchObject({pageCount:3,page:2,fileName:"Lodge booking"});expect(db.tourCase.findFirst.mock.calls[0][0].where).toEqual({id:4,tourBookingId:9,booking:{operatorAgentId:3}});expect(h.url).toHaveBeenLastCalledWith("agent-documents/tour-cases/receipt",expect.objectContaining({page:2,format:"jpg"}));
});
it("refuses another booking, undelivered cases and unrelated event types",async()=>{
 const db={tourCase:{findFirst:vi.fn().mockResolvedValue(null)}};await expect(loadOperatorCasePreview(db,3,9,4,2,0,1)).rejects.toMatchObject({status:404});
 db.tourCase.findFirst.mockResolvedValue({...report(),events:[]});await expect(loadOperatorCasePreview(db,3,9,4,2,0,1)).rejects.toMatchObject({status:403});
 db.tourCase.findFirst.mockResolvedValue(report());await expect(loadOperatorCasePreview(db,3,9,4,1,0,1)).rejects.toMatchObject({status:404});expect(h.resource).not.toHaveBeenCalled();
});
it("never signs another uploader’s private evidence or unsupported storage",async()=>{
 const changed=report();changed.events[1].data!.items[0]={...file,evidenceUrl:file.evidenceUrl.replace('/upload/','/authenticated/')};
 const db={tourCase:{findFirst:vi.fn().mockResolvedValue(changed)},userDocument:{findFirst:vi.fn().mockResolvedValue(null)}};
 h.resource.mockResolvedValue({format:"pdf",pages:1,context:{custom:{uploadedByUserId:"999"}}});await expect(loadOperatorCasePreview(db,3,9,4,2,0,1)).rejects.toMatchObject({status:403});expect(h.url).not.toHaveBeenCalled();
});
