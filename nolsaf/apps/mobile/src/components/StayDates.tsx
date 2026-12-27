import { CalendarDays, Moon, RotateCw } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { barDay, barNights, stayBarState } from "../properties/stayBar";
import { freeWords, stripDays, touchDay } from "../properties/stayDays";
import { colors, radius, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";

const DAY = 44;

type Props = {
  today: string;
  checkIn: string;
  checkOut: string;
  loading: boolean;
  /** Rooms left on those dates: undefined before asking, null when the answer did not come. */
  left: number | null | undefined;
  sells: "place" | "unit" | "room";
  onDates: (checkIn: string, checkOut: string) => void;
  onCalendar: () => void;
};

/** Arrival and leaving joined by a line, the next days to touch, and what is free on them. */
export function StayDates({ today, checkIn, checkOut, loading, left, sells, onDates, onCalendar }: Props) {
  const still = useReducedMotion();
  /** Arrival touched, leaving not yet. The page keeps its old dates until both are known. */
  const [from, setFrom] = useState("");
  const start = from || checkIn;
  const end = from ? "" : checkOut;
  const days = useMemo(() => stripDays(today, checkIn, checkOut), [today, checkIn, checkOut]);
  const state = from ? "none" : stayBarState(checkIn, checkOut, loading, left);
  const words = from ? "Now touch the day you leave" : freeWords(state, left, sells, checkIn, checkOut);
  const strip = useRef<ScrollView>(null);
  const fill = useRef(new Animated.Value(0)).current;
  const full = end ? 1 : start ? 0.35 : 0;

  useEffect(() => setFrom(""), [checkIn, checkOut]);
  useEffect(() => {
    const move = Animated.timing(fill, { toValue: full, duration: still ? 0 : 420, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [fill, full, still]);
  useEffect(() => {
    // Dates chosen in the calendar are brought into view.
    const at = days.indexOf(checkIn);
    if (at >= 0) strip.current?.scrollTo({ x: Math.max(0, (at - 1) * DAY), animated: !still });
  }, [checkIn, days, still]);

  function touch(day: string) {
    const next = touchDay(from, day);
    if (next.to) {
      setFrom("");
      if (next.from !== checkIn || next.to !== checkOut) onDates(next.from, next.to);
    } else setFrom(next.from);
  }

  const good = state === "free";
  return (
    <AppCard style={styles.card}>
      <View style={styles.ends}>
        <End name="Check in" day={start} />
        <View style={styles.middle}>
          <View style={styles.line}><Animated.View style={[styles.fill, { transform: [{ scaleX: fill }] }]} /></View>
          <View style={styles.nights}>
            <Moon color={colors.primary} size={13} />
            {end ? <AppText variant="caption" weight="semiBold" tone="primary">{barNights(start, end)} {barNights(start, end) === 1 ? "night" : "nights"}</AppText> : null}
          </View>
        </View>
        <End name="Check out" day={end} right />
      </View>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.days}>
        {days.map((day) => {
          const edge = day === start || day === end;
          const inside = Boolean(end) && day > start && day < end;
          const [week, date, month] = barDay(day).split(" ");
          return (
            <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${barDay(day)}${day === start ? ", you arrive" : day === end ? ", you leave" : ""}`}
              accessibilityState={{ selected: edge || inside }} onPress={() => touch(day)}
              style={({ pressed }) => [styles.day, inside && styles.inside, pressed && !edge && styles.pressed]}>
              {/* The band runs under the two rounded ends. */}
              {edge && start && end ? <View style={[styles.half, day === start ? styles.halfRight : styles.halfLeft]} /> : null}
              <View style={[styles.face, edge && styles.edge]}>
                <AppText variant="caption" tone={edge ? "inverse" : "muted"} maxFontSizeMultiplier={1.15}>{date === "1" ? month : week}</AppText>
                <AppText variant="bodySmall" weight="semiBold" tone={edge ? "inverse" : "default"} maxFontSizeMultiplier={1.15}>{date}</AppText>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.foot}>
        {good ? <View style={styles.dot} /> : null}
        {state === "unknown" ? (
          <Pressable accessibilityRole="button" onPress={() => onDates(checkIn, checkOut)} style={styles.again}>
            <RotateCw color={colors.primary} size={14} />
            <AppText variant="label" weight="semiBold" tone="primary" style={styles.words}>{words}</AppText>
          </Pressable>
        ) : (
          <AppText accessibilityLiveRegion="polite" variant="label" weight={good || state === "taken" ? "semiBold" : "regular"}
            tone={good ? "primary" : "muted"} style={[styles.words, state === "taken" && styles.taken]}>{words}</AppText>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Open the full calendar" onPress={() => { setFrom(""); onCalendar(); }} style={styles.calendar}>
          <CalendarDays color={colors.primary} size={20} />
        </Pressable>
      </View>
    </AppCard>
  );
}

function End({ name, day, right }: { name: string; day: string; right?: boolean }) {
  return (
    <View>
      <AppText variant="caption" tone="muted" style={right && styles.right}>{name}</AppText>
      <AppText variant="bodySmall" weight="semiBold" tone={day ? "default" : "soft"} style={right && styles.right}>{day ? barDay(day) : "Pick a day"}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingBottom: 0, overflow: "hidden" },
  ends: { flexDirection: "row", alignItems: "center", gap: 10 },
  right: { textAlign: "right" },
  middle: { flex: 1, minWidth: 40, height: 24, justifyContent: "center", alignItems: "center" },
  line: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: colors.brand[100] },
  fill: { height: 2, backgroundColor: colors.primary, transformOrigin: "left" },
  nights: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, backgroundColor: colors.card },
  strip: { marginHorizontal: -spacing[4], marginTop: spacing[3] },
  days: { paddingHorizontal: spacing[4] },
  day: { width: DAY, height: 52 },
  inside: { backgroundColor: colors.brand[50] },
  half: { position: "absolute", top: 0, bottom: 0, width: DAY / 2, backgroundColor: colors.brand[50] },
  halfRight: { right: 0 },
  halfLeft: { left: 0 },
  face: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  edge: { backgroundColor: colors.primary },
  pressed: { opacity: 0.5 },
  foot: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, marginTop: spacing[2], borderTopWidth: 1, borderColor: colors.brand[50] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  again: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  words: { flex: 1, minWidth: 0 },
  taken: { color: "#96482a" },
  calendar: { width: 44, height: 44, alignItems: "flex-end", justifyContent: "center" }
});
