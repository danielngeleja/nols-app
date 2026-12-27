import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({agent:{findUnique:vi.fn()},tourBooking:{findFirst:vi.fn()},tourCase:{findMany:vi.fn(),findFirst:vi.fn(),update:vi.fn()},tourCaseEvent:{create:vi.fn()},tourFinancialTransaction:{findMany:vi.fn()},$transaction:vi.fn()}));
vi.mock("@nolsaf/prisma",()=>({prisma:h}));
vi.mock("../middleware/auth.js",()=>({requireRole:()=> (req:any,_res:any,next:any)=>{req.user={id:7,role:"AGENT"};next();},blockImpersonated:(_req:any,_res:any,next:any)=>next()}));
vi.mock("../middleware/rateLimit.js",()=>({limitAgentPortalRead:(_q:any,_s:any,n:any)=>n(),limitAgentNotifyAdmin:(_q:any,_s:any,n:any)=>n(),limitAgentProfileWrite:(_q:any,_s:any,n:any)=>n(),limitAgentRevenueClaim:(_q:any,_s:any,n:any)=>n()}));
vi.mock("../lib/notifications.js",()=>({notifyAdmins:vi.fn(),notifyUser:vi.fn(),createUserNotification:vi.fn(),publishUserNotification:vi.fn()}));
import router from "../routes/agent.assignments.js";
function app(){const a=express();a.use(express.json());a.use("/api/agent",router);return a;}
const report=()=>({id:4,tourBookingId:9,type:"CANCELLATION",status:"OPEN",events:[{id:1,type:"OPERATOR_NOTIFIED"}],booking:{operatorAgentId:3,paymentStatus:"PAID"}});
beforeEach(()=>{vi.clearAllMocks();h.agent.findUnique.mockResolvedValue({id:3,status:"ACTIVE"});h.tourBooking.findFirst.mockResolvedValue({id:9,operatorAgentId:3,paymentStatus:"PAID"});h.tourCase.findMany.mockResolvedValue([report()]);h.tourCase.findFirst.mockResolvedValue(report());h.tourFinancialTransaction.findMany.mockResolvedValue([]);h.$transaction.mockImplementation((work:any)=>work(h));h.tourCase.update.mockResolvedValue({id:4,status:"UNDER_REVIEW"});});
it("loads financial records only after ownership and delivery checks and keeps undelivered cases hidden",async()=>{
 h.tourCase.findMany.mockResolvedValue([report(),{...report(),id:5,events:[]}]);
 h.tourFinancialTransaction.findMany.mockResolvedValue([{id:12,tourBookingId:9,kind:"REFUND",status:"APPROVED",amount:"80",currency:"USD",reference:null,metadata:{caseId:4},updatedAt:new Date("2026-12-12T10:00:00Z")},{id:13,tourBookingId:9,kind:"REFUND",status:"REFUNDED",amount:"50",currency:"USD",reference:null,metadata:{caseId:5},updatedAt:new Date("2026-12-12T10:00:00Z")}]);
 const response=await request(app()).get("/api/agent/tour-bookings/9/cases");expect(response.status).toBe(200);expect(response.body.cases).toHaveLength(1);expect(response.body.cases[0].financialRecords).toEqual([expect.objectContaining({id:12,status:"APPROVED",amount:80})]);
 expect(h.tourBooking.findFirst.mock.calls[0][0].where).toEqual({id:9,operatorAgentId:3});
});
it("does not query cases or finances for another operator booking",async()=>{
 h.tourBooking.findFirst.mockResolvedValue(null);expect((await request(app()).get("/api/agent/tour-bookings/9/cases")).status).toBe(404);expect(h.tourCase.findMany).not.toHaveBeenCalled();expect(h.tourFinancialTransaction.findMany).not.toHaveBeenCalled();
});
const cost={kind:"SUPPLIER_COMMITTED",description:"Supplier lodge reservation",amount:100,evidenceUrl:"https://res.cloudinary.com/demo/receipt.pdf",disclosedBeforePayment:true};
it("requires acknowledgement before accepting cost evidence and rejects closed cases",async()=>{
 expect((await request(app()).post("/api/agent/tour-bookings/9/cases/4/cost-evidence").send({items:[cost]})).status).toBe(409);
 h.tourCase.findFirst.mockResolvedValue({...report(),status:"RESOLVED",events:[{type:"ACKNOWLEDGE"}]});
 expect((await request(app()).post("/api/agent/tour-bookings/9/cases/4/cost-evidence").send({items:[cost]})).status).toBe(409);expect(h.$transaction).not.toHaveBeenCalled();
});
it("stores documented costs on the exact operator case without applying them as a refund decision",async()=>{
 h.tourCase.findFirst.mockResolvedValue({...report(),events:[{type:"ACKNOWLEDGE"}]});
 const response=await request(app()).post("/api/agent/tour-bookings/9/cases/4/cost-evidence").send({items:[cost],message:"Supplier payment confirmed"});
 expect(response.status).toBe(200);expect(h.tourCase.findFirst.mock.calls[0][0].where).toEqual({id:4,tourBookingId:9,booking:{operatorAgentId:3}});expect(h.tourCaseEvent.create.mock.calls[0][0].data).toMatchObject({tourCaseId:4,type:"OPERATOR_COST_EVIDENCE",data:{items:[cost]}});expect(h.tourCase.update.mock.calls[0][0].data).toEqual({status:"UNDER_REVIEW"});
});
it("keeps refund decisions restricted to NoLSAF",async()=>{
 h.tourCase.findFirst.mockResolvedValue({...report(),events:[{type:"ACKNOWLEDGE"}]});
 expect((await request(app()).post("/api/agent/tour-bookings/9/cases/4/action").send({action:"RESOLVE",message:"Accept cancellation"})).status).toBe(403);expect(h.$transaction).not.toHaveBeenCalled();
});

it("cannot overwrite an approved refund decision with a response or cost submission",async()=>{
 h.tourCase.findFirst.mockResolvedValue({...report(),status:"APPROVED",events:[{type:"ACKNOWLEDGE"}]});
 expect((await request(app()).post("/api/agent/tour-bookings/9/cases/4/action").send({action:"ACKNOWLEDGE",message:"Additional update"})).status).toBe(409);
 expect((await request(app()).post("/api/agent/tour-bookings/9/cases/4/cost-evidence").send({items:[cost]})).status).toBe(409);expect(h.$transaction).not.toHaveBeenCalled();
});
