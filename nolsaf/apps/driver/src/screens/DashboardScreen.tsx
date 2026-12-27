import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AmountText,
  AppButton,
  AppInput,
  AppStack,
  AppText,
  colors,
  radius,
  SafeScreen,
  shadows,
  spacing,
  StateView
} from "@nolsaf/native-ui";
import { AlertTriangle, Bell, Car, Info, Sparkles } from "lucide-react-native";
import * as Location from "expo-location";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { AvailabilitySwitch } from "../components/AvailabilitySwitch";
import { DriverBottomNav } from "../components/DriverBottomNav";
import { WeeklyEarningsBars } from "../components/WeeklyEarningsBars";
import { fetchAvailability, fetchDashboard, fetchGoals, fetchLocationStatus, fetchNotifications, saveGoals, sendLocationPing, setAvailability } from "../driver/driverApi";
import { DashboardResponse, DriverGoals } from "../driver/types";
import { useDriverSocket } from "../hooks/useDriverSocket";
import { stopBackgroundLocation } from "../lib/backgroundLocationTask";
import { requestTrackingSync } from "../lib/trackingSync";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Home">;

export function DashboardScreen({ navigation }: Props) {
  const { user, token } = useAuth();
  const driverId = user?.id;
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [available, setAvailableState] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [locationRefreshing, setLocationRefreshing] = useState(false);
  const [locationSync, setLocationSync] = useState<{ lastPingAt: string | null; accuracyM: number | null; error: boolean }>({ lastPingAt: null, accuracyM: null, error: false });
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [goals, setGoals] = useState<DriverGoals | null>(null);
  const [showGoalsModal, setShowGoalsModal] = useState(false);
  const [formTrips, setFormTrips] = useState("");
  const [formMoney, setFormMoney] = useState("");
  const [formMoneyUrgent, setFormMoneyUrgent] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!token || !driverId) {
        setError("Please sign in to view your dashboard.");
        setLoading(false);
        return;
      }
      if (mode === "refresh") setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [dashboardData, availabilityData, notificationsData, locationData] = await Promise.all([
          fetchDashboard(token),
          fetchAvailability(token),
          fetchNotifications(token, "unread").catch(() => ({ totalUnread: 0 })),
          fetchLocationStatus(token, driverId).catch(() => null)
        ]);
        setDashboard(dashboardData);
        setAvailableState(availabilityData.available);
        setUnreadCount(notificationsData.totalUnread ?? 0);
        setLocationSync({ lastPingAt: locationData?.lastPingAt ?? null, accuracyM: locationData?.accuracyM ?? null, error: !locationData });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load your dashboard.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, driverId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!token || !driverId || !available) return;
    let mounted = true;
    const refresh = () => fetchLocationStatus(token, driverId)
      .then((result) => { if (mounted) setLocationSync({ lastPingAt: result.lastPingAt, accuracyM: result.accuracyM, error: false }); })
      .catch(() => { if (mounted) setLocationSync((current) => ({ ...current, error: true })); });
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") void refresh(); });
    return () => { mounted = false; clearInterval(timer); appState.remove(); };
  }, [token, driverId, available]);

  useDriverSocket({
    "driver:availability:update": () => {
      if (!token) return;
      fetchAvailability(token)
        .then((res) => setAvailableState(res.available))
        .catch(() => {});
    }
  });

  useEffect(() => {
    if (!token) return;
    fetchGoals(token)
      .then((res) => { if (res.goals) setGoals(res.goals); })
      .catch(() => {});
  }, [token]);

  function openGoalsModal() {
    setFormTrips(goals?.trips != null ? String(goals.trips) : "");
    setFormMoney(goals?.money != null ? String(goals.money) : "");
    setFormMoneyUrgent(!!goals?.moneyUrgent);
    setShowGoalsModal(true);
  }

  async function persistGoals(next: DriverGoals | null) {
    if (!token) return;
    await saveGoals(token, next);
    setGoals(next);
  }

  async function handleSaveGoals() {
    setSavingGoals(true);
    try {
      const trips = Number(formTrips);
      const money = Number(formMoney);
      const next: DriverGoals = {};
      if (Number.isFinite(trips) && trips > 0) next.trips = trips;
      if (Number.isFinite(money) && money > 0) {
        next.money = money;
        next.moneyUrgent = formMoneyUrgent;
      }
      await persistGoals(Object.keys(next).length ? next : null);
      setShowGoalsModal(false);
    } catch (error) {
      Alert.alert("Goals not saved", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSavingGoals(false);
    }
  }

  async function handleClearGoals() {
    setSavingGoals(true);
    try {
      await persistGoals(null);
      setShowGoalsModal(false);
    } catch (error) {
      Alert.alert("Goals not cleared", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setSavingGoals(false);
    }
  }

  async function sendCurrentLocation() {
    if (!token) throw new Error("Please sign in to share your location.");
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== "granted") throw new Error("Allow location so dispatch can find you.");
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const result = await sendLocationPing(token, {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracyM: position.coords.accuracy ?? undefined,
    });
    if (!result.ok) throw new Error("NoLSAF did not accept this location update.");
  }

  async function refreshLocation() {
    if (!token || !driverId || locationRefreshing) return;
    setLocationRefreshing(true);
    try {
      await sendCurrentLocation();
      const sync = await fetchLocationStatus(token, driverId);
      if (!sync.lastPingAt) throw new Error("NoLSAF has not recorded your location yet. Please try again.");
      setLocationSync({ lastPingAt: sync.lastPingAt, accuracyM: sync.accuracyM, error: false });
    } catch (error) {
      setLocationSync((current) => ({ ...current, error: true }));
      Alert.alert("Location not shared", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setLocationRefreshing(false);
    }
  }

  async function toggleAvailability(next: boolean) {
    if (!token || !driverId) return;
    setAvailabilityLoading(true);
    try {
      if (next) await sendCurrentLocation();
      const result = await setAvailability(token, next);
      const confirmed = await fetchAvailability(token);
      if (result.available !== next || confirmed.available !== next) throw new Error("Availability was not saved. Please retry.");
      setAvailableState(confirmed.available);
      requestTrackingSync();
      if (next) {
        const sync = await fetchLocationStatus(token, driverId).catch(() => null);
        setLocationSync({ lastPingAt: sync?.lastPingAt ?? null, accuracyM: sync?.accuracyM ?? null, error: !sync || !sync.lastPingAt });
      } else {
        setLocationSync({ lastPingAt: null, accuracyM: null, error: false });
      }
      if (!next) {
        await stopBackgroundLocation().catch(() => {
          Alert.alert("Location sharing", "Please restart the app to confirm location sharing has stopped.");
        });
      }
    } catch (error) {
      const latest = await fetchAvailability(token).catch(() => null);
      if (latest) setAvailableState(latest.available);
      Alert.alert("Availability not updated", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setAvailabilityLoading(false);
    }
  }

  const name = user?.fullName || user?.name || "Driver";
  const firstName = name.split(" ")[0];

  const earningsChart = dashboard?.earningsChart ?? [];
  const weeklyEarnings = earningsChart.reduce((sum, point) => sum + point.amount, 0);

  const moneyGoal = goals?.money ?? dashboard?.todayGoal ?? 0;
  const goalProgress = dashboard
    ? goals?.money
      ? Math.min(Math.round((dashboard.todayEarnings / (goals.money || 1)) * 100), 100)
      : dashboard.goalProgress
    : 0;
  const tripsGoal = goals?.trips;
  const greeting = new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening";
  const lastLocationAt = locationSync.lastPingAt ? new Date(locationSync.lastPingAt).getTime() : NaN;
  const locationAgeSeconds = Number.isFinite(lastLocationAt) ? Math.max(0, Math.floor((Date.now() - lastLocationAt) / 1000)) : null;
  const locationState = !available ? "off" : locationSync.error ? "error" : locationAgeSeconds == null ? "waiting" : locationAgeSeconds <= 120 ? "live" : "stale";
  const locationDetail = locationState === "off" ? "Location sharing paused"
    : locationState === "error" ? "Could not confirm location with NoLSAF"
    : locationState === "waiting" ? "Waiting for your first location update"
    : locationState === "stale" ? `Location not updating · last seen ${Math.ceil((locationAgeSeconds ?? 0) / 60)}m ago`
    : `Location connected · ${locationAgeSeconds! < 60 ? `${locationAgeSeconds}s` : `${Math.floor(locationAgeSeconds! / 60)}m`} ago${locationSync.accuracyM != null ? ` · ±${Math.round(locationSync.accuracyM)}m` : ""}`;

  return (
    <View style={styles.root}>
      <SafeScreen scroll={false} contentStyle={styles.content}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} colors={[colors.primary]} />}
        >
          <View style={styles.header}>
            <AppStack gap={1} style={styles.headerText}>
              <AppText variant="caption" weight="bold" style={styles.greeting}>{greeting.toUpperCase()}</AppText>
              <AppText variant="headline" weight="extraBold" numberOfLines={1}>
                {firstName}
              </AppText>
            </AppStack>
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate("Notifications")} style={styles.bellButton}>
              <Bell color={colors.ink} size={20} />
              {unreadCount > 0 ? (
                <View style={styles.badge}>
                  <AppText variant="caption" weight="bold" tone="inverse" style={styles.badgeText}>
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </AppText>
                </View>
              ) : null}
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.stateWrap}><StateView title="Loading your dashboard" message="Fetching today's activity." /></View>
          ) : error ? (
            <View style={styles.stateWrap}><StateView title="Could not load dashboard" message={error} actionLabel="Try again" onAction={() => load()} /></View>
          ) : dashboard ? (
            <View style={styles.dashboardSections}>
              <AvailabilitySwitch available={available} loading={availabilityLoading} locationState={locationState} locationDetail={locationDetail} onToggle={toggleAvailability} onRefreshLocation={refreshLocation} locationRefreshing={locationRefreshing} />
              <View style={styles.todaySummary}>
                <View style={styles.todayTop}>
                  <View style={styles.todayEarnings}><AppText variant="caption" weight="bold" style={styles.sectionEyebrow}>EARNED TODAY</AppText><AmountText amount={dashboard.todayEarnings} variant="headline" weight="extraBold" style={styles.todayAmount} /></View>
                  <View style={styles.todayRides}><AppText variant="caption" weight="bold" style={styles.sectionEyebrow}>RIDES</AppText><AppText variant="headline" weight="extraBold" style={styles.todayRideNumber}>{dashboard.todaysRides}</AppText></View>
                </View>
                <View style={styles.goalRow}>
                  {moneyGoal > 0 ? <View style={styles.goalInfo}><View style={styles.goalTrack}><View style={[styles.goalFill, { width: `${goalProgress}%` }]} /></View><AppText variant="caption" tone="muted">{goalProgress}% of {moneyGoal.toLocaleString()} TZS goal</AppText></View> : <AppText variant="caption" tone="muted">Set a goal for today's earnings</AppText>}
                  <Pressable accessibilityRole="button" onPress={openGoalsModal}><AppText variant="caption" weight="bold" tone="primary">{moneyGoal > 0 ? "Edit" : "Set goal"}</AppText></Pressable>
                </View>
                <View style={styles.todayFoot}>
                  <AppText variant="caption" tone="muted">Rating <AppText variant="caption" weight="bold">{dashboard.totalReviews ? dashboard.rating.toFixed(1) : "—"}</AppText></AppText>
                  <View style={styles.footDivider} />
                  <AppText variant="caption" tone="muted">Acceptance <AppText variant="caption" weight="bold">{dashboard.acceptanceRate}%</AppText></AppText>
                  {tripsGoal ? <><View style={styles.footDivider} /><AppText variant="caption" tone="muted">Ride goal <AppText variant="caption" weight="bold">{dashboard.todaysRides}/{tripsGoal}</AppText></AppText></> : null}
                </View>
              </View>

              <View style={styles.weekSection}>
                <View style={styles.sectionHeader}><View><AppText variant="caption" weight="bold" style={styles.sectionEyebrow}>EARNINGS TREND</AppText><AppText variant="titleSm" weight="bold">This week in motion</AppText></View><AmountText amount={weeklyEarnings} variant="bodySmall" weight="bold" /></View>
                <WeeklyEarningsBars data={dashboard.earningsChart} />
              </View>

              {dashboard.peakHours?.active ? <View style={styles.peakBanner}><Sparkles color="#b9efde" size={19} /><View style={{ flex: 1 }}><AppText variant="bodySmall" weight="bold" tone="inverse">Peak hours · {dashboard.peakHours.multiplier}× earnings</AppText><AppText variant="caption" style={styles.peakCaption}>{dashboard.peakHours.start}–{dashboard.peakHours.end} · {dashboard.peakHours.timeLeft} left</AppText></View></View> : null}

              <View style={styles.listSection}>
                <View style={styles.sectionHeader}><AppText variant="titleSm" weight="bold">Recent trips</AppText><Pressable accessibilityRole="button" onPress={() => navigation.navigate("History")}><AppText variant="caption" weight="bold" tone="primary">View all</AppText></Pressable></View>
                {dashboard.recentTrips.length === 0 ? <View style={styles.listEmpty}><Car color={colors.primary} size={20} /><AppText variant="bodySmall" tone="muted" style={{ flex: 1 }}>Your completed trips will appear here.</AppText></View> : <View style={styles.groupedList}>{dashboard.recentTrips.map((trip, index) => <View key={trip.id} style={[styles.tripRow, index > 0 && styles.groupDivider]}><View style={styles.tripIconBubble}><Car color={colors.primary} size={17} /></View><View style={styles.tripText}><AppText variant="bodySmall" weight="bold" numberOfLines={1}>{trip.from}</AppText><AppText variant="caption" tone="muted" numberOfLines={1}>to {trip.to} · {trip.time}{trip.distance !== "N/A" ? ` · ${trip.distance}` : ""}</AppText></View><AmountText amount={trip.amount} variant="caption" weight="bold" tone="primary" /></View>)}</View>}
              </View>

              {dashboard.reminders.length > 0 ? <View style={styles.listSection}><AppText variant="titleSm" weight="bold">Reminders</AppText><View style={styles.groupedList}>{dashboard.reminders.map((reminder, index) => <View key={reminder.id} style={[styles.reminderRow, index > 0 && styles.groupDivider]}>{reminder.type === "warning" ? <AlertTriangle color={colors.warning} size={18} /> : <Info color={colors.primary} size={18} />}<View style={{ flex: 1, gap: 5 }}><AppText variant="bodySmall">{reminder.message}</AppText>{reminder.action && reminder.actionLink ? <Pressable accessibilityRole="button" onPress={() => Linking.openURL(reminder.actionLink!)}><AppText variant="caption" weight="bold" tone="primary">{reminder.action}</AppText></Pressable> : null}</View></View>)}</View></View> : null}
            </View>
          ) : null}
        </ScrollView>
      </SafeScreen>
      <DriverBottomNav active="Home" />

      <Modal visible={showGoalsModal} transparent animationType="fade" onRequestClose={() => setShowGoalsModal(false)}>
        <View style={styles.goalsOverlay}>
          <View style={styles.goalsSheet}>
            <AppStack gap={4}>
              <AppText variant="title" weight="bold">
                Set your goals
              </AppText>
              <AppInput
                label="Earnings goal (TZS)"
                value={formMoney}
                onChangeText={setFormMoney}
                keyboardType="number-pad"
                placeholder={dashboard ? String(dashboard.todayGoal) : undefined}
              />
              <AppInput label="Trips goal" value={formTrips} onChangeText={setFormTrips} keyboardType="number-pad" placeholder="e.g. 10" />
              <Pressable accessibilityRole="button" onPress={() => setFormMoneyUrgent((v) => !v)} style={styles.urgentRow}>
                <View style={[styles.checkbox, formMoneyUrgent && styles.checkboxChecked]} />
                <AppText variant="bodySmall">Mark this earnings goal as urgent</AppText>
              </Pressable>
              <AppStack gap={2}>
                <AppButton title="Save goals" loading={savingGoals} onPress={handleSaveGoals} />
                <AppButton title="Clear goals" variant="ghost" onPress={handleClearGoals} />
                <AppButton title="Cancel" variant="ghost" onPress={() => setShowGoalsModal(false)} />
              </AppStack>
            </AppStack>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  content: {
    flex: 1,
    minWidth: 0
  },
  scrollContent: {
    gap: spacing[4],
    paddingBottom: spacing[8]
  },
  goalsOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(2,6,23,0.42)",
    padding: spacing[4]
  },
  goalsSheet: {
    borderRadius: radius.xl,
    backgroundColor: colors.white,
    padding: spacing[5],
    ...shadows.sheet
  },
  urgentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  headerText: {
    flexShrink: 1,
    minWidth: 0
  },
  greeting: { color: colors.primary, letterSpacing: 1.2, fontSize: 10 },
  bellButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.danger
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 12
  },
  stateWrap: {
    marginTop: spacing[2]
  },
  dashboardSections: { gap: 16 },
  sectionEyebrow: { color: colors.primary, fontSize: 10, letterSpacing: 1.1, marginBottom: 3 },
  todaySummary: { backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: "#dce9e5", paddingHorizontal: 15, paddingTop: 14, paddingBottom: 12, gap: 11 },
  todayTop: { flexDirection: "row", alignItems: "flex-end" },
  todayEarnings: { flex: 1, minWidth: 0 },
  todayAmount: { fontSize: 28, lineHeight: 34, color: colors.ink },
  todayRides: { width: 78, alignItems: "flex-end", borderLeftWidth: 1, borderLeftColor: "#e3ece9" },
  todayRideNumber: { fontSize: 27, lineHeight: 33, color: colors.ink },
  goalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  goalInfo: { flex: 1, gap: 5 },
  goalTrack: { height: 4, backgroundColor: "#dfebe7", borderRadius: 2, overflow: "hidden" },
  goalFill: { height: "100%", backgroundColor: colors.primary },
  todayFoot: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, borderTopWidth: 1, borderTopColor: "#edf2f0", paddingTop: 9 },
  footDivider: { width: 1, height: 12, backgroundColor: "#d9e5e1" },
  weekSection: { gap: 8, backgroundColor: "#f0f7f4", borderRadius: 12, padding: 14 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  peakBanner: { flexDirection: "row", alignItems: "flex-start", gap: 10, backgroundColor: "#126b62", padding: 14, borderRadius: 12 },
  peakCaption: { color: "#d1ebe6", marginTop: 3 },
  listSection: { gap: 12 },
  groupedList: { backgroundColor: colors.white, borderWidth: 1, borderColor: "#dce8e5", borderRadius: 14, paddingHorizontal: 14 },
  groupDivider: { borderTopWidth: 1, borderTopColor: "#e8efed" },
  listEmpty: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: "#edf5f3", borderRadius: 12, padding: 15 },
  tripRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 14 },
  tripIconBubble: { width: 35, height: 35, borderRadius: 9, backgroundColor: "#eaf5f1", alignItems: "center", justifyContent: "center" },
  tripText: { flex: 1, minWidth: 0, gap: 3 },
  reminderRow: { flexDirection: "row", alignItems: "flex-start", gap: 11, paddingVertical: 14 }
});
