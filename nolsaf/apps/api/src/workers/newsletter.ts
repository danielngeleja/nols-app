import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { mailReady } from "../lib/mailer.js";
import { NEWSLETTER_STATUS } from "../lib/newsletter.js";
import { sendIssue } from "../lib/newsletterMail.js";

const TICK_MS = 20_000, LIST_SIZE = 200, SEND_SIZE = 8, LOST_MS = 10 * 60_000, DAY = 86_400_000;
/** The email service takes two emails a second from all of NoLSAF together. */
const GAP_MS = 700;
/** When the service says "enough", it is left alone this long, for the codes and bookings. */
const REST_MS = 30 * 60_000;

/**
 * Newsletters share one email service with sign-in codes and booking emails, and
 * small plans allow 100 emails a day, so only part of a day's room is used.
 */
export function dailyMost(): number {
  const set = Math.trunc(Number(process.env.NEWSLETTER_DAILY_MAX));
  return Number.isFinite(set) && set > 0 ? set : 50;
}
const isFull = (error: string) => /rate.?limit|too many|quota|limit reached/i.test(error);

type Issue = Prisma.NewsletterIssueGetPayload<object>;

/** Puts the next readers on the list, all or nothing, so a restart writes to nobody twice. */
export async function listNextReaders(issue: Issue): Promise<number> {
  const readers = await prisma.newsletterSubscriber.findMany({ where: { status: NEWSLETTER_STATUS.SUBSCRIBED, id: { gt: issue.cursorId } }, select: { id: true }, orderBy: { id: "asc" }, take: LIST_SIZE });
  const here = { id: issue.id, state: "SENDING", cursorId: issue.cursorId };
  if (!readers.length) {
    await prisma.newsletterIssue.updateMany({ where: here, data: { listedAt: new Date() } });
    return 0;
  }
  return prisma.$transaction(async (tx) => {
    const mine = await tx.newsletterIssue.updateMany({ where: here, data: { cursorId: readers[readers.length - 1].id } });
    if (mine.count !== 1) return 0;
    await tx.newsletterDelivery.createMany({ data: readers.map((reader) => ({ issueId: issue.id, subscriberId: reader.id, state: "QUEUED" })) });
    return readers.length;
  });
}

type Row = Prisma.NewsletterDeliveryGetPayload<{ include: { issue: true } }>;
/** False when the service wants no more for now; the reader stays in line. */
async function sendOne(row: Row): Promise<boolean> {
  const done = (data: Prisma.NewsletterDeliveryUpdateManyMutationInput) => prisma.newsletterDelivery.updateMany({ where: { id: row.id, state: "SENDING" }, data });
  // Read now, not when listed: someone may have left the list meanwhile.
  const reader = await prisma.newsletterSubscriber.findUnique({ where: { id: row.subscriberId }, select: { email: true, status: true, unsubscribeToken: true } });
  if (reader?.status !== NEWSLETTER_STATUS.SUBSCRIBED) { await done({ state: "SKIPPED", reason: "LEFT" }); return true; }
  try {
    const result = await sendIssue(reader.email, row.issue, reader.unsubscribeToken);
    await done(result.provider === "suppressed" ? { state: "SKIPPED", reason: "BLOCKED" } : { state: "SENT", sentAt: new Date() });
    return true;
  } catch (error) {
    const said = error instanceof Error ? error.message : "Not sent";
    if (isFull(said)) { await done({ state: "QUEUED" }); return false; }
    await done({ state: "FAILED", error: said.slice(0, 300) });
    return true;
  }
}

let restUntil = 0;
export async function runNewsletter(now = new Date(), gap = GAP_MS): Promise<void> {
  // Without an email service nothing may be marked as sent.
  if (!mailReady()) return;
  await prisma.newsletterIssue.updateMany({ where: { state: "SCHEDULED", sendAt: { lte: now } }, data: { state: "SENDING", startedAt: now } });
  const sending = await prisma.newsletterIssue.findMany({ where: { state: "SENDING" }, orderBy: { id: "asc" } });
  if (!sending.length) return;
  for (const issue of sending) if (!issue.listedAt) await listNextReaders(issue);

  // An email caught by a restart may have left already, so it is never sent again.
  await prisma.newsletterDelivery.updateMany({ where: { state: "SENDING", updatedAt: { lt: new Date(now.getTime() - LOST_MS) } }, data: { state: "FAILED", error: "The server restarted while this was sent" } });
  if (now.getTime() >= restUntil) {
    const today = await prisma.newsletterDelivery.count({ where: { sentAt: { gt: new Date(now.getTime() - DAY) } } });
    const room = Math.min(SEND_SIZE, dailyMost() - today);
    const queued = room > 0 ? await prisma.newsletterDelivery.findMany({ where: { state: "QUEUED", issue: { state: "SENDING" } }, include: { issue: true }, orderBy: { id: "asc" }, take: room }) : [];
    for (const row of queued) {
      // Claimed only while the newsletter is still going out, so Stop works at once.
      const claimed = await prisma.newsletterDelivery.updateMany({ where: { id: row.id, state: "QUEUED", issue: { state: "SENDING" } }, data: { state: "SENDING" } });
      if (claimed.count !== 1) continue;
      if (!await sendOne(row)) { restUntil = now.getTime() + REST_MS; break; }
      await new Promise((next) => setTimeout(next, gap));
    }
  }
  for (const issue of sending) {
    const waiting = await prisma.newsletterDelivery.count({ where: { issueId: issue.id, state: { in: ["QUEUED", "SENDING"] } } });
    if (!waiting) await prisma.newsletterIssue.updateMany({ where: { id: issue.id, state: "SENDING", listedAt: { not: null } }, data: { state: "SENT", finishedAt: new Date() } });
  }
}

export function startNewsletterWorker(): void {
  let running = false, quiet = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await runNewsletter();
      quiet = false;
    } catch (error) {
      // The tables ship in their own migration; say it once, not every tick.
      const missing = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
      if (!missing || !quiet) console.error("[newsletter]", missing ? "tables are not there yet" : error);
      quiet = missing;
    } finally {
      running = false;
    }
  };
  void run();
  setInterval(() => void run(), TICK_MS);
}
