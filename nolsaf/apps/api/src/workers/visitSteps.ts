import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { calendarDay, eatDay, groups, KEEP_DAYS, totalKey } from "../lib/visitSteps.js";

const EVERY_MS = 6 * 60 * 60_000, BATCH = 2_000, DAY = 86_400_000;

/** The steps of people who deleted their account go now, not after 30 days. */
export async function forgetDeleted(): Promise<number> {
  const people = await prisma.visitStep.findMany({ where: { userId: { not: null } }, distinct: ["userId"], select: { userId: true } });
  let gone = 0;
  for (let at = 0; at < people.length; at += 1_000) {
    const users = await prisma.user.findMany({ where: { id: { in: people.slice(at, at + 1_000).flatMap(({ userId }) => userId ? [userId] : []) }, deletedAt: { not: null } }, select: { id: true } });
    if (users.length) gone += (await prisma.visitStep.deleteMany({ where: { userId: { in: users.map(({ id }) => id) } } })).count;
  }
  return gone;
}

/** Turns every whole day older than 30 days into totals, then deletes its steps. */
export async function runVisitSteps(now = new Date()): Promise<number> {
  const keepFrom = eatDay(KEEP_DAYS, now);
  let deleted = 0;
  for (;;) {
    const oldest = await prisma.visitStep.findFirst({ where: { createdAt: { lt: keepFrom } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    if (!oldest) return deleted;
    const from = eatDay(0, oldest.createdAt), to = new Date(from.getTime() + DAY);
    const day = calendarDay(from);
    // The first count stands: after a stop half way, fewer steps are left to count.
    if (!await prisma.visitDayTotal.findFirst({ where: { day }, select: { id: true } })) {
      const totals = new Map<number, number>();
      for (const group of await groups(from, to)) totals.set(totalKey(group), (totals.get(totalKey(group)) ?? 0) + group.visits);
      // A day nobody came still leaves a row, so it is never counted twice.
      await prisma.visitDayTotal.createMany({ data: totals.size ? [...totals].map(([reached, visits]) => ({ day, reached, visits })) : [{ day, reached: 0, visits: 0 }] });
    }
    for (;;) {
      const rows = await prisma.visitStep.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { id: true }, take: BATCH });
      if (!rows.length) break;
      deleted += (await prisma.visitStep.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } })).count;
    }
  }
}

export function startVisitStepsWorker(): void {
  const run = () => runVisitSteps().then(forgetDeleted).catch((error) => {
    const missing = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
    console.error("[visit-steps]", missing ? "tables are not there yet" : error);
  });
  void run();
  setInterval(() => void run(), EVERY_MS);
}
