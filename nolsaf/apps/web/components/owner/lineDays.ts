/** What GET /api/owner/bookings/line answers. Day numbers count from `firstDay`. */
export type LineStay = {
  kind: "coming" | "staying" | "left" | "blocked";
  bookingReference: string | null;
  guestName: string | null;
  room: string | null;
  from: number;
  to: number;
};
export type LineProperty = { title: string; stays: LineStay[] };
export type LineData = {
  firstDay: string;
  today: number;
  days: number;
  comingCount: number;
  earned: number[];
  properties: LineProperty[];
  cut: boolean;
};

/** More guests than this side by side in one home and the row counts them instead. */
export const MOST_LANES = 3;

/** Puts stays that share a night on separate lanes. One can start the day another ends. */
export function intoLanes(stays: LineStay[]): LineStay[][] {
  const lanes: LineStay[][] = [];
  for (const stay of [...stays].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const lane = lanes.find((l) => {
      const last = l[l.length - 1];
      return last.to <= stay.from && last.from < stay.from;
    });
    if (lane) lane.push(stay);
    else lanes.push([stay]);
  }
  return lanes;
}

/** Guests who sleep there that night. */
export function guestsOn(stays: LineStay[], day: number): number {
  return stays.filter((s) => s.kind !== "blocked" && s.from <= day && Math.max(s.to, s.from + 1) > day).length;
}

export type StayTone = "arriving" | "leaving" | "staying" | "coming" | "missed" | "left" | "blocked";

/** Where a stay stands today. "missed" is a paid guest whose day passed with no code checked. */
export function toneOf(stay: LineStay, today: number): StayTone {
  if (stay.kind === "blocked" || stay.kind === "left") return stay.kind;
  if (stay.kind === "staying") return stay.to <= today ? "leaving" : "staying";
  return stay.from === today ? "arriving" : stay.from < today ? "missed" : "coming";
}

/** How a home stands today: the mark it wears, and the two things that matter most in words. */
export function homeToday(stays: LineStay[], today: number): { tone: "needs" | "arriving" | "staying" | "held" | "free"; words: string } {
  const n = { leaving: 0, missed: 0, arriving: 0, staying: 0, held: 0 };
  let closed = false;
  for (const s of stays) {
    const tone = toneOf(s, today);
    if (tone === "blocked") {
      if (s.from > today || Math.max(s.to, s.from + 1) <= today) continue;
      n.held += 1;
      closed ||= !s.room;
    } else if (tone !== "coming" && tone !== "left") n[tone] += 1;
  }
  const words = [
    n.leaving && `${n.leaving} to check out`,
    n.missed && `${n.missed} not checked in`,
    n.arriving && `${n.arriving} arriving`,
    n.staying && `${n.staying} staying`,
    n.held && (closed ? "Closed today" : plural(n.held, "room held", "rooms held")),
  ].filter(Boolean).slice(0, 2).join(", ");
  const tone = n.leaving || n.missed ? "needs" : n.arriving ? "arriving" : n.staying ? "staying" : n.held ? "held" : "free";
  return { tone, words: words || "Free today" };
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The calendar date of a day number, without any clock or time zone in it. */
export function dayParts(firstDay: string, day: number) {
  const [y, m, d] = firstDay.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d + day));
  return { weekday: WEEKDAY[at.getUTCDay()], date: at.getUTCDate(), month: MONTH[at.getUTCMonth()] };
}

export function dayWords(firstDay: string, day: number, today: number): string {
  if (day === today) return "today";
  if (day === today + 1) return "tomorrow";
  if (day === today - 1) return "yesterday";
  const p = dayParts(firstDay, day);
  return `${p.weekday} ${p.date} ${p.month}`;
}

/** "SAUM JUMANNE" reads as shouting; names typed all in capitals are eased. */
export function easyName(name: string | null | undefined, fallback = "Guest"): string {
  const clean = (name ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return fallback;
  if (clean !== clean.toUpperCase() || clean.length < 4) return clean;
  return clean.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase());
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const tzs = (n: number) => `TSh ${Math.round(Number(n || 0)).toLocaleString("en-US")}`;

/** One sentence about a stay. */
export function stayWords(stay: LineStay, property: string, line: Pick<LineData, "firstDay" | "today">): string {
  const day = (d: number) => dayWords(line.firstDay, d, line.today);
  const at = `${property}${stay.room ? `, ${stay.room}` : ""}`;
  const who = easyName(stay.guestName);
  const nights = plural(Math.max(1, stay.to - stay.from), "night", "nights");
  switch (toneOf(stay, line.today)) {
    case "blocked": return `${at} is blocked until ${day(stay.to)}.`;
    case "arriving": return `${who} arrives today at ${at}, ${nights}. Ask for the booking code.`;
    case "coming": return `${who} arrives ${day(stay.from)} at ${at}, ${nights}.`;
    case "missed": return `${who} was expected ${day(stay.from)} at ${at}. No booking code has been checked yet.`;
    case "leaving": return stay.to < line.today
      ? `${who} was due to check out ${day(stay.to)} at ${at}.`
      : `${who} checks out today at ${at}.`;
    case "staying": return `${who} is staying at ${at} until ${day(stay.to)}.`;
    default: return `${who} stayed at ${at}, ${nights}, and left ${day(stay.to)}.`;
  }
}

/** The same stay for the message bar: what is happening, then where. */
export function stayNote(stay: LineStay, property: string, line: Pick<LineData, "firstDay" | "today">): { title: string; place: string } {
  const day = (d: number) => dayWords(line.firstDay, d, line.today);
  const who = easyName(stay.guestName);
  const place = `${property}${stay.room ? `, ${stay.room}` : ""}`;
  switch (toneOf(stay, line.today)) {
    case "blocked": return { title: stay.from > line.today ? `Blocked from ${day(stay.from)}` : `Blocked until ${day(stay.to)}`, place };
    case "arriving": return { title: `${who} arrives today`, place: `${place}. Ask for the booking code.` };
    case "coming": return { title: `${who} arrives ${day(stay.from)}`, place };
    case "missed": return { title: `${who} was expected ${day(stay.from)}`, place: `${place}. No booking code checked yet.` };
    case "leaving": return { title: stay.to < line.today ? `${who} was due to check out ${day(stay.to)}` : `${who} checks out today`, place };
    case "staying": return { title: `${who} is staying until ${day(stay.to)}`, place };
    default: return { title: `${who} left ${day(stay.to)}`, place };
  }
}

/** "2026-12" as "Dec", or "December 2026". */
export const monthName = (month: string, long = false) =>
  new Intl.DateTimeFormat("en-GB", long ? { month: "long", year: "numeric", timeZone: "UTC" } : { month: "short", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
/** 1,250,000 as "1.3M", 80,000 as "80K". */
export const brief = (n: number) => (n >= 999_500 ? `${(n / 1_000_000).toFixed(n < 9_950_000 ? 1 : 0).replace(/\.0$/, "")}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));
