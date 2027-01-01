import { ChevronLeft, ChevronRight, Moon } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { addDays, aroundDay, chooseDay, comingDays, eventStrip, isLong, nightsOf, nightWord, shortDay } from "../../events/eventStays";
import { dayParts } from "../../events/eventWords";
import type { KeyDay, Nights } from "../../events/types";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { radius, spacing } from "../../theme";
import { AppText } from "../AppText";

const WIDE = 52;
/** Up to this many days stand side by side; more of them slide. */
const FIT = 7;

type Props = { event: { startsOn: string; endsOn: string }; keyDays: KeyDay[]; today: string; nights: Nights; onChange: (nights: Nights) => void };

/** The nights, on the dark half of the ticket: arriving and leaving as on a boarding pass, over one band of days. White is the stay, mint the event. */
export function EventDays({ event, keyDays, today, nights, onChange }: Props) {
  const long = isLong(event), days = useMemo(() => eventStrip(event, today), [event, today]);
  const [leaving, setLeaving] = useState(false);
  const row = useRef<ScrollView>(null);
  const [box, setBox] = useState(0);
  const slides = days.length > FIT, width = slides ? WIDE : box / days.length;
  const at = days.indexOf(nights.checkIn);
  useEffect(() => {
    if (box && slides && at >= 0) row.current?.scrollTo({ x: Math.max(0, (at - 1) * WIDE), animated: true });
  }, [at, box, slides]);
  const coming = comingDays(keyDays, today), label = new Map(keyDays.map((d) => [d.on, d.label]));

  // The stay is one piece that stretches from day to day.
  const inside = days.filter((d) => d >= nights.checkIn && d <= nights.checkOut).length, from = Math.max(0, days.findIndex((d) => d >= nights.checkIn));
  const still = useReducedMotion(), start = useRef(new Animated.Value(from)).current, span = useRef(new Animated.Value(inside)).current;
  useEffect(() => {
    const go = (value: Animated.Value, toValue: number) => Animated.timing(value, { toValue, duration: still ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    const move = Animated.parallel([go(start, from), go(span, inside)]);
    move.start();
    return () => move.stop();
  }, [from, inside, span, start, still]);

  function touch(day: string) {
    const next = chooseDay(day, nights, event, today, leaving);
    if (!next) return;
    setLeaving(long && !(leaving && day > nights.checkIn));
    onChange(next);
  }

  return (
    <View>
      <View style={styles.head}>
        <Side title="Arrive" day={nights.checkIn} />
        <View style={styles.way}>
          <View style={styles.wire} />
          <View style={styles.count}><Moon color="#063f3a" fill="#063f3a" size={13} /><AppText accessibilityLiveRegion="polite" variant="label" weight="bold" maxFontSizeMultiplier={1.2} style={styles.dark}>{nightWord(nightsOf(nights))}</AppText></View>
          <View style={styles.wire} />
        </View>
        <Side title={leaving ? "Touch a day" : "Leave"} day={nights.checkOut} end />
      </View>
      {long && coming.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.matches}>
          {coming.map((d) => {
            const on = nights.checkIn <= d.on && nights.checkOut > d.on;
            return (
              <Pressable key={d.on} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { setLeaving(false); onChange(aroundDay(d.on, today)); }} style={[styles.match, on && styles.matchOn]}>
                <AppText variant="label" weight="bold" style={on ? styles.dark : styles.white}>{shortDay(d.on)}</AppText>
                <AppText variant="caption" numberOfLines={1} style={on ? styles.dark : styles.pale}>{d.label}</AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <ScrollView ref={row} horizontal scrollEnabled={slides} showsHorizontalScrollIndicator={false} onLayout={(e) => setBox(e.nativeEvent.layout.width)} style={slides ? styles.bleed : null} contentContainerStyle={slides ? styles.slide : null}>
        {box ? <View style={styles.band}>
          {inside ? <Animated.View pointerEvents="none" style={[styles.stay, { left: Animated.multiply(start, width), width: Animated.multiply(span, width) }]} /> : null}
          {days.map((day) => {
            const { day: date, weekday, short } = dayParts(day);
            const first = day === nights.checkIn, last = day === nights.checkOut, on = day >= nights.checkIn && day <= nights.checkOut;
            const main = long ? label.has(day) : day >= event.startsOn && day <= event.endsOn, open = Boolean(chooseDay(day, nights, event, today, leaving));
            // An arrow on the day beside the stay: it can be made longer that way.
            const Arrow = long || main || !open ? null : addDays(day, 1) === nights.checkIn ? ChevronLeft : addDays(day, -1) === nights.checkOut ? ChevronRight : null;
            const ink = on || (main && !long) ? styles.dark : open || main ? styles.white : styles.gone;
            return (
              <Pressable key={day} accessibilityRole="button" disabled={!open} accessibilityState={{ selected: on, disabled: !open }}
                accessibilityLabel={`${weekday} ${date} ${short}${main ? `, ${label.get(day) ?? "the event"}` : ""}${first ? ", you arrive" : last ? ", you leave" : ""}`}
                onPress={() => touch(day)} style={({ pressed }) => [styles.day, { width }, pressed && styles.pressed]}>
                {main ? <View style={[styles.main, long && !on && styles.mainOff]} /> : null}
                <AppText variant="caption" maxFontSizeMultiplier={1.1} style={ink}>{date === 1 ? short : weekday.slice(0, 3)}</AppText>
                <AppText variant="body" weight="extraBold" maxFontSizeMultiplier={1.1} style={[styles.date, ink]}>{date}</AppText>
                <View style={styles.under}>
                  {main ? <AppText variant="caption" weight="bold" numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.event, ink]}>Event</AppText> : Arrow ? <Arrow color="#7fe0c8" size={15} strokeWidth={3} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View> : null}
      </ScrollView>
    </View>
  );
}

/** One end of the stay. */
function Side({ title, day, end }: { title: string; day: string; end?: boolean }) {
  const { day: date, weekday, short } = dayParts(day), side = end ? styles.right : null;
  return (
    <View style={styles.side}>
      <AppText variant="caption" weight="semiBold" numberOfLines={1} style={[styles.mint, side]}>{title}</AppText>
      <AppText variant="body" weight="extraBold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1} style={[styles.white, side]}>{weekday.slice(0, 3)} {date} {short}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginBottom: spacing[4] },
  side: { flexShrink: 1, minWidth: 0 },
  right: { textAlign: "right" },
  way: { flex: 1, minWidth: 92, height: 26, flexDirection: "row", alignItems: "center" },
  wire: { flex: 1, height: 2, backgroundColor: "#7fe0c8" },
  count: { height: 26, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: 13, backgroundColor: "#7fe0c8" },
  white: { color: "#ffffff" }, dark: { color: "#063f3a" }, mint: { color: "#7fe0c8" }, pale: { color: "#b5dcd1" }, gone: { color: "#6ba094" },
  bleed: { marginHorizontal: -spacing[4] },
  slide: { paddingHorizontal: spacing[4] },
  matches: { gap: spacing[2], paddingHorizontal: spacing[4], paddingBottom: spacing[4] },
  match: { minHeight: 44, maxWidth: 150, justifyContent: "center", paddingHorizontal: spacing[3], paddingVertical: 6, borderRadius: radius.sm, borderWidth: 1, borderColor: "#3d7a70" },
  matchOn: { borderColor: "#7fe0c8", backgroundColor: "#7fe0c8" },
  band: { flexDirection: "row", borderRadius: radius.md, backgroundColor: "#0b5a52" },
  stay: { position: "absolute", top: 0, bottom: 0, borderRadius: radius.md, backgroundColor: "#ffffff" },
  day: { alignItems: "center", paddingTop: 9, paddingBottom: 6 },
  pressed: { opacity: 0.6 },
  main: { position: "absolute", top: 4, bottom: 4, left: 3, right: 3, borderRadius: radius.sm, backgroundColor: "#7fe0c8" },
  mainOff: { borderWidth: 1, borderColor: "#7fe0c8", backgroundColor: "transparent" },
  date: { marginTop: 1 },
  under: { height: 17, justifyContent: "center" },
  event: { fontSize: 11, lineHeight: 14 }
});
