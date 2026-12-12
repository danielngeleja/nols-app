import { AppText } from "@nolsaf/native-ui";
import { ArrowUpRight, CalendarDays, CheckCheck, Clock3, Route } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { useReducedMotion } from "../lib/useReducedMotion";
import Svg, { Path } from "react-native-svg";
import { ActivityIndicator, Animated, AppState, Easing, Pressable, StyleSheet, View } from "react-native";
import type { OperatorDashboard } from "../operatorHome";

const dateLabel = (value: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" }).format(new Date(`${value}T12:00:00+03:00`));

export function OperatorBookingActivity({ dashboard, loading, onRetry, onOpenTours }: { dashboard: OperatorDashboard | null; loading: boolean; onRetry: () => void; onOpenTours: () => void }) {
  const total = dashboard?.days.reduce((sum, day) => sum + day.total, 0);
  const peak = Math.max(1, ...dashboard?.days.map(day => day.total) ?? []);
  const states = [
    { label: "Awaiting", value: dashboard?.counts.awaiting, color: "#AD702A", tint: "#FBF1E3", Icon: Clock3 },
    { label: "Active", value: dashboard?.counts.active, color: "#007C77", tint: "#E7F4F1", Icon: Route },
    { label: "Completed", value: dashboard?.counts.completed, color: "#5D803E", tint: "#EFF4E7", Icon: CheckCheck },
  ];
  return <View style={s.panel}>
    <BookingPulseHeader dashboard={dashboard} onOpen={onOpenTours} />
    <View style={s.trend}>
      <View style={s.totalRow}><AppText style={s.total}>{total ?? "—"}</AppText><View style={{ gap: 3, paddingBottom: 5 }}><AppText weight="semiBold" style={s.totalLabel}>New bookings</AppText><AppText style={s.caption}>Paid bookings received</AppText></View></View>
      {dashboard ? <>
        <View accessible accessibilityLabel={`Daily paid bookings: ${dashboard.days.map(day => `${dateLabel(day.date)}: ${day.total}`).join(", ")}`} style={s.chart}>
          {[0, 1, 2].map(line => <View key={line} style={[s.grid, { bottom: line * 28 }]} />)}
          {dashboard.days.map(day => <View key={day.date} style={s.barSlot}>{day.total > 0 ? <View style={[s.bar, { height: day.total / peak * 70 }]} /> : <View style={s.zero} />}</View>)}
        </View>
        <View style={s.axis}><AppText style={s.caption}>{dateLabel(dashboard.from)}</AppText><AppText style={s.caption}>EAT · daily totals</AppText><AppText style={s.caption}>{dateLabel(dashboard.to)}</AppText></View>
        {total === 0 ? <View style={s.noActivity}><View style={s.dot} /><AppText style={s.emptyText}>No new paid bookings in this period</AppText></View> : null}
      </> : <View style={s.unavailable}>{loading ? <ActivityIndicator color="#007C77" /> : <Pressable accessibilityRole="button" onPress={onRetry}><AppText style={s.totalLabel}>Activity unavailable · Tap to retry</AppText></Pressable>}</View>}
    </View>
    <View style={s.statusHeader}><AppText weight="bold" style={{ fontSize: 13, color: "#263F37" }}>Tour overview</AppText><AppText style={s.caption}>All paid bookings</AppText></View>
    <View style={s.statusRow}>{states.map(({ label, value, color, tint, Icon }) => <View key={label} style={s.status}><View style={[s.statusIcon, { backgroundColor: tint }]}><Icon size={16} color={color} /></View><AppText style={s.statusValue}>{value ?? "—"}</AppText><AppText style={s.caption}>{label}</AppText></View>)}</View>
    <View style={s.completion}><View style={s.completionHeading}><AppText style={s.caption}>Completion rate</AppText><AppText weight="bold" style={{ fontSize: 13, color: "#31584A" }}>{dashboard?.completion == null ? "—" : `${dashboard.completion}%`}</AppText></View><View style={s.track}>{dashboard?.completion != null ? <View style={[s.fill, { width: `${dashboard.completion}%` }]} /> : null}</View>{dashboard?.counts.cancelled ? <AppText style={s.caption}>{dashboard.counts.cancelled} cancelled or refunded · included in total</AppText> : null}</View>
  </View>;
}

function BookingPulseHeader({ dashboard, onOpen }: { dashboard: OperatorDashboard | null; onOpen: () => void }) {
  const reduced = useReducedMotion(), movement = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) { movement.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(movement, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
      Animated.timing(movement, { toValue: 0, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false }),
    ]));
    if (AppState.currentState === "active") animation.start();
    const sub = AppState.addEventListener("change", state => { animation.stop(); if (state === "active") { movement.setValue(0); animation.reset(); animation.start(); } });
    return () => { animation.stop(); sub.remove(); };
  }, [movement, reduced]);
  return <View style={s.header}>
    <View style={s.artClip} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Animated.View style={{ opacity: movement.interpolate({ inputRange: [0,1], outputRange: [0.45,0.7] }), transform: [{ translateX: movement.interpolate({ inputRange: [0,1], outputRange: [0,5] }) }] }}><Svg width={170} height={115} viewBox="0 0 170 115" fill="none"><Path d="M180-30C45-14 153 72 68 97s-46 40-24 51M190-7C73 4 159 84 83 110s-25 24-25 49M191 14c-95 0-22 87-93 112M195 37c-62-7-10 61-66 93" stroke="#A1C3A8" strokeWidth="1" opacity="0.32" /></Svg></Animated.View></View>
    <View style={s.titleRow}>
      <View style={s.calendar}><Animated.View pointerEvents="none" style={[s.calendarHalo, { opacity: movement.interpolate({ inputRange: [0,1], outputRange: [0.2,0.5] }), transform: [{ scale: movement.interpolate({ inputRange: [0,1], outputRange: [1,1.12] }) }] }]} /><CalendarDays size={20} color="#C3D8AC" strokeWidth={1.6} /></View>
      <View style={s.headerCopy}><View style={s.eyebrowRow}><View style={s.goldMark} /><AppText style={s.eyebrow}>BOOKING PULSE</AppText></View><AppText weight="bold" style={s.title}>{dashboard ? `Your last ${dashboard.days.length} days` : "Your booking activity"}</AppText><AppText style={s.period}>{dashboard ? `${dateLabel(dashboard.from)} – ${dateLabel(dashboard.to)} · EAT` : "Paid bookings & tour performance"}</AppText></View>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="View all tour bookings" onPress={onOpen} style={({ pressed }) => [s.open, pressed && { opacity: 0.65 }]}><ArrowUpRight size={19} color="#D5E3C5" strokeWidth={1.6} /></Pressable>
  </View>;
}

const s = StyleSheet.create({
  panel: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DEE7E1", borderRadius: 7, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 15, paddingVertical: 15, gap: 10, backgroundColor: "#12382D", overflow: "hidden", borderBottomWidth: 2, borderBottomColor: "#B29A68" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }, calendar: { width: 42, height: 44, backgroundColor: "#234A39", borderWidth: 1, borderColor: "#49664A", alignItems: "center", justifyContent: "center", borderRadius: 6 }, calendarHalo: { position: "absolute", top: 3, bottom: 3, left: 3, right: 3, borderWidth: 1, borderColor: "#B7C99A", borderRadius: 5 }, artClip: { position: "absolute", right: 20, top: -10, bottom: 0, width: 170 }, headerCopy: { flex: 1, gap: 4, minWidth: 0 }, eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 6 }, goldMark: { height: 2, width: 10, backgroundColor: "#C6AB76" }, period: { fontSize: 9, lineHeight: 14, color: "#94B29A" },
  eyebrow: { fontSize: 8, letterSpacing: 1.3, color: "#B7C79E", fontWeight: "700" }, title: { fontSize: 17, lineHeight: 23, color: "#F3F7EA" }, open: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#4A6650", backgroundColor: "#244B38", borderRadius: 6 },
  trend: { backgroundColor: "#F5F8F3", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E7EDE3" },
  totalRow: { flexDirection: "row", alignItems: "flex-end", gap: 12, marginBottom: 8 }, total: { fontSize: 40, lineHeight: 48, fontWeight: "700", color: "#153E32", fontVariant: ["tabular-nums"] }, totalLabel: { fontSize: 13, color: "#365E4E" }, caption: { fontSize: 10, lineHeight: 15, color: "#74867C" },
  chart: { height: 78, flexDirection: "row", alignItems: "flex-end", gap: 6 }, grid: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "#E2EADF" }, barSlot: { flex: 1, height: 74, justifyContent: "flex-end", alignItems: "center" }, bar: { width: "70%", backgroundColor: "#18816E", borderTopLeftRadius: 3, borderTopRightRadius: 3 }, zero: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#A4BAAC" },
  axis: { flexDirection: "row", justifyContent: "space-between", paddingTop: 7 }, noActivity: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 }, dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#809A89" }, emptyText: { fontSize: 11, color: "#6B8172" }, unavailable: { minHeight: 100, alignItems: "center", justifyContent: "center" },
  statusHeader: { paddingHorizontal: 16, paddingTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, statusRow: { flexDirection: "row", paddingVertical: 14 }, status: { flex: 1, alignItems: "center", gap: 5 }, statusIcon: { width: 30, height: 30, borderRadius: 6, alignItems: "center", justifyContent: "center" }, statusValue: { fontSize: 23, lineHeight: 29, color: "#25463A", fontWeight: "700", fontVariant: ["tabular-nums"] },
  completion: { borderTopWidth: 1, borderTopColor: "#EDF1EB", padding: 16, gap: 8 }, completionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, track: { height: 5, borderRadius: 3, backgroundColor: "#E8EFE5", overflow: "hidden" }, fill: { height: 5, backgroundColor: "#588D64" },
});
