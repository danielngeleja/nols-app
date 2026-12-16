import express from "express";
import request from "supertest";
import { expect, it, vi } from "vitest";
const audit=vi.hoisted(()=>vi.fn().mockResolvedValue(undefined));
vi.mock("../lib/loginProtectionAudit.js",()=>({recordLoginProtection:audit}));vi.mock("../lib/redis.js",()=>({getRedis:()=>null}));
import { limitLoginAttempts } from "../middleware/rateLimit.js";
it("records the rate-limit stage with the real cooldown while leaving blocked credentials unchecked",async()=>{
 const app=express(),check=vi.fn();app.use(express.json());app.post("/login",limitLoginAttempts,(_req,res)=>{check();res.status(401).json({error:"Invalid credentials"});});
 for(let i=0;i<10;i++)await request(app).post("/login").send({email:"owner@example.test",password:"not-persisted"});
 const limited=await request(app).post("/login").set("X-NoLSAF-Client","PARTNERS_APP").send({email:"owner@example.test",password:"not-persisted"});
 expect(limited.status).toBe(429);expect(check).toHaveBeenCalledTimes(10);expect(audit).toHaveBeenCalledWith(expect.objectContaining({identifier:"owner@example.test",client:"PARTNERS_APP"}),expect.objectContaining({action:"LOGIN_RATE_LIMITED",until:limited.body.cooldownUntil,limit:10}));expect(JSON.stringify(audit.mock.calls)).not.toContain("not-persisted");
});
