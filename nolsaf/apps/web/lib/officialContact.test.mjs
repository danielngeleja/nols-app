import assert from "node:assert/strict";
import test from "node:test";
import { atOurDomain, contactFault, contactKind, copiesOurName, tidyContact } from "./officialContact.ts";

test("each kind of contact is recognised", () => {
  const seen = {
    PHONE: ["+255 736 766 726", "0736766726", "tel:+255736766726", "https://wa.me/255736766726?text=hi"],
    EMAIL: ["support@nolsaf.com", "mailto:Support@nolsaf.com"],
    WEBSITE: ["nolsaf.com", "https://www.nolsaf.com/public/events", "nolsaf.com?x=1", "https://nolsaf.com@fake.example/pay", "notx.com", "nolsаf.com"],
    SOCIAL: ["@nolsaf", "https://www.instagram.com/nolsaf", "x.com/nolsaf"],
  };
  for (const [kind, values] of Object.entries(seen)) for (const value of values) assert.equal(contactKind(value), kind, value);
});

test("a name or a whole message is not guessed at", () => {
  for (const value of ["", "NoLSAF", "Please pay 50,000 to 0736766726", "12345"]) assert.equal(contactKind(value), null, value);
});

test("a value that is not whole, or hides something, is never sent", () => {
  for (const value of ["07879078769999", "4111 1111 1111 1111", "+255 736 766", "support@nol\u200bsaf.com", "nolsaf.com\u202Emoc.live", "https://nolsaf.com\\@fake.example", 'https://x.com/"><script>', "javascript:alert(1)", "<b>hello</b>"]) {
    assert.ok(contactFault(contactKind(value), value), value);
  }
  for (const value of ["0736766726", "\u202A+255 736 766 726\u202C", "00255736766726", "https://wa.me/255736766726?text=hi", "support@nolsaf.com", "https://nolsaf.com/public/events?x=1", "@nolsaf"]) {
    assert.equal(contactFault(contactKind(value), value), null, value);
  }
  assert.equal(tidyContact("\u202A+255 736\u202C"), "+255 736");
});

test("a name that copies ours is pointed out", () => {
  for (const value of ["nolsaf-pay.com", "refunds@n0lsaf.com", "nols\u0430f.com", "@nolsaf_help"]) assert.equal(copiesOurName(value), true, value);
  for (const value of ["shop.example", "+255736766727"]) assert.equal(copiesOurName(value), false, value);
});

test("only an address at our exact domain counts as our domain", () => {
  assert.equal(atOurDomain("notifications@nolsaf.com", "https://www.nolsaf.com"), true);
  assert.equal(atOurDomain("a@nolsaf.com.fake.example", "nolsaf.com"), false);
  assert.equal(atOurDomain("a@fakenolsaf.com", "nolsaf.com"), false);
  assert.equal(atOurDomain("a@nolsaf.com", null), false);
});
