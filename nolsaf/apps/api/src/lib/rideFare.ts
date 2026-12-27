/*
 * What a ride to a stay costs. The price a guest is charged at booking and the
 * price Twiga quotes both come from here.
 */
export type TransportVehicleType = "BODA" | "BAJAJI" | "CAR" | "XL" | "PREMIUM";

export type VehiclePricingConfig = {
  baseFare: number;
  perKmRate: number;
  perMinuteRate: number;
  averageSpeedKmh: number;
};

type Point = { latitude: number; longitude: number };

const TRANSPORT_PRICING: Record<TransportVehicleType, VehiclePricingConfig> = {
  BODA: { baseFare: 1500, perKmRate: 350, perMinuteRate: 35, averageSpeedKmh: 35 },
  BAJAJI: { baseFare: 1800, perKmRate: 420, perMinuteRate: 40, averageSpeedKmh: 28 },
  CAR: { baseFare: 2000, perKmRate: 500, perMinuteRate: 50, averageSpeedKmh: 30 },
  XL: { baseFare: 2500, perKmRate: 650, perMinuteRate: 60, averageSpeedKmh: 30 },
  // Premium: exceptional service tier
  PREMIUM: { baseFare: 5000, perKmRate: 1200, perMinuteRate: 80, averageSpeedKmh: 30 },
};

/** The booking page prices no ride longer than this (MAX_RIDE_KM in booking/confirm). */
export const MAX_RIDE_KM = 150;

export function getTransportPricing(vehicleType: TransportVehicleType): VehiclePricingConfig {
  return TRANSPORT_PRICING[vehicleType] || TRANSPORT_PRICING.CAR;
}

export function estimateTravelTimeForVehicle(distanceKm: number, vehicleType: TransportVehicleType): number {
  const averageSpeedKmh = getTransportPricing(vehicleType).averageSpeedKmh || 30;
  return Math.max(5, Math.ceil((distanceKm / averageSpeedKmh) * 60));
}

const toRadians = (degrees: number) => degrees * (Math.PI / 180);

/** Kilometres between two points (Haversine). */
export function calculateDistance(origin: Point, destination: Point): number {
  const dLat = toRadians(destination.latitude - origin.latitude);
  const dLon = toRadians(destination.longitude - origin.longitude);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(origin.latitude)) * Math.cos(toRadians(destination.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

/** The fare outside busy hours. */
export function usualFare(distanceKm: number, vehicleType: TransportVehicleType): number {
  const cfg = getTransportPricing(vehicleType);
  return Math.ceil(cfg.baseFare + distanceKm * cfg.perKmRate + estimateTravelTimeForVehicle(distanceKm, vehicleType) * cfg.perMinuteRate);
}

function calculateSurgeMultiplier(hourOfDay: number, dayOfWeek: number): number {
  const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
  const isMorningRush = hourOfDay >= 7 && hourOfDay < 9;
  const isEveningRush = hourOfDay >= 17 && hourOfDay < 19;

  if (isWeekday && (isMorningRush || isEveningRush)) return 1.2;
  if (!isWeekday && hourOfDay >= 18 && hourOfDay < 22) return 1.15;
  return 1.0;
}

function getPricingTimeParts(date: Date, timeZone = "Africa/Dar_es_Salaam"): { hour: number; dayOfWeek: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const rawHour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "Sun";
  const dayOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);

  return {
    hour: Number.isFinite(rawHour) ? rawHour % 24 : 0,
    dayOfWeek: dayOfWeek >= 0 ? dayOfWeek : 0,
  };
}

/** What a ride costs at a given moment: busy hours cost more. Charged at booking and for a ride added later. */
export function rideFareAt(distanceKm: number, vehicleType: TransportVehicleType, at: Date): number {
  const cfg = getTransportPricing(vehicleType);
  const { hour, dayOfWeek } = getPricingTimeParts(at);
  const usual = cfg.baseFare + distanceKm * cfg.perKmRate + estimateTravelTimeForVehicle(distanceKm, vehicleType) * cfg.perMinuteRate;
  return Math.max(cfg.baseFare, Math.ceil(usual * calculateSurgeMultiplier(hour, dayOfWeek)));
}
