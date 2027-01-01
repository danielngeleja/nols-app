/**
 * Scanning tickets at number collection (docs/SPONSORED_EVENTS_STRATEGY.md, phase 5).
 *
 * A desk is one link that opens on the event team's phone. The link is the key,
 * so only its hash is kept, and it can be closed at any moment. A ticket works
 * once: `event_entry_scan.entryId` is unique, so two desks can never both use it
 * while they are connected. A desk without signal answers from the list it took
 * before, which holds marks of codes and no names, and sends its scans later.
 * If two desks let the same ticket in meanwhile, the second is counted.
 */
import { createHash, randomBytes } from "node:crypto";
import { entryDays } from "./eventEntries.js";
import { type ProgrammeSettings, settingsOf } from "./eventProgramme.js";
import { dayOf, inWords } from "./eventProgrammeJoin.js";
import { addDays, todayEat } from "./salesEvents.js";

type Db = any;
export const GATE_KEY = /^[A-Za-z0-9_-]{43}$/;
export const newGateKey = () => randomBytes(32).toString("base64url");
export const gateHash = (key: string) => createHash("sha256").update(key).digest("hex");
export const MAX_GATES = 30;
export const MAX_SYNC = 200;

/** The code in what was scanned or typed, or null. */
export function ticketCode(text: unknown): string | null {
  const code = String(text ?? "").toUpperCase().replace(/^\s*NOLSAF-ENTRY:/, "").replace(/[\s-]/g, "");
  return /^[2-9A-HJ-NP-Z]{12}$/.test(code) ? code : null;
}
/** How a ticket is marked in the list a phone keeps for when it has no signal. */
export const codeMark = (programmeKey: string, code: string) => createHash("sha256").update(`${programmeKey}:${code}`).digest("hex").slice(0, 14);

/** Numbers are given out once names can no longer change, until the end of the last event day. */
export function gateDays(event: { startsOn: Date | string | null; endsOn: Date | string | null }, settings: ProgrammeSettings) {
  const days = entryDays(event, settings), last = dayOf(event.endsOn) ?? dayOf(event.startsOn);
  return days && last ? { from: addDays(days.nameUntil, 1), last, endsAt: new Date(Date.parse(`${addDays(last, 1)}T00:00:00+03:00`)) } : null;
}

export type Gate = { id: number; programmeId: number; name: string; createdAt: Date };
/** The desk behind a key with its event, or why it does not open. */
export async function openGate(db: Db, key: unknown, now = new Date()): Promise<{ gate: any; programme: any; event: any; settings: ProgrammeSettings; days: NonNullable<ReturnType<typeof gateDays>> } | null> {
  if (typeof key !== "string" || !GATE_KEY.test(key)) return null;
  const gate = await db.eventGate.findUnique({ where: { keyHash: gateHash(key) } });
  if (!gate || gate.closedAt || gate.endsAt <= now) return null;
  const programme = await db.eventProgramme.findUnique({ where: { id: gate.programmeId } }), event = programme && (await db.salesEvent.findUnique({ where: { id: programme.eventId } }));
  const settings = programme && settingsOf(programme.settings), days = event && gateDays(event, settings);
  return days && !programme.calledOffAt ? { gate, programme, event, settings, days } : null;
}

export type Scan =
  | { result: "IN" | "GOOD"; name: string; shirt: string }
  | { result: "USED"; name: string; at: Date; desk: string }
  | { result: "OFF" | "UNKNOWN" };
const firstName = (name: string) => String(name).trim().split(/\s+/)[0].slice(0, 30);

/** Uses one ticket, or says why it cannot be used. Before collection starts it is only looked at. */
export async function scanTicket(db: Db, at: { gate: Gate; collecting: boolean }, text: unknown, scannedAt: Date, { late = false, again = late }: { late?: boolean; /** The phone said when it scanned, so the same moment is the same scan. */ again?: boolean } = {}): Promise<Scan> {
  const code = ticketCode(text), { gate } = at;
  const entry = code ? await db.eventEntry.findUnique({ where: { code } }) : null;
  if (!entry || entry.programmeId !== gate.programmeId || entry.state === "WAITING") return { result: "UNKNOWN" };
  if (entry.state !== "VALID") return { result: "OFF" };
  const person = { name: firstName(entry.name), shirt: entry.shirt as string };
  const used = async (): Promise<Scan | null> => {
    const scan = await db.eventEntryScan.findUnique({ where: { entryId: entry.id } });
    if (!scan) return null;
    // The same phone sending the same scan again after a lost answer.
    if (again && scan.gateId === gate.id && scan.scannedAt.getTime() === scannedAt.getTime()) return { result: "IN", ...person };
    if (late) await db.eventGate.update({ where: { id: gate.id }, data: { clashes: { increment: 1 } } });
    const desk = scan.gateId === gate.id ? gate : await db.eventGate.findUnique({ where: { id: scan.gateId } });
    return { result: "USED", name: person.name, at: scan.scannedAt, desk: desk?.name ?? "another desk" };
  };
  if (!at.collecting) return (await used()) ?? { result: "GOOD", ...person };
  const before = await used();
  if (before) return before;
  try {
    await db.eventEntryScan.create({ data: { entryId: entry.id, programmeId: gate.programmeId, gateId: gate.id, scannedAt } });
    return { result: "IN", ...person };
  } catch (error: any) {
    if (error?.code !== "P2002") throw error;
    return (await used())!;
  }
}

/** A phone's clock may be wrong: a scan is never older than its desk, or more than two minutes ahead. */
export const scanTime = (said: unknown, gate: Gate, now = new Date()) => {
  const at = typeof said === "number" && Number.isFinite(said) ? new Date(said) : now;
  return at.getTime() > now.getTime() + 120_000 || at < gate.createdAt ? now : at;
};

/** Event day in figures: how many tickets, how many used, and what each desk does. */
export async function dayFigures(db: Db, programme: any, event: any, now = new Date()) {
  const settings = settingsOf(programme.settings), days = gateDays(event, settings), today = todayEat(now), dayStart = new Date(`${today}T00:00:00+03:00`);
  const [sold, used, usedToday, gates, perGate] = await Promise.all([
    db.eventEntry.count({ where: { programmeId: programme.id, state: "VALID" } }), db.eventEntryScan.count({ where: { programmeId: programme.id } }), db.eventEntryScan.count({ where: { programmeId: programme.id, scannedAt: { gte: dayStart } } }),
    db.eventGate.findMany({ where: { programmeId: programme.id }, orderBy: { id: "asc" } }) as Promise<any[]>, db.eventEntryScan.groupBy({ by: ["gateId"], where: { programmeId: programme.id }, _count: { _all: true } }) as Promise<any[]>,
  ]);
  return {
    sold, used, usedToday, toCome: Math.max(0, sold - used), from: days?.from ?? null, last: days?.last ?? null, fromWords: days ? inWords(days.from) : null,
    collecting: Boolean(days) && today >= days!.from && today <= days!.last,
    desks: gates.map((g) => ({ id: g.id as number, name: g.name as string, used: perGate.find((p) => p.gateId === g.id)?._count._all ?? 0, clashes: g.clashes as number, seenAt: g.lastSeenAt as Date | null, open: !g.closedAt && g.endsAt > now })),
  };
}
