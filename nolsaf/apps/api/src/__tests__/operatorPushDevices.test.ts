import express from "express";
import request from "supertest";
import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({role:"AGENT",session:"session-7" as string|null,agent:{findUnique:vi.fn()},pushDevice:{upsert:vi.fn(),findMany:vi.fn(),updateMany:vi.fn()}}));
vi.mock("@nolsaf/prisma",()=>({prisma:h}));vi.mock("../middleware/auth.js",()=>({requireAuth:(req:any,_res:any,next:any)=>{req.user={id:7,role:h.role};req.sessionId=h.session;next();}}));vi.mock("../lib/redisRateLimitStore.js",()=>({rateLimitWithRedis:()=> (_req:any,_res:any,next:any)=>next()}));
import router from "../routes/agent.pushDevices.js";
function app(){const a=express();a.use(express.json());a.use("/devices",router);return a;}
beforeEach(()=>{vi.clearAllMocks();h.role="AGENT";h.session="session-7";h.agent.findUnique.mockResolvedValue({status:"ACTIVE"});h.pushDevice.upsert.mockResolvedValue({id:1});h.pushDevice.findMany.mockResolvedValue([]);});
it("binds Android and iOS device registrations to the current operator session",async()=>{
 for(const platform of ["android","ios"]){const response=await request(app()).post("/devices").send({token:"ExpoPushToken[device_7]",platform});expect(response.status).toBe(200);expect(h.pushDevice.upsert.mock.calls.at(-1)?.[0].create).toMatchObject({userId:7,sessionId:"session-7",platform});}
});
it("rejects other roles, missing sessions, suspended operators and malformed tokens",async()=>{
 const body={token:"ExpoPushToken[device_7]",platform:"android"};
 h.role="OWNER";expect((await request(app()).post("/devices").send(body)).status).toBe(403);
 h.role="AGENT";h.session=null;expect((await request(app()).post("/devices").send(body)).status).toBe(403);
 h.session="session-7";h.agent.findUnique.mockResolvedValue({status:"SUSPENDED"});expect((await request(app()).post("/devices").send(body)).status).toBe(403);
 h.agent.findUnique.mockResolvedValue({status:"ACTIVE"});expect((await request(app()).post("/devices").send({...body,token:"https://outside.test"})).status).toBe(400);expect(h.pushDevice.upsert).not.toHaveBeenCalled();
});
it("deactivates only the signed-in operator’s device",async()=>{
 expect((await request(app()).delete("/devices").send({token:"ExpoPushToken[device_7]"})).status).toBe(200);expect(h.pushDevice.updateMany).toHaveBeenCalledWith({where:{token:"ExpoPushToken[device_7]",userId:7},data:{active:false}});
});
