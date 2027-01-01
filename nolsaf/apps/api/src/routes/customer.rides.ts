import { Router } from "express";
import type { RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth.js";
import { limitTransportBooking } from "../middleware/rateLimit.js";
import { customerRecordReference, isCustomerBookingReference, matchesCustomerBookingReference } from "../lib/customerBookingReference.js";
import { AddedRide, addedRideRef, addedRideSchema, lastRideTry, payableRide, planAddedRide, RideAddonError } from "../lib/rideAddon.js";
import { findOwnRide } from "../lib/rideOwner.js";
import { sanitizeText } from "../lib/sanitize.js";
import { getTransportAvailability } from "../lib/serviceAvailability.js";
import { generateTransportTripCode } from "../lib/tripCode.js";

export const router = Router();
router.use(requireAuth as RequestHandler);

/**
 * GET /api/customer/rides
 * Get all transportation/ride bookings for the authenticated customer
 * Query params: status, page, pageSize
 */
router.get("/", async (req, res) => {
  try {
    const userId = (req as AuthedRequest).user!.id;
    const { status, page = "1", pageSize = "20" } = req.query as any;
    
    // Note: This assumes you have a TransportBooking or similar model
    // Adjust based on your actual schema
    const where: any = { userId };
    if (status) {
      where.status = String(status);
    }

    const pageNum = Number(page);
    const pageSizeNum = Number(pageSize);
    const skip = (pageNum - 1) * pageSizeNum;

    // Fetch transport bookings
    let rides: any[] = [];
    let total = 0;

    try {
      const [items, count] = await Promise.all([
        prisma.transportBooking.findMany({
          where,
          select: {
            id: true,
            scheduledDate: true,
            pickupTime: true,
            dropoffTime: true,
            fromRegion: true,
            fromDistrict: true,
            fromWard: true,
            fromAddress: true,
            toRegion: true,
            toDistrict: true,
            toWard: true,
            toAddress: true,
            status: true,
            amount: true,
            currency: true,
            paymentStatus: true,
            rating: true,
            createdAt: true,
            driver: {
              select: {
                id: true,
                name: true,
                phone: true,
                email: true,
              },
            },
            property: {
              select: {
                id: true,
                title: true,
                regionName: true,
                district: true,
                city: true,
              },
            },
          },
          orderBy: { scheduledDate: "desc" },
          skip,
          take: pageSizeNum,
        }),
        prisma.transportBooking.count({ where }),
      ]);

      rides = items.map((ride: any) => {
        const scheduledDate = new Date(ride.scheduledDate || ride.createdAt);
        const now = new Date();
        const isValid = scheduledDate >= now && ride.status !== "CANCELED" && ride.status !== "COMPLETED";

        return {
          id: ride.id,
          rideReference: customerRecordReference("ride", ride.id),
          scheduledDate: ride.scheduledDate || ride.createdAt,
          pickupTime: ride.pickupTime || null,
          dropoffTime: ride.dropoffTime || null,
          fromRegion: ride.fromRegion || null,
          fromDistrict: ride.fromDistrict || null,
          fromWard: ride.fromWard || null,
          fromAddress: ride.fromAddress || null,
          toRegion: ride.toRegion || ride.property?.regionName || null,
          toDistrict: ride.toDistrict || ride.property?.district || null,
          toWard: ride.toWard || null,
          toAddress: ride.toAddress || ride.property?.title || null,
          driver: ride.driver,
          property: ride.property,
          status: ride.status,
          amount: ride.amount || null,
          currency: ride.currency || null,
          paymentStatus: ride.paymentStatus || null,
          rating: ride.rating || null,
          isValid,
          createdAt: ride.createdAt,
        };
      });

      total = count;
    } catch (error: any) {
      console.error("Failed to fetch transport bookings:", error);
      // Return empty results on error
    }

    return res.json({
      items: rides,
      total,
      page: pageNum,
      pageSize: pageSizeNum,
    });
  } catch (error: any) {
    console.error("GET /customer/rides error:", error);
    return res.status(500).json({ error: "Failed to fetch rides" });
  }
});

async function ownStay(reference: string, userId: number) {
  let id = /^\d{1,9}$/.test(reference) ? Number(reference) : 0;
  if (!id && isCustomerBookingReference(reference)) {
    const own = await prisma.booking.findMany({ where: { userId }, select: { id: true } });
    id = own.find((booking) => matchesCustomerBookingReference(reference, booking.id))?.id ?? 0;
  }
  if (!id) return null;
  const stay = await prisma.booking.findUnique({ where: { id }, select: {
    id: true, userId: true, status: true, checkIn: true, checkOut: true, propertyId: true,
    property: { select: { title: true, latitude: true, longitude: true, regionName: true, district: true, ward: true } },
  } });
  return stay?.userId === userId ? stay : null;
}

/** The ride as the guest asked for it, still unpaid. Asking again changes the unpaid one, so a stay never collects several. */
async function saveAddedRide(stay: NonNullable<Awaited<ReturnType<typeof ownStay>>>, userId: number, ask: AddedRide, plan: { amount: number; at: Date }) {
  const planned = ask.transportPickupMode === "arrival", text = (value?: string | null) => (value ? sanitizeText(value) : null);
  const place = [stay.property?.title, stay.property?.ward, stay.property?.district, stay.property?.regionName].map((part) => sanitizeText(String(part || ""))).filter(Boolean).join(" - ");
  const data = {
    scheduledDate: plan.at, vehicleType: ask.transportVehicleType, amount: plan.amount, currency: "TZS",
    fromLatitude: ask.transportOriginLat, fromLongitude: ask.transportOriginLng, fromAddress: sanitizeText(ask.transportOriginAddress),
    toLatitude: stay.property!.latitude, toLongitude: stay.property!.longitude, toAddress: place.slice(0, 255) || null,
    arrivalType: planned ? ask.arrivalType! : null, arrivalNumber: planned ? text(ask.arrivalNumber) : null, arrivalTime: planned ? plan.at : null, pickupLocation: planned ? text(ask.pickupLocation) : null,
  };
  const paymentRef = addedRideRef(stay.id);
  const unpaid = await prisma.transportBooking.findFirst({ where: { userId, paymentRef, status: "PAYMENT_PENDING" }, orderBy: { id: "desc" }, select: { id: true } });
  if (unpaid) {
    const last = await lastRideTry(unpaid.id);
    if (last?.status === "PENDING" && last.createdAt.getTime() > Date.now() - 5 * 60_000) throw new RideAddonError("You are paying for a ride right now. Finish that first, or try again in 5 minutes.", 409, "ride_being_paid");
    // Only while still unpaid: a payment may land between the look above and this write.
    const changed = await prisma.transportBooking.updateMany({ where: { id: unpaid.id, status: "PAYMENT_PENDING" }, data });
    if (changed.count) return unpaid.id;
    throw new RideAddonError("Your ride was just paid.", 409, "already_paid");
  }
  for (let again = 0; ; again++) {
    try {
      const ride = await prisma.transportBooking.create({
        data: { ...data, ...generateTransportTripCode(), userId, propertyId: stay.propertyId, status: "PAYMENT_PENDING", paymentStatus: "UNPAID", paymentRef, numberOfPassengers: null },
        select: { id: true },
      });
      return ride.id;
    } catch (error: any) {
      if (error?.code !== "P2002" || again >= 4) throw error; // The trip code was taken: draw another.
    }
  }
}

/** POST /api/customer/rides: a ride for a stay that is already paid. It is charged on its own, and drivers are asked after that. */
router.post("/", limitTransportBooking, async (req, res) => {
  try {
    const userId = (req as AuthedRequest).user!.id, parsed = addedRideSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Some ride details are missing.", details: parsed.error.issues.map((issue) => ({ path: issue.path, message: issue.message })) });
    const stay = await ownStay(parsed.data.booking, userId);
    if (!stay) return res.status(404).json({ error: "Booking not found" });
    const gate = await getTransportAvailability(stay.property ?? {});
    if (!gate.enabled) return res.status(400).json({ error: gate.reason || "We have no rides here yet." });
    const plan = planAddedRide(stay, parsed.data), id = await saveAddedRide(stay, userId, parsed.data, plan);
    return res.status(201).json({ id, rideReference: customerRecordReference("ride", id), amount: plan.amount, currency: "TZS" });
  } catch (error: any) {
    if (error instanceof RideAddonError) return res.status(error.status).json({ error: error.message, code: error.code });
    console.error("POST /customer/rides error:", error?.message ?? error);
    return res.status(500).json({ error: "We could not save your ride. Please try again." });
  }
});

/** GET /api/customer/rides/:ref/payment: what is owed for a ride, and where the last try to pay it stands. */
router.get("/:ref/payment", async (req, res) => {
  try {
    const ride = await findOwnRide(String(req.params.ref), (req as AuthedRequest).user!.id);
    if (!ride) return res.status(404).json({ error: "Ride not found" });
    const paid = ride.paymentStatus === "PAID";
    let problem: string | null = null;
    if (!paid) { try { payableRide(ride); } catch (error) { if (!(error instanceof RideAddonError)) throw error; problem = error.message; } }
    const last = paid ? null : await lastRideTry(ride.id);
    return res.json({ paid, lastTry: last?.status ?? null, triedAt: last?.createdAt ?? null, problem, amount: Number(ride.amount ?? 0), currency: ride.currency || "TZS", stay: ride.property?.title ?? null });
  } catch (error: any) {
    console.error("GET /customer/rides/:ref/payment error:", error?.message ?? error);
    return res.status(500).json({ error: "We could not check this payment." });
  }
});

export default router;
