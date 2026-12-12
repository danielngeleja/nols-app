import { useAppLock } from "../lock";
import { useOperatorPush } from "../useOperatorPush";
import { OperatorHomeHero } from "./OperatorHomeHero";
import { OperatorCaseInbox } from "./OperatorCaseInbox";
import { OperatorBookingsWorkspace } from "./OperatorBookingsWorkspace";
import { OperatorBookingActivity } from "./OperatorBookingActivity";
import { OperatorPackagesScreen } from "./OperatorPackagesScreen";
import { OperatorBookingDetails } from "./OperatorBookingDetails";
import { OperatorRevenueScreen } from "./OperatorRevenueScreen";
import { OperatorAccountPanel } from "./OperatorAccountPanel";
import { AppText, StatusBadge, AppBottomNav, colors } from "@nolsaf/native-ui";
import { Bell, ChevronRight, Compass, House, RefreshCw, Route, ShieldCheck, UserRound, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../auth";
import { fetchOperatorDashboard, fetchOperatorProfile, fetchOperatorTours, type OperatorDashboard, type OperatorProfile, type OperatorTour } from "../operatorHome";
import { usePartnerGreeting } from "../usePartnerGreeting";
import { PartnerNotificationCenter } from "./PartnerNotificationCenter";
import { OwnerSecuritySheet } from "./OwnerSecuritySheet";

export function OperatorHomeScreen() {
  const { token, user, signOut } = useAuth();
  const greeting = usePartnerGreeting(user);
  const [tab, setTab] = useState<"home" | "packages" | "tours" | "revenue" | "account">("home");
  const [revenueRefresh, setRevenueRefresh] = useState(0);
  const [casesOpen, setCasesOpen] = useState(false);
  const [bookingReference, setBookingReference] = useState<string | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false), [securityOpen, setSecurityOpen] = useState(false);
  const [pushNotice,setPushNotice] = useState<number | undefined>();
  const appLock=useAppLock();
  const push=useOperatorPush(token,id=>setPushNotice(id));
  useEffect(()=>{if(!pushNotice||!appLock.ready||appLock.enabled&&appLock.locked)return;const timer=setTimeout(()=>{if(AppState.currentState==="active")setNotificationsOpen(true);},350);return()=>clearTimeout(timer);},[pushNotice,appLock.ready,appLock.enabled,appLock.locked]);
  const [notificationCount, setNotificationCount] = useState<number | null>(null);
  const [dashboard, setDashboard] = useState<OperatorDashboard | null>(null), [profile, setProfile] = useState<OperatorProfile | null>(null);
  const [tours, setTours] = useState<OperatorTour[]>([]), [tourTotal, setTourTotal] = useState<number | null>(null), [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true), [more, setMore] = useState(false), [error, setError] = useState<string | null>(null), [tourError, setTourError] = useState<string | null>(null);
  const revision = useRef(0), paging = useRef(false);
  const reload = useCallback(async () => {
    if (!token) return;
    const current = ++revision.current; setLoading(true); setError(null); setTourError(null);
    const [summary, account, bookings] = await Promise.allSettled([fetchOperatorDashboard(token), fetchOperatorProfile(token), fetchOperatorTours(token)]);
    if (current !== revision.current) return;
    if (summary.status === "fulfilled") setDashboard(summary.value); else setError("Booking overview could not refresh. Pull down to retry.");
    if (account.status === "fulfilled") setProfile(account.value);
    if (bookings.status === "fulfilled") { setTours(bookings.value.items); setTourTotal(bookings.value.total); setPage(1); }
    else setTourError("Tour bookings could not load. Pull down to retry.");
    setLoading(false);
  }, [token]);
  useEffect(() => {
    setDashboard(null); setProfile(null); setTours([]); setTourTotal(null); void reload();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void reload(); });
    const timer = setInterval(() => { if (AppState.currentState === "active") void reload(); }, 60000);
    return () => { ++revision.current; subscription.remove(); clearInterval(timer); };
  }, [reload]);
  async function loadMore() {
    if (!token || paging.current || loading) return;
    paging.current = true; setMore(true); const current = revision.current;
    try { const result = await fetchOperatorTours(token, page + 1); if (current !== revision.current) return; setTours(previous => [...previous, ...result.items.filter(item => !previous.some(old => old.id === item.id))]); setTourTotal(result.total); setPage(page + 1); setTourError(null); }
    catch { if (current === revision.current) setTourError("More bookings could not load. Please retry."); }
    finally { paging.current = false; setMore(false); }
  }
  const count = dashboard?.counts;
  const rating = profile?.performanceMetrics?.overallRating;
  const shownTours = tours.slice(0, 3);
  return <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
    <OperatorCaseInbox visible={casesOpen} onClose={() => setCasesOpen(false)} onChanged={() => void reload()} />
    <PartnerNotificationCenter initialNotificationId={pushNotice} onInitialHandled={() => setPushNotice(undefined)} role="agent" visible={notificationsOpen} onClose={() => setNotificationsOpen(false)} onCount={setNotificationCount} />
    <OperatorBookingDetails reference={bookingReference} onClose={() => setBookingReference(null)} onChanged={() => void reload()} onRevenue={() => { setBookingReference(null); setTab("revenue"); setRevenueRefresh(value => value + 1); }} />
    <OwnerSecuritySheet visible={securityOpen} onClose={() => setSecurityOpen(false)} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={loading && dashboard != null} onRefresh={() => void reload()} tintColor={colors.primary} />}>
      {tab === "home" ? <>
        <OperatorHomeHero date={greeting.date} salutation={greeting.salutation} firstName={greeting.firstName} counts={count} rating={rating} reviews={profile?.performanceMetrics?.totalReviews} level={profile?.level} unread={notificationCount} onNotifications={() => setNotificationsOpen(true)} onTours={() => setTab("tours")} />
        {error ? <AppText variant="caption" tone="danger" accessibilityRole="alert">{error}{dashboard ? " Showing the last loaded overview." : ""}</AppText> : null}
        <OperatorBookingActivity dashboard={dashboard} loading={loading} onRetry={() => void reload()} onOpenTours={() => setTab("tours")} />
      </> : <View style={styles.pageHeading}><AppText variant="headline" weight="bold">{tab === "packages" ? "Your packages" : tab === "tours" ? "Tour bookings" : tab === "revenue" ? "Revenue & claims" : "Your account"}</AppText><Pressable accessibilityRole="button" accessibilityLabel={tab === "revenue" ? "Refresh revenue and claims" : "Refresh operator workspace"} onPress={() => { if (tab === "revenue") setRevenueRefresh(value => value + 1); else void reload(); }} style={styles.iconButton}><RefreshCw size={18} color={colors.primary} /></Pressable></View>}
      {tab === "packages" ? <OperatorPackagesScreen key={String(user?.id || "operator")} profile={profile} loading={loading} onReload={() => void reload()} /> : tab === "revenue" ? <OperatorRevenueScreen refreshKey={revenueRefresh} /> : tab === "tours" ? <OperatorBookingsWorkspace onCases={() => setCasesOpen(true)} bookings={tours} total={tourTotal} loading={loading} more={more} error={tourError} onMore={() => void loadMore()} onOpen={setBookingReference} onPackages={() => setTab("packages")} onRetry={() => void reload()} /> : tab !== "account" ? <View style={styles.list}>
        <View style={styles.sectionHead}><AppText variant="bodySmall" weight="bold">{"Recent tours"}</AppText>{tab === "home" ? <Pressable accessibilityRole="button" onPress={() => setTab("tours")}><AppText variant="caption" weight="semiBold" tone="primary">View all</AppText></Pressable> : null}</View>
        {tourError ? <AppText variant="caption" tone="danger">{tourError}</AppText> : null}
        {tourTotal == null && loading ? <ActivityIndicator color={colors.primary} /> : tourTotal === 0 ? <View style={styles.empty}><Route size={25} color="#7C9C96" /><AppText variant="bodySmall" tone="muted">No paid tour bookings yet.</AppText></View> : null}
        {shownTours.map(tour => <Pressable key={tour.id} accessibilityRole="button" accessibilityLabel={`Track ${tour.title}`} disabled={!tour.ref} onPress={() => setBookingReference(tour.ref ?? null)} style={styles.tourRow}><View style={styles.routeIcon}><Route size={17} color={colors.primary} /></View><View style={styles.flex}><AppText variant="bodySmall" weight="semiBold" numberOfLines={2}>{tour.title}</AppText><AppText variant="caption" tone="muted" numberOfLines={1}>{tour.tripDate ? shortDate(tour.tripDate) : "Date not scheduled"}{tour.requester?.fullName ? ` · ${tour.requester.fullName}` : ""}</AppText></View><StatusBadge status={badge(tour.status)} label={tour.status.replace(/_/g, " ").toLowerCase()} /></Pressable>)}

      </View> : <OperatorAccountPanel onCases={() => setCasesOpen(true)} push={push} profile={profile} loading={loading} onReload={() => void reload()} onSecurity={() => setSecurityOpen(true)} />}

    </ScrollView>
    <AppBottomNav activeKey={tab} items={[{ key: "home", label: "Home", icon: () => <House size={20} color={tab === "home" ? colors.primary : colors.mutedText} />, onPress: () => setTab("home") }, { key: "packages", label: "Packages", icon: () => <Compass size={20} color={tab === "packages" ? colors.primary : colors.mutedText} />, onPress: () => setTab("packages") }, { key: "tours", label: "Tours", icon: () => <Route size={20} color={tab === "tours" ? colors.primary : colors.mutedText} />, onPress: () => setTab("tours") }, { key: "revenue", label: "Revenue", icon: () => <Wallet size={20} color={tab === "revenue" ? colors.primary : colors.mutedText} />, onPress: () => setTab("revenue") }, { key: "account", label: "Account", icon: () => <UserRound size={20} color={tab === "account" ? colors.primary : colors.mutedText} />, onPress: () => setTab("account") }]} />
  </SafeAreaView>;
}
function shortDate(value: string) { const date = new Date(value.length === 10 ? `${value}T12:00:00+03:00` : value); return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" }).format(date) : "Date unavailable"; }
function badge(status: string): "completed" | "approved" | "pending" | "cancelled" { return ["COMPLETED", "CHECKED_OUT", "DONE", "FINISHED"].includes(status) ? "completed" : ["CANCELED", "CANCELLED", "REFUNDED", "REJECTED", "EXPIRED"].includes(status) ? "cancelled" : ["CONFIRMED", "IN_PROGRESS", "CHECKED_IN", "ACTIVE", "ONGOING"].includes(status) ? "approved" : "pending"; }
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F5F8F7" }, scroll: { padding: 12, gap: 12, paddingBottom: 22, width: "100%", maxWidth: 840, alignSelf: "center" }, heroRow: { flexDirection: "row", gap: 10, width: "100%" }, iconButton: { minHeight: 42, minWidth: 42, alignItems: "center", justifyContent: "center" }, badge: { position: "absolute", right: 0, top: 0, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 10, backgroundColor: "#FF244F", alignItems: "center", justifyContent: "center" }, badgeText: { fontSize: 10, lineHeight: 13, color: "#FFFFFF", fontWeight: "700" },
  workload: { padding: 14, gap: 10, borderRadius: 10, borderWidth: 1, borderColor: "#DEE8E4", backgroundColor: "#FFFFFF" }, sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }, workloadRow: { flexDirection: "row", marginVertical: 4 }, metric: { flex: 1, gap: 4, paddingLeft: 9 }, metricBorder: { borderLeftWidth: 1, borderLeftColor: "#E6EDE9" }, metricLabel: { flexDirection: "row", gap: 5, alignItems: "center" }, small: { fontSize: 11, color: "#657975" }, dot: { width: 5, height: 5, borderRadius: 3 }, metricValue: { fontSize: 23, lineHeight: 29, fontWeight: "700", color: "#17332D" }, completionHead: { flexDirection: "row", justifyContent: "space-between", gap: 10 }, track: { height: 4, borderRadius: 2, backgroundColor: "#E8F0EC", overflow: "hidden" }, fill: { height: 4, backgroundColor: "#087C6C" }, list: { paddingHorizontal: 14, paddingVertical: 13, borderRadius: 10, borderWidth: 1, borderColor: "#DEE8E4", backgroundColor: "#FFFFFF", gap: 12 }, tourRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E1E9E5" }, routeIcon: { width: 32, height: 34, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: "#EDF5F2" }, flex: { flex: 1, minWidth: 0, gap: 3 }, empty: { paddingVertical: 22, alignItems: "center", gap: 10 }, more: { minHeight: 42, justifyContent: "center", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E1E9E5" }, pageHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 }, accountRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E1E9E5" },
});
