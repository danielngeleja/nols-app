import { AppText, MiniTrendChart } from "@nolsaf/native-ui";
import { TrendingUp, ArrowUpRight, ArrowDownRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { packageMoneyLabel, type PackagePerformance, type PackagePerformanceData } from "../operatorPackagePerformance";
export function PackageQuickStats({ stats, unavailable }: { stats?: PackagePerformance; unavailable: boolean }) {
  const values = stats?.days.map(day => day.bookings) ?? [];
  const max = Math.max(...values, 1);
  const ChangeIcon = stats?.changePercent != null && stats.changePercent < 0 ? ArrowDownRight : ArrowUpRight;
  return <View collapsable={false} style={{ width: "100%", alignSelf: "stretch", borderRadius: 7, backgroundColor: "#102820" }}>
    <View collapsable={false} style={{ width: "100%", flexDirection: "row", padding: 16, gap: 15, alignItems: "stretch", minHeight: 132 }}>
      <View collapsable={false} style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 11, justifyContent: "center" }}>
        <View style={{ flexDirection: "row", gap: 7, alignItems: "center" }}><View style={{ width: 3, height: 12, backgroundColor: "#C9DBA3", borderRadius: 1 }} /><AppText variant="caption" weight="semiBold" style={{ color: "#B3C7B9", fontSize: 11, letterSpacing: 0.4 }}>REVENUE</AppText></View>
        {stats?.revenue.length ? <View style={{ gap: 7 }}>{stats.revenue.map(row => <View key={row.currency} style={{ gap: 3 }}><AppText variant="caption" style={{ color: "#92AD9C", fontSize: 10 }}>{row.currency}</AppText><AppText weight="bold" style={{ color: "#F1F4E9", fontSize: 24, lineHeight: 29 }}>{new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(row.amount)}</AppText></View>)}</View> : <AppText weight="semiBold" style={{ color: "#CCD7CC", fontSize: 16, lineHeight: 23 }}>{stats ? "No earnings yet" : "—"}</AppText>}
        <AppText variant="caption" style={{ color: "#789787", fontSize: 10 }}>Operator share · all time</AppText>
      </View>
      <View collapsable={false} style={{ width: 87, flexShrink: 0, minHeight: 98, backgroundColor: "#D7E4C2", borderRadius: 5, padding: 12, justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><AppText variant="caption" weight="semiBold" style={{ color: "#496542", fontSize: 10 }}>Bookings</AppText><ArrowUpRight size={13} color="#496542" /></View>
        <AppText weight="bold" adjustsFontSizeToFit numberOfLines={1} style={{ color: "#193B2A", fontSize: 34, lineHeight: 41 }}>{stats?.bookingsReceived ?? "—"}</AppText>
        <AppText variant="caption" style={{ color: "#6C805C", fontSize: 9 }}>ALL TIME</AppText>
      </View>
    </View>
    <View collapsable={false} style={{ width: "100%", backgroundColor: "#0B201A", borderBottomLeftRadius: 7, borderBottomRightRadius: 7, paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
      {stats ? <>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 7, alignItems: "center" }}><View style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 3, backgroundColor: "#233D30" }}><AppText variant="caption" weight="semiBold" style={{ color: "#BDCFAD", fontSize: 9 }}>14 DAYS</AppText></View><AppText variant="caption" style={{ color: "#9AB3A3", fontSize: 10 }}>{stats.recentBookings} received</AppText></View>
          {stats.changePercent != null ? <View style={{ flexDirection: "row", gap: 3, alignItems: "center" }}><ChangeIcon size={12} color={stats.changePercent < 0 ? "#D9AB94" : "#BDDBA2"} /><AppText variant="caption" weight="semiBold" style={{ color: stats.changePercent < 0 ? "#D9AB94" : "#BDDBA2", fontSize: 11 }}>{Math.abs(stats.changePercent)}%</AppText></View> : null}
        </View>
        {stats.recentBookings > 0 ? <View accessible accessibilityLabel={`Booking trend: ${values.join(", ")} over the last 14 days`} style={{ height: 28, width: "100%", flexDirection: "row", alignItems: "flex-end", gap: 4 }}>{stats.days.map(day => <View collapsable={false} key={day.date} style={{ flexGrow: 1, flexBasis: 0, height: 28, justifyContent: "flex-end" }}>{day.bookings > 0 ? <View style={{ height: day.bookings / max * 28, backgroundColor: "#A9CB8E", borderTopLeftRadius: 2, borderTopRightRadius: 2 }} /> : <View style={{ height: 1, backgroundColor: "#345040" }} />}</View>)}</View> : <AppText variant="caption" style={{ color: "#8EA997", fontSize: 11 }}>No bookings in this period</AppText>}

      </> : <AppText variant="caption" style={{ color: "#99B09F", fontSize: 11 }}>{unavailable ? "Insights unavailable · refresh to retry" : "Loading insights…"}</AppText>}
    </View>
  </View>;
}
const shortDate = (value: string) => new Date(`${value}T12:00:00+03:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });
export function PackagePerformanceDetails({ stats, data }: { stats: PackagePerformance; data: PackagePerformanceData }) {
  const [metric, setMetric] = useState<"bookings" | "revenue">("bookings"), [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const currencies = [...new Set([...stats.revenue,...stats.recentRevenue,...stats.previousRevenue].map(row => row.currency))];
  const currency = selectedCurrency && currencies.includes(selectedCurrency) ? selectedCurrency : currencies[0];
  const values = stats.days.map(day => metric === "bookings" ? day.bookings : day.revenue.find(row => row.currency === currency)?.amount ?? 0);
  const current = metric === "bookings" ? stats.recentBookings : stats.recentRevenue.find(row => row.currency === currency)?.amount ?? 0;
  const previous = metric === "bookings" ? stats.previousBookings : stats.previousRevenue.find(row => row.currency === currency)?.amount ?? 0;
  const change = previous > 0 ? Math.round((current - previous) / previous * 1000) / 10 : null;
  return <View style={{ gap: 14 }}><View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><TrendingUp size={19} color="#256A46" /><AppText weight="bold" style={{ fontSize: 18, color: "#183E2C" }}>Package performance</AppText></View>
    <PackageQuickStats stats={stats} unavailable={false} />
    <View style={{ flexDirection: "row", gap: 8 }}>{(["bookings","revenue"] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === metric }} onPress={() => setMetric(value)} style={{ flex: 1, padding: 11, backgroundColor: value === metric ? "#DCE9DC" : "#EDF2EA", borderRadius: 5, alignItems: "center" }}><AppText variant="caption" weight="bold">{value === "bookings" ? "Booking trend" : "Revenue trend"}</AppText></Pressable>)}</View>
    {metric === "revenue" && currencies.length > 1 ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{currencies.map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: currency === value }} onPress={() => setSelectedCurrency(value)} style={{ padding: 9, borderWidth: 1, borderColor: currency === value ? "#37734C" : "#CBDAC9", borderRadius: 5 }}><AppText variant="caption">{value}</AppText></Pressable>)}</View> : null}
    <MiniTrendChart title={metric === "bookings" ? "Bookings · last 14 days" : `Operator revenue${currency ? ` · ${currency}` : ""}`} summary={change == null ? current > 0 ? "New activity" : "No activity" : `${change > 0 ? "+" : ""}${change}%`} height={96} series={values.some(v => v > 0) ? [{ values, color: "#A8D6AF" }] : []} message={!values.some(v => v > 0) ? metric === "bookings" ? "No bookings received in this period." : "No revenue recorded in this period." : undefined} footer={`${shortDate(data.from)} – ${shortDate(data.to)} · EAT\nCompared with ${shortDate(data.previousFrom)} – ${shortDate(data.previousTo)}`} />
    <View style={{ flexDirection: "row", gap: 10 }}>{[["Completed",stats.completed],["Cancelled / closed",stats.cancelled]].map(([label,count]) => <View key={label} style={{ flex: 1, padding: 12, backgroundColor: "#ECF2EA", borderRadius: 6, gap: 5 }}><AppText variant="caption" tone="muted">{label}</AppText><AppText weight="bold">{count}</AppText></View>)}</View>
    <AppText variant="caption" tone="muted" style={{ lineHeight: 19 }}>Bookings count paid bookings received, including later cancellations. Revenue is your operator share from paid bookings, before payout adjustments; cancelled and refunded bookings are excluded. Booking trends use creation dates; revenue trends use payment dates. Payments without a recorded date appear in totals only. Currencies are reported separately.</AppText>
  </View>;
}
