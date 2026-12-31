import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { codeMark, judge, stillWaiting, ticketCode, type Snapshot } from "./eventDesk";

const list: Snapshot = { event: "Run", dates: "", desk: "Desk 1", collecting: true, from: "2027-04-04", sold: 2, used: 1, mine: 0, salt: "ep_1", open: ["aa"], done: ["bb"] };
describe("a desk without signal", () => {
  it("reads a ticket from its QR or typed in fours, and nothing else", () => {
    expect(ticketCode("NOLSAF-ENTRY:K7QM2XWP9RT2")).toBe("K7QM2XWP9RT2");
    expect(ticketCode("k7qm 2xwp 9rt2")).toBe("K7QM2XWP9RT2");
    for (const wrong of ["", "https://nolsaf.com", "K7QM2XWP9RT0", "K7QM2XWP9RT"]) expect(ticketCode(wrong)).toBeNull();
  });
  it("marks a code the way the API does", async () => {
    expect(await codeMark("ep_1", "K7QM2XWP9RT2")).toBe(createHash("sha256").update("ep_1:K7QM2XWP9RT2").digest("hex").slice(0, 14));
  });
  it("lets a ticket in once", () => {
    expect(judge("aa", list, {}).result).toBe("IN");
    expect(judge("aa", list, { aa: 1000 })).toMatchObject({ result: "USED", desk: "Desk 1" });
    expect(judge("bb", list, {}).result).toBe("USED");
    expect(judge("cc", list, {}).result).toBe("NOT_LISTED");
    expect(judge("aa", { ...list, collecting: false }, {}).result).toBe("GOOD");
  });
  it("keeps scans made while others were being sent", () => {
    const first = { code: "A", at: 1 }, second = { code: "B", at: 2 };
    expect(stillWaiting([first, second], [first])).toEqual([second]);
  });
});
