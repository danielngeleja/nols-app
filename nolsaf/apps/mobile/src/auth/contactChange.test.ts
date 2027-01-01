import { expect, it, vi } from "vitest";

vi.mock("../lib/apiClient", () => ({ getErrorMessage: (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback }));

import { codeProblem, sendProblem } from "./contactChange";

const refused = (status: number, payload: object, message = "") => Object.assign(new Error(message), { status, payload });

it("says how many tries are left and keeps the change open", () => {
  expect(codeProblem(refused(400, { code: "CONTACT_CHANGE_CODE_INVALID", attemptsRemaining: 1 }))).toEqual({ over: false, wrong: true, text: "That code is not right. 1 try left." });
  expect(codeProblem(refused(400, { code: "CONTACT_CHANGE_CODE_INVALID", attemptsRemaining: 3 })).text).toContain("3 tries");
});

it("starts again only when the server has dropped the change", () => {
  expect(codeProblem(refused(429, { code: "CONTACT_CHANGE_LOCKED" })).over).toBe(true);
  expect(codeProblem(refused(400, { code: "CONTACT_CHANGE_EXPIRED" })).over).toBe(true);
  expect(codeProblem(refused(502, {}, "Not delivered")).over).toBe(true);
  expect(codeProblem(new Error("No internet")).over).toBe(false);
  expect(codeProblem(refused(429, {}, "Too many verification attempts.")).over).toBe(false);
});

it("says the wait when too many codes were asked for", () => {
  expect(sendProblem(refused(429, { retryAfterMs: 120_000 }))).toMatch(/^Too many codes\. Try again in (2m 0s|1m 59s|1m 60s)\.$/);
  expect(sendProblem(refused(409, {}, "Used by another account"))).toBe("Used by another account");
});
