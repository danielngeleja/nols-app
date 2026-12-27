import { Router, type Request, type Response } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth.js";
import {
  customerRecordReference,
  isCustomerRecordReference,
  matchesCustomerRecordReference,
} from "../lib/customerBookingReference.js";
import { buildDriverVerificationCode } from "../lib/driverVerificationCode.js";

export const router = Router();

/**
 * POST /api/transport-bookings: closed. It took rides nobody could pay for, so no driver was
 * ever asked, and it believed the user id it was sent. Rides for a booked stay are made at
 * POST /api/customer/rides. Older app versions still call this and show the sentence below.
 */
router.post("/", (_req: Request, res: Response) => {
  res.status(410).json({ error: "Please update the NoLSAF app to add a ride. You can also add one when you book a stay.", code: "APP_UPDATE_NEEDED" });
});

/**
 * GET /api/transport-bookings/:id
 * Get transport booking details (requires auth - driver, passenger, or admin)
 */
router.get("/:id", requireAuth as RequestHandler, (async (req: AuthedRequest, res: Response) => {
  try {
    const user = req.user!;
    const requestedId = String(req.params.id || "").trim();
    let bookingId = /^\d+$/.test(requestedId) ? Number(requestedId) : NaN;

    if (isCustomerRecordReference(requestedId, "ride")) {
      const candidates = await prisma.transportBooking.findMany({
        where: { userId: user.id },
        select: { id: true },
      });
      bookingId = candidates.find(({ id }) => matchesCustomerRecordReference(requestedId, "ride", id))?.id ?? NaN;
    }

    if (!Number.isFinite(bookingId)) {
      res.status(400).json({ error: "Invalid booking ID" });
      return;
    }

    const booking = await prisma.transportBooking.findUnique({
      where: { id: bookingId },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        driver: {
          select: {
            id: true, name: true, email: true, phone: true,
            avatarUrl: true,
            plateNumber: true,
            vehiclePlate: true,
            vehicleType: true,
            vehicleMake: true,
            rating: true,
            isVipDriver: true,
            operationArea: true,
            district: true,
            region: true,
          },
        },
        property: { select: { id: true, title: true, regionName: true, district: true } },
      },
    });

    if (!booking) {
      res.status(404).json({ error: "Transport booking not found" });
      return;
    }

    // Verify user has access
    const isPassenger = booking.userId === user.id;
    const isDriver = booking.driverId === user.id;
    const isAdmin = user.role === "ADMIN";

    if (!isPassenger && !isDriver && !isAdmin) {
      res.status(403).json({ error: "Unauthorized" });
      return;
    }

    res.json({
      id: booking.id,
      rideReference: customerRecordReference("ride", booking.id),
      status: booking.status,
      vehicleType: booking.vehicleType,
      scheduledDate: booking.scheduledDate,
      pickupTime: booking.pickupTime,
      dropoffTime: booking.dropoffTime,
      fromAddress: booking.fromAddress,
      fromLatitude: booking.fromLatitude,
      fromLongitude: booking.fromLongitude,
      toAddress: booking.toAddress,
      toLatitude: booking.toLatitude,
      toLongitude: booking.toLongitude,
      amount: booking.amount,
      currency: booking.currency,
      arrivalType: booking.arrivalType,
      arrivalNumber: booking.arrivalNumber,
      transportCompany: booking.transportCompany,
      arrivalTime: booking.arrivalTime,
      pickupLocation: booking.pickupLocation,
      numberOfPassengers: booking.numberOfPassengers,
      notes: booking.notes,
      user: booking.user,
      // The assigned driver carries the same ID printed on their own NoLSAF
      // driver card, so the passenger can check it before getting in.
      driver: booking.driver
        ? {
            ...booking.driver,
            verificationCode: (() => {
              try {
                return buildDriverVerificationCode(booking.driver.id);
              } catch {
                return null;
              }
            })(),
          }
        : null,
      property: booking.property,
      paymentStatus: booking.paymentStatus,
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
    });
  } catch (error: any) {
    console.error("GET /transport-bookings/:id error:", error);
    res.status(500).json({ error: "Failed to fetch transport booking" });
  }
}) as RequestHandler);

export default router;

