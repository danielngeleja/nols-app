import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { sendSms } from "../lib/sms.js";
import { audienceWhere, inboxRow, inSmsHours, newStopCode, PERSON, placeFor, readGroups, smsBody, smsRefusal, type MessageKind, type Person } from "../lib/userMessages.js";

const TICK_MS = 15_000;
/** Below what the phone notifications take in one tick, so a big message never holds back booking news. */
const LIST_SIZE = 80;
const SMS_SIZE = 20;
const LOST_MS = 10 * 60_000;

type Message = Prisma.UserMessageGetPayload<object>;

/** Puts the next people on the list and in their inbox, all or nothing, so nobody is told twice after a restart. */
export async function listNextPeople(message: Message): Promise<number> {
  const audience = { groups: readGroups(message.groups), region: message.region, activeDays: message.activeDays };
  const people = audience.groups.length
    ? await prisma.user.findMany({ where: { AND: [audienceWhere(audience, message.startedAt ?? new Date()), { id: { gt: message.cursorId } }] }, select: PERSON, orderBy: { id: "asc" }, take: LIST_SIZE }) as Person[]
    : [];
  const here = { id: message.id, state: "SENDING", cursorId: message.cursorId };
  if (!people.length) {
    await prisma.userMessage.updateMany({ where: here, data: { listedAt: new Date() } });
    return 0;
  }
  const rules = { kind: message.kind as MessageKind, inApp: message.inApp, sms: Boolean(message.smsText), region: message.region };
  const placed = people.flatMap((person) => { const place = placeFor(person, rules); return place ? [{ person, place }] : []; });
  const phones = placed.flatMap(({ place }) => place.phone ? [place.phone] : []);
  const taken = new Set(phones.length ? (await prisma.userMessageRecipient.findMany({ where: { messageId: message.id, phone: { in: phones } }, select: { phone: true } })).map((row) => row.phone) : []);
  const rows = placed.map(({ person, place }) => {
    const same = Boolean(place.phone && taken.has(place.phone));
    if (place.phone) taken.add(place.phone);
    const phone = same ? null : place.phone, reason = same ? "SAME_PHONE" : place.reason;
    return { messageId: message.id, userId: person.id, userGroup: place.group, inApp: place.inApp, phone, sms: phone ? "QUEUED" : rules.sms ? "SKIPPED" : "NONE", reason, stopCode: phone && rules.kind === "OFFER" ? newStopCode() : null };
  });
  const inbox = placed.filter(({ place }) => place.inApp).map(({ person, place }) => inboxRow(person.id, place.group, message));
  return prisma.$transaction(async (tx) => {
    const mine = await tx.userMessage.updateMany({ where: here, data: { cursorId: people[people.length - 1].id } });
    if (mine.count !== 1) return 0;
    if (rows.length) await tx.userMessageRecipient.createMany({ data: rows });
    if (inbox.length) await tx.notification.createMany({ data: inbox });
    return rows.length;
  });
}

async function sendOne(row: Prisma.UserMessageRecipientGetPayload<{ include: { message: true } }>): Promise<void> {
  const done = (data: Prisma.UserMessageRecipientUpdateManyMutationInput) => prisma.userMessageRecipient.updateMany({ where: { id: row.id, sms: "SENDING" }, data });
  // A message can wait for the morning: what the person decided meanwhile counts.
  const person = await prisma.user.findUnique({ where: { id: row.userId }, select: { role: true, notificationPrefs: true, deletedAt: true } });
  const refusal = !person || person.deletedAt ? "BLOCKED" : smsRefusal(person, row.message.kind as MessageKind);
  if (refusal) return void await done({ sms: "SKIPPED", reason: refusal });
  const result = await sendSms(row.phone!, smsBody(row.message.smsText!, row.message.kind as MessageKind, row.stopCode), { provider: "africastalking" })
    .catch((error: unknown) => ({ success: false, error: error instanceof Error ? error.message : "Not sent", provider: undefined, messageId: undefined }));
  if (result.provider === "suppressed") await done({ sms: "SKIPPED", reason: "BLOCKED" });
  else if (result.success) await done({ sms: "SENT", sentAt: new Date(), providerId: result.messageId?.slice(0, 160) ?? null });
  else await done({ sms: "FAILED", error: String(result.error ?? "Not sent").slice(0, 300) });
}

export async function runUserMessages(now = new Date()): Promise<void> {
  await prisma.userMessage.updateMany({ where: { state: "SCHEDULED", sendAt: { lte: now } }, data: { state: "SENDING", startedAt: now } });
  const sending = await prisma.userMessage.findMany({ where: { state: "SENDING" }, orderBy: { id: "asc" } });
  if (!sending.length) return;
  // One list at a time keeps the inbox rate under what the phone notifications can carry.
  const next = sending.find((message) => !message.listedAt);
  if (next) await listNextPeople(next);

  // An SMS caught by a restart may have left already, so it is never sent again.
  await prisma.userMessageRecipient.updateMany({ where: { sms: "SENDING", updatedAt: { lt: new Date(now.getTime() - LOST_MS) } }, data: { sms: "FAILED", error: "The server restarted while this was sent" } });
  if (inSmsHours(now)) {
    const queued = await prisma.userMessageRecipient.findMany({ where: { sms: "QUEUED", message: { state: "SENDING" } }, include: { message: true }, orderBy: { id: "asc" }, take: SMS_SIZE });
    for (const row of queued) {
      // Claimed only while the message is still going out, so Stop works at once.
      const claimed = await prisma.userMessageRecipient.updateMany({ where: { id: row.id, sms: "QUEUED", message: { state: "SENDING" } }, data: { sms: "SENDING" } });
      if (claimed.count === 1) await sendOne(row);
    }
  }
  for (const message of sending) {
    const waiting = await prisma.userMessageRecipient.count({ where: { messageId: message.id, sms: { in: ["QUEUED", "SENDING"] } } });
    if (!waiting) await prisma.userMessage.updateMany({ where: { id: message.id, state: "SENDING", listedAt: { not: null } }, data: { state: "SENT", finishedAt: new Date() } });
  }
}

export function startUserMessagesWorker(): void {
  let running = false, quiet = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await runUserMessages();
      quiet = false;
    } catch (error) {
      // The tables ship in their own migration; say it once, not every tick.
      const missing = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
      if (!missing || !quiet) console.error("[user-messages]", missing ? "tables are not there yet" : error);
      quiet = missing;
    } finally {
      running = false;
    }
  };
  void run();
  setInterval(() => void run(), TICK_MS);
}
