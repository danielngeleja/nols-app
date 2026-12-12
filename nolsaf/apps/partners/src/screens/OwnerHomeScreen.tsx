import {
  AppText,
  DeltaBadge,
  HeroStat,
  MiniTrendChart,
  PartnerHero,
  StatCard,
  StatusBadge,
  AppBottomNav,
  colors,
  radius,
  spacing
} from "@nolsaf/native-ui";
import { Bed, Bell, Building2, Calendar, CalendarCheck, ClipboardList, Gavel, Home, KeyRound, LogIn, LogOut, Plus, QrCode, UserCircle, Users, Wallet } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { PartnerGreetingTitle } from "./PartnerGreetingTitle";
import { usePartnerGreeting } from "../usePartnerGreeting";
import { PartnerNotificationCenter } from "./PartnerNotificationCenter";
import { OwnerAccountSheet } from "./OwnerAccountSheet";
import { OwnerHelpSheet } from "./OwnerHelpSheet";
import { OwnerBookingsScreen } from "./OwnerBookingsScreen";
import { OwnerBookingValidationScreen } from "./OwnerBookingValidationScreen";
import { OwnerProfileSheet } from "./OwnerProfileSheet";
import { OwnerPropertiesScreen } from "./OwnerPropertiesScreen";
import { OwnerAvailabilityScreen } from "./OwnerAvailabilityScreen";
import { OwnerGroupStaysScreen } from "./OwnerGroupStaysScreen";
import { OwnerReportsScreen } from "./OwnerReportsScreen";
import { OwnerPayoutsScreen } from "./OwnerPayoutsScreen";
import { OwnerRevenueScreen } from "./OwnerRevenueScreen";
import { OwnerSecuritySheet } from "./OwnerSecuritySheet";
import { PropertyWizardScreen } from "./property/PropertyWizardScreen";
import { apiRequest } from "@nolsaf/native-ui";
import { fetchOwnerGroupStayCounts, OwnerGroupStaySegment } from "../ownerGroupStays";
import { fetchOwnerRevenueStats, formatTzs, formatTzsCompact, OwnerRevenueSegment } from "../ownerRevenue";

import { loadOwnerPayoutLedger, payoutTotals } from "../ownerPayouts";
import { propertySummary } from "../ownerDashboardSummary";
import { fetchRevenueTrend, revenueTrendDates, type RevenueTrend } from "../revenueTrend";

type HomeStats = {
  requestedCount: number;
  paidCount: number;
  rejectedCount: number;
  paidRevenue: number;
  totalRevenue: number;
  totalProperties: number;
  approvedProperties: number;
  pendingProperties: number;
  checkedIn: number;
  checkoutDue: number;
  groupStaysAssigned: number;
  groupStaysAvailable: number;
  groupStayBids: number;
};

export function OwnerHomeScreen() {
  const { token, user } = useAuth();
  const greeting = usePartnerGreeting(user);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"home" | "bookings" | "calendar" | "account" | "revenue" | "payouts" | "groupStays" | "reports">("home");
  const [homeStats, setHomeStats] = useState<HomeStats>({
    requestedCount: 0, paidCount: 0, rejectedCount: 0,
    paidRevenue: 0, totalRevenue: 0,
    totalProperties: 0, approvedProperties: 0, pendingProperties: 0,
    checkedIn: 0, checkoutDue: 0,
    groupStaysAssigned: 0, groupStaysAvailable: 0, groupStayBids: 0
  });
  const [summaryProperties, setSummaryProperties] = useState<ReturnType<typeof propertySummary> | null>(null);
  const [summaryCheckout, setSummaryCheckout] = useState<number | null>(null);
  const [summaryPayout, setSummaryPayout] = useState<number | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [heroRevenue, setHeroRevenue] = useState<number | null>(null);
  const [heroCheckedIn, setHeroCheckedIn] = useState<number | null>(null);
  const [heroLoading, setHeroLoading] = useState(true);
  const [revenueTrend, setRevenueTrend] = useState<RevenueTrend | null>(null);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState(false);
  const [trendRetry, setTrendRetry] = useState(0);
  useEffect(() => {
    if (!token || activeTab !== "home") return;
    let revision = 0;
    let disposed = false;
    const load = async () => {
      const request = ++revision;
      setTrendLoading(true); setTrendError(false);
      try {
        const trend = await fetchRevenueTrend(token);
        if (!disposed && request === revision) setRevenueTrend(trend);
      } catch {
        if (!disposed && request === revision) { setRevenueTrend(null); setTrendError(true); }
      } finally {
        if (!disposed && request === revision) setTrendLoading(false);
      }
    };
    void load();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void load(); });
    return () => { disposed = true; ++revision; subscription.remove(); };
  }, [token, activeTab, trendRetry]);
  const [checkedInBookings, setCheckedInBookings] = useState<any[] | null>(null);
  const [invoiceSnapshot, setInvoiceSnapshot] = useState<{requested: number; paid: number; rejected: number; paidRevenue: number} | null>(null);
  const [checkoutBookings, setCheckoutBookings] = useState<any[] | null>(null);

  useEffect(() => {
    if (!token || activeTab !== "home") return;
    let disposed = false;
    let revision = 0;
    const load = () => {
    const current = ++revision;
    const isCurrent = () => !disposed && current === revision;
    setHeroLoading(true); setHeroRevenue(null); setHeroCheckedIn(null);
    setInvoiceSnapshot(null); setCheckedInBookings(null); setCheckoutBookings(null);
    setSummaryProperties(null); setSummaryCheckout(null); setSummaryPayout(null); setSummaryLoading(true);
    const payoutRequest = loadOwnerPayoutLedger(token).then(ledger => {
      if (isCurrent() && ledger.enabled && ledger.dailyRemaining != null) setSummaryPayout(payoutTotals(ledger).available);
    }).catch(() => {});
    const statsRequest = Promise.all([
      fetchOwnerRevenueStats({ token, segment: "all" }).then(stats => { if (isCurrent()) setHeroRevenue(Number.isFinite(stats.totalRevenue) ? stats.totalRevenue : null); return stats; }),
      fetchOwnerRevenueStats({ token, segment: "requested" }),
      fetchOwnerRevenueStats({ token, segment: "rejected" }),
      apiRequest<{ checkedIn: number; checkoutDue: number }>("/api/owner/bookings/sidebar-counts", { token }).then(counts => { if (isCurrent()) { setHeroCheckedIn(counts.checkedIn != null && Number.isFinite(Number(counts.checkedIn)) ? Number(counts.checkedIn) : null); setSummaryCheckout(counts.checkoutDue != null && Number.isFinite(Number(counts.checkoutDue)) ? Number(counts.checkoutDue) : null); } return counts; }).catch(() => ({ checkedIn: 0, checkoutDue: 0 })),
      apiRequest<{ total: number; items: any[] }>("/api/owner/properties/mine?pageSize=100", { token }).then(properties => { if (isCurrent()) setSummaryProperties(propertySummary(properties)); return properties; }).catch(() => ({ total: 0, items: [] })),
      apiRequest<any[]>("/api/owner/bookings/checked-in", { token }).then(items => { if (isCurrent()) setCheckedInBookings(Array.isArray(items) ? items : null); return items; }).catch(() => []),
      apiRequest<any[]>("/api/owner/bookings/for-checkout", { token }).then(items => { if (isCurrent()) setCheckoutBookings(Array.isArray(items) ? items : null); return items; }).catch(() => []),
      fetchOwnerGroupStayCounts({ token }).catch(() => ({ assigned: 0, available: 0, myBids: 0 }))
    ]).then(([all, requested, rejected, sidebar, props, checkedIn, forCheckout, groupStays]) => {
      if (!isCurrent()) return;
      const propItems: any[] = Array.isArray(props?.items) ? props.items : [];
      const approvedProperties = propItems.filter((p) => String(p.status).toUpperCase() === "APPROVED").length;
      const pendingProperties = propItems.filter((p) => ["PENDING", "DRAFT", "UNDER_REVIEW"].includes(String(p.status).toUpperCase())).length;
      setHomeStats({
        requestedCount: requested.totalInvoices,
        paidCount: all.paidInvoices,
        rejectedCount: rejected.totalInvoices,
        paidRevenue: all.paidRevenue,
        totalRevenue: all.totalRevenue,
        totalProperties: Number(props?.total ?? propItems.length),
        approvedProperties,
        pendingProperties,
        checkedIn: Number(sidebar?.checkedIn ?? 0),
        checkoutDue: Number(sidebar?.checkoutDue ?? 0),
        groupStaysAssigned: groupStays.assigned,
        groupStaysAvailable: groupStays.available,
        groupStayBids: groupStays.myBids
      });
      setInvoiceSnapshot({ requested: requested.totalInvoices, paid: all.paidInvoices, rejected: rejected.totalInvoices, paidRevenue: all.paidRevenue });
    }).catch(() => {}).finally(() => { if (isCurrent()) setHeroLoading(false); });
    void Promise.allSettled([statsRequest, payoutRequest]).then(() => { if (isCurrent()) setSummaryLoading(false); });
    };
    load();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") load(); });
    return () => { disposed = true; ++revision; subscription.remove(); };
  }, [token, activeTab]);
  const [revenueSegment, setRevenueSegment] = useState<OwnerRevenueSegment>("all");
  const [groupStaySegment, setGroupStaySegment] = useState<OwnerGroupStaySegment>("assigned");
  const [validationOpen, setValidationOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingPropertyId, setEditingPropertyId] = useState<number | undefined>(undefined);

  const open = (destination: string) => {
    if (destination === "notifications") { setNotificationsOpen(true); return; }
    if (destination === "security")   { setSecurityOpen(true);   return; }
    if (destination === "profile")    { setProfileOpen(true);    return; }
    if (destination === "help")       { setHelpOpen(true);       return; }
    if (destination === "properties") { setPropertiesOpen(true); return; }
    if (destination === "bookings")   { setActiveTab("bookings"); return; }
    if (destination === "calendar") { setActiveTab("calendar"); return; }
    if (destination === "payouts") { setActiveTab("payouts"); return; }
    if (destination === "revenue" || destination === "this-month") {
      setRevenueSegment("all");
      setActiveTab("revenue");
      return;
    }
    if (destination === "reports") { setActiveTab("reports"); return; }
    if (destination === "requested" || destination === "paid" || destination === "rejected") {
      setRevenueSegment(destination);
      setActiveTab("revenue");
      return;
    }
    if (destination === "validate-booking") { setValidationOpen(true); return; }
    if (destination === "group-stays" || destination === "group-stays-assigned") {
      setGroupStaySegment("assigned");
      setActiveTab("groupStays");
      return;
    }
    if (destination === "group-stays-bid") {
      setGroupStaySegment("available");
      setActiveTab("groupStays");
      return;
    }
    if (destination === "group-stays-my-bids") {
      setGroupStaySegment("myBids");
      setActiveTab("groupStays");
      return;
    }
    if (destination === "add-property") {
      setEditingPropertyId(undefined);
      setWizardOpen(true);
      return;
    }
    void destination;
  };

  const openAddProperty = () => { setEditingPropertyId(undefined); setWizardOpen(true); };
  const openEditProperty = (id: number) => { setEditingPropertyId(id); setWizardOpen(true); };

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <PartnerNotificationCenter visible={notificationsOpen} onClose={() => setNotificationsOpen(false)} onCount={setNotificationCount} />
      {validationOpen ? (
        <OwnerBookingValidationScreen
          onBack={() => setValidationOpen(false)}
          onConfirmed={() => {
            setValidationOpen(false);
            setActiveTab("bookings");
          }}
        />
      ) : activeTab === "bookings" ? (
        <OwnerBookingsScreen onOpenValidate={() => setValidationOpen(true)} />
      ) : activeTab === "revenue" ? (
        <OwnerRevenueScreen initialSegment={revenueSegment} />
      ) : activeTab === "payouts" ? (
        <OwnerPayoutsScreen onBack={() => setActiveTab("home")} onSecurity={() => setSecurityOpen(true)} />
      ) : activeTab === "reports" ? (
        <OwnerReportsScreen onBack={() => setActiveTab("home")} />
      ) : activeTab === "groupStays" ? (
        <OwnerGroupStaysScreen initialSegment={groupStaySegment} />
      ) : activeTab === "calendar" ? (
        <OwnerAvailabilityScreen />
      ) : (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <PartnerHero
          eyebrow={greeting.date}
          eyebrowStyle={{letterSpacing:0,fontSize:12,fontWeight:"500",maxWidth:"68%"}}
          title={greeting.title}
          titleContent={<PartnerGreetingTitle salutation={greeting.salutation} firstName={greeting.firstName}/>}
          titleStyle={{fontSize:22,lineHeight:29,marginTop:18}}
          subtitle="Bookings and revenue at a glance."
          align="left"
          headerRight={
            <View style={styles.heroActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={notificationCount == null ? "Notifications, count unavailable" : `Notifications, ${notificationCount} unread`}
                onPress={() => open("notifications")}
                style={({ pressed }) => [styles.heroBtn, pressed && styles.heroBtnPressed]}
              >
                <Bell size={19} color={colors.onHeroSoft} />
                {notificationCount != null && notificationCount > 0 ? <View pointerEvents="none" style={{position:"absolute",top:-5,right:-5,minWidth:19,height:19,paddingHorizontal:4,borderRadius:10,backgroundColor:"#FF244F",alignItems:"center",justifyContent:"center"}}><AppText style={{fontSize:10,lineHeight:13,color:"#FFFFFF",fontWeight:"700"}}>{notificationCount > 99 ? "99+" : notificationCount}</AppText></View> : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add property"
                onPress={() => open("add-property")}
                style={({ pressed }) => [styles.heroBtn, styles.heroBtnAdd, pressed && styles.heroBtnPressed]}
              >
                <Plus size={19} color={colors.white} />
              </Pressable>
            </View>
          }
        >
          <View style={styles.heroRow}>
            <HeroStat label="CHECKED IN" value={heroCheckedIn === null ? "—" : String(heroCheckedIn)} accent={colors.accent.blueBright} footer={heroCheckedIn !== null ? "Current bookings" : heroLoading ? "Loading…" : "Unavailable"} />
            <HeroStat label="REVENUE" value={heroRevenue === null ? "—" : formatTzsCompact(heroRevenue).replace(/^TSh\s*/, "")} prefix="TZS" accent={colors.accent.teal} footer={heroRevenue !== null ? "Invoice revenue" : heroLoading ? "Loading…" : "Unavailable"} />
          </View>
        </PartnerHero>

        <View style={styles.body}>
          <View style={styles.statRow}>
            <StatCard compact
              label="Properties"
              value={summaryProperties === null ? "—" : String(summaryProperties.total)}
              icon={<Building2 size={19} color={colors.primary} />}
              iconBg={colors.brand[50]}
              caption={summaryProperties?.caption ?? (summaryLoading ? "Loading…" : "Unavailable")}
              onPress={() => setPropertiesOpen(true)}
            />
            <StatCard compact
              label="Checkout due"
              value={summaryCheckout === null ? "—" : String(summaryCheckout)}
              icon={<CalendarCheck size={19} color={colors.accent.blue} />}
              iconBg={colors.accent.blueSoft}
              caption={summaryCheckout !== null ? "Due or overdue" : summaryLoading ? "Loading…" : "Unavailable"}
              onPress={() => open("bookings")}
            />
          </View>
          <View style={styles.statRow}>
            <StatCard compact
              label="Payout balance"
              value={summaryPayout === null ? "—" : formatTzsCompact(summaryPayout)}
              icon={<Wallet size={19} color={colors.accent.amberDark} />}
              iconBg={colors.accent.amberSoft}
              caption={summaryPayout !== null ? "Available to withdraw" : summaryLoading ? "Loading…" : "Unavailable"}
              onPress={() => open("payouts")}
            />
            <StatCard compact
              label="Checked in"
              value={heroCheckedIn === null ? "—" : String(heroCheckedIn)}
              icon={<CalendarCheck size={19} color={colors.primary} />}
              iconBg={colors.brand[50]}
              caption={heroCheckedIn !== null ? "Current bookings" : summaryLoading ? "Loading…" : "Unavailable"}
              onPress={() => open("bookings")}
            />
          </View>

          <MiniTrendChart
            title="Net revenue · 14 days"
            height={64}
            summary={!trendLoading && !trendError && revenueTrend ? formatTzs(revenueTrend.total) : undefined}
            meta={trendLoading || trendError || !revenueTrend || (!revenueTrend.total && !revenueTrend.previousTotal) ? undefined : revenueTrend.change}
            series={!trendLoading && revenueTrend ? [{ values: revenueTrend.values, color: colors.chart.total }] : []}
            legend={!trendLoading && !trendError && revenueTrend?.total ? [{ label: "Net revenue", color: colors.chart.total }] : undefined}
            message={trendLoading ? "Loading revenue..." : trendError ? "Revenue trend is unavailable." : !revenueTrend?.total ? "No revenue recorded in this period." : undefined}
            onRetry={trendError ? () => setTrendRetry(value => value + 1) : undefined}
            footer={!trendLoading && !trendError && revenueTrend ? `${revenueTrendDates(revenueTrend)} · EAT` : undefined}
          />

          <View style={styles.invoiceSummary}>
            <View style={styles.invoiceCounts}>
              {([
                { key: "requested", label: "Requested", color: colors.accent.amberDark },
                { key: "paid", label: "Paid", color: colors.primary },
                { key: "rejected", label: "Rejected", color: colors.danger }
              ] as const).map((item, index) => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`${item.label} invoices, ${invoiceSnapshot?.[item.key] ?? "unavailable"}`} onPress={() => open(item.key)} style={({ pressed }) => [styles.invoiceCount, index > 0 && styles.invoiceCountDivider, pressed && { opacity: 0.65 }]}>
                <View style={styles.invoiceLabel}><View style={[styles.invoiceDot, { backgroundColor: item.color }]} /><AppText variant="caption" tone="muted">{item.label}</AppText></View>
                <AppText variant="titleSm" weight="bold">{invoiceSnapshot ? invoiceSnapshot[item.key] : "—"}</AppText>
              </Pressable>)}
            </View>
            <View style={styles.invoiceFooter}>
              <AppText variant="caption" tone="muted">{invoiceSnapshot ? `Total paid ${formatTzs(invoiceSnapshot.paidRevenue)}` : summaryLoading ? "Loading invoices…" : "Invoice totals unavailable"}</AppText>
              <Pressable accessibilityRole="button" onPress={() => open("reports")} style={styles.reportLink}><AppText variant="caption" weight="semiBold" tone="primary">Reports</AppText></Pressable>
            </View>
          </View>
          <View style={styles.activityHeading}>
            <AppText variant="titleSm" weight="bold">Booking activity</AppText>
            <Pressable accessibilityRole="button" onPress={() => open("bookings")} style={styles.reportLink}><AppText variant="caption" weight="semiBold" tone="primary">View all</AppText></Pressable>
          </View>

          {/* Check-in card */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadLeft}>
                <View style={[styles.sectionIcon, { backgroundColor: colors.accent.blueSoft }]}>
                  <LogIn size={15} color={colors.accent.blue} />
                </View>
                <AppText variant="bodySmall" weight="semiBold">Currently checked in</AppText>
              </View>
              <AppText variant="bodySmall" weight="bold" tone="primary">{checkedInBookings ? checkedInBookings.length : "—"}</AppText>
            </View>
            {checkedInBookings === null ? <AppText variant="caption" tone="muted">{summaryLoading ? "Loading bookings…" : "Bookings are unavailable. Reopen Home to retry."}</AppText> : checkedInBookings.length === 0 ? (
              <AppText variant="caption" tone="muted">No active check-ins right now.</AppText>
            ) : checkedInBookings.slice(0, 2).map((b) => (
              <View key={b.id} style={styles.listRow}>
                <View style={[styles.thumb, { backgroundColor: colors.accent.blueSoft }]}>
                  <KeyRound size={18} color={colors.accent.blue} />
                </View>
                <View style={styles.listText}>
                  <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>
                    {b.property?.title ?? "Property"}{b.roomType ? `, ${b.roomType}` : ""}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {b.guestName ?? "Guest"}{b.codeVisible ? ` · ${b.codeVisible}` : ""}
                  </AppText>
                </View>
                <StatusBadge status="approved" label="in" />
              </View>
            ))}
          </View>

          {/* Check-out card */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadLeft}>
                <View style={[styles.sectionIcon, { backgroundColor: colors.brand[50] }]}>
                  <LogOut size={15} color={colors.primary} />
                </View>
                <AppText variant="bodySmall" weight="semiBold">Checkout due</AppText>
              </View>
              <AppText variant="bodySmall" weight="bold" style={{ color: colors.accent.amberDark }}>{checkoutBookings ? checkoutBookings.length : "—"}</AppText>
            </View>
            {checkoutBookings === null ? <AppText variant="caption" tone="muted">{summaryLoading ? "Loading departures…" : "Departures are unavailable. Reopen Home to retry."}</AppText> : checkoutBookings.length === 0 ? (
              <AppText variant="caption" tone="muted">No upcoming or overdue departures.</AppText>
            ) : checkoutBookings.slice(0, 2).map((b) => (
              <View key={b.id} style={styles.listRow}>
                <View style={[styles.thumb, { backgroundColor: colors.brand[50] }]}>
                  <Bed size={18} color={colors.primary} />
                </View>
                <View style={styles.listText}>
                  <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>
                    {b.property?.title ?? "Property"}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {b.guestName ?? "Guest"}{b.codeVisible ? ` · ${b.codeVisible}` : ""} · departs {new Date(b.checkOut).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT"}
                  </AppText>
                </View>
                <StatusBadge status="awaiting" label="due" />
              </View>
            ))}
          </View>

          {/* ── Group stays label ── */}
          <View style={styles.groupLabel}>
            <View style={styles.groupLabelLine} />
            <AppText variant="caption" style={styles.groupLabelText}>GROUP STAYS</AppText>
            <View style={styles.groupLabelLine} />
          </View>

          {/* Group Stays */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadLeft}>
                <View style={styles.sectionIcon}>
                  <Users size={15} color={colors.primary} />
                </View>
                <AppText variant="bodySmall" weight="semiBold">Group Stays</AppText>
              </View>
              <Pressable onPress={() => open("group-stays")} accessibilityRole="button">
                <AppText variant="caption" tone="primary">View all</AppText>
              </Pressable>
            </View>

            <View style={styles.groupRow}>
              <Pressable
                style={({ pressed }) => [styles.groupItem, pressed && styles.groupItemPressed]}
                onPress={() => open("group-stays-assigned")}
                accessibilityRole="button"
              >
                <View style={[styles.groupItemIcon, { backgroundColor: colors.brand[50] }]}>
                  <Users size={16} color={colors.primary} />
                </View>
                <AppText variant="caption" style={styles.groupItemLabel}>Assigned to Me</AppText>
                <AppText variant="titleSm" weight="semiBold" numberOfLines={1}>{homeStats.groupStaysAssigned}</AppText>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.groupItem, pressed && styles.groupItemPressed]}
                onPress={() => open("group-stays-bid")}
                accessibilityRole="button"
              >
                <View style={[styles.groupItemIcon, { backgroundColor: colors.accent.amberSoft }]}>
                  <Gavel size={16} color={colors.accent.amberDark} />
                </View>
                <AppText variant="caption" style={styles.groupItemLabel}>Available to Bid</AppText>
                <AppText variant="titleSm" weight="semiBold" numberOfLines={1}>{homeStats.groupStaysAvailable}</AppText>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.groupItem, pressed && styles.groupItemPressed]}
                onPress={() => open("group-stays-my-bids")}
                accessibilityRole="button"
              >
                <View style={[styles.groupItemIcon, { backgroundColor: colors.accent.blueSoft }]}>
                  <ClipboardList size={16} color={colors.accent.blue} />
                </View>
                <AppText variant="caption" style={styles.groupItemLabel}>My Bids</AppText>
                <AppText variant="titleSm" weight="semiBold" numberOfLines={1}>{homeStats.groupStayBids}</AppText>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>
      )}

      <AppBottomNav
        activeKey={activeTab}
        items={[
          { key: "home", label: "Home", icon: (c) => <Home size={22} color={c} />, onPress: () => setActiveTab("home") },
          { key: "bookings", label: "Bookings", icon: (c) => <ClipboardList size={22} color={c} />, onPress: () => setActiveTab("bookings") },
          { key: "calendar", label: "Calendar", icon: (c) => <Calendar size={22} color={c} />, onPress: () => setActiveTab("calendar") },
          { key: "account", label: "Account", icon: (c) => <UserCircle size={22} color={c} />, onPress: () => { setActiveTab("account"); setAccountOpen(true); } }
        ]}
        centerAction={{
          accessibilityLabel: "Scan guest QR",
          icon: (c) => <QrCode size={26} color={c} />,
          onPress: () => setValidationOpen(true)
        }}
      />
      <OwnerAccountSheet
        visible={accountOpen}
        onClose={() => setAccountOpen(false)}
        onNavigate={open}
      />
      <OwnerSecuritySheet
        visible={securityOpen}
        onClose={() => setSecurityOpen(false)}
      />
      <OwnerProfileSheet
        visible={profileOpen}
        onClose={() => setProfileOpen(false)}
        onOpenPayouts={() => { setProfileOpen(false); setActiveTab("payouts"); }}
      />
      <OwnerHelpSheet
        visible={helpOpen}
        onClose={() => setHelpOpen(false)}
      />
      <OwnerPropertiesScreen
        visible={propertiesOpen}
        onClose={() => setPropertiesOpen(false)}
        onAddProperty={openAddProperty}
        onEditProperty={openEditProperty}
      />
      <PropertyWizardScreen
        visible={wizardOpen}
        onClose={() => setWizardOpen(false)}
        propertyId={editingPropertyId}
        onSuccess={() => setPropertiesOpen(true)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing[3], paddingBottom: spacing[4], gap: spacing[3] },
  heroRow: { flexDirection: "row", gap: spacing[3], width: "100%" },
  heroActions: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  heroBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)"
  },
  heroBtnAdd: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark
  },
  heroBtnPressed: { opacity: 0.75 },
  body: { gap: spacing[3] },
  statRow: { flexDirection: "row", gap: spacing[2] },
  invoiceSummary: { backgroundColor: colors.white, borderRadius: 10, paddingHorizontal: spacing[3], paddingTop: spacing[3] },
  invoiceCounts: { flexDirection: "row" },
  invoiceCount: { flex: 1, minWidth: 0, gap: 5, paddingHorizontal: spacing[2], minHeight: 56 },
  invoiceCountDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  invoiceLabel: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  invoiceDot: { width: 5, height: 5, borderRadius: 3 },
  invoiceFooter: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing[2] },
  reportLink: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[2] },
  activityHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    gap: spacing[3]
  },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionHeadLeft: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  sectionDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing[2] },
  groupLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  groupLabelLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border
  },
  groupLabelText: {
    color: colors.softText,
    letterSpacing: 1.2,
    fontSize: 10
  },
  sectionIcon: {
    width: 26,
    height: 26,
    borderRadius: radius.sm,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center"
  },
  groupRow: { borderTopWidth: 1, borderColor: colors.border },
  groupItem: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: spacing[3],
    gap: spacing[3],
    borderBottomWidth: 1,
    borderColor: colors.border
  },
  groupItemPressed: { backgroundColor: colors.brand[50], opacity: 0.8 },
  groupItemLabel: { flex: 1 },
  groupItemIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center"
  },
  listRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  thumb: { width: 34, height: 34, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  listText: { flex: 1, minWidth: 0 }
});
