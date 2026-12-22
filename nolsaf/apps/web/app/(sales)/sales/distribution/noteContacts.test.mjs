import assert from "node:assert/strict";
import test from "node:test";
import { contactsInNote } from "./noteContacts.ts";

test("names each contact detail in a welcome note", () => {
  assert.deepEqual(contactsInNote("Happy to serve you 0712 345 678 guest@example.com"), ["phone number", "email"]);
  assert.deepEqual(contactsInNote("Find me @arusha_stays or www.example.org"), ["handle", "link"]);
  assert.deepEqual(contactsInNote("Call +255-712-345-678"), ["phone number"]);
});

test("finds phone numbers written in words, in English and Swahili", () => {
  for (const bad of ["Call zero seven one two three four five six seven eight", "Zero-seven-one-two, three four five", "piga sifuri saba moja mbili tatu nne tano sita saba nane", "07 one two 345 six78", "zeroseventwotwothreefour five six", "oh seven double five triple two one", "seven hundred and twelve, three four five six seven"]) assert.deepEqual(contactsInNote(bad), ["phone number"], bad);
  for (const fine of ["Two homes, one near the beach, open since 2019", "From one hundred and fifty thousand to two hundred thousand shillings", "One, two or three bedrooms from TSh 150,000 since 2024 and 2025, two hosts", "Vyumba viwili, dakika kumi na tano kutoka mjini", "Karibu sana, moja kwa moja kutoka 2024"]) assert.deepEqual(contactsInNote(fine), [], fine);
});

test("finds emails and links written in words", () => {
  for (const bad of ["asha at gmail dot com", "Write to asha (at) example", "asha at example dot co dot tz", "asha kwenye example nukta com", "ashaatgmail", "ashaatgmaildotcom", "asha g mail", "My gmail is asha m", "asha at outlook dotcom"]) assert.deepEqual(contactsInNote(bad), ["email"], bad);
  assert.deepEqual(contactsInNote("See my homes on example dot com"), ["link"]);
  for (const fine of ["Meet me at the beach, near the dot on the map", "The outlook over the bay is lovely", "All checked in person. Come and see", "Homes at Mikocheni. Me and my team visit them", "Karibu kwenye nyumba zetu nzuri"]) assert.deepEqual(contactsInNote(fine), [], fine);
});

test("leaves ordinary words, prices and years alone", () => {
  assert.deepEqual(contactsInNote("Welcome! 12 homes near Arusha since 2019, from TSh 150,000 a night."), []);
  assert.deepEqual(contactsInNote(""), []);
});
