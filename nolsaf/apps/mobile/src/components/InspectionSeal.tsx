import { useIsFocused } from "@react-navigation/native";
import { Bath, BrickWall, Camera, Check, ChevronDown, Droplets, Flame, IdCard, Lock, MapPin, Minus, Receipt, Route, ShieldCheck, Sofa, X, Zap } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Dimensions, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import type { LongStayInspectionReport } from "../properties";
import { colors, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";

const SIZE = 184;
const EACH = 1300;

/** Every point of a home inspection: what we look at, and what we say once it passed. */
const POINTS: Record<string, { Icon: typeof Bath; look: string; good: string }> = {
  MATCHES_LISTING: { Icon: Camera, look: "Does it match the photos?", good: "It matches the photos" },
  LOCATION: { Icon: MapPin, look: "Is it where the map says?", good: "It is where the map says" },
  RIGHT_TO_LET: { Icon: IdCard, look: "May the owner rent it out?", good: "The owner may rent it out" },
  WATER: { Icon: Droplets, look: "Does the water run?", good: "The water runs" },
  POWER: { Icon: Zap, look: "Does the electricity work?", good: "The electricity works" },
  SANITATION: { Icon: Bath, look: "Is the bathroom clean?", good: "The bathroom is clean" },
  SECURITY: { Icon: Lock, look: "Do doors and windows lock?", good: "Doors and windows lock" },
  STRUCTURE: { Icon: BrickWall, look: "Any damage or damp?", good: "No serious damage or damp" },
  SAFETY: { Icon: Flame, look: "Any fire or health risk?", good: "No obvious fire risk" },
  ACCESS: { Icon: Route, look: "Can you reach it in the rains?", good: "You can reach it in the rains" },
  FURNISHING: { Icon: Sofa, look: "Is the furniture as listed?", good: "The furniture is as listed" },
  UTILITIES_AS_LISTED: { Icon: Receipt, look: "Are the bills as listed?", good: "The bills are as listed" }
};
const HEADINGS: Record<LongStayInspectionReport["status"], string> = {
  PASSED: "Checked in person by NoLSAF",
  PENDING: "We visit this home first",
  IN_REVIEW: "We visited, now we review",
  FOLLOW_UP: "One more check is needed",
  EXPIRED: "This home needs a new visit"
};
const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const day = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : dayFormat.format(date); };

type Row = { key: string; Icon: typeof Bath; words: string; label: string; required: boolean; result: "PASS" | "FAIL" | "NA" | null };

/** A ring with one part for each check. It fills once, naming what was confirmed, then rests on the result. */
export function InspectionSeal({ report }: { report: LongStayInspectionReport }) {
  const passed = report.status === "PASSED";
  const all: Row[] = passed
    ? report.checks.map(({ key, label, required, result }) => {
        const point = POINTS[key];
        const words = result === "PASS" ? point?.good ?? label : result === "FAIL" ? `Not met: ${label}` : label;
        return { key, Icon: result === "FAIL" ? X : point?.Icon ?? Check, words, label, required, result };
      })
    : Object.entries(POINTS).map(([key, { Icon, look }]) => ({ key, Icon, words: look, label: look, required: true, result: null }));
  // A point that does not apply to this home is not a gap in the ring.
  const rows = all.filter((row) => row.result !== "NA");
  const good = rows.filter((row) => row.result === "PASS").length;
  const [open, setOpen] = useState(false);
  const block = useRef<View>(null);
  const { at, play } = useTurn(block, rows.length);
  const now = at == null ? null : rows[at];
  const dates = passed ? [report.visitedOn ? `Visited ${day(report.visitedOn)}` : "", report.validUntil ? `good until ${day(report.validUntil)}` : ""].filter(Boolean).join(", ") : "Booking opens after it passes.";
  const missed = rows.some((row) => row.result === "FAIL");
  return (
    <AppCard>
      <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.center}>{HEADINGS[report.status]}</AppText>
      {rows.length ? (
        <View ref={block} collapsable={false} style={styles.block}>
          <Pressable accessibilityRole="button" accessibilityLabel={passed ? `${good} of ${rows.length} checks passed` : `${rows.length} things we check`} accessibilityHint="Shows the checks one by one" onPress={play} style={styles.ring}>
            <Svg width={SIZE} height={SIZE} viewBox="0 0 190 190">
              {rows.map((row, i) => (
                <Path key={row.key} d={part(i, rows.length)} fill="none" strokeWidth={9}
                  stroke={at === i ? colors.brand[400] : at != null && i > at ? colors.brand[100] : row.result === "PASS" ? colors.primary : row.result === "FAIL" ? colors.warning : colors.brand[100]} />
              ))}
            </Svg>
            <Middle key={at ?? "rest"} Icon={now?.Icon ?? ShieldCheck} words={now?.words ?? (passed ? `${good} of ${rows.length} passed` : `${rows.length} things to check`)} strong={!now} />
          </Pressable>
        </View>
      ) : null}
      {dates ? <AppText variant="label" tone="muted" style={styles.center}>{dates}</AppText> : null}
      {all.length ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.toggle}>
          <AppText variant="bodySmall" weight="semiBold" tone="primary">{open ? "Hide the checks" : passed ? `See all ${all.length} checks` : "See what we check"}</AppText>
          <ChevronDown size={18} color={colors.primary} style={open ? styles.turned : undefined} />
        </Pressable>
      ) : null}
      {open ? (
        <View style={styles.list}>
          {missed ? <AppText variant="label" weight="semiBold" tone="warning">Every required check passed. Something extra was not met.</AppText> : null}
          {all.map((row) => {
            const Icon = !passed ? row.Icon : row.result === "PASS" ? Check : row.result === "FAIL" ? X : Minus;
            const said = !passed || row.result === "PASS" ? "" : row.result === "FAIL" ? "Not met" : row.result === "NA" ? "Does not apply" : "Not recorded";
            return (
              <View key={row.key} accessible accessibilityLabel={`${row.result === "PASS" ? "Passed. " : said ? `${said}. ` : ""}${row.label}${row.required ? "" : ", optional"}`} style={styles.row}>
                <Icon size={16} color={row.result === "FAIL" ? colors.warning : row.result === "PASS" || !passed ? colors.primary : colors.softText} />
                <AppText variant="label" tone="muted" style={styles.flex}>{row.label}{said ? <AppText variant="label" weight="semiBold" tone={row.result === "FAIL" ? "warning" : "soft"}>{`  ${said}`}</AppText> : null}</AppText>
              </View>
            );
          })}
        </View>
      ) : null}
    </AppCard>
  );
}

/** One turn through the checks, when the ring is first on the screen. A touch plays it again. */
function useTurn(block: React.RefObject<View | null>, count: number) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const [at, setAt] = useState<number | null>(null);
  const [turns, setTurns] = useState<"wait" | "run" | "rest">("wait");
  const live = focused && !still && count > 0 && turns !== "rest";
  useEffect(() => {
    if (!live) return;
    if (turns === "run") {
      const timer = setInterval(() => {
        if (AppState.currentState === "active") setAt((now) => (now ?? -1) + 1);
      }, EACH);
      return () => clearInterval(timer);
    }
    const look = setInterval(() => {
      block.current?.measureInWindow((_x, y, _w, height) => {
        if (height > 0 && y > 0 && y + height < Dimensions.get("window").height) { setAt(0); setTurns("run"); }
      });
    }, 600);
    return () => clearInterval(look);
  }, [block, live, turns]);
  const over = at != null && at >= count;
  useEffect(() => { if (over) { setAt(null); setTurns("rest"); } }, [over]);
  return { at: over ? null : at, play: () => { if (!still && turns === "rest") { setAt(0); setTurns("run"); } } };
}

function Middle({ Icon, words, strong }: { Icon: typeof Bath; words: string; strong: boolean }) {
  const still = useReducedMotion();
  const come = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    const move = Animated.timing(come, { toValue: 1, duration: still ? 0 : 240, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [come, still]);
  return (
    <Animated.View pointerEvents="none" style={[styles.middle, { opacity: come, transform: [{ scale: come.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }]}>
      <Icon size={32} color={colors.primary} />
      <AppText variant={strong ? "bodySmall" : "label"} weight="semiBold" numberOfLines={4} maxFontSizeMultiplier={1.15} style={styles.center}>{words}</AppText>
    </Animated.View>
  );
}

/** One part of the ring, from the top, with a small gap to the next. */
function part(i: number, count: number): string {
  const each = 360 / count;
  const point = (degrees: number) => { const a = (degrees - 90) * Math.PI / 180; return `${(95 + 88 * Math.cos(a)).toFixed(2)} ${(95 + 88 * Math.sin(a)).toFixed(2)}`; };
  return `M${point(i * each + 2)}A88 88 0 ${each - 4 > 180 ? 1 : 0} 1 ${point((i + 1) * each - 2)}`;
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  flex: { flex: 1, minWidth: 0 },
  block: { alignSelf: "center", marginTop: spacing[4], marginBottom: spacing[3] },
  ring: { width: SIZE, height: SIZE },
  middle: { ...StyleSheet.absoluteFill, paddingHorizontal: 32, alignItems: "center", justifyContent: "center", gap: spacing[2] },
  toggle: { minHeight: 46, marginTop: spacing[3], flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: colors.brand[100] },
  turned: { transform: [{ rotate: "180deg" }] },
  list: { gap: spacing[2], paddingBottom: spacing[1] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] }
});
