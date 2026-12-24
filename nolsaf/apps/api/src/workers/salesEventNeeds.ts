// apps/api/src/workers/salesEventNeeds.ts
// Once a day at most, in the morning (EAT), tells the admins what events need,
// and only when something is new. The alert itself remembers what it said, so
// nothing is stored elsewhere; an alert is cleared a week after it is read, and
// what still needs doing may then be said again. Runs on the leader process.
import { prisma } from "@nolsaf/prisma";
import { notifyAdmins } from "../lib/notifications.js";
import { needInWords, readEventNeeds, type Need } from "../lib/salesEventNeeds.js";
import { eventTablesMissing } from "../lib/salesEventCredit.js";

const DAY_MS = 86_400_000;
const SAID = 3;
export const needKey = (need: Need) => [need.kind, need.event, need.place ?? ""].join(":");

export async function runSalesEventNeeds(now = new Date(), db: any = prisma): Promise<number> {
  const hour = (now.getUTCHours() + 3) % 24;
  if (!db.salesEvent || hour < 8 || hour > 18) return 0;
  const sent = await db.notification.findMany({
    where: { userId: null, ownerId: null, createdAt: { gte: new Date(now.getTime() - 60 * DAY_MS) }, meta: { path: "$.notificationKind", equals: "sales_event_needs" } },
    orderBy: { id: "desc" }, take: 60, select: { createdAt: true, meta: true },
  });
  if (sent[0] && now.getTime() - new Date(sent[0].createdAt).getTime() < 20 * 3_600_000) return 0;
  const said = new Set<string>(sent.flatMap((row: any) => (Array.isArray(row.meta?.needKeys) ? row.meta.needKeys : [])));
  const { needs } = await readEventNeeds(db, now);
  const fresh = needs.filter((need) => !said.has(needKey(need)));
  if (!fresh.length) return 0;
  await notifyAdmins("sales_event_needs", {
    count: fresh.length, lines: fresh.slice(0, SAID).map(needInWords), more: Math.max(0, fresh.length - SAID),
    needKeys: fresh.map(needKey), href: "/admin/sales/events",
  });
  return fresh.length;
}

export function startSalesEventNeedsWorker(): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await runSalesEventNeeds(); }
    catch (error: any) { if (!eventTablesMissing(error)) console.error("[sales-event-needs] Worker failed:", error?.message || error); }
    finally { running = false; }
  };
  void run();
  setInterval(() => void run(), 60 * 60_000).unref?.();
  console.log("[sales-event-needs] Started, checked every hour, one alert a day at most");
}
