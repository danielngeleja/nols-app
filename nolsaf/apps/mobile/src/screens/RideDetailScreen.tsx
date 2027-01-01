import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import { ArrowLeft, BedDouble, Bus, CarFront, Clock3, Headset, MapPin, Navigation, Plane, RotateCw, Route as RouteIcon, Ship, Train, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Image, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { MAP_STYLE } from "../near/mapView";
import { useAuth } from "../auth";
import { AmountText, AppText, DriverSearch, LoadProblem, PageLoading, SafeScreen, ShareTripButton, useRideWatch } from "../components";
import { MapCredit } from "../components/MapCredit";
import { rideFrom, rideTo, Way } from "../components/RideCard";
import { RideDriver } from "../components/RideDriver";
import { env } from "../lib/env";
import { RootStackParamList } from "../navigation/types";
import { placeName } from "../properties/placeWords";
import { fetchRideDetail, listStage, onTheWay, rideAt, type RideDetail, rideEnd, type RideFact, rideFacts, rideIsComing, rideMoves, rideTime, rideUntil, rideWhen, rideWords } from "../transport";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "RideDetail">;

const ARRIVALS: Record<string, typeof Plane> = { FLIGHT: Plane, BUS: Bus, TRAIN: Train, FERRY: Ship };
const FACTS: Record<RideFact["kind"], typeof Plane> = { car: CarFront, arrival: Plane, meet: MapPin, trip: Clock3 };
const PAID: Record<string, string> = { PAID: "Paid", REFUNDED: "Refunded", UNPAID: "Not paid", PENDING: "Not paid", FAILED: "Not paid" };
const HALF_HOUR = 30 * 60_000;
const EDGE = spacing[4];

export function RideDetailScreen({ route, navigation }: Props) {
  const { token } = useAuth();
  const { width } = useWindowDimensions();
  const rideKey = route.params?.ref || route.params?.id;
  const [ride, setRide] = useState<RideDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noMap, setNoMap] = useState(false);
  const [seen, setSeen] = useState(0);
  const [checking, setChecking] = useState(false);
  const [missed, setMissed] = useState(false);

  const take = useCallback((next: RideDetail) => {
    setRide(next);
    setSeen(Date.now());
    setMissed(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!token) return setError("Please sign in to view this ride.");
      take(await fetchRideDetail(token, rideKey));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load ride details.");
    } finally {
      setLoading(false);
    }
  }, [rideKey, take, token]);

  useEffect(() => { void load(); }, [load]);

  // Come back to after paying: the ride may have moved on.
  useEffect(() => navigation.addListener("focus", () => {
    if (token) fetchRideDetail(token, rideKey).then(take).catch(() => undefined);
  }), [navigation, rideKey, take, token]);

  const ask = useCallback(() => (token ? fetchRideDetail(token, rideKey) : Promise.resolve(null)), [rideKey, token]);
  useRideWatch(ride, ask, take);

  // Planned or late: a driver can still come, only not from one moment to the next, so once a minute is enough.
  const waiting = Boolean(ride && !ride.driver && rideIsComing(ride));
  const slow = waiting && ride ? !rideMoves(listStage(ride)) : false;
  useFocusEffect(useCallback(() => {
    if (!slow) return;
    let open = true;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") ask().then((next) => { if (open && next) take(next); }).catch(() => undefined);
    }, 60_000);
    return () => { open = false; clearInterval(timer); };
  }, [ask, slow, take]));

  async function checkAgain() {
    setChecking(true);
    try {
      const next = await ask();
      if (next) take(next);
    } catch {
      setMissed(true);
    } finally {
      setChecking(false);
    }
  }

  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("MyRides"));
  const head = (word: string, strong = false) => (
    <View style={styles.head}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} onPress={back} style={({ pressed }) => [styles.back, pressed && styles.dim]}>
        <ArrowLeft color={colors.ink} size={22} />
      </Pressable>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>Your ride</AppText>
      {word ? <AppText variant="label" weight="semiBold" tone={strong ? "primary" : "muted"}>{word}</AppText> : null}
    </View>
  );

  if (!ride) {
    return (
      <SafeScreen padded={false} contentStyle={styles.page}>
        {head("")}
        {loading ? <PageLoading label="Loading your ride" /> : <LoadProblem what="Your ride" message={error || "Ride not found."} onRetry={() => void load()} />}
      </SafeScreen>
    );
  }

  const at = rideAt(ride);
  const stage = listStage(ride);
  const coming = rideIsComing(ride);
  const going = coming && onTheWay(ride);
  const end = rideEnd(ride);
  const paid = String(ride.paymentStatus || "").toUpperCase();
  const words = going ? { title: "You are on the way", line: "Have a good trip to your stay." } : rideWords(stage, at - Date.now() > HALF_HOUR);
  // Its time passed and nobody closed it. Someone who paid must be able to ask.
  const unsettled = !coming && end.kind === "passed";
  const facts = rideFacts(ride);

  const { fromLatitude: fLat, fromLongitude: fLng, toLatitude: tLat, toLongitude: tLng } = ride;
  const placed = fLat != null && fLng != null && tLat != null && tLng != null;
  const mapWidth = Math.min(640, Math.round(width - EDGE * 2));
  const mapHeight = Math.round(mapWidth * 0.46);
  const map = placed && env.mapboxToken && !noMap
    ? `${MAP_STYLE}/pin-s+45aa99(${fLng},${fLat}),pin-s+014e47(${tLng},${tLat})/auto/${mapWidth}x${mapHeight}@2x?padding=44&attribution=false&logo=false&access_token=${encodeURIComponent(env.mapboxToken)}`
    : null;
  const directions = () => {
    const url = Platform.OS === "ios"
      ? `http://maps.apple.com/?saddr=${fLat},${fLng}&daddr=${tLat},${tLng}`
      : `https://www.google.com/maps/dir/?api=1&origin=${fLat},${fLng}&destination=${tLat},${tLng}`;
    Linking.openURL(url).catch(() => undefined);
  };
  const area = [ride.property?.regionName, ride.property?.district].map((name) => placeName(name ?? "")).filter((name, i, all) => name && all.indexOf(name) === i).join(", ");

  return (
    <SafeScreen padded={false} contentStyle={styles.page}>
      {head(going ? "On the way" : coming ? rideUntil(at) : end.words, coming || end.kind === "done")}

      <View>
        <AppText variant="title" weight="bold">{rideWhen(at)}</AppText>
        {map ? (
          <View style={styles.mapWrap}>
            <Image source={{ uri: map }} onError={() => setNoMap(true)} accessibilityLabel="Map from the pickup to your stay" style={[styles.map, { height: mapHeight }]} resizeMode="cover" />
            <MapCredit />
          </View>
        ) : null}
        <View style={styles.road}>
          <View style={styles.line} />
          <View style={styles.stop}>
            <View style={styles.mark}><View style={styles.start} /></View>
            <AppText variant="bodySmall" tone="muted" style={styles.flex}>{rideFrom(ride)}</AppText>
          </View>
          <View style={styles.stop}>
            <View style={styles.mark}><View style={styles.stay}><BedDouble color={colors.white} size={14} /></View></View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">{rideTo(ride)}</AppText>
              {area ? <AppText variant="caption" tone="muted">{area}</AppText> : null}
            </View>
          </View>
        </View>
      </View>

      {ride.driver ? <RideDriver driver={ride.driver} onHelp={() => navigation.navigate("SafetyCenter")} coming={coming} line={coming ? words.line : end.kind === "done" ? "Drove you on this ride." : "Was your driver for this ride."} />
        : coming ? (
          <View>
            <DriverSearch ride={ride} />
            <View style={styles.check}>
              <AppText accessibilityLiveRegion="polite" variant="caption" tone="muted" style={styles.flex}>{missed ? "We could not check. Look at your internet." : `Checked at ${rideTime(new Date(seen).toISOString())} EAT`}</AppText>
              <Pressable accessibilityRole="button" accessibilityState={{ busy: checking }} disabled={checking} hitSlop={8} onPress={() => void checkAgain()} style={({ pressed }) => [styles.again, (pressed || checking) && styles.dim]}>
                <RotateCw color={colors.primary} size={15} />
                <AppText variant="label" weight="semiBold" tone="primary">{checking ? "Checking" : "Check again"}</AppText>
              </Pressable>
            </View>
          </View>
        ) : null}

      {coming && stage === "unpaid" ? <View style={styles.ways}><Way Icon={Wallet} name="Pay for the ride" strong onPress={() => navigation.navigate("RidePayment", { id: ride.id, ref: route.params?.ref })} /></View> : null}
      {coming && stage === "late" ? <View style={styles.ways}><Way Icon={Headset} name="Get help" strong onPress={() => navigation.navigate("SafetyCenter")} /></View> : null}

      {coming ? (
        <View style={styles.ways}>
          {placed ? <Way Icon={Navigation} name="Directions" onPress={directions} /> : null}
          <View style={styles.flex}><ShareTripButton serviceKind="RIDE" serviceId={ride.id} compact /></View>
        </View>
      ) : null}

      {unsettled ? (
        <View style={styles.note}>
          <AppText variant="bodySmall" weight="bold">{ride.driver ? "This ride was not closed" : "No driver was recorded"}</AppText>
          <AppText variant="label" tone="muted">{paid === "PAID" ? "You paid for this ride. If it did not happen, tell us and we will look into it." : "If something went wrong with this ride, tell us."}</AppText>
          <View style={[styles.ways, styles.help]}><Way Icon={Headset} name="Get help" onPress={() => navigation.navigate("SafetyCenter")} /></View>
        </View>
      ) : null}

      <View style={styles.list}>
        {facts.map((fact) => {
          const Icon = fact.kind === "arrival" ? ARRIVALS[String(ride.arrivalType).toUpperCase()] ?? RouteIcon : FACTS[fact.kind];
          return (
            <View key={fact.kind} style={styles.fact}>
              <Icon color={colors.primary} size={18} />
              <AppText variant="bodySmall" style={styles.flex}>{fact.words}</AppText>
            </View>
          );
        })}
        <View style={[styles.fact, styles.fare]}>
          <Wallet color={colors.primary} size={18} />
          <AppText variant="bodySmall" style={styles.flex}>{PAID[paid] ?? "Fare"}</AppText>
          {ride.amount != null ? <AmountText amount={ride.amount} currency={ride.currency || "TZS"} variant="body" weight="bold" /> : <AppText variant="label" tone="muted">Not set yet</AppText>}
        </View>
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing[4], paddingHorizontal: EDGE, paddingTop: spacing[2], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.55 },
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  back: { width: 36, height: 44, justifyContent: "center" },
  mapWrap: { gap: 4, marginTop: spacing[3] },
  map: { width: "100%", borderRadius: 10, backgroundColor: colors.brand[50] },
  road: { gap: spacing[3], marginTop: spacing[3] },
  line: { position: "absolute", left: 12, top: 14, bottom: 26, width: 2, backgroundColor: colors.brand[200] },
  stop: { minHeight: 26, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  mark: { width: 26, height: 26, alignItems: "center", justifyContent: "center" },
  start: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.card },
  stay: { width: 26, height: 26, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  check: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: spacing[2], marginTop: 4 },
  again: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6 },
  ways: { flexDirection: "row", alignItems: "stretch", gap: spacing[2] },
  note: { gap: 2, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  help: { marginTop: spacing[3] },
  list: { borderTopWidth: 1, borderColor: colors.brand[100] },
  fact: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2] },
  fare: { borderTopWidth: 1, borderColor: colors.brand[100] }
});
