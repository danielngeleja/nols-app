import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { operatorPayoutPolicyDocument as document } from "../lib/operatorPayoutPolicyDocument";
it("serves every canonical web payout-policy section without source drift", () => {
  // Hash with LF line endings: a Windows checkout (core.autocrlf) writes CRLF, which is not a content change.
  const source = readFileSync(resolve(__dirname, "../../../web/components/tourOperatorDisbursementPolicyContent.tsx"), "utf8").replace(/\r\n/g, "\n");
  expect(document.sourceSha256).toBe(createHash("sha256").update(source).digest("hex"));
  expect(document.sections.length).toBe(8);
  expect(document.sections.every(section => section.title && section.paragraphs.length && section.paragraphs.every(Boolean))).toBe(true);
});
