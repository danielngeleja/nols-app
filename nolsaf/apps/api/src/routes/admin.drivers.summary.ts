import { Router } from "express";
import type { RequestHandler } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { prisma } from "@nolsaf/prisma";

export const router = Router();
router.use(requireAuth as unknown as RequestHandler, requireRole("ADMIN") as unknown as RequestHandler);

/** GET /admin/drivers/summary */
router.get("/", async (_req, res) => {
  try {
    let totalDrivers = 0;
    let activeDrivers = 0;
    let suspendedDrivers = 0;
    let tripsPendingReconciliation = 0;
    
    try {
      totalDrivers = await prisma.user.count({ where: { role: "DRIVER" } });
    } catch (e: any) {
      console.warn("Error counting total drivers:", e);
    }
    
    try {
      activeDrivers = await prisma.user.count({ where: { role: "DRIVER", suspendedAt: null } });
    } catch (e: any) {
      // If suspendedAt field doesn't exist, assume all drivers are active
      console.warn("Error counting active drivers (suspendedAt field may not exist):", e);
      activeDrivers = totalDrivers;
    }
    
    try {
      suspendedDrivers = await prisma.user.count({ where: { role: "DRIVER", suspendedAt: { not: null } } });
    } catch (e: any) {
      console.warn("Error counting suspended drivers:", e);
      suspendedDrivers = 0;
    }

    // Trips pending reconciliation: completed trips that are not marked as paid.
    // This aligns with the Admin Home “Trips pending reconciliation” KPI.
    try {
      if (!prisma.transportBooking) {
        console.warn("TransportBooking model not found in Prisma client. Run 'npx prisma generate' to regenerate.");
        tripsPendingReconciliation = 0;
      } else {
        tripsPendingReconciliation = await prisma.transportBooking.count({
          where: {
            status: "COMPLETED",
            OR: [{ paymentStatus: "PENDING" }, { paymentStatus: null }, { paymentStatus: { not: "PAID" } }],
          },
        });
      }
    } catch (e: any) {
      console.warn("Error counting trips pending reconciliation:", e?.message || e);
      tripsPendingReconciliation = 0;
    }

    // top bookings (driver with most transport bookings)
    // Use TransportBooking model which has driverId field
    let topBookings = 0;
    try {
      // Check if transportBooking exists in Prisma client
      if (!prisma.transportBooking) {
        console.warn("TransportBooking model not found in Prisma client. Run 'npx prisma generate' to regenerate.");
        topBookings = 0;
      } else {
        // Get all transport bookings with drivers and count manually
        const transportBookings = await prisma.transportBooking.findMany({
          where: { 
            driverId: { not: null } 
          },
          select: { driverId: true },
        });
        
        const driverCounts = new Map<number, number>();
        transportBookings.forEach(tb => {
          if (tb.driverId) {
            driverCounts.set(tb.driverId, (driverCounts.get(tb.driverId) || 0) + 1);
          }
        });
        
        if (driverCounts.size > 0) {
          const counts = Array.from(driverCounts.values());
          topBookings = Math.max(...counts);
        }
      }
    } catch (e: any) {
      console.warn("Error calculating top bookings from TransportBooking:", e?.message || e);
      topBookings = 0;
    }

    // Get booking performance breakdown based on TransportBooking counts
    let bookingPerformance: { high: number; medium: number; low: number; none: number } = { high: 0, medium: 0, low: 0, none: 0 };
    try {
      // Check if transportBooking exists in Prisma client
      if (!prisma.transportBooking) {
        console.warn("TransportBooking model not found in Prisma client. Run 'npx prisma generate' to regenerate.");
        bookingPerformance = { high: 0, medium: 0, low: 0, none: totalDrivers };
      } else {
        // Get transport booking counts per driver
        const transportBookings = await prisma.transportBooking.findMany({
          where: { 
            driverId: { not: null } 
          },
          select: { driverId: true },
        });
        
        const bookingCounts = new Map<number, number>();
        transportBookings.forEach(tb => {
          if (tb.driverId) {
            bookingCounts.set(tb.driverId, (bookingCounts.get(tb.driverId) || 0) + 1);
          }
        });
        
        // Get all drivers and categorize by booking count
        const allDrivers = await prisma.user.findMany({
          where: { role: "DRIVER" },
          select: { id: true },
        });
        
        allDrivers.forEach(driver => {
          const count = bookingCounts.get(driver.id) || 0;
          if (count >= 50) bookingPerformance.high++;
          else if (count >= 10) bookingPerformance.medium++;
          else if (count > 0) bookingPerformance.low++;
          else bookingPerformance.none++;
        });
      }
    } catch (e: any) {
      console.warn("Error calculating booking performance from TransportBooking:", e?.message || e);
      // Fallback: all drivers in "none" category
      bookingPerformance = { high: 0, medium: 0, low: 0, none: totalDrivers };
    }

    let recentDrivers: any[] = [];
    try {
      recentDrivers = await prisma.user.findMany({
        where: { role: "DRIVER" },
        select: { id: true, name: true, email: true, phone: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      });
    } catch (e: any) {
      console.warn("Error fetching recent drivers:", e);
      recentDrivers = [];
    }

    // ---- What the dashboard acts on: the review pipeline, trip health, licences, leaders.
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();

    // Review pipeline, one bucket per driver.
    const pipeline = { notSubmitted: 0, inReview: 0, changesRequested: 0, changesSent: 0, approved: 0, rejected: 0, revoked: 0 };
    let vipDrivers = 0;
    try {
      const drivers = await prisma.user.findMany({
        where: { role: "DRIVER" },
        select: { kycStatus: true, kycFieldApprovals: true, suspendedAt: true, isVipDriver: true } as any,
      });
      for (const d of drivers as any[]) {
        if (d.isVipDriver) vipDrivers++;
        const approvals = d.kycFieldApprovals && typeof d.kycFieldApprovals === "object" ? (d.kycFieldApprovals as Record<string, string>) : {};
        const flagged = Object.values(approvals).some((v) => v === "flagged");
        const status = String(d.kycStatus ?? "").toUpperCase();
        if (d.suspendedAt) pipeline.revoked++;
        else if (status === "APPROVED_KYC") pipeline.approved++;
        else if (status === "REJECTED_KYC") pipeline.rejected++;
        else if (status === "PENDING_KYC" && flagged) pipeline.changesRequested++;
        else if (status === "PENDING_KYC" && Object.keys(approvals).length > 0) pipeline.changesSent++;
        else if (status === "PENDING_KYC") pipeline.inReview++;
        else pipeline.notSubmitted++;
      }
    } catch (e: any) {
      console.warn("Error building driver pipeline:", e?.message || e);
    }

    // Trips over the last 7 days, plus what is moving right now.
    const trips = { completed7d: 0, driverCancelled7d: 0, inProgress: 0, unassignedUpcoming: 0, daily: [] as Array<{ day: string; completed: number; cancelled: number }> };
    try {
      const since = new Date(now - 7 * DAY);
      const recent = await prisma.transportBooking.findMany({
        where: { updatedAt: { gte: since }, status: { in: ["COMPLETED", "CANCELED"] } },
        select: { status: true, updatedAt: true, notes: true },
      });
      const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
      const days = new Map<string, { completed: number; cancelled: number }>();
      for (let i = 6; i >= 0; i--) days.set(dayKey(new Date(now - i * DAY)), { completed: 0, cancelled: 0 });
      for (const t of recent) {
        const bucket = days.get(dayKey(new Date(t.updatedAt)));
        if (t.status === "COMPLETED") {
          trips.completed7d++;
          if (bucket) bucket.completed++;
        } else if (String(t.notes ?? "").includes("Driver cancelled")) {
          trips.driverCancelled7d++;
          if (bucket) bucket.cancelled++;
        }
      }
      trips.daily = Array.from(days.entries()).map(([day, v]) => ({ day, ...v }));
      trips.inProgress = await prisma.transportBooking.count({ where: { status: "IN_PROGRESS" } });
      trips.unassignedUpcoming = await prisma.transportBooking.count({
        where: { driverId: null, status: { in: ["PENDING", "CONFIRMED"] }, scheduledDate: { gte: new Date(now) } } as any,
      });
    } catch (e: any) {
      console.warn("Error building trip health:", e?.message || e);
    }

    // Approved drivers whose latest approved licence runs out within 30 days.
    let licences: Array<{ name: string; daysLeft: number; expiresOn: string }> = [];
    try {
      const docs = await prisma.userDocument.findMany({
        where: { type: { in: ["DRIVER_LICENSE", "DRIVING_LICENSE", "DRIVER_LICENCE", "DRIVING_LICENCE", "LICENSE"] }, url: { not: null } } as any,
        orderBy: { id: "desc" },
        select: { userId: true, status: true, metadata: true, user: { select: { name: true, role: true, kycStatus: true, suspendedAt: true } as any } },
        take: 5000,
      } as any);
      const seen = new Set<number>();
      for (const doc of docs as any[]) {
        if (seen.has(doc.userId)) continue;
        seen.add(doc.userId);
        const u = doc.user;
        if (!u || String(u.role).toUpperCase() !== "DRIVER" || String(u.kycStatus).toUpperCase() !== "APPROVED_KYC" || u.suspendedAt) continue;
        const raw = doc.metadata?.expiresAt ?? doc.metadata?.expiresOn;
        if (!raw) continue;
        const exp = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? `${raw}T23:59:59.999Z` : String(raw));
        if (!Number.isFinite(exp.getTime())) continue;
        const daysLeft = Math.ceil((exp.getTime() - now) / DAY);
        if (daysLeft > 30) continue;
        licences.push({
          name: u.name || "Driver",
          daysLeft,
          expiresOn: exp.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }),
        });
      }
      licences = licences.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 6);
    } catch (e: any) {
      console.warn("Error building licence watch:", e?.message || e);
    }

    // Busiest drivers over 30 days: completed trips, with rating.
    let leaders: Array<{ name: string; trips: number; rating: number | null; vip: boolean }> = [];
    try {
      const done = await prisma.transportBooking.findMany({
        where: { status: "COMPLETED", driverId: { not: null }, updatedAt: { gte: new Date(now - 30 * DAY) } },
        select: { driverId: true },
      });
      const counts = new Map<number, number>();
      for (const t of done) if (t.driverId) counts.set(t.driverId, (counts.get(t.driverId) || 0) + 1);
      const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (top.length) {
        const people = await prisma.user.findMany({
          where: { id: { in: top.map(([id]) => id) } },
          select: { id: true, name: true, rating: true, isVipDriver: true } as any,
        });
        const byId = new Map((people as any[]).map((p) => [p.id, p]));
        leaders = top.map(([id, n]) => {
          const p: any = byId.get(id);
          return { name: p?.name || "Driver", trips: n, rating: p?.rating != null ? Number(p.rating) : null, vip: Boolean(p?.isVipDriver) };
        });
      }
    } catch (e: any) {
      console.warn("Error building driver leaders:", e?.message || e);
    }

    // Newest sign-ups carry their review stage, so the list says what to do next.
    try {
      const withStage = await prisma.user.findMany({
        where: { role: "DRIVER" },
        select: { id: true, name: true, createdAt: true, kycStatus: true, suspendedAt: true, vehicleType: true, region: true } as any,
        orderBy: { createdAt: "desc" },
        take: 6,
      });
      recentDrivers = (withStage as any[]).map((d) => ({
        name: d.name || "Unnamed driver",
        createdAt: d.createdAt,
        kycStatus: d.kycStatus ?? null,
        revoked: Boolean(d.suspendedAt),
        vehicleType: d.vehicleType ?? null,
        region: d.region ?? null,
      }));
    } catch (e: any) {
      console.warn("Error fetching recent drivers with stage:", e?.message || e);
    }

    res.json({
      totalDrivers,
      activeDrivers,
      suspendedDrivers,
      tripsPendingReconciliation,
      topBookings,
      recentDrivers,
      bookingPerformance,
      pipeline,
      vipDrivers,
      trips,
      licences,
      leaders,
    });
  } catch (err: any) {
    console.error("admin.drivers.summary error", err);
    console.error("Error details:", {
      message: err?.message,
      code: err?.code,
      stack: err?.stack,
    });
    res.status(500).json({ 
      error: "failed",
      message: err?.message || "Internal server error",
      details: process.env.NODE_ENV === 'development' ? err?.stack : undefined
    });
  }
});

export default router;
