import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { buildSync } = createRequire(import.meta.url)("esbuild");
const built = buildSync({ entryPoints: [fileURLToPath(new URL("./checkIn.ts", import.meta.url))], bundle: true, write: false, format: "esm" });
const { cannotBeCode, cleanCode, codeFrom, kindOf, safeReturn } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString("base64")}`);

test("a code is read from typing, a QR, a link or a pasted message", () => {
  assert.equal(cleanCode("kj7m 2xq9zz"), "KJ7M2XQ9");
  assert.equal(codeFrom("KJ7M-2XQ9"), "KJ7M2XQ9");
  assert.equal(codeFrom('{"bookingId":7,"code":"kj7m2xq9"}'), "KJ7M2XQ9");
  assert.equal(codeFrom("https://www.nolsaf.com/x?code=KJ7M2XQ9"), "KJ7M2XQ9");
});

test("a receipt or any other QR is not a code, so no try is spent on it", () => {
  for (const other of ['{"bookingId":7}', "{broken", "https://www.nolsaf.com/verify/abc", "hello world, long text", ""]) assert.equal(codeFrom(other), "");
  assert.equal(cannotBeCode("KJ7M2X09"), true);
  assert.equal(cannotBeCode("KJ7M2XQ9"), false);
});

test("the door only opens for a guest who may come in today", () => {
  const pass = (status) => ({ booking: { status } });
  assert.equal(kindOf(pass("CONFIRMED"), { canValidate: true, status: "IN_WINDOW" }), "go");
  assert.equal(kindOf(pass("CONFIRMED"), { canValidate: false, status: "BEFORE_CHECKIN" }), "early");
  assert.equal(kindOf(pass("CONFIRMED"), { canValidate: false, status: "AFTER_CHECKOUT" }), "ended");
  assert.equal(kindOf(pass("CONFIRMED"), { canValidate: false, status: "CODE_NOT_ACTIVE" }), "closed");
  assert.equal(kindOf(pass("CHECKED_IN"), { canValidate: false, status: "CODE_NOT_ACTIVE" }), "inside");
});

test("going back never leaves this site", () => {
  assert.equal(safeReturn("/owner/nrms"), "/owner/nrms");
  for (const bad of [null, "", "//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)"]) assert.equal(safeReturn(bad), null);
});
