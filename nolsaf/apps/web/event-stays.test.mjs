import assert from "node:assert/strict";
import test from "node:test";
import { REGIONS } from "./lib/tzRegions.ts";
import { groupStayPath, regionOfTown } from "./lib/groupStayLink.ts";
import { kindOf, landOf, sunOf } from "./lib/eventScene.ts";
import { aroundDay, arrangeStays, chooseDay, closedCities, eventDays, inWords, nightsOf, payLine, placesLine, storyParts, stripDays } from "./lib/eventStays.ts";
import { bedsLine, bookingHref, gallery, nearbyPlaces, offerRows, ruleItems } from "./lib/stayPeek.ts";
import { comingEvents, eachDay, gapsOf, openStarters, savable, starterForm, STARTERS } from "./app/(admin)/admin/sales/events/model.ts";

const RACE = { startsOn: "2027-02-28", endsOn: "2027-02-28" };
const CUP = { startsOn: "2027-06-19", endsOn: "2027-07-17" };
const now = { checkIn: "2027-02-27", checkOut: "2027-03-01" };

test("the strip runs from three days before to two days after, over a month end", () => {
  assert.deepEqual(stripDays({ startsOn: "2027-02-28", endsOn: "2027-02-28" }), ["2027-02-25", "2027-02-26", "2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02"]);
});

test("a day before the event moves the arrival, the event day or later moves the departure", () => {
  assert.deepEqual(chooseDay("2027-02-25", now, RACE, "2027-01-01"), { checkIn: "2027-02-25", checkOut: "2027-03-01" });
  assert.deepEqual(chooseDay("2027-02-28", now, RACE, "2027-01-01"), { checkIn: "2027-02-27", checkOut: "2027-02-28" });
  assert.equal(nightsOf(now), 2);
});

test("a past day cannot be chosen, and nobody leaves before arriving", () => {
  assert.equal(chooseDay("2027-02-26", now, RACE, "2027-02-27"), null);
  assert.equal(chooseDay("2027-02-28", { checkIn: "2027-02-28", checkOut: "2027-03-01" }, RACE, "2027-02-28"), null);
});

test("event days read as people say them", () => {
  assert.equal(eventDays({ startsOn: "2027-02-28", endsOn: "2027-02-28" }), "Sunday 28 February 2027");
  assert.equal(eventDays({ startsOn: "2027-02-26", endsOn: "2027-02-28" }), "26 to 28 February 2027");
  assert.equal(eventDays({ startsOn: "2027-02-27", endsOn: "2027-03-01" }), "27 February to 1 March 2027");
});

test("near keeps stays within 3 km, cheapest never mixes currencies", () => {
  const stays = [{ slug: "a", km: 1, currency: "USD", total: 90 }, { slug: "b", km: 5, currency: "TZS", total: 100000 }, { slug: "c", km: 2, currency: "TZS", total: 80000 }];
  assert.deepEqual(arrangeStays(stays, { near: true, cheap: false }).map((s) => s.slug), ["a", "c"]);
  assert.deepEqual(arrangeStays(stays, { near: false, cheap: true }).map((s) => s.slug), ["c", "b", "a"]);
});

test("a month-long event is booked by nights inside it", () => {
  const first = chooseDay("2027-06-24", { checkIn: "2027-06-18", checkOut: "2027-06-20" }, CUP, "2027-01-01");
  assert.deepEqual(first, { checkIn: "2027-06-24", checkOut: "2027-06-25" });
  assert.deepEqual(chooseDay("2027-06-28", first, CUP, "2027-01-01", true), { checkIn: "2027-06-24", checkOut: "2027-06-28" });
  assert.deepEqual(chooseDay("2027-06-21", first, CUP, "2027-01-01", true), { checkIn: "2027-06-21", checkOut: "2027-06-22" });
  assert.equal(stripDays(CUP, "2027-07-01")[0], "2027-07-01");
  assert.deepEqual(aroundDay("2027-07-01", "2027-07-01"), { checkIn: "2027-07-01", checkOut: "2027-07-02" });
});

test("cities across borders are named, and closed countries are never promised", () => {
  const place = (region, countryName, open) => ({ slug: region, country: "", countryName, region, venue: null, open, days: [] });
  const places = [place("Arusha", "Tanzania", true), place("Zanzibar", "Tanzania", true), place("Nairobi", "Kenya", false), place("Kampala", "Uganda", false)];
  assert.equal(placesLine(places), "Arusha, Zanzibar and 2 more");
  assert.equal(placesLine(places.slice(0, 1)), "Arusha, Tanzania");
  assert.deepEqual(closedCities(places), { cities: "Also in Nairobi and Kampala", note: "NoLSAF books stays in Tanzania for now" });
  assert.equal(closedCities(places.slice(0, 2)), null);
  assert.equal(eventDays({ startsOn: null, endsOn: null, expected: "Early 2030s" }), "Early 2030s, dates not announced");
});

test("a starter fills in a draft but never a page ready to publish", () => {
  for (const starter of STARTERS) {
    const form = starterForm(starter);
    assert.ok(savable(form), starter.name);
    assert.ok(gapsOf(form, ["TZ"], "2026-12-23").length, starter.name);
    assert.ok(form.places.every((p) => p.point === null), "a pin is placed by a person, never guessed");
  }
});

test("what is missing is asked in order, and only of cities where stays are sold", () => {
  const form = starterForm(STARTERS.find((s) => s.id === "afcon"));
  assert.deepEqual(gapsOf(form, ["TZ"], "2026-12-23").map((g) => g.text), ["Tell its story", "Drop the pin in Dar es Salaam", "Drop the pin in Arusha", "Drop the pin in Zanzibar"]);
  const ready = { ...form, story: "A month of football across East Africa.", places: form.places.map((p) => ({ ...p, point: { latitude: -6, longitude: 39 } })) };
  assert.deepEqual(gapsOf(ready, ["TZ"], "2026-12-23"), []);
  assert.deepEqual(gapsOf(ready, ["TZ"], "2027-08-01").map((g) => g.text), ["These dates are over"]);
  assert.deepEqual(gapsOf({ ...ready, places: ready.places.filter((p) => p.country !== "TZ") }, ["TZ"], "2026-12-23").map((g) => g.text), ["Add a city where NoLSAF books stays"]);
});

test("an event that has a page, or is over, is not offered again", () => {
  const ids = (names, today = "2026-12-23") => openStarters(names.map((name) => ({ name })), today).map((s) => s.id);
  assert.ok(!ids(["Afcon"]).includes("afcon"));
  assert.ok(ids(["Afcon"]).includes("kilimanjaro-marathon"));
  assert.ok(!ids([], "2027-02-08").includes("kilimanjaro-marathon"));
  assert.equal(eachDay("2027-02-27", "2027-03-01").join(), "2027-02-27,2027-02-28,2027-03-01");
});

test("the list of coming events is NoLSAF's own, in order, and nothing is there twice", () => {
  const today = "2026-12-23";
  const line = (name, startsOn, more = {}) => ({ key: name, slug: name.toLowerCase().replace(/ /g, "-"), name, startsOn, endsOn: startsOn, expected: null, officialUrl: null, note: null, places: [{ country: "TZ", region: "Arusha", venue: null }], ...more });
  const names = (data) => comingEvents({ events: [], coming: [], dropped: [], today, ...data }).map((s) => s.name);
  assert.deepEqual(names({ coming: [line("Old run", "2026-12-01"), line("City run", "2027-03-01")] }), ["Kilimanjaro Marathon", "City run", "AFCON 2027", "World Athletics Championships", "NBC Dodoma Marathon", "African Grand Prix", "Old run"]);
  // Changed, renamed or removed: what we looked up is not offered again.
  assert.ok(!names({ coming: [line("Africa Cup", "2027-06-19", { slug: "afcon-2027" })] }).includes("AFCON 2027"));
  assert.ok(!names({ dropped: [line("AFCON 2027", "2027-06-19")] }).includes("AFCON 2027"));
  // A page takes it off the list, but last year's page does not.
  assert.ok(!names({ coming: [line("City run", "2027-03-01")], events: [{ name: "City Run 2027", state: "DRAFT" }] }).includes("City run"));
  assert.ok(names({ coming: [line("City run", "2027-03-01")], events: [{ name: "City Run 2026", state: "ENDED" }] }).includes("City run"));
  assert.ok(savable(starterForm(comingEvents({ events: [], coming: [line("City run", "2027-03-01")], today }).find((s) => s.key))));
});

test("a story leads with its first sentence, and a pasted command is never a story", () => {
  assert.deepEqual(storyParts("Runners fill Moshi. The 42.2 km race starts at dawn."), { lead: "Runners fill Moshi.", rest: "The 42.2 km race starts at dawn." });
  assert.deepEqual(storyParts("One line only"), { lead: "One line only", rest: "" });
  for (const text of ["npx prisma db execute --file scripts/x.sql", "npm run dev", "<script>x</script>", "  ", null]) assert.equal(inWords(text), null, String(text));
  for (const text of ["A run - and a party - under the mountain.", "Entry is on the organiser's site, www.example.org."]) assert.ok(inWords(text), text);
});

test("the picture follows the event: its kind, its place and the days left", () => {
  const kinds = { "Kilimanjaro Marathon": "ROAD", "AFCON 2027": "STADIUM", "World Athletics Championships": "STADIUM", "Rwanda Grand Prix": "MOTOR", "Lamu dhow race": "SAIL", "Sauti za Busara": "STAGE", "Zanzibar International Film Festival": "STAGE", "Sabasaba Trade Fair": "HALL", "Harvest day": "GATHERING" };
  for (const [name, kind] of Object.entries(kinds)) assert.equal(kindOf(name), kind, name);
  assert.equal(kindOf("Harvest day", "Two days of live music."), "STAGE");
  assert.equal(kindOf("Karibu Festival", "It opens with a fun run."), "STAGE");
  assert.deepEqual([landOf("Dar es Salaam", "ROAD"), landOf("Moshi", "ROAD"), landOf("Dodoma", "HALL"), landOf(null, "STAGE")].map((l) => l.land), ["WATER", "MOUNTAIN", "HILLS", "HILLS"]);
  assert.equal(sunOf("2026-12-23", "2027-02-07", "2027-02-07").days, 46);
  assert.equal(sunOf("2027-02-07", "2027-02-07", "2027-02-07").state, "ON");
  assert.equal(sunOf("2027-02-08", "2027-02-07", "2027-02-07").state, "OVER");
  assert.ok(sunOf("2026-12-23", "2029-09-08", "2029-09-16").at < 0.1);
  assert.equal(sunOf("2026-12-23", null, null).state, "UNKNOWN");
});

test("a group request opens with the event's city, nights and people", () => {
  assert.deepEqual(regionOfTown("Dar es Salaam", REGIONS), { region: "dar-es-salaam" });
  assert.equal(regionOfTown("Moshi", REGIONS)?.region, "kilimanjaro");
  assert.equal(regionOfTown("Moshi", REGIONS)?.district, "MOSHI");
  assert.equal(regionOfTown("Nairobi", REGIONS), null);
  assert.equal(groupStayPath({ place: { region: "arusha" }, checkIn: "2027-06-19", checkOut: "2027-06-21", people: 12, type: "event" }), "/public/group-stays?region=arusha&checkIn=2027-06-19&checkOut=2027-06-21&people=12&type=event#group-stay-builder");
});

test("the greeting names only the ways to pay that are on", () => {
  const on = (...providers) => providers.map((provider) => ({ provider, isEnabled: true }));
  assert.equal(payLine(on("Mpesa", "BANK_CRDB", "CARD")), "Mobile money, bank or card? NoLSAF takes them all.");
  assert.equal(payLine([...on("Mpesa", "CARD"), { provider: "BANK_NMB", isEnabled: false }]), "Mobile money or card? NoLSAF takes both.");
  assert.equal(payLine(on("Mpesa")), "Mobile money? NoLSAF takes it.");
  assert.equal(payLine({ error: "down" }), null);
});

test("photos of the chosen room follow the place's own, none twice, and the nearest places come first", () => {
  const room = (name, photos) => ({ name, photos });
  const all = gallery([{ url: "a", area: "OUTSIDE" }, { url: "b", area: null }], [room("Single", ["b", "c"]), room("Double", ["d"])]);
  assert.deepEqual(all.map((p) => [p.url, p.room]), [["a", null], ["b", "Single"], ["c", "Single"], ["d", "Double"]]);
  assert.deepEqual(nearbyPlaces({ nearbyFacilities: [{ name: "Airport", distanceKm: 9 }, "x", { name: "Clinic", distanceKm: 0.4 }, { name: "Market" }] }).map((p) => p.name), ["Clinic", "Airport", "Market"]);
  assert.deepEqual(nearbyPlaces({}), []);
});

test("what the price covers comes first and is not said twice", () => {
  const groups = [{ key: "leisure", title: "Leisure", items: [{ key: "pool", label: "Pool" }] }, { key: "practical", title: "Practical", items: [{ key: "wifi", label: "Wi-Fi" }, { key: "parking", label: "Parking", note: "free" }] }];
  assert.deepEqual(offerRows(groups, ["Free Wi-Fi"]).map((row) => [row.title, row.items.map((item) => item.label)]), [["In the price", ["Wi-Fi", "Parking"]], ["Relax", ["Pool"]]]);
  assert.deepEqual(offerRows([{ key: "practical", title: "Practical", items: [{ key: "parking", label: "Parking", note: "TSh 2,000" }] }], []).map((row) => row.title), ["Useful"]);
  assert.deepEqual(offerRows([], []), []);
});

test("rules say only what the owner said, and the room chosen is the room booked", () => {
  assert.deepEqual(ruleItems({ checkIn: "From 14:00", smoking: true, pets: false }, null).map((r) => r.label), ["Check in", "No smoking", "No pets"]);
  assert.deepEqual(ruleItems(null, null), []);
  assert.equal(bedsLine([{ kind: "king", count: 1 }, { kind: "twin", count: 2 }]), "1 king and 2 twin beds");
  assert.equal(bedsLine([]), "");
  assert.equal(bookingHref("inn-1", now, { code: "Suite 1 King", index: 2 }), "/public/booking/confirm?property=inn-1&checkIn=2027-02-27&checkOut=2027-03-01&roomCode=Suite+1+King");
  assert.match(bookingHref("inn-1", now, { code: null, index: 0 }), /&roomIndex=0$/);
  assert.doesNotMatch(bookingHref("inn-1", now, { code: null, index: -1 }), /room/);
});
