/** The accounts owners agreed for sponsored events. Apart from route.ts because risk scoring reads it too. */
import { prisma } from "@nolsaf/prisma";

export const PAY_ACCOUNT = { id: true, userId: true, provider: true, accountNumber: true, accountName: true, destinationChangedAt: true, createdAt: true } as const;
export type PayAccount = { id: number; userId: number; provider: string; accountNumber: string; accountName: string; destinationChangedAt: Date | null; createdAt: Date };

/** The calendar day in Dar es Salaam. Tanzania keeps no summer time, so it is always three hours ahead. */
export const eatDay = (at: Date) => new Date(at.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

/** Before the event tables exist nobody has agreed to anything. Any other fault must be heard. */
export async function quietly<T>(read: () => Promise<T>, nothing: T): Promise<T> {
  try { return await read(); } catch (error: any) { if (error?.code === "P2021" || error?.code === "P2022") return nothing; throw error; }
}

/** Accounts this owner accepted in an event's terms, with a code or passkey. */
export async function agreedAccounts(ownerId: number): Promise<Set<number>> {
  const db = prisma as any;
  if (!db.eventProgrammeProperty) return new Set();
  const rows: any[] = await quietly(() => db.eventProgrammeProperty.findMany({ where: { ownerId }, select: { payoutAccountId: true } }), []);
  return new Set((rows ?? []).map((r) => r.payoutAccountId));
}
