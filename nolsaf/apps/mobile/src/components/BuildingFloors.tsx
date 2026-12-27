import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { type Building, type FloorSheet, sheetTab, sheetWords } from "../properties/building";
import { colors, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";

// Half the width and height of a sheet, its thickness, the step between sheets and how far one opens.
const W = 66, H = 23, THICK = 6, STEP = 21, OPEN = 28;
const SHADES = [colors.brand[600], colors.brand[400], colors.brand[200], colors.brand[800], colors.brand[300]];
const OTHER = "#8fa39d";
/** More rooms than this on one sheet would be dust, so only the number is said. */
const MOST_TILES = 48;
const LINES = 4;

const shade = (names: string[], name: string) => SHADES[names.indexOf(name)] ?? OTHER;
const at = (u: number, v: number) => `${(W + 1 + (u - v) * W).toFixed(1)} ${(H + 1 + (u + v - 1) * H).toFixed(1)}`;

/** The floors as thin sheets on each other. The chosen one opens like a drawer and a line joins it to its rooms. */
export function BuildingFloors({ building, thing }: { building: Building; thing: string }) {
  const { sheets, names } = building;
  const still = useReducedMotion();
  const [chosen, setChosen] = useState(0);
  const open = Math.min(chosen, sheets.length - 1);
  const lifts = useRef<Animated.Value[]>([]).current;
  while (lifts.length < sheets.length) lifts.push(new Animated.Value(lifts.length > open ? 1 : 0));
  const reach = useRef(new Animated.Value(0)).current;

  const sheet = sheets[open];
  const lines = sheet.kinds.length > LINES ? sheet.kinds.slice(0, LINES - 1) : sheet.kinds;
  const rest = sheet.kinds.slice(lines.length).reduce((sum, kind) => sum + kind.count, 0);
  const wordsHeight = Math.max(...sheets.map((one) => one.kinds.slice(0, LINES).reduce((sum, kind) => sum + (kind.name.length > 13 ? 38 : 20), 0)));
  const height = Math.max(2 * H + THICK + 4 + (sheets.length > 1 ? (sheets.length - 1) * STEP + OPEN : 0), wordsHeight);
  const base = sheets.length > 1 ? height - H - THICK - 3 : height / 2 - THICK / 2;
  const level = base - open * STEP;
  const wordsTop = Math.max(0, Math.min(height - wordsHeight, level - wordsHeight / 2));

  useEffect(() => {
    const ease = { duration: still ? 0 : 460, easing: Easing.bezier(0.3, 0, 0.2, 1), useNativeDriver: true };
    reach.setValue(0);
    const move = Animated.parallel([
      ...lifts.slice(0, sheets.length).map((lift, i) => Animated.timing(lift, { ...ease, toValue: i > open ? 1 : 0 })),
      Animated.timing(reach, { ...ease, delay: still ? 0 : 200, toValue: 1 })
    ]);
    move.start();
    return () => move.stop();
  }, [lifts, open, reach, sheets.length, still]);

  function touch(x: number, y: number) {
    // The sheets are slanted, so the one under the finger is worked out, from the top down.
    for (let i = sheets.length - 1; i >= 0; i--) {
      const middle = base - i * STEP - (i > open ? OPEN : 0);
      if (Math.abs(x - W - 1) / W + Math.abs(y - middle - THICK / 2) / (H + THICK / 2) <= 1) return setChosen(i);
    }
  }

  return (
    <AppCard>
      <AppText accessibilityRole="header" variant="body" weight="bold">{building.title}</AppText>
      {building.detail ? <AppText variant="label" tone="muted">{building.detail}</AppText> : null}

      <View style={[styles.stage, { height }]}>
        <Pressable disabled={sheets.length < 2} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
          onPress={({ nativeEvent }) => touch(nativeEvent.locationX, nativeEvent.locationY)} style={styles.drawing}>
          {sheets.map((one, i) => (
            <Animated.View key={i} pointerEvents="none" style={[styles.sheet, { top: base - i * STEP - H - 1, transform: [{ translateY: lifts[i].interpolate({ inputRange: [0, 1], outputRange: [0, -OPEN] }) }] }]}>
              <Sheet sheet={one} names={names} on={i === open} />
            </Animated.View>
          ))}
        </Pressable>
        <Animated.View pointerEvents="none" style={[styles.join, { top: level - 1, transform: [{ scaleX: reach }] }]} />
        <Animated.View pointerEvents="none" style={[styles.end, { top: level - 3, opacity: reach }]} />
        <Animated.View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${sheetWords(sheet, thing)}: ${sheet.kinds.map((kind) => `${kind.count} ${kind.name}`).join(", ")}`}
          style={[styles.words, { top: wordsTop, height: wordsHeight, opacity: reach }]}>
          {lines.map(({ name, count }) => (
            <View key={name} style={styles.kind}>
              <View style={[styles.tile, { backgroundColor: shade(names, name) }]} />
              <AppText variant="label" numberOfLines={2} maxFontSizeMultiplier={1.2} style={styles.name}>
                {/^\d/.test(name) ? `${count} × ${name}` : thing === "bedroom" ? `${count} ${count === 1 ? "bedroom" : "bedrooms"}` : `${count} ${name}`}
              </AppText>
            </View>
          ))}
          {rest ? <AppText variant="label" tone="muted" maxFontSizeMultiplier={1.2} style={styles.rest}>and {rest} more</AppText> : null}
        </Animated.View>
      </View>

      {sheets.length > 1 ? (
        <View style={styles.tabs} accessibilityRole="tablist">
          {sheets.map((one, i) => (
            <Pressable key={i} accessibilityRole="tab" accessibilityState={{ selected: i === open }} accessibilityLabel={sheetWords(one, thing)} onPress={() => setChosen(i)} style={[styles.tab, i === open && styles.tabOn]}>
              <AppText variant="label" weight={i === open ? "semiBold" : "regular"} tone={i === open ? "primary" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{sheetTab(one)}</AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={[styles.foot, sheets.length < 2 && styles.footLine]}>
        <AppText variant="caption" tone="muted" style={styles.flex}>{sheets.length > 1 ? sheetWords(sheet, thing) : building.ground ? "No stairs to climb inside" : ""}</AppText>
        <AppText variant="caption" tone="muted">Told by the owner</AppText>
      </View>
    </AppCard>
  );
}

/** One floor. Each tile on it is one room, in the colour of its kind. */
function Sheet({ sheet, names, on }: { sheet: FloorSheet; names: string[]; on: boolean }) {
  const tiles = useMemo(() => {
    if (sheet.total > MOST_TILES) return [];
    const rows = sheet.total > 24 ? 4 : sheet.total > 10 ? 3 : 2;
    const across = Math.max(3, Math.ceil(sheet.total / rows));
    const wide = 0.86 / across, deep = 0.86 / rows;
    return sheet.kinds.flatMap(({ name, count }) => Array.from({ length: count }, () => name)).map((name, i) => {
      const u = 0.07 + (i % across) * wide, v = 0.07 + Math.floor(i / across) * deep;
      const u2 = u + wide * 0.8, v2 = v + deep * 0.78;
      return { fill: shade(names, name), d: `M${at(u, v)}L${at(u2, v)}L${at(u2, v2)}L${at(u, v2)}Z` };
    });
  }, [names, sheet]);
  return (
    <Svg width={2 * W + 2} height={2 * H + THICK + 2}>
      <Path d={`M${at(0, 1)}L${at(1, 1)}L${at(1, 0)}v${THICK}L${W + 1} ${2 * H + 1 + THICK}L1 ${H + 1 + THICK}Z`} fill={on ? colors.primary : colors.brand[100]} />
      <Path d={`M${at(0, 0)}L${at(1, 0)}L${at(1, 1)}L${at(0, 1)}Z`} fill={on ? colors.white : "#f1f8f5"} stroke={on ? colors.primary : colors.brand[200]} strokeWidth={1} />
      {tiles.map(({ d, fill }, i) => <Path key={i} d={d} fill={fill} opacity={on ? 1 : 0.35} />)}
    </Svg>
  );
}

const LEFT = 2 * W + 2;

const styles = StyleSheet.create({
  stage: { marginTop: spacing[3] },
  drawing: { position: "absolute", left: 0, top: 0, bottom: 0, width: LEFT },
  sheet: { position: "absolute", left: 0 },
  join: { position: "absolute", left: LEFT - 1, width: 22, height: 1.5, backgroundColor: colors.primary, transformOrigin: "left" },
  end: { position: "absolute", left: LEFT + 19, width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary },
  words: { position: "absolute", left: LEFT + 34, right: 0, justifyContent: "center" },
  kind: { flexDirection: "row", alignItems: "flex-start", gap: 7, minHeight: 20 },
  tile: { width: 8, height: 8, borderRadius: 2, marginTop: 5 },
  name: { flex: 1, minWidth: 0, lineHeight: 18 },
  rest: { marginLeft: 15, lineHeight: 18 },
  tabs: { flexDirection: "row", borderTopWidth: 1, borderColor: colors.brand[50], marginTop: spacing[2] },
  tab: { flex: 1, minHeight: 44, marginTop: -1, alignItems: "center", justifyContent: "center", borderTopWidth: 2, borderColor: "transparent" },
  tabOn: { borderColor: colors.primary },
  foot: { flexDirection: "row", justifyContent: "space-between", gap: 8, borderTopWidth: 1, borderColor: colors.brand[50], paddingTop: spacing[2] },
  footLine: { marginTop: spacing[3] },
  flex: { flex: 1, minWidth: 0 }
});
