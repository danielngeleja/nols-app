// What happened around an incident, in order, for the accounts involved.
//
// An incident about an account shows that account. One about an address (or a
// provider callback) shows the accounts that used one of the same addresses
// around that time. That is a clue, not proof, and the screen says so.
import { prisma } from "@nolsaf/prisma";
import { maskIdentifier } from "./inline.js";

const db = prisma as any;
const DAY = 86_400_000;
const MAX_ACCOUNTS = 5;
const MAX_ENTRIES = 80;

type Incident = { subjectType: string; subjectKey: string; evidence?: any; firstSeenAt: Date | string; lastSeenAt: Date | string };

const LABELS: Record<string, string> = {
  ACCOUNT_SIGNED_UP: "Signed up",
  USER_LOGIN: "Signed in",
  USER_LOGOUT: "Signed out",
  CHECKOUT_STARTED: "Started a payment",
  USER_PASSWORD_CHANGE: "Changed the password",
  ACCOUNT_PASSWORD_RESET: "Reset the password",
  CONTACT_CHANGED: "Changed a contact",
};

/** Every source address an incident recorded. */
export function incidentIps(i: Pick<Incident, "subjectType" | "subjectKey" | "evidence">): string[] {
  const ev = i.evidence ?? {};
  const all = [i.subjectType === "ip" ? i.subjectKey : null, ev.summary?.ip, ev.summary?.lastIp, ...(Array.isArray(ev.ips) ? ev.ips : [])];
  return [...new Set(all.filter((v): v is string => typeof v === "string" && v.length > 0))];
}

export type TimelineEntry = { at: Date; title: string; ip: string | null; sameIp: boolean; failed: boolean; accountId: number };
export type IncidentTimeline = {
  matchedBy: "account" | "ip";
  ips: string[];
  accounts: Array<{ id: number; label: string; role: string; suspended: boolean }>;
  entries: TimelineEntry[];
};

export async function incidentTimeline(incident: Incident): Promise<IncidentTimeline | null> {
  const ips = incidentIps(incident);
  const known = new Set(ips);
  const window = {
    gte: new Date(new Date(incident.firstSeenAt).getTime() - 7 * DAY),
    lt: new Date(new Date(incident.lastSeenAt).getTime() + DAY),
  };
  const action = { in: Object.keys(LABELS) };
  const subject = /^user:(\d+)$/.exec(incident.subjectKey);

  let ids: number[];
  if (subject) ids = [Number(subject[1])];
  else {
    if (!ips.length) return null;
    const rows = await prisma.auditLog.findMany({
      where: { action, createdAt: window, ip: { in: ips }, actorId: { not: null } },
      orderBy: { id: "desc" },
      take: 500,
      select: { actorId: true },
    });
    ids = [...new Set<number>(rows.map((r: { actorId: number | null }) => r.actorId as number))].slice(0, MAX_ACCOUNTS);
  }
  const base = { matchedBy: subject ? ("account" as const) : ("ip" as const), ips };
  if (!ids.length) return { ...base, accounts: [], entries: [] };

  const [users, audits, bookings] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, phone: true, role: true, createdAt: true, suspendedAt: true } }),
    prisma.auditLog.findMany({
      where: { action, createdAt: window, actorId: { in: ids } },
      orderBy: { id: "desc" },
      take: 200,
      select: { action: true, actorId: true, ip: true, afterJson: true, createdAt: true },
    }),
    db.booking.findMany({ where: { userId: { in: ids }, createdAt: window }, orderBy: { id: "desc" }, take: 50, select: { userId: true, createdAt: true } }),
  ]);

  const entries: TimelineEntry[] = [];
  const signedUp = new Set<number>();
  const bookingAudits: Array<{ user: number; at: number }> = [];
  for (const a of audits) {
    const data = (a.afterJson ?? {}) as { success?: boolean; kind?: string };
    const failed = a.action === "USER_LOGIN" && data.success === false;
    if (a.action === "ACCOUNT_SIGNED_UP") signedUp.add(a.actorId as number);
    const booked = a.action === "CHECKOUT_STARTED" && data.kind === "booking";
    if (booked) bookingAudits.push({ user: a.actorId as number, at: a.createdAt.getTime() });
    entries.push({
      at: a.createdAt,
      title: failed ? "Failed sign-in" : booked ? "Started a booking" : LABELS[a.action],
      ip: a.ip, sameIp: Boolean(a.ip && known.has(a.ip)), failed, accountId: a.actorId as number,
    });
  }
  // Older bookings and accounts have no audit row, so they come from their own records.
  for (const b of bookings) {
    const at = new Date(b.createdAt).getTime();
    if (bookingAudits.some((x) => x.user === b.userId && Math.abs(x.at - at) < 60_000)) continue;
    entries.push({ at: b.createdAt, title: "Started a booking", ip: null, sameIp: false, failed: false, accountId: b.userId });
  }
  for (const u of users) {
    if (!signedUp.has(u.id)) entries.push({ at: u.createdAt, title: "Account created", ip: null, sameIp: false, failed: false, accountId: u.id });
  }
  entries.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return {
    ...base,
    accounts: users.map((u) => ({ id: u.id, label: maskIdentifier(u.email || u.phone || ""), role: String(u.role).toLowerCase(), suspended: Boolean(u.suspendedAt) })),
    entries: entries.slice(-MAX_ENTRIES),
  };
}
