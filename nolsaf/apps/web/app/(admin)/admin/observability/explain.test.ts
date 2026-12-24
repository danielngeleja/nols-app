import { describe, expect, it } from "vitest";
import { explain, shortFile } from "./explain";
import { headline, moneySays, partSays, type PlatformHealth, type Problem } from "./model";

const problem = (kind: "browser" | "app" | "server", message: string | null, more: { local?: boolean; code?: string; statusCode?: number } = {}) => ({
  kind, local: more.local ?? false, evidence: { message, code: more.code ?? null, statusCode: more.statusCode ?? null, requestId: "r1", diagnostic: null },
}) as unknown as Problem;
const says = (...args: Parameters<typeof problem>) => explain(problem(...args), "Home page");

describe("explaining an error", () => {
  it("knows the common browser errors from Chrome, Firefox and Safari", () => {
    expect(says("browser", "SyntaxError: missing name after . operator").broke).toBe("Broken file");
    expect(says("browser", "Loading chunk 12 failed.").broke).toBe("File not found");
    for (const message of ["TypeError: Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) expect(says("browser", message).broke).toBe("No connection");
    for (const message of ["Cannot read properties of undefined (reading 'name')", "can't access property \"name\", x is undefined", "null is not an object (evaluating 'x.name')"]) expect(says("browser", message).broke).toBe("Missing information");
    expect(says("browser", "Hydration failed because the server rendered HTML didn't match").broke).toBe("Two versions");
  });

  it("knows a database that is behind the code, or silent", () => {
    expect(says("server", "The column `x` does not exist in the current database.", { code: "P2022", statusCode: 500 }).broke).toBe("Database is behind");
    expect(says("server", "Can't reach database server", { code: "P1001" }).title).toBe("The database did not answer");
    expect(says("server", "connect ETIMEDOUT").broke).toBe("No answer");
  });

  it("never guesses: an unknown error shows its own message", () => {
    expect(says("browser", "Quota of 5 exceeded")).toEqual({ title: "Home page stopped with an error", why: "Quota of 5 exceeded", hint: null, broke: "Error" });
    expect(says("server", null, { statusCode: 503 })).toMatchObject({ title: "Home page failed", why: null, broke: "Error 503" });
  });

  it("says a phone app fix needs a new version", () => {
    expect(says("app", "undefined is not a function").broke).toBe("Missing information");
    expect(says("app", "Quota of 5 exceeded")).toMatchObject({ title: "Home page stopped with an error", hint: "A fix for the phone apps needs a new app version." });
  });

  it("says when an error was met only on localhost", () => {
    const file = "http://localhost:3000/_next/static/chunks/app/(admin)/admin/sales/events/layout.js";
    expect(says("browser", "SyntaxError: x", { local: true }).hint).toContain("localhost");
    expect(says("browser", "SyntaxError: x").hint).not.toContain("localhost");
    expect(shortFile(file)).toBe("events/layout.js");
  });
});

describe("the sentence and the line agree", () => {
  const job = (part: string, state = "healthy") => ({ key: part, label: part, part, state, lastGoodAt: null });
  const health = (more: object = {}) => ({ failing: 0, toCheck: 0, people: 0, problems: [], api: { requests: 0 }, apps: [{}], jobs: [job("payments"), job("payouts"), job("partners")], ...more }) as unknown as PlatformHealth;

  it("says everything works only when every part was seen working", () => {
    expect(headline(health())).toBe("Everything is working.");
    expect(headline(health({ apps: [], jobs: [job("payments"), job("payouts", "off"), job("partners", "off")] }))).toBe("Nothing is failing. 3 parts are not checked here.");
  });

  it("sums up the money jobs", () => {
    const says = (...states: string[]) => moneySays(states.map((state) => ({ ...job("payouts", state), label: "Sending payout batches" })) as never);
    expect(says("healthy", "healthy").words).toBe("All 2 money jobs on time");
    expect(says("healthy", "stopped")).toEqual({ broken: true, words: "Sending payout batches: stopped" });
    expect(says("failing", "stopped").words).toBe("2 of 2 money jobs are not working");
    expect(says("healthy", "waiting")).toEqual({ broken: false, words: "1 of 2 money jobs on time" });
    expect(says("off", "off").words).toBe("Money jobs are off on this server");
  });

  it("keeps failing, quiet and localhost apart", () => {
    const at = (state: string, local = false) => ({ part: "api", state, local, lastAt: null });
    expect(partSays("api", health({ problems: [at("active"), at("quiet")] }))).toEqual({ state: "failing", words: "1 failing" });
    expect(partSays("api", health({ problems: [at("quiet"), at("closed")] }))).toEqual({ state: "check", words: "1 to check" });
    expect(partSays("api", health({ problems: [at("active", true)] })).state).toBe("well");
    expect(headline(health({ failing: 1, toCheck: 2, people: 3 }))).toBe("1 problem is failing now. 2 went quiet and need a check. 3 people met them.");
  });
});
