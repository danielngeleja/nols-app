import { BadgeCheck, Check, HardHat, House, type LucideIcon, Minus, ReceiptText, Wrench, X } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

export type VisitCheck = { key: string; Icon: LucideIcon; label: string; required: boolean; result: "PASS" | "FAIL" | "NA" | null };

/** The visit in the order we make it, and each check in one or two words. The full question is read out. */
const STOPS: Array<{ name: string; Icon: LucideIcon; checks: Record<string, string> }> = [
  { name: "Is it real?", Icon: House, checks: { MATCHES_LISTING: "Photos", LOCATION: "Place on map", RIGHT_TO_LET: "Owner" } },
  { name: "Does it work?", Icon: Wrench, checks: { WATER: "Water", POWER: "Electricity", SANITATION: "Bathroom", SECURITY: "Locks" } },
  { name: "Is it safe?", Icon: HardHat, checks: { STRUCTURE: "Walls", SAFETY: "Fire and health", ACCESS: "Road in rains" } },
  { name: "Is it as promised?", Icon: ReceiptText, checks: { FURNISHING: "Furniture", UTILITIES_AS_LISTED: "Bills" } }
];
const NODE = 36;

/** What we look at, as the stops of one visit. After it, each stop says how it went. */
export function InspectionVisit({ checks, done }: { checks: VisitCheck[]; done: boolean }) {
  const known = new Set(STOPS.flatMap((stop) => Object.keys(stop.checks))), more = checks.filter(({ key }) => !known.has(key));
  const stops = [
    ...STOPS.map(({ name, Icon, checks: words }) => ({ name, Icon, checks: checks.filter(({ key }) => words[key]).map((check) => ({ ...check, word: words[check.key] })) })),
    { name: "Also checked", Icon: BadgeCheck, checks: more.map((check) => ({ ...check, word: check.label })) }
  ].filter((stop) => stop.checks.length);
  const still = useReducedMotion(), go = useRef(new Animated.Value(0)).current, count = stops.length;
  useEffect(() => {
    const walk = Animated.timing(go, { toValue: count, duration: still ? 0 : count * 190, easing: Easing.out(Easing.quad), useNativeDriver: true });
    walk.start();
    return () => walk.stop();
  }, [count, go, still]);

  return (
    <View style={styles.visit}>
      {stops.map((stop, i) => {
        const missed = done && stop.checks.some(({ result }) => result === "FAIL"), good = done && !missed && stop.checks.some(({ result }) => result === "PASS");
        const come = go.interpolate({ inputRange: [i, i + 1], outputRange: [0, 1], extrapolate: "clamp" });
        return (
          <Animated.View key={stop.name} style={[styles.stop, { opacity: come, transform: [{ translateY: go.interpolate({ inputRange: [i, i + 1], outputRange: [-10, 0], extrapolate: "clamp" }) }] }]}>
            {i < count - 1 ? <View style={[styles.road, good && styles.roadGood]} /> : null}
            <View style={[styles.node, good && styles.nodeGood, missed && styles.nodeMissed]}><stop.Icon size={18} color={good ? colors.white : missed ? colors.warningText : colors.primary} /></View>
            <View style={styles.body}>
              <AppText variant="bodySmall" weight="bold" style={styles.name}>{stop.name}</AppText>
              <View style={styles.checks}>
                {stop.checks.map(({ key, Icon, word, label, required, result }) => {
                  const Mark = !done ? Icon : result === "PASS" ? Check : result === "FAIL" ? X : Minus;
                  const said = !done || result === "PASS" ? "" : result === "FAIL" ? "not met" : result === "NA" ? "not needed" : "not recorded";
                  return (
                    <View key={key} accessible accessibilityLabel={`${done && result === "PASS" ? "Passed. " : ""}${label}${said ? `, ${said}` : ""}${required ? "" : ", optional"}`} style={[styles.check, stop.name === "Also checked" && styles.whole]}>
                      <Mark size={17} strokeWidth={done ? 2.6 : 2} color={result === "FAIL" ? colors.warning : done && result !== "PASS" ? colors.softText : colors.primary} />
                      <AppText variant="label" weight="medium" style={styles.flex}>{word}{said ? <AppText variant="label" weight="semiBold" tone={result === "FAIL" ? "warning" : "soft"}>{` ${said}`}</AppText> : null}</AppText>
                    </View>
                  );
                })}
              </View>
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  visit: { paddingTop: spacing[1] },
  stop: { flexDirection: "row", gap: 12 },
  road: { position: "absolute", left: NODE / 2 - 1, top: NODE, bottom: 0, width: 2, backgroundColor: "#a9cfc3" },
  roadGood: { backgroundColor: colors.primary },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  nodeGood: { borderColor: colors.primary, backgroundColor: colors.primary },
  nodeMissed: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  body: { flex: 1, minWidth: 0, paddingBottom: spacing[4] },
  name: { minHeight: NODE, lineHeight: NODE },
  checks: { flexDirection: "row", flexWrap: "wrap" },
  check: { width: "50%", minHeight: 28, flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 6 },
  whole: { width: "100%" }
});
