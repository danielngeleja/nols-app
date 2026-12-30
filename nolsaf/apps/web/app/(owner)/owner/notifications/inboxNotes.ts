/** How the owner's inbox reads a notice: its topic, what it means, and which ones say the same thing. */
export type Note = { id: string; title: string; body: string; createdAt: string; meta: Record<string, unknown> };
export const topics = ["Bookings", "Long stays", "Hired events", "Properties", "Money", "NRMS", "Updates"] as const;
export type Topic = (typeof topics)[number];
/** good: done. act: needs the owner. wait: NoLSAF is on it. bad: refused or failed. */
export type Tone = "good" | "act" | "wait" | "bad" | "plain";

export const kindOf = (note: Pick<Note, "meta">) => String(note.meta.notificationKind || note.meta.kind || "").toLowerCase();

export function topicOf(note: Note): Topic {
  const kind = kindOf(note), title = note.title.toLowerCase();
  if (kind.startsWith("event_") || /\bevent hire\b/.test(title)) return "Hired events";
  if (kind.startsWith("long_stay_") || /\blong[ -]stay\b/.test(title)) return "Long stays";
  if (kind.startsWith("nrms_") || title.includes("nrms") || title.includes("partnership")) return "NRMS";
  if (/payout|payment|invoice|recovery/.test(kind + title)) return "Money";
  if (/booking|cancellation|guest_code/.test(kind + title)) return "Bookings";
  if (/property|listing/.test(kind + title)) return "Properties";
  return "Updates";
}

export function toneOf(note: Note): Tone {
  const kind = kindOf(note);
  if (/_not_sent$|_failed|_rejected$|_suspended$|_reject$|_disabled$|_frozen$/.test(kind)) return "bad";
  if (/_delayed$|_review$|_reviewing$|_processing$|^property_submitted$|_waiting$/.test(kind)) return "wait";
  if (/_paid$|_disbursed$|_approved$|_approve$|_unsuspended$|_passed$|_activated$|_restored$|_unfrozen$/.test(kind) || kind === "booking_created" || kind === "event_hire_booking") return "good";
  if (/_request$|_requested$|_reminder$|_repay$|_confirm|_returned$|_return$|_overdue|_withdrawal_reset$|^booking_move_|^security_|^property_review_received$|_issue_owner$|_problem_owner$|_reservation_received$/.test(kind)) return "act";
  return "plain";
}

const day = (value: string | number | Date) => new Date(value).toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });

export type Row = { note: Note; ids: string[] };
export type Day = { key: string; label: string; rows: Row[] };

/** Newest day first. The same notice sent again on one day becomes one row with a count. */
export function byDay(notes: Note[], now = Date.now()): Day[] {
  const days = new Map<string, Row[]>();
  for (const note of notes) {
    const key = Number.isNaN(new Date(note.createdAt).getTime()) ? "" : day(note.createdAt);
    const rows = days.get(key) ?? [];
    const same = rows.find((row) => row.note.title === note.title && row.note.body === note.body);
    if (same) same.ids.push(note.id); else rows.push({ note, ids: [note.id] });
    days.set(key, rows);
  }
  return [...days].map(([key, rows]) => ({
    key, rows,
    label: !key ? "Earlier" : key === day(now) ? "Today" : key === day(now - 86_400_000) ? "Yesterday"
      : new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
  }));
}
