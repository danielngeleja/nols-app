import { ChevronDown, Globe, Minus, Plus, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const ADULT = colors.primary, CHILD = "#dd9c55", SHOWN = 8;
/** The flag of a two-letter country code. */
const flag = (code: string) => String.fromCodePoint(...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));

type Props = {
  /** YYYY-MM-DD */ date: string; past: boolean; onDate: () => void;
  passport: { code: string; label: string } | null; onPassport: () => void;
  adults: number; children: number; onAdults: (next: number) => void; onChildren: (next: number) => void;
};

/** The day on a calendar page, the passport with its flag, and everyone who comes standing together. */
export function TripParty({ date, past, onDate, passport, onPassport, adults, children, onAdults, onChildren }: Props) {
  const at = new Date(`${date}T00:00:00Z`), part = (options: Intl.DateTimeFormatOptions) => at.toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
  const people = [...Array.from({ length: adults }, (_, i) => ({ key: `a${i}`, child: false })), ...Array.from({ length: children }, (_, i) => ({ key: `c${i}`, child: true }))];
  // Children stay in sight in a large group.
  const kids = Math.min(children, adults > SHOWN - 3 ? 3 : SHOWN), shown = people.length <= SHOWN ? people : [...people.slice(0, Math.min(adults, SHOWN - kids)), ...people.slice(adults, adults + kids)];
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={`You leave on ${part({ weekday: "long", day: "numeric", month: "long" })}. Change it`} onPress={onDate} style={({ pressed }) => [styles.half, pressed && styles.pressed]}>
          <View style={[styles.page, past && styles.pagePast]}>
            <View style={[styles.month, past && styles.monthPast]}><AppText variant="caption" weight="bold" tone="inverse" maxFontSizeMultiplier={1}>{part({ month: "short" })}</AppText></View>
            <AppText weight="extraBold" maxFontSizeMultiplier={1} style={[styles.day, past && styles.warn]}>{part({ day: "numeric" })}</AppText>
          </View>
          <Words name="You leave" value={past ? "Choose again" : part({ weekday: "long" })} warn={past} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={passport ? `Passport, ${passport.label}. Change it` : "Choose your passport"} onPress={onPassport} style={({ pressed }) => [styles.half, styles.second, pressed && styles.pressed]}>
          <View style={[styles.book, !passport && styles.bookNone]}>
            {passport && passport.code !== "XX" ? <AppText maxFontSizeMultiplier={1} style={styles.flag}>{flag(passport.code)}</AppText> : <Globe color={passport ? colors.white : colors.warningText} size={22} />}
            <View style={[styles.print, !passport && styles.printNone]} /><View style={[styles.print, styles.printShort, !passport && styles.printNone]} />
          </View>
          <Words name="Passport" value={passport?.label ?? "Choose"} warn={!passport} />
        </Pressable>
      </View>

      <View accessible accessibilityLabel={`${adults} adults and ${children} children`} style={styles.ground}>
        <Land />
        {shown.map(({ key, child }) => <Person key={key} child={child} />)}
        {people.length > shown.length ? <View style={styles.rest}><AppText variant="label" weight="extraBold" tone="primary" maxFontSizeMultiplier={1.1}>+{people.length - shown.length}</AppText></View> : null}
      </View>

      <View style={styles.counts}>
        <Counter name="Adults" one="Adult" about="16 and over" color={ADULT} value={adults} min={1} max={20} onChange={onAdults} />
        <View style={styles.split} />
        <Counter name="Children" one="Child" about="Under 16" color={CHILD} value={children} min={0} max={10} onChange={onChildren} />
      </View>
    </View>
  );
}

function Words({ name, value, warn }: { name: string; value: string; warn: boolean }) {
  return (
    <View style={styles.words}>
      <AppText variant="caption" tone="muted" numberOfLines={1}>{name}</AppText>
      <View style={styles.pick}>
        <AppText variant="label" weight="bold" tone={warn ? "warning" : "default"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.shrink}>{value}</AppText>
        <ChevronDown color={warn ? colors.warningText : colors.primary} size={15} />
      </View>
    </View>
  );
}

/** Hills, a low sun and an acacia behind the travellers. */
function Land() {
  return (
    <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 300 84" preserveAspectRatio="xMidYMax slice">
      <Circle cx={46} cy={24} r={11} fill="#f6d9a8" />
      <Path d="M0 62C40 40 78 44 112 58c36-24 84-30 188-4v30H0Z" fill="#dcefe8" />
      <Path d="M0 74c70-14 150-12 300-4v14H0Z" fill="#cbe6dc" />
      <Path d="M264 80c1-14 0-22-1-30M264 62c4-5 8-8 11-12M263 58c-4-4-7-6-10-9" stroke="#7fb3a2" strokeWidth={2} strokeLinecap="round" fill="none" />
      <Path d="M238 49c2-9 14-14 26-14s25 5 27 14c-17-4-36-4-53 0Z" fill="#8fc4b3" />
    </Svg>
  );
}

/** Someone who comes along. They step in when they are added. */
function Person({ child }: { child: boolean }) {
  const still = useReducedMotion(), step = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return step.setValue(1);
    const move = Animated.spring(step, { toValue: 1, damping: 11, stiffness: 190, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [step, still]);
  const height = child ? 34 : 50;
  return (
    <Animated.View style={{ opacity: step, transform: [{ translateY: step.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
      <Svg width={height * 0.5} height={height} viewBox="0 0 25 50">
        <Circle cx={12.5} cy={7.5} r={6.5} fill={child ? CHILD : ADULT} />
        <Path d="M3 26c0-6 4-9.500 9.500-9.500S22 20 22 26v9.500a2 2 0 0 1-2 2h-1.500V50h-12V37.500H5a2 2 0 0 1-2-2Z" fill={child ? CHILD : ADULT} />
      </Svg>
    </Animated.View>
  );
}

function Counter({ name, one, about, color, value, min, max, onChange }: { name: string; one: string; about: string; color: string; value: number; min: number; max: number; onChange: (next: number) => void }) {
  const key = (Icon: LucideIcon, word: string, next: number, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${word} ${name.toLowerCase()}`} accessibilityState={{ disabled: off }} disabled={off} hitSlop={5} onPress={() => onChange(next)} style={({ pressed }) => [styles.key, off && styles.keyOff, pressed && styles.pressed]}><Icon color={off ? "#b6c9c2" : colors.primary} size={17} strokeWidth={2.75} /></Pressable>
  );
  return (
    <View style={styles.counter}>
      <View style={styles.keys}>
        {key(Minus, "Fewer", value - 1, value <= min)}
        <AppText weight="extraBold" maxFontSizeMultiplier={1.1} accessibilityLabel={`${value} ${name}`} style={[styles.value, !value && styles.none]}>{value}</AppText>
        {key(Plus, "More", value + 1, value >= max)}
      </View>
      <View style={styles.label}><View style={[styles.dot, { backgroundColor: color }]} /><AppText variant="label" weight="bold">{value === 1 ? one : name}</AppText></View>
      <AppText variant="caption" tone="muted">{about}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  words: { alignSelf: "stretch", alignItems: "center" },
  pick: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 3 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  warn: { color: colors.warningText },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  top: { flexDirection: "row" },
  half: { flex: 1, minWidth: 0, alignItems: "center", gap: 7, paddingHorizontal: 8, paddingVertical: spacing[3] },
  second: { borderLeftWidth: 1, borderColor: "#dfebe7" },
  page: { width: 54, height: 60, alignItems: "center", overflow: "hidden", borderRadius: 9, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  pagePast: { borderColor: "#dba96a" },
  month: { alignSelf: "stretch", height: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  monthPast: { backgroundColor: "#b9782f" },
  day: { fontSize: 23, lineHeight: 36 },
  book: { width: 46, height: 60, alignItems: "center", justifyContent: "center", gap: 4, borderTopRightRadius: 9, borderBottomRightRadius: 9, borderTopLeftRadius: 3, borderBottomLeftRadius: 3, borderLeftWidth: 4, borderColor: "#013a35", backgroundColor: colors.primary },
  bookNone: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  flag: { color: colors.white, fontSize: 24, lineHeight: 30 },
  print: { width: 20, height: 2, borderRadius: 1, backgroundColor: "#76c2b7" },
  printShort: { width: 12, marginTop: -1 },
  printNone: { backgroundColor: "#eccf9f" },
  ground: { height: 86, flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 3, borderTopWidth: 1, borderTopColor: "#dfebe7", borderBottomWidth: 3, borderBottomColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  rest: { minWidth: 32, height: 26, alignItems: "center", justifyContent: "center", marginLeft: 5, marginBottom: 10, paddingHorizontal: 6, borderRadius: 13, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  counts: { flexDirection: "row", paddingVertical: spacing[3] },
  split: { width: 1, backgroundColor: "#dfebe7" },
  counter: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 6 },
  keys: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  key: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  keyOff: { borderColor: "#dfe9e5" },
  value: { fontSize: 24, lineHeight: 30 },
  none: { color: "#8fa9a0" },
  label: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 }
});
