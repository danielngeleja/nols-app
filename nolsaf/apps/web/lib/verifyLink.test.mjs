import assert from "node:assert/strict";
import test from "node:test";
import { verifyPathFrom } from "./verifyLink.ts";

const SITE = "https://www.nolsaf.com";

test("a printed check link works with or without https and www", () => {
  for (const link of ["nolsaf.com/verify/payslip?t=abc", "www.nolsaf.com/verify/payslip?t=abc", "https://nolsaf.com/verify/payslip?t=abc", " https://www.nolsaf.com/verify/payslip?t=abc ", "NoLSAF.com/verify/payslip?t=abc", "/verify/payslip?t=abc"]) {
    assert.equal(verifyPathFrom(link, SITE), "/verify/payslip?t=abc", link);
  }
  assert.equal(verifyPathFrom("nolsaf.com/verify?t=abc", "https://nolsaf.com"), "/verify?t=abc");
  assert.equal(verifyPathFrom("http://localhost:3000/verify/report?t=a", "http://localhost:3000"), "/verify/report?t=a");
});

test("any other address is refused", () => {
  for (const link of ["", "abc", "https://evil.com/verify/payslip?t=a", "//evil.com/verify/x", "nolsaf.com.evil.com/verify/x", "https://nolsaf.com@evil.com/verify/x", "nolsaf.com/login", "nolsaf.com/verify-me", "nolsaf.com/verify/../admin", "javascript:alert(1)//verify/"]) {
    assert.equal(verifyPathFrom(link, SITE), null, link);
  }
});
