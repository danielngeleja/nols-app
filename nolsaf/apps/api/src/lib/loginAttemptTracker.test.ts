import { afterEach, beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({audit:vi.fn(),redis:vi.fn(),max:vi.fn(),duration:vi.fn()}));
vi.mock("./redis.js",()=>({getRedis:h.redis}));vi.mock("./securitySettings.js",()=>({getMaxLoginAttempts:h.max,getAccountLockoutDurationMinutes:h.duration,shouldLogFailedLoginAttempts:async()=>false}));vi.mock("./securityAlerts.js",()=>({raiseSecurityAlert:vi.fn()}));vi.mock("./loginProtectionAudit.js",()=>({recordLoginProtection:h.audit}));
import { recordFailedAttempt, getRemainingAttempts, isEmailLocked } from "./loginAttemptTracker.js";
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));h.redis.mockReturnValue(null);h.max.mockResolvedValue(3);h.duration.mockResolvedValue(5);});afterEach(()=>vi.useRealTimers());
it("records an account lock transition once and reports zero remaining attempts during cooldown",async()=>{
 const identifier="locked-fallback@example.test";for(let i=0;i<3;i++)await recordFailedAttempt(identifier,"192.0.2.8",{client:"PARTNERS_APP"});expect((await isEmailLocked(identifier)).locked).toBe(true);expect(await getRemainingAttempts(identifier)).toBe(0);expect(h.audit).toHaveBeenCalledTimes(1);await recordFailedAttempt(identifier,"192.0.2.8");expect(h.audit).toHaveBeenCalledTimes(1);
});
it("expires unlocked fallback attempts using the same fixed window as Redis",async()=>{
 const identifier="expired-fallback@example.test";await recordFailedAttempt(identifier,"192.0.2.9");await recordFailedAttempt(identifier,"192.0.2.9");expect(await getRemainingAttempts(identifier)).toBe(1);vi.setSystemTime(Date.now()+5*60000+1);expect(await getRemainingAttempts(identifier)).toBe(3);await recordFailedAttempt(identifier,"192.0.2.9");expect((await isEmailLocked(identifier)).locked).toBe(false);expect(await getRemainingAttempts(identifier)).toBe(2);expect(h.audit).not.toHaveBeenCalled();
});
it("only the Redis lock winner records the lockout episode",async()=>{
 const redis={ping:vi.fn().mockResolvedValue("PONG"),incr:vi.fn().mockImplementation(async(key:string)=>key.startsWith("login:attempt:")?3:1),expire:vi.fn(),set:vi.fn().mockResolvedValueOnce("OK").mockResolvedValueOnce(null),del:vi.fn()};h.redis.mockReturnValue(redis);await recordFailedAttempt("redis-lock@example.test","192.0.2.10");await recordFailedAttempt("redis-lock@example.test","192.0.2.10");expect(h.audit).toHaveBeenCalledTimes(1);expect(redis.set).toHaveBeenCalledWith("login:lock:redis-lock@example.test","1","EX",300,"NX");
});
