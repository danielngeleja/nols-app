import type { Server } from "socket.io";
import { prisma } from "@nolsaf/prisma";
import { notifyAdmins } from "../lib/notifications.js";

/**
 * Approved drivers whose driving licence runs out lose the protected driver
 * features (see lib/driverAccess.ts). Nobody should be surprised by that: the
 * driver and the admins are told 14 days ahead and again once it has expired.
 * Each stage is sent once per licence document.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WARN_DAYS = 14;
const LICENCE_TYPES = ["DRIVER_LICENSE", "DRIVING_LICENSE", "DRIVER_LICENCE", "DRIVING_LICENCE", "LICENSE"];
const KIND = "driver_licence_expiry";

type Stage = "expiring" | "expired";

function parseExpiry(metadata: any): Date | null {
  const raw = metadata?.expiresAt ?? metadata?.expiresOn ?? metadata?.expires_on ?? metadata?.expires;
  if (!raw) return null;
  const value = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? `${raw}T23:59:59.999Z` : String(raw);
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function eatDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
}

/** True when this stage was already sent for this document (admin or driver copy). */
async function alreadySent(where: Record<string, unknown>, documentId: number, stage: Stage): Promise<boolean> {
  try {
    const found = await prisma.notification.findFirst({
      where: {
        ...where,
        AND: [
          // MySQL JSON path syntax.
          { meta: { path: "$.licenceAlert", equals: KIND } as any },
          { meta: { path: "$.documentId", equals: documentId } as any },
          { meta: { path: "$.stage", equals: stage } as any },
        ],
      } as any,
      select: { id: true },
    });
    return Boolean(found);
  } catch {
    // Without a reliable check, sending nothing beats sending every few hours.
    return true;
  }
}

async function tick(io?: Server) {
  const now = Date.now();
  const docs = await prisma.userDocument.findMany({
    where: { type: { in: LICENCE_TYPES }, url: { not: null } } as any,
    orderBy: { id: "desc" },
    select: {
      id: true,
      userId: true,
      status: true,
      metadata: true,
      user: { select: { id: true, name: true, role: true, kycStatus: true, suspendedAt: true, isDisabled: true } as any },
    },
    take: 5000,
  } as any);

  // Only each driver's latest licence counts: a newer upload replaces the old one.
  const seen = new Set<number>();
  for (const doc of docs as any[]) {
    const userId = Number(doc.userId);
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);

    const user = doc.user;
    if (!user || String(user.role).toUpperCase() !== "DRIVER") continue;
    if (String(user.kycStatus).toUpperCase() !== "APPROVED_KYC" || user.suspendedAt || user.isDisabled) continue;
    // A licence still waiting on a check is already in front of admins.
    if (String(doc.status).toUpperCase() !== "APPROVED") continue;

    const expiresAt = parseExpiry(doc.metadata);
    if (!expiresAt) continue;
    const daysLeft = Math.ceil((expiresAt.getTime() - now) / MS_PER_DAY);
    const stage: Stage | null = daysLeft <= 0 ? "expired" : daysLeft <= WARN_DAYS ? "expiring" : null;
    if (!stage) continue;
    // Long-expired licences were already reported when they expired.
    if (daysLeft < -7) continue;

    const documentId = Number(doc.id);
    const dateText = eatDate(expiresAt);
    const firstName = String(user.name ?? "").trim().split(/\s+/)[0] || "";

    // The driver
    if (!(await alreadySent({ userId, ownerId: null }, documentId, stage))) {
      const title = stage === "expired" ? "Your driving licence has expired" : "Your driving licence expires soon";
      const body = stage === "expired"
        ? `${firstName ? `${firstName}, your` : "Your"} driving licence expired on ${dateText} (EAT). Upload your renewed licence to keep taking trips.`
        : `${firstName ? `${firstName}, your` : "Your"} driving licence expires on ${dateText} (EAT), in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}. Upload the renewed licence before then so your trips are not paused.`;
      try {
        const n = await prisma.notification.create({
          data: { userId, title, body, unread: true, type: "compliance", meta: { licenceAlert: KIND, documentId, stage, daysLeft } } as any,
          select: { id: true },
        });
        io?.to(`user:${userId}`).emit("notification:new", { id: n.id, title, type: "compliance" });
        io?.to(`driver:${userId}`).emit("notification:new", { id: n.id, title, type: "compliance" });
      } catch (e) {
        console.warn("[driver-licence-expiry] driver notice failed", e);
      }
    }

    // The admins
    if (!(await alreadySent({ userId: null, ownerId: null }, documentId, stage))) {
      await notifyAdmins("driver_licence_expiry", {
        licenceAlert: KIND,
        documentId,
        stage,
        daysLeft,
        driverName: user.name || `Driver ${userId}`,
        expiresOn: dateText,
        href: "/admin/drivers/vetting",
      }).catch(() => undefined);
    }
  }
}

export function startDriverLicenceExpiryReminders({ io, intervalMs = 6 * 60 * 60 * 1000 }: { io?: Server; intervalMs?: number } = {}) {
  if ((global as any).__driverLicenceExpiryRemindersStarted) return;
  (global as any).__driverLicenceExpiryRemindersStarted = true;
  const run = async () => {
    try {
      await tick(io);
    } catch (e) {
      console.warn("[driver-licence-expiry] tick failed", e);
    }
  };
  void run();
  setInterval(() => void run(), intervalMs);
}
