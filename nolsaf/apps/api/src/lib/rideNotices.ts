import { prisma } from "@nolsaf/prisma";
import { customerRecordReference } from "./customerBookingReference.js";
import { publishUserNotification } from "./notifications.js";

const HALF_HOUR = 30 * 60_000;
const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });

/** found: the first driver. changed: another one instead. lost: taken off, and a new one is being chosen. */
export type DriverNews = "found" | "changed" | "lost";

export function driverNews(news: DriverNews, ride: { scheduledDate: Date | null; name?: string | null; plate?: string | null }, now = Date.now()): { title: string; body: string } {
  if (news === "lost") return { title: "We are choosing another driver", body: "The first driver can no longer come. Your ride is still booked, and you do not need to do anything." };
  const who = [ride.name?.trim() || "Your driver", ride.plate?.trim() ? `plate ${ride.plate.trim()}` : ""].filter(Boolean).join(", ");
  const at = ride.scheduledDate?.getTime() ?? NaN;
  const when = Number.isNaN(at) ? "picks you up" : at - now > HALF_HOUR ? `picks you up on ${day.format(at).replace(",", "")}, ${time.format(at)} EAT` : "is coming to pick you up";
  return { title: news === "changed" ? "Your ride has a new driver" : "Your driver is ready", body: `${who}${ride.plate?.trim() ? "," : ""} ${when}. Open the ride to call them.` };
}

/** Tells the guest about their driver, in the inbox and on their phone. Never breaks what was just done. */
export async function tellGuestDriver(rideId: number, news: DriverNews): Promise<void> {
  try {
    const ride = await prisma.transportBooking.findUnique({
      where: { id: rideId },
      select: { id: true, userId: true, status: true, scheduledDate: true, driver: { select: { name: true, plateNumber: true, vehiclePlate: true } } },
    });
    if (!ride?.userId || (news === "lost") !== !ride.driver) return;
    const reference = customerRecordReference("ride", ride.id);
    const words = driverNews(news, { scheduledDate: ride.scheduledDate, name: ride.driver?.name, plate: ride.driver?.plateNumber || ride.driver?.vehiclePlate });
    publishUserNotification(await prisma.notification.create({
      data: {
        userId: ride.userId, ...words, unread: true, type: "ride",
        meta: { transportBookingId: ride.id, status: ride.status, action: { screen: "RideDetail", params: { id: ride.id, ref: reference } } },
      },
    }));
    (global as any).io?.to?.(`user:${ride.userId}`)?.emit("trip:update", { id: ride.id, status: ride.status });
  } catch (error: any) {
    console.warn("[ride] the guest could not be told about the driver", error?.message || error);
  }
}
