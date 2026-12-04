import { ArrowRight, ChevronLeft, ChevronRight, Clock3, Coffee, MapPin, Moon, Sparkles, Sun, Sunrise } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { colors, radius, spacing } from "../theme";
import {
  DayPeriod,
  DiscoveryItineraryDay,
  formatClock,
  formatSpan,
  meaningfulVibe,
  parseClock,
  periodOf,
  splitDayTitle
} from "../tours";
import { AppText } from "./AppText";

/** A soft dark fade over the lower part of a photo, so white text on it stays readable. */
export function PhotoScrim({ from = 0.35, strength = 0.78 }: { from?: number; strength?: number }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="tourScrim" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.primaryDeep} stopOpacity={0.18} />
            <Stop offset={String(from)} stopColor={colors.primaryDeep} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.primaryDeep} stopOpacity={strength} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#tourScrim)" />
      </Svg>
    </View>
  );
}

/** "Arusha -> Tarangire -> Serengeti" as a connected line of stops. */
export function RouteLine({ stops, inverse }: { stops: string[]; inverse?: boolean }) {
  if (stops.length === 0) return null;
  return (
    <View style={styles.routeWrap}>
      {stops.map((stop, i) => (
        <View key={`${stop}-${i}`} style={styles.routeStop}>
          <View style={[styles.routeDot, i === 0 && styles.routeDotStart, inverse && styles.routeDotInverse]} />
          <AppText variant="caption" weight="semiBold" tone={inverse ? "inverse" : "default"} numberOfLines={1}>
            {stop}
          </AppText>
          {i < stops.length - 1 ? <ArrowRight color={inverse ? colors.brand[200] : colors.softText} size={12} /> : null}
        </View>
      ))}
    </View>
  );
}

const PERIOD_ICON: Record<DayPeriod, typeof Sun> = {
  "Early morning": Sunrise,
  Morning: Coffee,
  Afternoon: Sun,
  Evening: Moon,
  Anytime: Clock3
};

type Step = {
  key: string;
  start: number | null;
  end: number | null;
  startLabel: string;
  endLabel: string;
  activity: string;
  vibe: string | null;
  period: DayPeriod;
  gapBefore: number;
};

function buildSteps(day: DiscoveryItineraryDay): Step[] {
  let prevEnd: number | null = null;
  return day.events.map((e, i) => {
    const start = parseClock(e.start);
    const end = parseClock(e.end);
    const gapBefore = prevEnd != null && start != null ? start - prevEnd : 0;
    prevEnd = end ?? start ?? prevEnd;
    return {
      key: `${day.day}-${i}`,
      start,
      end,
      startLabel: start != null ? formatClock(start) : e.start || "Flexible",
      endLabel: end != null ? formatClock(end) : e.end,
      activity: e.activity || "Activity",
      vibe: meaningfulVibe(e.vibe),
      period: periodOf(start),
      gapBefore
    };
  });
}

/**
 * Time based day by day plan: pick a day, then read it as a schedule grouped by part of the
 * day, each stop with its time window and length, and free time shown between stops.
 */
export function TourItinerary({ days }: { days: DiscoveryItineraryDay[] }) {
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [active]);

  const day = days[Math.min(active, days.length - 1)];
  const steps = useMemo(() => (day ? buildSteps(day) : []), [day]);
  const timedStops = useMemo(() => days.reduce((n, d) => n + d.events.length, 0), [days]);
  if (!day) return null;

  const head = splitDayTitle(day.title);
  const starts = steps.map((s) => s.start).filter((v): v is number => v != null);
  const ends = steps.map((s) => s.end ?? s.start).filter((v): v is number => v != null);
  const window = starts.length && ends.length ? `${formatClock(Math.min(...starts))} to ${formatClock(Math.max(...ends))}` : null;
  const longText = day.description.length > 220;

  return (
    <View style={styles.itin}>
      <View style={styles.itinHead}>
        <AppText variant="titleSm" weight="extraBold">
          Day by day
        </AppText>
        <AppText variant="caption" tone="soft">
          {days.length} {days.length === 1 ? "day" : "days"}
          {timedStops ? `, ${timedStops} timed stops` : ""}
        </AppText>
      </View>

      {days.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayTabs}>
          {days.map((d, i) => {
            const on = i === active;
            const t = splitDayTitle(d.title);
            return (
              <Pressable
                key={`tab-${d.day}-${i}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setActive(i)}
                style={[styles.dayTab, on && styles.dayTabOn]}
              >
                <AppText variant="caption" weight="extraBold" tone={on ? "inverse" : "primary"}>
                  Day {d.day}
                </AppText>
                <AppText variant="caption" numberOfLines={1} style={on ? styles.dayTabSubOn : styles.dayTabSub}>
                  {t.to || t.title || `${d.events.length} stops`}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={styles.dayPanel}>
        {head.from && head.to ? (
          <View style={styles.dayRoute}>
            <View style={styles.dayRouteEnd}>
              <AppText variant="caption" tone="soft">
                From
              </AppText>
              <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                {head.from}
              </AppText>
            </View>
            <View style={styles.dayRouteArrow}>
              <ArrowRight color={colors.primary} size={16} />
            </View>
            <View style={styles.dayRouteEnd}>
              <AppText variant="caption" tone="soft">
                To
              </AppText>
              <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
                {head.to}
              </AppText>
            </View>
          </View>
        ) : head.title ? (
          <AppText variant="body" weight="bold">
            {head.title}
          </AppText>
        ) : null}

        {window || steps.length ? (
          <View style={styles.dayFacts}>
            {window ? (
              <View style={styles.dayFact}>
                <Clock3 color={colors.primary} size={13} />
                <AppText variant="caption" weight="semiBold" tone="primary">
                  {window}
                </AppText>
              </View>
            ) : null}
            {steps.length ? (
              <View style={styles.dayFact}>
                <MapPin color={colors.primary} size={13} />
                <AppText variant="caption" weight="semiBold" tone="primary">
                  {steps.length} {steps.length === 1 ? "stop" : "stops"}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        {day.description ? (
          <View>
            <AppText variant="bodySmall" tone="muted" style={styles.dayText} numberOfLines={expanded || !longText ? undefined : 4}>
              {day.description}
            </AppText>
            {longText ? (
              <Pressable accessibilityRole="button" onPress={() => setExpanded((v) => !v)} hitSlop={8}>
                <AppText variant="caption" weight="bold" tone="primary" style={styles.readMore}>
                  {expanded ? "Show less" : "Read more"}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {steps.length ? (
          <View style={styles.schedule}>
            {steps.map((s, i) => {
              const newPeriod = i === 0 || steps[i - 1].period !== s.period;
              const PeriodIcon = PERIOD_ICON[s.period];
              const span = s.start != null && s.end != null && s.end > s.start ? formatSpan(s.end - s.start) : "";
              const last = i === steps.length - 1;
              return (
                <View key={s.key}>
                  {newPeriod ? (
                    <View style={styles.periodRow}>
                      <PeriodIcon color={colors.softText} size={13} />
                      <AppText variant="caption" weight="bold" tone="soft">
                        {s.period}
                      </AppText>
                      <View style={styles.periodRule} />
                    </View>
                  ) : null}
                  {s.gapBefore >= 45 && !newPeriod ? (
                    <View style={styles.gapRow}>
                      <View style={styles.timeCol} />
                      <View style={styles.railCol}>
                        <View style={styles.railDashed} />
                      </View>
                      <AppText variant="caption" tone="soft" style={styles.gapText}>
                        Free time, {formatSpan(s.gapBefore)}
                      </AppText>
                    </View>
                  ) : null}
                  <View style={styles.stepRow}>
                    <View style={styles.timeCol}>
                      <AppText variant="bodySmall" weight="extraBold" tone="primary" numberOfLines={1}>
                        {s.startLabel}
                      </AppText>
                      {s.endLabel ? (
                        <AppText variant="caption" tone="soft" numberOfLines={1}>
                          to {s.endLabel}
                        </AppText>
                      ) : null}
                    </View>
                    <View style={styles.railCol}>
                      <View style={[styles.railDot, i === 0 && styles.railDotFirst]} />
                      {!last ? <View style={styles.railLine} /> : null}
                    </View>
                    <View style={[styles.stepBody, last && styles.stepBodyLast]}>
                      <AppText variant="bodySmall" weight="semiBold" style={styles.stepText}>
                        {s.activity}
                      </AppText>
                      {span || s.vibe ? (
                        <View style={styles.stepMeta}>
                          {span ? (
                            <AppText variant="caption" tone="soft">
                              {span}
                            </AppText>
                          ) : null}
                          {s.vibe ? (
                            <View style={styles.vibe}>
                              <Sparkles color={colors.primary} size={11} />
                              <AppText variant="caption" weight="semiBold" tone="primary" numberOfLines={1}>
                                {s.vibe}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.noTimes}>
            <Clock3 color={colors.softText} size={14} />
            <AppText variant="caption" tone="soft" style={styles.flex}>
              The operator has not added times for this day yet.
            </AppText>
          </View>
        )}

        {days.length > 1 ? (
          <View style={styles.dayNav}>
            <Pressable
              accessibilityRole="button"
              disabled={active === 0}
              onPress={() => setActive((v) => Math.max(0, v - 1))}
              style={[styles.dayNavBtn, active === 0 && styles.dayNavOff]}
            >
              <ChevronLeft color={colors.primary} size={16} />
              <AppText variant="caption" weight="bold" tone="primary">
                Day {days[Math.max(0, active - 1)].day}
              </AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={active === days.length - 1}
              onPress={() => setActive((v) => Math.min(days.length - 1, v + 1))}
              style={[styles.dayNavBtn, active === days.length - 1 && styles.dayNavOff]}
            >
              <AppText variant="caption" weight="bold" tone="primary">
                Day {days[Math.min(days.length - 1, active + 1)].day}
              </AppText>
              <ChevronRight color={colors.primary} size={16} />
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const TIME_COL = 58;
const RAIL_COL = 20;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },

  routeWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: spacing[1], columnGap: spacing[1] },
  routeStop: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  routeDot: { width: 7, height: 7, borderRadius: radius.full, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  routeDotStart: { backgroundColor: colors.primary },
  routeDotInverse: { borderColor: colors.white, backgroundColor: "transparent" },

  itin: { gap: spacing[3] },
  itinHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[2] },
  dayTabs: { gap: spacing[2], paddingRight: spacing[4] },
  dayTab: {
    width: 104,
    gap: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  dayTabOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayTabSub: { color: colors.softText },
  dayTabSubOn: { color: colors.brand[100] },

  dayPanel: {
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  dayRoute: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  dayRouteEnd: { flex: 1, minWidth: 0, gap: 1 },
  dayRouteArrow: {
    width: 30,
    height: 30,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  dayFacts: { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  dayFact: { flexDirection: "row", alignItems: "center", gap: 5 },
  dayText: { lineHeight: 21 },
  readMore: { marginTop: spacing[1] },

  schedule: { marginTop: spacing[1] },
  periodRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing[2], marginBottom: spacing[3] },
  periodRule: { flex: 1, height: 1, backgroundColor: colors.border },
  stepRow: { flexDirection: "row", minWidth: 0 },
  timeCol: { width: TIME_COL, paddingTop: 1 },
  railCol: { width: RAIL_COL, alignItems: "center" },
  railDot: {
    width: 11,
    height: 11,
    marginTop: 4,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.white
  },
  railDotFirst: { backgroundColor: colors.primary },
  railLine: { flex: 1, width: 2, marginVertical: 3, backgroundColor: colors.brand[100] },
  railDashed: { flex: 1, width: 2, backgroundColor: colors.border },
  stepBody: { flex: 1, minWidth: 0, gap: 4, paddingLeft: spacing[2], paddingBottom: spacing[4] },
  stepBodyLast: { paddingBottom: 0 },
  stepText: { lineHeight: 20 },
  stepMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[2] },
  vibe: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    borderRadius: radius.xs,
    backgroundColor: colors.brand[50],
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  gapRow: { flexDirection: "row", minHeight: 30, marginTop: -spacing[2], marginBottom: spacing[2] },
  gapText: { paddingLeft: spacing[2], alignSelf: "center", fontStyle: "italic" },
  noTimes: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  dayNav: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  },
  dayNavBtn: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: spacing[1] },
  dayNavOff: { opacity: 0 }
});
