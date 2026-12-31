/**
 * Sponsored event programmes, phase 1 (docs/SPONSORED_EVENTS_STRATEGY.md): what
 * a sponsor's contract settles, kept as settings, and which owners may say
 * "I want to host". No money is worked out or moved here.
 *
 * Two rules hold whatever the settings say: a sponsor is never named to an
 * owner or partner before its contract, and an answer binds nobody.
 */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { eventDaysInWords, roomsLeft } from "./salesEventNeeds.js";
import { placesOf, countryOpen, type EventPlace } from "./salesEventPlaces.js";
import { addDays, eventEnded, kmBetween, staysNearPlace, todayEat, type EventStayRow } from "./salesEvents.js";
import { parseAvailabilityDate } from "./stayAvailability.js";

/** Owners and partners see nothing until this is switched on. Admins can prepare before that. */
export const programmesOpen = () => ["1", "true", "yes", "on"].includes(String(process.env.PROGRAMMES_OPEN || "").trim().toLowerCase());
export const PROGRAMME_KEY = /^[a-f0-9]{20}$/;
export const newProgrammeKey = () => randomBytes(10).toString("hex");

export const SPONSOR_ROLES = ["TITLE", "BANK", "WALLET"] as const;
export const PROVIDERS = { BANK: ["CRDB", "NMB", "NBC"], WALLET: ["yas", "mpesa", "airtel", "halopesa"] } as const;

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const words = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable();

/** The ranks a sponsor can hold, highest first. Below the last one it is a supporter. */
export const RANKS = ["PLATINUM", "GOLD", "SILVER", "BRONZE"] as const;
export type Rank = (typeof RANKS)[number] | "SUPPORTER";

export const settingsSchema = z.object({
  organiser: z.object({ kind: z.enum(["PARTNER", "NOLSAF"]), name: words(120), contact: words(160) }).strict(),
  /** How long joined owners are paid through the sponsor, counted from the last event day. */
  routeMonths: whole(0, 12),
  entryFee: whole(500, 5_000_000).nullable(),
  entries: whole(1, 200_000).nullable(),
  /** Entry without a stay: how many, or null when it is not sold. */
  entryOnly: whole(1, 200_000).nullable(),
  contributionTo: z.enum(["EVENT", "CAUSE", "NOLSAF"]),
  levels: z.array(whole(1, 20)).min(1).max(3),
  /** Rooms every owner keeps for the event. A place with fewer than twice this gives half. */
  rooms: whole(1, 20),
  partnerBonus: whole(500, 1_000_000).nullable(),
  /** Properties wanted in all. */
  wanted: whole(1, 1000),
  /** Joined owners needed before tickets may open. */
  ownersToOpen: whole(1, 1000),
  /** Entry money goes back until this many days before the event. */
  refundDays: whole(0, 90),
  /** Runners' names may change, and entries are sold, until this many days before the event. */
  nameDays: whole(0, 30),
  /** The least money, without VAT, for each rank. */
  ranks: z.object({ PLATINUM: whole(1, 100_000_000_000), GOLD: whole(1, 100_000_000_000), SILVER: whole(1, 100_000_000_000), BRONZE: whole(1, 100_000_000_000) }).strict(),
  /** How much of NoLSAF's own income from this programme goes to the community. */
  communityPercent: whole(0, 50),
}).strict()
  .refine((s) => RANKS.every((rank, i) => i === 0 || s.ranks[rank] < s.ranks[RANKS[i - 1]]), { message: "Each rank must ask for less than the one above it.", path: ["ranks"] })
  .refine((s) => s.levels.every((level, i) => i === 0 || level > s.levels[i - 1]), { message: "Each percent must be higher than the one before.", path: ["levels"] })
  .refine((s) => s.entryOnly == null || s.entries == null || s.entryOnly <= s.entries, { message: "Entries without a stay cannot be more than all entries.", path: ["entryOnly"] })
  .refine((s) => s.nameDays <= s.refundDays, { message: "Names must stay open at least as long as refunds.", path: ["nameDays"] });
export type ProgrammeSettings = z.infer<typeof settingsSchema>;

export const STARTING_SETTINGS: ProgrammeSettings = {
  organiser: { kind: "PARTNER", name: null, contact: null }, routeMonths: 9, entryFee: null, entries: null, entryOnly: null,
  contributionTo: "EVENT", levels: [5, 7, 10], rooms: 2, partnerBonus: null, wanted: 100, ownersToOpen: 10, refundDays: 14, nameDays: 3,
  ranks: { PLATINUM: 50_000_000, GOLD: 20_000_000, SILVER: 10_000_000, BRONZE: 5_000_000 }, communityPercent: 10,
};

/** Saved settings over the starting ones, so a point added later has a value on old programmes too. */
export function settingsOf(saved: unknown): ProgrammeSettings {
  // A locked read gives MariaDB's JSON back as text.
  if (typeof saved === "string") { try { saved = JSON.parse(saved); } catch { saved = null; } }
  const read = settingsSchema.safeParse({ ...STARTING_SETTINGS, ...(saved && typeof saved === "object" ? saved : {}) });
  return read.success ? read.data : STARTING_SETTINGS;
}

export const sponsorSchema = z.object({
  name: z.string().trim().min(2).max(80), role: z.enum(SPONSOR_ROLES), provider: z.string().trim().max(20).nullable(),
}).strict().refine((s) => s.role === "TITLE" ? s.provider == null : s.provider == null || (PROVIDERS[s.role] as readonly string[]).includes(s.provider), { message: "This payout place does not fit the sponsor.", path: ["provider"] });

/** Words that name no company by themselves. */
const COMMON = new Set(["bank", "plc", "ltd", "limited", "tanzania", "company", "group", "the", "and", "kwa", "benki", "money", "mobile", "mixx"]);
const wordsOf = (text: string) => text.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) ?? [];

/** Banks and wallets whose names may not be used before their contract, even when nobody has listed them as a sponsor. */
const BRANDS: Array<[string, string[]]> = [["CRDB", ["crdb"]], ["NMB", ["nmb"]], ["NBC", ["nbc"]], ["Yas", ["yas"]], ["M-Pesa", ["mpesa", "m pesa"]], ["Airtel", ["airtel"]], ["HaloPesa", ["halopesa"]]];

/** The unsigned sponsor a text names, or null. */
export function unsignedSponsorIn(text: string, sponsors: Array<{ name: string; provider?: string | null; signedOn?: unknown }>): string | null {
  const said = new Set(wordsOf(text));
  const joined = wordsOf(text).join(" ");
  const listed = sponsors.find((s) => !s.signedOn && (wordsOf(s.name).some((w) => w.length > 2 && !COMMON.has(w) && said.has(w)) || ` ${joined} `.includes(` ${wordsOf(s.name).join(" ")} `)))?.name;
  if (listed) return listed;
  const signed = sponsors.filter((s) => s.signedOn).map((s) => `${s.name} ${s.provider ?? ""}`.toLowerCase()).join(" ");
  return BRANDS.find(([, names]) => names.some((name) => ` ${joined} `.includes(` ${name} `)) && !names.some((name) => signed.includes(name)))?.[0] ?? null;
}

export const STATUSES = ["PREPARING", "INVITING", "JOINING", "SELLING", "CLOSED"] as const;
export type ProgrammeStatus = (typeof STATUSES)[number];
export const MAY_BECOME: Record<ProgrammeStatus, ProgrammeStatus[]> = { PREPARING: ["INVITING", "CLOSED"], INVITING: ["PREPARING", "JOINING", "CLOSED"], JOINING: ["INVITING", "SELLING", "CLOSED"], SELLING: ["CLOSED"], CLOSED: ["PREPARING"] };

/** Cities where owners can be asked: placed on the map, in a country NoLSAF books in. */
export const hostCities = (places: EventPlace[]) => places.filter((p) => countryOpen(p.country) && p.latitude != null && p.longitude != null);

/** The event's bank or wallet this company would stand against, or null. A warning only. */
export function rivalOf(name: string, partners: Array<{ name: string; role: string; provider?: string | null }>): string | null {
  const said: string[] = wordsOf(name), joined = ` ${said.join(" ")} `, any = (words: string[]) => words.some((w) => said.includes(w));
  const kind = any(["bank", "benki", "crdb", "nmb", "nbc", "microfinance"]) ? "BANK" : any(["mpesa", "pesa", "yas", "mixx", "tigo", "vodacom", "airtel", "halopesa", "halotel", "ttcl", "telecom"]) ? "WALLET" : null;
  const partner = kind && partners.find((p) => p.role === kind);
  if (!partner) return null;
  // The partner itself, for example "CRDB Insurance" beside CRDB Bank, is not a rival.
  const own = [...wordsOf(partner.name), ...wordsOf(partner.provider ?? "")].filter((w) => w.length > 2 && !COMMON.has(w));
  return own.some((w) => joined.includes(` ${w} `)) ? null : partner.name;
}

/** Why owners cannot be asked yet, in words, or null. */
export function whyNotInviting(input: { open: boolean; event: { status: string; endsOn: Date | string | null }; cities: number; named: string | null }): string | null {
  if (!input.open) return "Programmes are not switched on yet (PROGRAMMES_OPEN).";
  if (["DECLINED", "DROPPED", "OFF"].includes(input.event.status)) return "This event is off. Bring it back first.";
  if (eventEnded(input.event)) return "This event is over.";
  if (!input.cities) return "Put the event's city on the map first.";
  if (input.named) return `The title names ${input.named}. Take the name out until the contract is signed.`;
  return null;
}

/** The fewest rooms one place is asked to keep: the programme's number, or half of a small place. */
export const roomsAsked = (setting: number, total: number) => Math.max(1, total >= setting * 2 ? setting : Math.ceil(total / 2));

/** All rooms of these stays. Some listings cannot say; those are missing here. */
export async function roomTotals(stays: any[]): Promise<Map<number, number>> {
  const from = addDays(todayEat(), 30);
  const left = await roomsLeft(stays, { checkIn: parseAvailabilityDate(from), checkOut: parseAvailabilityDate(addDays(from, 1)) });
  return new Map([...left].filter(([, r]) => r.all > 0).map(([id, r]) => [id, r.all]));
}

export type HostPlace = { programme: any; event: any; place: EventPlace; row: EventStayRow };

/** Programmes asking or joining owners now, whose event is not over. */
export async function invitingProgrammes(db: any): Promise<Array<{ programme: any; event: any; places: EventPlace[] }>> {
  if (!programmesOpen()) return [];
  const programmes = await db.eventProgramme.findMany({ where: { status: { in: ["INVITING", "JOINING", "SELLING"] } }, orderBy: { invitedAt: "asc" }, take: 20 });
  if (!programmes.length) return [];
  const ids = programmes.map((p: any) => p.eventId);
  const [events, places] = await Promise.all([db.salesEvent.findMany({ where: { id: { in: ids } } }), placesOf(db, ids)]);
  const byId = new Map<number, any>(events.map((e: any) => [e.id, e]));
  return programmes.flatMap((programme: any) => {
    const event = byId.get(programme.eventId);
    return event && !eventEnded(event) && !["DECLINED", "DROPPED", "OFF"].includes(event.status) ? [{ programme, event, places: hostCities(places.get(event.id) ?? []) }] : [];
  });
}

/** Which of these properties could host, each at the nearest city of the programme. */
export async function hostsAmong(db: any, properties: Array<{ id: number; latitude: unknown; longitude: unknown }>, open: Awaited<ReturnType<typeof invitingProgrammes>>): Promise<HostPlace[]> {
  const pinned = properties.filter((p) => p.latitude != null && p.longitude != null);
  if (!pinned.length) return [];
  const found: HostPlace[] = [], ids = new Set(pinned.map((p) => p.id));
  for (const { programme, event, places } of open) {
    const best = new Map<number, HostPlace>();
    for (const place of places) {
      const at = { latitude: Number(place.latitude), longitude: Number(place.longitude) };
      // A little more than the distance: a private home is measured from its shifted point.
      if (!pinned.some((p) => kmBetween(at, { latitude: Number(p.latitude), longitude: Number(p.longitude) }) <= Number(place.radiusKm) + 1)) continue;
      for (const row of await staysNearPlace(db, place, { everyone: true })) {
        if (ids.has(row.property.id) && row.km < (best.get(row.property.id)?.row.km ?? Infinity)) best.set(row.property.id, { programme, event, place, row });
      }
    }
    found.push(...best.values());
  }
  return found;
}

/** What an owner or partner may read about a programme. Sponsors only once signed. */
export function programmeForOthers(programme: any, event: any, sponsors: any[]) {
  const settings = settingsOf(programme.settings);
  return {
    key: programme.publicKey as string, title: programme.title as string, dates: eventDaysInWords(event), slug: event.status === "LIVE" ? (event.slug as string) : null,
    levels: settings.levels, routeMonths: settings.routeMonths, wanted: settings.wanted,
    sponsors: sponsors.filter((s) => s.signedOn).map((s) => ({ name: s.name as string, role: s.role as string })),
  };
}
