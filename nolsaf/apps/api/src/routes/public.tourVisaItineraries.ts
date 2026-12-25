import { Router } from "express";
import { prisma } from "@nolsaf/prisma";
import { rateLimitWithRedis as rateLimit } from "../lib/redisRateLimitStore.js";
import { parseTourVisaVerificationToken } from "../lib/tourVisaVerification.js";
import { buildVisaItineraryModel } from "../lib/tourVisaItinerary.js";

const router = Router();

const verifyLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { ok: false, error: "Too many verification attempts. Please wait a moment and try again." },
});

router.get("/:token", verifyLimiter, async (req, res) => {
  try {
    const bookingId = parseTourVisaVerificationToken(req.params.token);
    if (!bookingId) return res.status(404).json({ verified: false, error: "Document not found" });

    const booking = await prisma.tourBooking.findUnique({
      where: { id: bookingId },
      select: {
        bookingCode: true,
        title: true,
        destination: true,
        startDate: true,
        endDate: true,
        travelerCount: true,
        guestName: true,
        nationality: true,
        status: true,
        paymentStatus: true,
        operatorSnapshot: true,
        packageSnapshot: true,
        metadata: true,
        // Names and nationalities only; travel document numbers never leave the printed copy.
        travelers: { where: { status: "ACTIVE" }, select: { fullName: true, nationality: true }, orderBy: { createdAt: "asc" } },
        _count: { select: { cases: { where: { status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW", "ELIGIBLE"] } } } } },
      },
    });
    const paid = booking && ["PAID", "APPROVED", "DISBURSED", "SETTLED"].includes(String(booking.paymentStatus || "").toUpperCase());
    if (!booking || !paid) return res.status(404).json({ verified: false, error: "Document not found" });

    const status = String(booking.status || "").toUpperCase();
    const documentStatus = ["CANCELED", "CANCELLED", "REFUNDED"].includes(status)
      ? "CANCELLED"
      : booking._count.cases > 0
        ? "UNDER_REVIEW"
        : "VERIFIED";
    const operator = booking.operatorSnapshot && typeof booking.operatorSnapshot === "object" && !Array.isArray(booking.operatorSnapshot)
      ? booking.operatorSnapshot as Record<string, any>
      : {};

    res.setHeader("Cache-Control", "no-store");
    return res.json({
      // An open case still means the booking exists; the page says it is under review.
      verified: documentStatus !== "CANCELLED",
      documentStatus,
      documentNumber: `NLSAF-VI-${String(booking.bookingCode || "").replace(/^TOUR-/i, "")}`,
      bookingCode: booking.bookingCode,
      title: booking.title,
      destination: booking.destination,
      startDate: booking.startDate,
      endDate: booking.endDate,
      travelerCount: booking.travelerCount,
      leadTraveller: booking.guestName,
      nationality: booking.nationality,
      operatorName: String(operator.companyName || operator.name || "NoLSAF tour operator"),
      travellers: booking.travelers.map((t) => ({ name: t.fullName, nationality: t.nationality || null })),
      // The same resolved dates the printed PDF shows, so they can be compared.
      ...(() => {
        const model = buildVisaItineraryModel({
          bookingCode: String(booking.bookingCode || ""),
          title: booking.title || "",
          startDate: booking.startDate,
          endDate: booking.endDate,
          travelerCount: booking.travelerCount,
          guestName: booking.guestName,
          nationality: booking.nationality,
          travellers: booking.travelers,
          packageSnapshot: booking.packageSnapshot,
          metadata: booking.metadata,
        });
        return { arrival: model.arrival, departure: model.departure, departurePlanned: model.departureDerived, duration: model.duration, documentTitle: model.documentTitle };
      })(),
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("GET /public/tour-visa-itineraries/:token error:", error);
    return res.status(500).json({ verified: false, error: "Verification is temporarily unavailable" });
  }
});

export default router;
