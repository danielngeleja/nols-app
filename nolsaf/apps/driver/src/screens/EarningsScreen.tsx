import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AmountText, AppText, colors, SafeScreen } from "@nolsaf/native-ui";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowRight, FileText, Gift, RefreshCw, Trophy, Users, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { DriverBottomNav } from "../components/DriverBottomNav";
import { fetchDashboard, fetchPayouts } from "../driver/driverApi";
import { DashboardResponse, PayoutItem } from "../driver/types";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Earnings">;
type ToolRoute = "Bonus" | "Level" | "Referral" | "Invoices";

const TOOLS: Array<{ route: ToolRoute; title: string; description: string; icon: typeof Gift; color: string; background: string }> = [
  { route: "Bonus", title: "Bonus", description: "Rewards & eligibility", icon: Gift, color: "#9a5b1b", background: "#fff3e7" },
  { route: "Level", title: "Level", description: "Progress & benefits", icon: Trophy, color: "#5b55a5", background: "#f0edff" },
  { route: "Referral", title: "Referrals", description: "Invite drivers", icon: Users, color: "#08786d", background: "#e9f7f2" },
  { route: "Invoices", title: "Invoices", description: "Statements & receipts", icon: FileText, color: "#326289", background: "#eaf3fb" }
];

function paidDate(value: string | null) {
  if (!value) return "Recently paid";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Recently paid" : "Paid " + date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function EarningsScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [latestPayout, setLatestPayout] = useState<PayoutItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entrance = useRef(new Animated.Value(0)).current;

  const load = useCallback(async (refresh = false) => {
    if (!token) { setError("Sign in to view your earnings."); setLoading(false); return; }
    if (refresh) setRefreshing(true);
    else setLoading(true);
    const [summary, payouts] = await Promise.allSettled([fetchDashboard(token), fetchPayouts(token, 1, 1)]);
    if (summary.status === "fulfilled") { setDashboard(summary.value); setError(null); }
    else setError("Earnings could not be refreshed. Try again when the API is available.");
    if (payouts.status === "fulfilled") setLatestPayout(payouts.value.items?.[0] ?? null);
    setLoading(false);
    setRefreshing(false);
  }, [token]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    Animated.timing(entrance, { toValue: 1, duration: 430, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [entrance]);

  const weekEarnings = dashboard?.earningsChart.reduce((sum, day) => sum + day.amount, 0) ?? 0;

  return <View style={styles.root}>
    <SafeScreen scroll={false} padded={false} contentStyle={styles.safeContent}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        <View style={styles.header}>
          <AppText variant="caption" weight="bold" style={styles.overline}>DRIVER FINANCES</AppText>
          <AppText variant="headline" weight="extraBold">Earnings</AppText>
          <AppText variant="bodySmall" tone="muted" style={styles.headerDescription}>A clear view of your work and payments.</AppText>
        </View>

        <Animated.View style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
          <LinearGradient colors={["#103a44", "#075e5b"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
            <View style={styles.heroTop}><AppText variant="caption" weight="bold" style={styles.heroEyebrow}>COMPLETED TRIP EARNINGS · THIS WEEK</AppText><Wallet color="#cce9e2" size={19} /></View>
            {loading && !dashboard ? <ActivityIndicator color={colors.white} style={styles.loader} /> : dashboard ? <AmountText amount={weekEarnings} variant="headline" weight="extraBold" style={styles.heroAmount} /> : <AppText variant="headline" weight="bold" style={styles.heroAmount}>—</AppText>}
            <View style={styles.heroRule} />
            <View style={styles.heroFoot}><View><AppText variant="caption" style={styles.heroFootLabel}>TODAY</AppText><AppText variant="bodySmall" weight="bold" style={styles.heroFootValue}>{dashboard ? dashboard.todayEarnings.toLocaleString() + " TZS" : "—"}</AppText></View><View style={styles.heroFootRight}><AppText variant="caption" style={styles.heroFootLabel}>RIDES TODAY</AppText><AppText variant="bodySmall" weight="bold" style={styles.heroFootValue}>{dashboard?.todaysRides ?? "—"}</AppText></View></View>
          </LinearGradient>
        </Animated.View>

        {error ? <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.errorRow}><RefreshCw color="#a35a1d" size={17} /><AppText variant="caption" style={styles.errorText}>{error}</AppText><AppText variant="caption" weight="bold" tone="primary">Retry</AppText></Pressable> : null}

        <Pressable accessibilityRole="button" accessibilityLabel="Open payouts" onPress={() => navigation.navigate("Payouts")} style={({ pressed }) => [styles.payoutLink, pressed && styles.pressed]}>
          <View style={styles.payoutIcon}><Wallet color={colors.primary} size={20} /></View>
          <View style={styles.payoutText}><AppText variant="bodySmall" weight="bold">Payouts</AppText><AppText variant="caption" tone="muted" numberOfLines={1}>{latestPayout ? paidDate(latestPayout.paidAt) + " · " + (latestPayout.netPaid ?? 0).toLocaleString() + " TZS" : "Paid trips and transfer history"}</AppText></View>
          <ArrowRight color={colors.primary} size={19} />
        </Pressable>

        <View style={styles.toolsSection}>
          <View style={styles.toolsHeading}><AppText variant="titleSm" weight="bold">More ways to grow</AppText><AppText variant="caption" tone="muted">Your driver earnings tools</AppText></View>
          <View style={styles.toolGrid}>
            {TOOLS.map(({ route, title, description, icon: Icon, color, background }) => <Pressable key={route} accessibilityRole="button" accessibilityLabel={title} onPress={() => navigation.navigate(route)} style={({ pressed }) => [styles.toolTile, pressed && styles.pressed]}>
              <View style={[styles.toolIcon, { backgroundColor: background }]}><Icon color={color} size={20} /></View>
              <AppText variant="bodySmall" weight="bold">{title}</AppText>
              <AppText variant="caption" tone="muted" numberOfLines={1}>{description}</AppText>
              <ArrowRight color={colors.softText} size={15} style={styles.toolArrow} />
            </Pressable>)}
          </View>
        </View>
      </ScrollView>
    </SafeScreen>
    <DriverBottomNav active="Earnings" />
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  safeContent: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 34, gap: 17 },
  header: { gap: 4, paddingBottom: 1 },
  overline: { color: colors.primary, fontSize: 10, letterSpacing: 1.2 },
  headerDescription: { marginTop: 3 },
  hero: { borderRadius: 16, padding: 19, minHeight: 172 },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroEyebrow: { color: "#c2dfda", fontSize: 10, letterSpacing: 0.7 },
  heroAmount: { color: colors.white, fontSize: 30, lineHeight: 36, marginTop: 12 },
  loader: { alignSelf: "flex-start", marginTop: 18, marginBottom: 15 },
  heroRule: { height: 1, backgroundColor: "rgba(255,255,255,0.19)", marginTop: 12, marginBottom: 12 },
  heroFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroFootRight: { alignItems: "flex-end" },
  heroFootLabel: { color: "#b2d1cc", fontSize: 9, letterSpacing: 0.7 },
  heroFootValue: { color: colors.white, marginTop: 3 },
  errorRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#fff3e5", borderRadius: 10, padding: 11 },
  errorText: { flex: 1, color: "#84501d" },
  payoutLink: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: colors.white, borderWidth: 1, borderColor: "#dce9e5", borderRadius: 12, padding: 13 },
  payoutIcon: { width: 39, height: 39, borderRadius: 10, backgroundColor: "#e7f5f1", alignItems: "center", justifyContent: "center" },
  payoutText: { flex: 1, minWidth: 0, gap: 3 },
  pressed: { opacity: 0.82 },
  toolsSection: { gap: 13, marginTop: 2 },
  toolsHeading: { gap: 3 },
  toolGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  toolTile: { flexBasis: "47%", flexGrow: 1, minWidth: 0, minHeight: 118, backgroundColor: colors.white, borderWidth: 1, borderColor: "#dfe9e6", borderRadius: 12, padding: 13, gap: 4 },
  toolIcon: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center", marginBottom: 5 },
  toolArrow: { position: "absolute", top: 19, right: 13 }
});
