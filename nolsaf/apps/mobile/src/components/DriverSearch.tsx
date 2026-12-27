import { useFocusEffect } from "@react-navigation/native";
import { CalendarCheck, Car, Headset, Phone, Search, UserCheck, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { barDay } from "../properties/stayBar";
import { colors, radius, spacing } from "../theme";
import { eatDay, fetchMyRides, fetchRideDetail, type RideDetail, rideFor, rideMoves, type RideStage, rideStage, rideWords } from "../transport";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";
import { SearchPulse } from "./RideNow";

const EVERY = 10_000;
const ICONS = { looking: Search, team: Headset, planned: CalendarCheck, unpaid: Wallet, late: Headset, driver: UserCheck, over: Car } satisfies Record<RideStage, unknown>;

/** Asks again every few seconds while a driver is being looked for and the page is open. */
export function useRideWatch(ride: RideDetail | null, ask: () => Promise<RideDetail | null>, onRide: (ride: RideDetail) => void) {
  const moves = ride ? rideMoves(rideStage(ride)) : false;
  useFocusEffect(useCallback(() => {
    if (!moves) return;
    let open = true;
    let busy = false;
    const timer = setInterval(() => {
      if (busy || AppState.currentState !== "active") return;
      busy = true;
      // A missed answer changes nothing on screen; the next one comes soon.
      ask().then((next) => { if (open && next) onRide(next); }).catch(() => undefined).finally(() => { busy = false; });
    }, EVERY);
    return () => {
      open = false;
      clearInterval(timer);
    };
  }, [ask, moves, onRide]));
}

/** Where the search for a driver stands, in one sentence, and the driver once there is one. */
export function DriverSearch({ ride, onOpen }: { ride: RideDetail; onOpen?: () => void }) {
  const stage = rideStage(ride);
  const words = rideWords(stage, Boolean(ride.arrivalType));
  const Icon = ICONS[stage];
  const { driver } = ride;
  const at = ride.scheduledDate ? new Date(ride.scheduledDate) : null;
  const when = at && ride.arrivalType && !Number.isNaN(at.getTime())
    ? `${barDay(eatDay(at.getTime()))}, ${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }).format(at)} EAT` : "";
  const car = driver ? [driver.vehicleMake || driver.vehicleType, driver.plateNumber || driver.vehiclePlate].filter(Boolean).join(", ") : "";
  return (
    <AppCard>
      <View style={styles.row}>
        {driver?.avatarUrl
          ? <Image source={{ uri: driver.avatarUrl }} style={styles.face} accessibilityIgnoresInvertColors />
          : <SearchPulse on={rideMoves(stage)} size={44}><Icon color={colors.white} size={20} /></SearchPulse>}
        <View accessibilityLiveRegion="polite" style={styles.words}>
          <AppText variant="body" weight="bold">{words.title}</AppText>
          <AppText variant="label" tone="muted">{driver ? [driver.name, car].filter(Boolean).join("\n") : words.line}</AppText>
          {driver ? <AppText variant="label" tone="muted">{words.line}</AppText> : null}
          {when ? <AppText variant="label" weight="semiBold" tone="primary">{when}</AppText> : null}
        </View>
      </View>
      {driver?.phone || onOpen ? (
        <View style={styles.ways}>
          {driver?.phone ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Call ${driver.name || "your driver"}`} onPress={() => void Linking.openURL(`tel:${driver.phone}`).catch(() => undefined)} style={({ pressed }) => [styles.way, styles.call, pressed && styles.pressed]}>
              <Phone color={colors.white} size={16} />
              <AppText variant="label" weight="semiBold" tone="inverse">Call</AppText>
            </Pressable>
          ) : null}
          {onOpen ? (
            <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.way, pressed && styles.pressed]}>
              <AppText variant="label" weight="semiBold" tone="primary">See the ride</AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </AppCard>
  );
}

type AfterProps = { token: string; stay: { propertyId: number; checkIn: string; checkOut: string }; onOpen: (ride: { id: number; ref?: string | null }) => void };

/** After paying for a stay with a ride: finds that ride and follows the search. */
export function RideAfterPaying({ token, stay, onOpen }: AfterProps) {
  const [key, setKey] = useState<{ id: number; ref?: string | null } | null>(null);
  const [ride, setRide] = useState<RideDetail | null>(null);
  const { propertyId, checkIn, checkOut } = stay;

  const ask = useCallback(() => (key ? fetchRideDetail(token, key.ref || key.id) : Promise.resolve(null)), [key, token]);
  useRideWatch(ride, ask, setRide);

  useEffect(() => {
    let open = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The ride is handed to drivers moments after the payment, so its first answer may still say "not paid".
    const look = async (left: number) => {
      try {
        const found = rideFor({ propertyId, checkIn, checkOut }, (await fetchMyRides(token, { pageSize: 50 })).items);
        if (!open) return;
        if (found) {
          const detail = await fetchRideDetail(token, found.rideReference || found.id);
          if (!open) return;
          setKey({ id: found.id, ref: found.rideReference });
          if (rideStage(detail) !== "unpaid" || left === 0) return setRide(detail);
        }
      } catch {
        // Nothing is shown until we know; the ride is always in My Bookings.
      }
      if (open && left > 0) timer = setTimeout(() => void look(left - 1), 4000);
    };
    void look(5);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [checkIn, checkOut, propertyId, token]);

  return ride && key ? <DriverSearch ride={ride} onOpen={() => onOpen(key)} /> : null;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  face: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.brand[50] },
  words: { flex: 1, minWidth: 0, gap: 2 },
  ways: { flexDirection: "row", gap: spacing[2], marginTop: spacing[3] },
  way: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[4], borderRadius: radius.md, backgroundColor: colors.brand[50] },
  call: { backgroundColor: colors.primary },
  pressed: { opacity: 0.6 }
});
