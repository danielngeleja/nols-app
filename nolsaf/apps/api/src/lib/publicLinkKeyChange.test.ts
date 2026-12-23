import { afterEach, describe, expect, it } from "vitest";
import { agencyLinkToken, hashAgencyToken } from "./salesAgency.js";
import { buildDriverVerificationCode, resolveDriverVerificationCode } from "./driverVerificationCode.js";
import { cardCode, cardToken, checkSegmentMatches, hashCardToken } from "./salesPartnerCard.js";
import { certificateReference } from "./propertyCertificate.js";

const before = process.env.PUBLIC_LINK_TOKEN_SECRET;
const use = (value: string) => { process.env.PUBLIC_LINK_TOKEN_SECRET = value; };
afterEach(() => { if (before === undefined) delete process.env.PUBLIC_LINK_TOKEN_SECRET; else process.env.PUBLIC_LINK_TOKEN_SECRET = before; });

describe("printed codes after the signing key changes", () => {
  it("keep working while the old key is kept, and stop when it is dropped", () => {
    const card = { id: 3, salt: "s", cardNumber: "NSA-C1" };
    use("old");
    const driver = buildDriverVerificationCode(42)!;
    const typed = cardCode(card).slice(-8);
    const token = cardToken(card);
    const agency = agencyLinkToken(card);
    const reference = certificateReference(5, 6);

    use("new,old");
    expect(resolveDriverVerificationCode(driver)).toBe(42);
    expect(buildDriverVerificationCode(42)).not.toBe(driver);
    expect(checkSegmentMatches(card, typed)).toBe(true);
    expect(cardToken({ ...card, tokenHash: hashCardToken(token) })).toBe(token);
    expect(agencyLinkToken({ ...card, tokenHash: hashAgencyToken(agency) })).toBe(agency);
    expect(cardToken(card)).not.toBe(token);
    expect(certificateReference(5, 6)).toBe(reference);

    use("new");
    expect(resolveDriverVerificationCode(driver)).toBeNull();
    expect(checkSegmentMatches(card, typed)).toBe(false);
  });
});
