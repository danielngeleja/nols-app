import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CarFront } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, AppState, Easing, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppText, CustomerBottomNav, LoadProblem, PageLoading, SafeScreen, StateView } from "../components";
import { PastRide } from "../components/PastRide";
import { RideCard } from "../components/RideCard";
import { useReducedMotion } from "../lib/useReducedMotion";
import { RootStackParamList } from "../navigation/types";
import { fetchMyRides, listStage, rideAt, type RideListItem, rideMonth, rideMoves, splitRides } from "../transport";
import { colors, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyRides">;
type Side = "coming" | "past";

const PAGE = 50;
const EVERY = 15_000;

export function MyRidesScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [items, setItems] = useState<RideListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState<"idle" | "loading" | "failed">("idle");
  const [side, setSide] = useState<Side | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const turn = useRef(0);
  const pages = useRef(1);

  /** `quiet` keeps what is on screen when the answer does not come. */
  const load = useCallback(async (quiet = false) => {
    const mine = ++turn.current;
    if (!token) {
      setError("Please sign in to view your rides.");
      return;
    }
    if (!quiet) setError(null);
    try {
      const first = await fetchMyRides(token, { page: 1, pageSize: PAGE });
      if (mine !== turn.current) return;
      const fresh = first.items ?? [];
      const ids = new Set(fresh.map((ride) => ride.id));
      setItems((old) => pages.current > 1 ? [...fresh, ...old.slice(PAGE).filter((ride) => !ids.has(ride.id))] : fresh);
      setTotal(first.total ?? fresh.length);
      setNow(Date.now());
      setError(null);
      setReady(true);
    } catch (e) {
      if (mine === turn.current && !quiet) setError(e instanceof Error ? e.message : "Failed to load rides.");
    }
  }, [token]);

  // Opened, or come back to after paying or adding a ride.
  const opened = useRef(false);
  useFocusEffect(useCallback(() => {
    void load(opened.current);
    opened.current = true;
  }, [load]));

  const { coming, past } = useMemo(() => splitRides(items, now), [items, now]);

  // While a driver is being looked for, the page asks again by itself; for planned and late rides once a minute.
  const looking = coming.some((ride) => rideMoves(listStage(ride, now)));
  const waiting = coming.some((ride) => !ride.driver);
  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      if (waiting) void load(true);
      else setNow(Date.now());
    }, looking ? EVERY : 60_000);
    return () => clearInterval(timer);
  }, [load, looking, waiting]));

  async function loadMore() {
    if (!token || more === "loading" || items.length >= total) return;
    setMore("loading");
    try {
      const next = await fetchMyRides(token, { page: pages.current + 1, pageSize: PAGE });
      pages.current += 1;
      setItems((old) => {
        const ids = new Set(old.map((ride) => ride.id));
        return [...old, ...(next.items ?? []).filter((ride) => !ids.has(ride.id))];
      });
      setMore("idle");
    } catch {
      setMore("failed");
    }
  }

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  // Opens on what is ahead; with nothing ahead, on the rides already made.
  const shown: Side = side ?? (coming.length || !past.length ? "coming" : "past");
  const list = shown === "coming" ? coming : past;
  const openRide = (ride: RideListItem) => navigation.navigate("RideDetail", { id: ride.id, ref: ride.rideReference });

  return (
    <View style={styles.root}>
      <SafeScreen scroll={false} padded={false} contentStyle={styles.flex}>
        <View style={styles.head}>
          <AppText accessibilityRole="header" variant="title" weight="bold">My Rides</AppText>
          {ready && items.length ? <Sides value={shown} onChange={setSide} coming={coming.length} past={Math.max(past.length, total - coming.length)} /> : null}
        </View>

        {!ready && !error ? (
          <View style={styles.wait}><PageLoading label="Loading your rides" /></View>
        ) : !ready ? (
          <View style={styles.wait}><LoadProblem what="Your rides" message={error} onRetry={() => void load()} /></View>
        ) : (
          <FlatList
            key={shown}
            data={list}
            keyExtractor={(ride) => String(ride.id)}
            renderItem={({ item: ride, index }) => {
              if (shown === "coming") {
                return (
                  <View style={styles.card}>
                    <RideCard ride={ride} first={index === 0} onOpen={() => openRide(ride)} onHelp={() => navigation.navigate("SafetyCenter")}
                      onPay={() => navigation.navigate("RidePayment", { id: ride.id, ref: ride.rideReference })} />
                  </View>
                );
              }
              const month = rideMonth(rideAt(ride));
              const before = index ? rideMonth(rideAt(past[index - 1])) : null;
              const after = past[index + 1];
              return <PastRide ride={ride} month={month !== before ? month : null} last={!after || rideMonth(rideAt(after)) !== month} onOpen={() => openRide(ride)} />;
            }}
            style={styles.flex}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} colors={[colors.primary]} />}
            onEndReachedThreshold={0.4}
            onEndReached={() => { if (more === "idle") void loadMore(); }}
            ListHeaderComponent={error ? <LoadProblem slim what="Your rides" onRetry={() => void load()} /> : null}
            ListFooterComponent={more === "loading" ? <ActivityIndicator accessibilityLabel="Loading more rides" color={colors.primary} />
              : more === "failed" ? <LoadProblem slim what="More rides" onRetry={() => void loadMore()} /> : null}
            ListEmptyComponent={shown === "past" ? (
              <StateView Icon={CarFront} title="No past rides" message="Rides you have made show here." />
            ) : (
              <StateView Icon={CarFront} title={items.length ? "No ride ahead" : "No rides yet"}
                message={items.length ? "Open a stay you booked to add a ride to it." : "A ride brings you to a stay you have booked."}
                actionLabel={items.length ? "See my stays" : "Find a stay"}
                onAction={() => (items.length ? navigation.navigate("MyBookings") : navigation.navigate("VerifiedStays"))} />
            )}
          />
        )}
      </SafeScreen>

      <CustomerBottomNav active="MyRides" />
    </View>
  );
}

/** Coming and past on one line; the green part glides to the one chosen. */
function Sides({ value, onChange, coming, past }: { value: Side; onChange: (side: Side) => void; coming: number; past: number }) {
  const still = useReducedMotion();
  const at = useRef(new Animated.Value(value === "past" ? 1 : 0)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const move = Animated.timing(at, { toValue: value === "past" ? 1 : 0, duration: still ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [at, still, value]);
  const tabs: Array<{ key: Side; name: string; count: number }> = [{ key: "coming", name: "Coming", count: coming }, { key: "past", name: "Past", count: past }];
  return (
    <View style={styles.sides} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {tabs.map(({ key, name, count }) => {
        const on = key === value;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${name}, ${count}`} onPress={() => onChange(key)} style={({ pressed }) => [styles.side, pressed && styles.dim]}>
            <AppText variant="bodySmall" weight={on ? "bold" : "medium"} tone={on ? "primary" : "muted"}>{name}</AppText>
            <AppText variant="label" weight="semiBold" tone={on ? "primary" : "soft"}>{count}</AppText>
          </Pressable>
        );
      })}
      <Animated.View pointerEvents="none" style={[styles.line, { transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, width / 2] }) }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  head: { paddingHorizontal: spacing[4], paddingTop: spacing[4] },
  sides: { flexDirection: "row", marginTop: spacing[2], borderBottomWidth: 1, borderColor: colors.brand[100] },
  side: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  dim: { opacity: 0.55 },
  line: { position: "absolute", left: 0, bottom: -1, width: "50%", height: 2, backgroundColor: colors.primary },
  wait: { flex: 1, justifyContent: "center", paddingHorizontal: spacing[4] },
  list: { flexGrow: 1, paddingHorizontal: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[8] },
  card: { marginBottom: spacing[3] }
});
