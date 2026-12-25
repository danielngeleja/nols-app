import { describe, expect, it } from "vitest";
import { normalizePublicChannelValue, sameChannel } from "./trustVerification";

describe("public trust channel normalisation", () => {
  it("matches email addresses without exposing case differences", () => {
    expect(normalizePublicChannelValue("EMAIL", " MAILTO:Support@NoLSAF.com ")).toBe("support@nolsaf.com");
  });

  it("maps Tanzanian local phone notation to the international comparison key", () => {
    expect(normalizePublicChannelValue("PHONE", "0765 012 370")).toBe("255765012370");
    expect(normalizePublicChannelValue("PHONE", "+255 765 012 370")).toBe("255765012370");
  });

  it("normalises websites without doing a fuzzy or partial match", () => {
    expect(normalizePublicChannelValue("WEBSITE", "https://www.NoLSAF.com/contact/?from=sms")).toBe(
      "nolsaf.com/contact",
    );
    expect(normalizePublicChannelValue("WEBSITE", "nolsaf.com")).not.toBe("nolsaf.com.fake.example");
  });

  it("normalises social URLs while preserving the account path", () => {
    expect(normalizePublicChannelValue("SOCIAL", "https://instagram.com/NoLSAF/")).toBe("instagram.com/nolsaf");
  });

  it("reads the number out of a WhatsApp link, not the message in it", () => {
    for (const link of ["https://wa.me/255765012370?text=Booking%2012", "wa.me/+255765012370", "https://api.whatsapp.com/send?text=1&phone=255765012370"]) {
      expect(normalizePublicChannelValue("PHONE", link)).toBe("255765012370");
    }
  });
});

describe("a pasted link", () => {
  it("is ours when it opens a page of our published site", () => {
    for (const link of ["nolsaf.com", "https://www.nolsaf.com/public/events/marathon?x=1#top", "NOLSAF.com/verify"]) {
      expect(sameChannel("WEBSITE", "https://nolsaf.com", link)).toBe(true);
    }
  });

  it("is not ours when it only carries our name", () => {
    for (const link of ["nolsaf.com.fake.example", "https://nolsaf.com@fake.example/pay", "https://fake.example/nolsaf.com", "https://nolsaf.com:8443/x", "nolsaf-pay.com", "https://nolsаf.com/pay", "nolsaf.com fake.example", "https://fake.example\\nolsaf.com"]) {
      expect(sameChannel("WEBSITE", "nolsaf.com", link)).toBe(false);
    }
  });

  it("covers only itself when one page is published", () => {
    expect(sameChannel("WEBSITE", "shop.example/nolsaf", "shop.example/other")).toBe(false);
  });
});
