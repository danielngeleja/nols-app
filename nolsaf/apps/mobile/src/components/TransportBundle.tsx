import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { CreateBookingInput } from "../bookings";
import { detectCurrentLocation, type DeviceLocation, LOCATION_OFF } from "../lib/location";
import { colors, spacing } from "../theme";
import { arrivalDays, arrivalTimes, calculateFarePreview, eatDay, eatMoment, outOfReach, placesInReach, RIDE_STOPS, type TransportVehicleType, usePickupPoints, type RideStart } from "../transport";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";
import { PickupPickerSheet } from "./PickupPickerSheet";
import { RideNow } from "./RideNow";
import { RideIcon, RideSlide } from "./RideSlide";
import { type RidePlan, RideSteps } from "./RideSteps";

/** What the bundle reports up to the booking review screen. */
export type TransportSelection = {
  include: boolean;
  /** Ride fare to add to the total (0 when not included). */
  fare: number;
  /** Ride fare before any peak-time adjustment. */
  fareSubtotal: number;
  surgeMultiplier: number;
  surgeAmount: number;
  /** True when the selection is complete enough to submit. */
  ready: boolean;
  /** Fields to merge into the create-booking request. */
  fields: Partial<CreateBookingInput>;
};

const NO_RIDE: TransportSelection = { include: false, fare: 0, fareSubtotal: 0, surgeMultiplier: 1, surgeAmount: 0, ready: true, fields: {} };

type Props = {
  destination: { latitude: number; longitude: number } | null;
  currency: string;
  /** Booking check-in (YYYY-MM-DD): the ride is offered from this day on. */
  defaultArrivalDate?: string;
  /** Admin/area gate: when false, the ride add-on is not offered here. */
  available?: boolean;
  /** Why the ride add-on is unavailable, shown softly to the guest. */
  unavailableReason?: string | null;
  /** Where the guest already said the ride starts. */
  way?: RideStart;
  /** Writes an amount the way the rest of the page does. */
  format: (amount: number) => string;
  onChange: (selection: TransportSelection) => void;
};

/** A ride to the stay: slide to a vehicle, then where, when and where to meet, or right now. */
export function TransportBundle({ destination, currency, defaultArrivalDate = "", available = true, unavailableReason, way, format, onChange }: Props) {
  const [vehicle, setVehicle] = useState<TransportVehicleType | null>(null);
  const [plan, setPlan] = useState<RidePlan>({ placeId: "", day: "", time: "", meet: "", number: "" });
  const [later, setLater] = useState(Boolean(way && way !== "here"));
  const [spot, setSpot] = useState<DeviceLocation | null>(null);
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<"off" | "failed" | null>(null);
  const [choosing, setChoosing] = useState(false);
  /** Busy hours cost more, so the price of a ride now follows the clock. */
  const [clock, setClock] = useState(() => Date.now());

  // If the area gate closes (or loads after mount), never keep the ride selected.
  useEffect(() => { if (!available) setVehicle(null); }, [available]);
  useEffect(() => {
    if (!vehicle) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [vehicle]);

  const lat = destination?.latitude ?? null;
  const lng = destination?.longitude ?? null;
  const stay = useMemo(() => (lat != null && lng != null ? { latitude: lat, longitude: lng } : null), [lat, lng]);
  const { points } = usePickupPoints();
  const places = useMemo(() => placesInReach(points, stay), [points, stay]);

  const today = eatDay(clock);
  // Someone who arrives another day is never asked about "now".
  const canNow = defaultArrivalDate === today;
  const now = canNow && (!later || !places.length);

  // The day follows the stay dates until another day is touched.
  const firstDay = arrivalDays(defaultArrivalDate, "", today, 1)[0];
  useEffect(() => setPlan((old) => ({ ...old, day: firstDay, time: "" })), [firstDay]);

  const place = places.find((point) => point.id === plan.placeId) ?? null;
  const origin = now ? spot : place ? { latitude: place.lat, longitude: place.lng, address: place.shortLabel } : null;
  const far = outOfReach(origin, stay);
  const moment = now ? null : eatMoment(plan.day, plan.time);
  const timed = !now && arrivalTimes(plan.day, clock).includes(plan.time);
  const meet = plan.meet.trim();
  const ready = !vehicle || Boolean(origin && !far && (now ? !finding : timed && meet));

  // The server charges by the arrival time, and by the present time for a ride now.
  const pricedAt = now ? clock : moment?.getTime() ?? null;
  const fare = useMemo(
    () => calculateFarePreview(origin, stay, vehicle ?? "CAR", currency, new Date(pricedAt ?? 0), pricedAt != null),
    [origin?.latitude, origin?.longitude, stay, vehicle, currency, pricedAt]
  );

  const selection = useMemo<TransportSelection>(() => {
    if (!vehicle) return NO_RIDE;
    if (!origin || far) return { ...NO_RIDE, include: true, ready: false };
    return {
      include: true,
      fare: fare.total,
      fareSubtotal: fare.subtotal,
      surgeMultiplier: fare.surgeMultiplier,
      surgeAmount: fare.surgeAmount,
      ready,
      fields: {
        includeTransport: true,
        transportPickupMode: now ? "current" : "arrival",
        transportVehicleType: vehicle,
        transportOriginLat: origin.latitude,
        transportOriginLng: origin.longitude,
        transportOriginAddress: origin.address,
        transportFare: fare.total,
        ...(!now && place ? { arrivalType: place.arrivalType, arrivalNumber: plan.number.trim() || null, pickupLocation: meet || null, arrivalTime: moment?.toISOString() ?? null } : {})
      }
    };
  }, [vehicle, origin?.latitude, origin?.longitude, origin?.address, far, fare, ready, now, place, plan.number, meet, moment?.getTime()]);

  useEffect(() => onChange(selection), [onChange, selection]);

  const find = useCallback(async () => {
    setProblem(null);
    setFinding(true);
    try {
      setSpot(await detectCurrentLocation());
    } catch (error) {
      setSpot(null);
      setProblem((error as { code?: string } | null)?.code === LOCATION_OFF ? "off" : "failed");
    } finally {
      setFinding(false);
    }
  }, []);

  if (!available) {
    return (
      <AppCard>
        <View style={styles.top}>
          <RideIcon type="CAR" color={colors.softText} size={20} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="semiBold">No rides here yet</AppText>
            <AppText variant="label" tone="muted">{unavailableReason || "You can still book the stay."}</AppText>
          </View>
        </View>
      </AppCard>
    );
  }

  const room = RIDE_STOPS.find((stop) => stop.type === vehicle)?.room;
  const nowhere = !now && !places.length;
  return (
    <AppCard>
      <View style={styles.top}>
        <View style={styles.flex}>
          <AppText accessibilityRole="header" variant="body" weight="bold">Need a ride to the stay?</AppText>
          <AppText variant="label" tone="muted">{vehicle ? room : "Slide to a vehicle"}</AppText>
        </View>
        {vehicle && !far && !nowhere ? (
          <View style={styles.price}>
            {origin ? null : <AppText variant="caption" tone="muted">from</AppText>}
            <AppText variant="body" weight="bold" tone="primary" numberOfLines={1}>+ {format(fare.total)}</AppText>
          </View>
        ) : null}
      </View>

      <View style={styles.slide}><RideSlide value={vehicle} onChange={setVehicle} /></View>

      {vehicle ? (
        <View style={styles.more}>
          {canNow && places.length ? (
            <View accessibilityRole="tablist" style={styles.tabs}>
              <Tab name="Now" on={now} onPress={() => setLater(false)} />
              <Tab name="Later today" on={!now} onPress={() => setLater(true)} />
            </View>
          ) : null}
          {now ? (
            <RideNow spot={spot} finding={finding} problem={problem} far={far} minutes={fare.estimatedMinutes} onFind={() => void find()} onChoose={() => setChoosing(true)} />
          ) : nowhere ? (
            <AppText variant="label" tone="muted">We have no airport, bus stand or port close enough to this stay. Slide back to No ride to book the stay.</AppText>
          ) : (
            <RideSteps plan={plan} onPlan={setPlan} places={places} measured={Boolean(stay)} checkIn={defaultArrivalDate} way={way === "here" ? undefined : way} />
          )}
          {origin && fare.approximate ? <AppText variant="caption" tone="muted">Final fare confirmed by your driver.</AppText> : null}
        </View>
      ) : null}

      <PickupPickerSheet
        visible={choosing}
        selectedId={null}
        points={places}
        title="Where are you now?"
        subtitle="Choose the place closest to you"
        onClose={() => setChoosing(false)}
        onSelect={(point) => { setProblem(null); setSpot({ latitude: point.lat, longitude: point.lng, address: point.shortLabel }); }}
      />
    </AppCard>
  );
}

function Tab({ name, on, onPress }: { name: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.tab, on && styles.tabOn]}>
      <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"}>{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  price: { alignItems: "flex-end" },
  slide: { marginTop: spacing[3] },
  more: { marginTop: spacing[3], paddingTop: spacing[3], gap: spacing[3], borderTopWidth: 1, borderColor: colors.brand[50] },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.brand[100] },
  tab: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[4], borderBottomWidth: 2, borderColor: "transparent", marginBottom: -1 },
  tabOn: { borderColor: colors.primary }
});
