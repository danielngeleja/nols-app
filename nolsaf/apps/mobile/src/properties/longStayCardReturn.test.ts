import { describe, expect, it } from "vitest";
import { longStayCardReturn } from "./longStayCardReturn";

function returned(status: string) {
  return { type: "success", url: `nolsaf://long-stay-card-return?cardReturn=${status}` };
}

describe("Longstay card return", () => {
  it("resolves an approval only when the server has moved the booking forward", () => {
    expect(longStayCardReturn(returned("success"), "RESERVED")).toBe("resolved");
    expect(longStayCardReturn(returned("success"), "AWAITING_PAYMENT")).toBe("checking");
  });

  it("handles a decline but honours a payment the server already confirmed", () => {
    expect(longStayCardReturn(returned("failed"), "AWAITING_PAYMENT")).toBe("declined");
    expect(longStayCardReturn(returned("failed"), "RESERVED")).toBe("resolved");
  });

  it("handles closing the browser without implying that checkout failed", () => {
    expect(longStayCardReturn({ type: "cancel" }, "AWAITING_PAYMENT")).toBe("closed");
    expect(longStayCardReturn({ type: "dismiss" })).toBe("closed-unverified");
    expect(longStayCardReturn({ type: "cancel" }, "RESERVED")).toBe("resolved");
  });

  it("keeps checking when confirmation arrives after the browser return", () => {
    expect(longStayCardReturn(returned("pending"))).toBe("checking");
    expect(longStayCardReturn(returned("pending"), "RESERVED")).toBe("resolved");
  });
});
