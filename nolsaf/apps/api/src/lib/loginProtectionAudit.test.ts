import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({user:vi.fn(),audit:vi.fn(),redis:vi.fn()}));
vi.mock("@nolsaf/prisma",()=>({prisma:{user:{findFirst:h.user},auditLog:{create:h.audit}}}));vi.mock("./redis.js",()=>({getRedis:h.redis}));
import { recordLoginProtection } from "./loginProtectionAudit.js";
beforeEach(()=>{vi.clearAllMocks();h.redis.mockReturnValue(null);h.user.mockResolvedValue({id:44});h.audit.mockResolvedValue({id:1n});});
it("records a known targeted account without claiming the owner performed an authenticated action",async()=>{
 await recordLoginProtection({identifier:"rate-owner@example.test",ip:"192.0.2.1",client:"PARTNERS_APP",userAgent:"NoLSAF app",requestId:"request-1"},{action:"LOGIN_RATE_LIMITED",until:Date.now()+60000,limit:10});
 expect(h.audit).toHaveBeenCalledTimes(1);const data=h.audit.mock.calls[0][0].data;expect(data).toMatchObject({actorId:null,actorRole:null,entity:"USER",entityId:44,action:"LOGIN_RATE_LIMITED",afterJson:{scope:"ip",credentialChecked:false,limit:10,client:"PARTNERS_APP"}});expect(JSON.stringify(data)).not.toContain("rate-owner@example.test");
});
it("groups repeated blocked retries in a cooldown instead of flooding the timeline",async()=>{
 const context={identifier:"repeat-owner@example.test",ip:"192.0.2.2"},event={action:"LOGIN_RATE_LIMITED" as const,until:Date.now()+60000};
 await recordLoginProtection(context,event);await recordLoginProtection(context,event);expect(h.audit).toHaveBeenCalledTimes(1);
});
it("keeps unknown identifiers out of another owner’s audit trail",async()=>{
 h.user.mockResolvedValue(null);await recordLoginProtection({identifier:"missing@example.test",ip:"192.0.2.3"},{action:"LOGIN_RATE_LIMITED",until:Date.now()+60000});expect(h.audit).not.toHaveBeenCalled();
});
it("normalizes a phone login and records a distinct account lock transition",async()=>{
 await recordLoginProtection({identifier:"0712345678",ip:"192.0.2.4"},{action:"LOGIN_ACCOUNT_LOCKED",until:Date.now()+60000,attempts:5,limit:5});expect(h.user).toHaveBeenCalledWith({where:{phone:"+255712345678"},select:{id:true}});expect(h.audit.mock.calls[0][0].data.afterJson).toMatchObject({scope:"account",attempts:5});
});
it("honours the shared Redis duplicate gate and recovers when persistence fails",async()=>{
 const redis={set:vi.fn().mockResolvedValue(null),del:vi.fn().mockResolvedValue(1)};h.redis.mockReturnValue(redis);await recordLoginProtection({identifier:"redis-owner@example.test",ip:"192.0.2.5"},{action:"LOGIN_RATE_LIMITED",until:Date.now()+60000});expect(h.user).not.toHaveBeenCalled();
 redis.set.mockResolvedValue("OK");h.audit.mockRejectedValueOnce(new Error("Database unavailable"));const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});await recordLoginProtection({identifier:"retry-owner@example.test",ip:"192.0.2.6"},{action:"LOGIN_RATE_LIMITED",until:Date.now()+60000});expect(redis.del).toHaveBeenCalled();warn.mockRestore();
});
