import { ArrowRight, Car, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Coffee, Flag, Moon, Sparkles, Sun, Sunrise, Sunset } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";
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
  Evening: Sunset,
  Night: Moon,
  Anytime: Clock3
};

/**
 * The colour of the sky at that hour, kept soft: ink for the time, icon and dots,
 * line for the rail and the heading rule, soft for the icon and feel backgrounds.
 */
const PERIOD_TONE: Record<DayPeriod, { ink: string; line: string; soft: string }> = {
  "Early morning": { ink: "#be185d", line: "#fbcfe8", soft: "#fdf2f8" },
  Morning: { ink: "#b45309", line: "#fde68a", soft: "#fffbeb" },
  Afternoon: { ink: colors.primary, line: colors.brand[100], soft: colors.brand[50] },
  Evening: { ink: "#7c3aed", line: "#ddd6fe", soft: "#f5f3ff" },
  Night: { ink: "#3730a3", line: "#c7d2fe", soft: "#eef2ff" },
  Anytime: { ink: colors.softText, line: colors.border, soft: colors.surface }
};

type Step = {
  key: string;
  start: number | null;
  end: number | null;
  startLabel: string;
  endLabel: string;
  activity: string;
  vibe: string | null;
  description?: string;
  rating?: number;
  teamAverage?: number;
  teamCount?: number;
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
      description: e.description,
      rating: e.rating,
      teamAverage: e.teamAverage,
      teamCount: e.teamCount,
      period: periodOf(start),
      gapBefore
    };
  });
}

/** "Tarangire National Park" -> "Tarangire": the name a traveller says out loud. */
function shortPlace(raw: string | null | undefined) {
  return String(raw || "")
    .replace(/\s+(national park|conservation area|game reserve|marine park|np)\b\.?/i, "")
    .replace(/\s+city$/i, "")
    .trim();
}

const DEPART_RE = /(depart|fly out|flight home|drop.?off|airport|return home|end of tour)/i;
const STEP_MIN_W = 84;

/**
 * One short name per day for the stepper: the new place that day, never the one you woke up in.
 * "Karatu – Ngorongoro Crater – Departure" after a night in Karatu reads "Ngorongoro Crater",
 * with "then departure" as a small note.
 */
function stepLabels(days: DiscoveryItineraryDay[]) {
  let prev = "";
  return days.map((d) => {
    const title = splitDayTitle(d.title).title;
    const parts = title
      .split(/\s+[-–—]\s+|\s*→\s*|\s+to\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    const depart = parts.find((p) => DEPART_RE.test(p));
    const places = parts.filter((p) => !DEPART_RE.test(p));
    const fresh = places.filter((p) => shortPlace(p).toLowerCase() !== prev.toLowerCase());
    const pick = (fresh.length ? fresh : places).slice(-1)[0];
    const name = pick ? shortPlace(pick) || pick : depart ? "Departure" : `${d.events.length} stops`;
    prev = name;
    const note = depart && pick ? `then ${depart.toLowerCase()}` : null;
    return { name, note };
  });
}

/**
 * Time based day by day plan, drawn as one connected journey:
 *
 *   - a stepper of days joined by a line that fills up to the day you are reading
 *   - the day's leg (from, to) on its own little road
 *   - a single unbroken rail through the day: parts of the day are stations on it,
 *     each activity a stop with its time, length and feel, free time as a dashed stretch
 *   - the next day waiting at the bottom, so reading flows straight on
 */
export function TourItinerary({ days, currentDay }: { days: DiscoveryItineraryDay[]; currentDay?: number }) {
  const [active, setActive] = useState(() => Math.max(0, days.findIndex((day) => day.day === currentDay)));
  const [expanded, setExpanded] = useState(false);
  const [railW, setRailW] = useState(0);
  const labels = useMemo(() => stepLabels(days), [days]);
  const enter = useRef(new Animated.Value(1)).current;
  const stepper = useRef<ScrollView>(null);
  const dir = useRef(1);

  const day = days[Math.min(active, days.length - 1)];
  const steps = useMemo(() => (day ? buildSteps(day) : []), [day]);
  // Equal widths fill the viewport when possible. Longer itineraries scroll.
  const nodeW = railW ? Math.max(STEP_MIN_W, Math.floor(railW / Math.max(days.length, 1))) : STEP_MIN_W;
  const slides = railW > 0 && days.length * STEP_MIN_W > railW;

  useEffect(() => {
    if (slides) stepper.current?.scrollTo({ x: Math.max(0, active * nodeW - (railW - nodeW) / 2), animated: true });
  }, [active, nodeW, railW, slides]);

  useEffect(() => {
    setExpanded(false);
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [active, enter]);

  if (!day) return null;

  const go = (i: number) => {
    if (i === active || i < 0 || i >= days.length) return;
    dir.current = i > active ? 1 : -1;
    setActive(i);
  };

  const head = splitDayTitle(day.title);
  const starts = steps.map((s) => s.start).filter((v): v is number => v != null);
  const ends = steps.map((s) => s.end ?? s.start).filter((v): v is number => v != null);
  const window = starts.length && ends.length ? `${formatClock(Math.min(...starts))} to ${formatClock(Math.max(...ends))}` : null;
  const longText = day.description.length > 220;
  const next = active < days.length - 1 ? days[active + 1] : null;
  const nextName = next ? shortPlace(splitDayTitle(next.title).to || splitDayTitle(next.title).title) : "";
  const slide = enter.interpolate({ inputRange: [0, 1], outputRange: [dir.current * 18, 0] });

  return (
    <View style={styles.itin}>
      <View style={styles.itinHead}>
        <AppText variant="titleSm" weight="extraBold">
          Day by day
        </AppText>
        <AppText variant="caption" tone="soft">
          {days.length} {days.length === 1 ? "day" : "days"}
          {days.length > 1 ? ` · ${days.length - 1} ${days.length === 2 ? "night" : "nights"}` : ""}
        </AppText>
      </View>

      {/* Days as a connected stepper, evenly spaced */}
      {days.length > 1 ? (
        <ScrollView
          ref={stepper}
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEnabled={slides}
          onLayout={(e) => setRailW(Math.round(e.nativeEvent.layout.width))}
        >
          {days.map((d, i) => {
            const on = i === active;
            const done = i < active;
            const { name, note } = labels[i];
            return (
              <Pressable
                key={`tab-${d.day}-${i}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Day ${d.day}, ${name}`}
                onPress={() => go(i)}
                style={[styles.stepNode, { width: nodeW }]}
              >
                <View style={styles.stepTrack}>
                  <View style={[styles.stepLine, i === 0 && styles.stepLineHidden, (done || on) && styles.stepLineOn]} />
                  <View style={[styles.stepDot, done && styles.stepDotDone, on && styles.stepDotOn]}>
                    <AppText variant="caption" weight="extraBold" style={on ? styles.stepNumOn : done ? styles.stepNumDone : styles.stepNum}>
                      {d.day}
                    </AppText>
                  </View>
                  <View style={[styles.stepLine, i === days.length - 1 && styles.stepLineHidden, done && styles.stepLineOn]} />
                </View>
                <View style={styles.stepLabel}>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    Day {d.day}
                  </AppText>
                  <AppText variant="caption" weight="bold" tone={on ? "primary" : "default"} numberOfLines={1} style={styles.stepName}>
                    {name}
                  </AppText>
                  {note ? (
                    <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.stepNote}>
                      {note}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <Animated.View style={[styles.dayPanel, { opacity: enter, transform: [{ translateX: slide }] }]}>
        {/* The day's leg */}
        <View style={styles.dayHead}>
          <AppText variant="caption" weight="extraBold" tone="primary" style={styles.kicker}>
            Day {day.day}
          </AppText>
          {head.from && head.to ? (
            <View style={styles.leg}>
              <View style={styles.legEnds}>
                <AppText variant="bodySmall" weight="bold" numberOfLines={2} style={styles.legFrom}>
                  {shortPlace(head.from) || head.from}
                </AppText>
                <AppText variant="bodySmall" weight="bold" numberOfLines={2} style={styles.legTo}>
                  {shortPlace(head.to) || head.to}
                </AppText>
              </View>
              <View style={styles.legRoad}>
                <View style={styles.legDotStart} />
                <View style={styles.legLine} />
                <View style={styles.legCar}>
                  <Car color={colors.primary} size={13} />
                </View>
                <View style={styles.legLine} />
                <View style={styles.legDotEnd} />
              </View>
            </View>
          ) : head.title ? (
            <AppText variant="body" weight="bold">
              {head.title}
            </AppText>
          ) : null}
        </View>

        {window || steps.length ? (
          <View style={styles.dayFacts}>
            {window ? (
              <View style={styles.dayFact}>
                <Clock3 color={colors.primary} size={13} />
                <AppText variant="caption" weight="bold" tone="primary">
                  {window}
                </AppText>
              </View>
            ) : null}
            {steps.length ? (
              <View style={styles.dayFact}>
                <Sparkles color={colors.primary} size={13} />
                <AppText variant="caption" weight="bold" tone="primary">
                  {steps.length} {steps.length === 1 ? "activity" : "activities"}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        {day.description ? (
          <View style={styles.dayStory}>
            <Pressable disabled={!longText} onPress={() => setExpanded((v) => !v)}>
              <AppText variant="bodySmall" tone="muted" style={styles.dayText} numberOfLines={expanded || !longText ? undefined : 4}>
                {day.description.replace(/\s*\n\s*/g, " ").trim()}
              </AppText>
            </Pressable>
            {longText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={expanded ? "Show less" : "Show the whole day"}
                onPress={() => setExpanded((v) => !v)}
                hitSlop={8}
                style={styles.chevronBtn}
              >
                {expanded ? <ChevronUp color={colors.primary} size={16} /> : <ChevronDown color={colors.primary} size={16} />}
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* The day as a schedule; each part of the day carries its own colour */}
        {steps.length ? (
          <View style={styles.schedule}>
            {steps.map((s, i) => {
              const newPeriod = i === 0 || steps[i - 1].period !== s.period;
              const PeriodIcon = PERIOD_ICON[s.period];
              const tone = PERIOD_TONE[s.period];
              const span = s.start != null && s.end != null && s.end > s.start ? formatSpan(s.end - s.start) : "";
              const last = i === steps.length - 1;
              return (
                <View key={s.key}>
                  {newPeriod ? (
                    <View style={styles.periodRow}>
                      <View style={[styles.periodIcon, { backgroundColor: tone.soft }]}>
                        <PeriodIcon color={tone.ink} size={12} />
                      </View>
                      <AppText variant="caption" weight="extraBold" style={{ color: tone.ink }}>
                        {s.period}
                      </AppText>
                      <View style={[styles.periodRule, { backgroundColor: tone.line }]} />
                    </View>
                  ) : null}
                  {s.gapBefore >= 45 && !newPeriod ? (
                    <View style={styles.gapRow}>
                      <View style={styles.timeCol} />
                      <View style={styles.railCol}>
                        <View style={[styles.railDashed, { borderColor: tone.line }]} />
                      </View>
                      <AppText variant="caption" tone="soft" style={styles.gapText}>
                        Free time, {formatSpan(s.gapBefore)}
                      </AppText>
                    </View>
                  ) : null}
                  <View style={styles.stepRow}>
                    <View style={styles.timeCol}>
                      <AppText variant="bodySmall" weight="extraBold" numberOfLines={1} style={{ color: tone.ink }}>
                        {s.startLabel}
                      </AppText>
                      {s.endLabel ? (
                        <AppText variant="caption" tone="soft" numberOfLines={1}>
                          to {s.endLabel}
                        </AppText>
                      ) : null}
                    </View>
                    <View style={styles.railCol}>
                      <View style={[styles.railDot, { borderColor: tone.ink }, newPeriod && { backgroundColor: tone.ink }]} />
                      {!last ? <View style={[styles.railLine, { backgroundColor: tone.line }]} /> : null}
                    </View>
                    <View style={[styles.stepBody, last && styles.stepBodyLast]}>
                      <AppText variant="bodySmall" weight="semiBold" style={styles.stepText}>
                        {s.activity}
                      </AppText>
                      {s.description && s.description !== s.activity ? <AppText variant="caption" tone="muted">{s.description}</AppText> : null}
                      {span || s.vibe ? (
                        <View style={styles.stepMeta}>
                          {span ? (
                            <AppText variant="caption" tone="soft">
                              {span}
                            </AppText>
                          ) : null}
                          {s.vibe ? (
                            <View style={[styles.vibe, { backgroundColor: tone.soft }]}>
                              <Sparkles color={tone.ink} size={11} />
                              <AppText variant="caption" weight="semiBold" numberOfLines={1} style={{ color: tone.ink }}>
                                {s.vibe}
                              </AppText>
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                      {s.rating || s.teamCount ? (
                        <View style={styles.stepMeta}>
                          {s.rating ? <AppText variant="caption" tone="primary" weight="bold">Your rating {s.rating}/5</AppText> : null}
                          {s.teamCount ? <AppText variant="caption" tone="muted">Group average {s.teamAverage}/5 · {s.teamCount}</AppText> : null}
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

        {/* The next day waits at the bottom */}
        {days.length > 1 ? (
          <View style={styles.dayNav}>
            {active > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Back to day ${days[active - 1].day}`} onPress={() => go(active - 1)} style={styles.prevBtn} hitSlop={6}>
                <ChevronLeft color={colors.primary} size={18} />
              </Pressable>
            ) : null}
            {next ? (
              <Pressable accessibilityRole="button" onPress={() => go(active + 1)} style={({ pressed }) => [styles.nextBtn, pressed && styles.pressed]}>
                <View style={styles.flex}>
                  <AppText variant="caption" tone="soft">
                    Next, day {next.day}
                  </AppText>
                  <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
                    {nextName || `${next.events.length} activities`}
                  </AppText>
                </View>
                <View style={styles.nextArrow}>
                  <ChevronRight color={colors.white} size={16} />
                </View>
              </Pressable>
            ) : (
              <View style={styles.endRow}>
                <Flag color={colors.primary} size={14} />
                <AppText variant="caption" weight="bold" tone="primary">
                  Last day of the trip
                </AppText>
              </View>
            )}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const TIME_COL = 58;
const RAIL_COL = 20;

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.85 },
  kicker: { textTransform: "uppercase", letterSpacing: 0.8 },

  routeWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: spacing[1], columnGap: spacing[1] },
  routeStop: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  routeDot: { width: 7, height: 7, borderRadius: radius.full, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  routeDotStart: { backgroundColor: colors.primary },
  routeDotInverse: { borderColor: colors.white, backgroundColor: "transparent" },

  itin: { gap: spacing[3] },
  itinHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[2] },

  // Day stepper
  stepNode: { alignItems: "center", gap: 6 },
  stepLabel: { alignSelf: "stretch", alignItems: "center", paddingHorizontal: 4 },
  stepNote: { fontSize: 10, textAlign: "center" },
  stepTrack: { flexDirection: "row", alignItems: "center", alignSelf: "stretch" },
  stepLine: { flex: 1, height: 2, backgroundColor: colors.border },
  stepLineOn: { backgroundColor: colors.primary },
  stepLineHidden: { backgroundColor: "transparent" },
  stepDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.border
  },
  stepDotDone: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  stepDotOn: { borderColor: colors.primary, backgroundColor: colors.primary, transform: [{ scale: 1.08 }] },
  stepNum: { color: colors.softText },
  stepNumDone: { color: colors.primary },
  stepNumOn: { color: colors.white },
  stepName: { textAlign: "center", paddingHorizontal: 2 },

  // Day panel
  dayPanel: {
    gap: spacing[4],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  dayHead: { gap: spacing[2] },
  leg: { gap: 6 },
  legEnds: { flexDirection: "row", justifyContent: "space-between", gap: spacing[3] },
  legFrom: { flex: 1, minWidth: 0 },
  legTo: { flex: 1, minWidth: 0, textAlign: "right" },
  legRoad: { flexDirection: "row", alignItems: "center" },
  legDotStart: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  legDotEnd: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.white, borderWidth: 3, borderColor: colors.primary },
  legLine: { flex: 1, height: 2, backgroundColor: colors.brand[200] },
  legCar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  dayFacts: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  dayFact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: 5
  },
  dayStory: { gap: spacing[2] },
  dayText: { lineHeight: 22, textAlign: "justify" },
  chevronBtn: {
    alignSelf: "center",
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },

  // Schedule
  schedule: { marginTop: spacing[1] },
  periodRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing[2], marginBottom: spacing[3] },
  periodIcon: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  periodRule: { flex: 1, height: 1 },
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
  railLine: { flex: 1, width: 2, marginVertical: 3, borderRadius: 1, backgroundColor: colors.brand[100] },
  railDashed: { flex: 1, width: 0, borderLeftWidth: 2, borderStyle: "dashed", borderColor: colors.border },
  stepBody: { flex: 1, minWidth: 0, gap: 4, paddingLeft: spacing[2], paddingBottom: spacing[4] },
  stepBodyLast: { paddingBottom: 0 },
  stepText: { lineHeight: 20 },
  stepMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[2] },
  vibe: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: 7,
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

  // Next day
  dayNav: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[3] },
  prevBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  nextBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingLeft: spacing[3],
    paddingRight: spacing[2],
    paddingVertical: spacing[2]
  },
  nextArrow: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  endRow: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: spacing[2] }
});
