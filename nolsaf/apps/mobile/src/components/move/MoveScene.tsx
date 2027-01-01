import { Check, Luggage } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { useReducedMotion } from "../../lib/useReducedMotion";
import { colors, spacing } from "../../theme";
import { AppText } from "../AppText";

const W = 360, H = 148, BADGE = 34, ROAD = "M66 108C66 138 124 132 180 122S294 138 294 108";
type Look = "open" | "asked" | "closed" | "blank" | "ready";

/** Points along ROAD, for the guest who walks it. */
const curve = (p: number[], t: number) => { const u = 1 - t; return u ** 3 * p[0] + 3 * u * u * t * p[1] + 3 * u * t * t * p[2] + t ** 3 * p[3]; };
const STOPS = Array.from({ length: 13 }, (_, i) => i / 12);
const WAY = STOPS.map((t) => (t <= 0.5 ? { x: curve([66, 66, 124, 180], t * 2), y: curve([108, 138, 132, 122], t * 2) } : { x: curve([180, 236, 294, 294], t * 2 - 1), y: curve([122, 112, 138, 108], t * 2 - 1) }));

/** A house by the road. Dashed: not chosen yet. A dark, crossed door: it cannot take them. Lit windows: it is theirs. */
function House({ x, look }: { x: number; look: Look }) {
  const blank = look === "blank", closed = look === "closed", line = blank ? "#8dbcae" : closed ? "#93a39e" : "#02665e", dash = blank ? "5 4" : undefined;
  const glass = look === "ready" ? "#f4b740" : blank ? "none" : closed ? "#cbd6d2" : "#dff1ea";
  return (
    <G x={x}>
      <Path d="M-38 58 0 26l38 32" fill="none" stroke={line} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dash} />
      <Path d="M-30 54 0 29l30 25v54h-60z" fill={closed ? "#eef2f0" : "#fff"} fillOpacity={blank ? 0.45 : 1} stroke={line} strokeWidth={2.5} strokeLinejoin="round" strokeDasharray={dash} />
      <Rect x={-23} y={66} width={13} height={14} rx={1.5} fill={glass} stroke={line} strokeWidth={2} strokeDasharray={blank ? "3 3" : undefined} />
      <Rect x={10} y={66} width={13} height={14} rx={1.5} fill={glass} stroke={line} strokeWidth={2} strokeDasharray={blank ? "3 3" : undefined} />
      <Path d="M-8 108V77a8 8 0 0 1 16 0v31z" fill={blank ? "none" : closed ? "#7c8d87" : look === "asked" ? "#dba96a" : "#02665e"} stroke={line} strokeWidth={2} strokeDasharray={blank ? "3 3" : undefined} />
      {closed ? <Path d="m-4 86 8 8m0-8-8 8" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" /> : blank ? null : <Circle cx={4} cy={92} r={1.6} fill="#fff" />}
    </G>
  );
}

/** The two places and the road between them. The guest stands where the move stands. */
export function MoveScene({ from, to, km, reach, left, right }: { from: string; to?: string; km?: string; reach: number; left: Look; right: Look }) {
  const still = useReducedMotion(), go = useRef(new Animated.Value(reach)).current, [width, setWidth] = useState(0), scale = width / W, done = reach >= 1;
  useEffect(() => {
    if (still) { go.setValue(reach); return; }
    const walk = Animated.timing(go, { toValue: reach, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    walk.start();
    return () => walk.stop();
  }, [go, reach, still]);
  const along = (key: "x" | "y") => go.interpolate({ inputRange: STOPS, outputRange: WAY.map((point) => point[key] * scale - BADGE / 2) });
  return (
    <View accessible accessibilityLabel={`From ${from}${to ? ` to ${to}` : ""}${km ? `, ${km}` : ""}`}>
      <View style={styles.scene} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
          <Path d={`M0 92C70 80 120 98 190 88S310 78 ${W} 92V${H}H0z`} fill="#c3e5db" />
          <Path d={`M0 112C90 100 220 116 ${W} 106V${H}H0z`} fill="#aedacc" />
          {[[128, 86, 9], [148, 90, 6], [226, 84, 8]].map(([x, y, r]) => <G key={x}><Path d={`M${x} ${y}v${r + 5}`} stroke="#5f9d8d" strokeWidth={2.5} strokeLinecap="round" /><Circle cx={x} cy={y - r / 2} r={r} fill="#73b3a2" /></G>)}
          <Path d={ROAD} fill="none" stroke="#fff" strokeWidth={13} strokeLinecap="round" />
          <Path d={ROAD} fill="none" stroke="#02665e" strokeWidth={2.4} strokeLinecap="round" strokeDasharray="1 7" />
          <House x={66} look={left} /><House x={294} look={right} />
        </Svg>
        {width ? (
          <Animated.View style={[styles.guest, done && styles.arrived, { transform: [{ translateX: along("x") }, { translateY: along("y") }] }]}>
            {done ? <Check color={colors.white} size={17} strokeWidth={3} /> : <Luggage color={colors.white} size={17} />}
          </Animated.View>
        ) : null}
        {km ? <View pointerEvents="none" style={styles.far}><AppText variant="label" weight="bold" maxFontSizeMultiplier={1.15} style={styles.km}>{km}</AppText></View> : null}
      </View>
      <View style={styles.names}>
        <AppText variant="label" weight="semiBold" tone={left === "closed" ? "muted" : "default"} numberOfLines={2} style={[styles.name, left === "closed" && styles.gone]}>{from}</AppText>
        <AppText variant="label" weight={to ? "bold" : "semiBold"} tone={to ? "primary" : "muted"} numberOfLines={2} style={[styles.name, styles.right]}>{to ?? "Your new place"}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { width: "100%", aspectRatio: W / H, overflow: "hidden", backgroundColor: "#e4f4ef" },
  guest: { position: "absolute", top: 0, left: 0, width: BADGE, height: BADGE, borderRadius: BADGE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2.5, borderColor: colors.white, backgroundColor: "#063f3a" },
  arrived: { backgroundColor: "#1f8a4c" },
  far: { position: "absolute", top: 14, left: 0, right: 0, alignItems: "center" },
  km: { overflow: "hidden", borderRadius: 7, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: colors.white, color: "#063f3a" },
  names: { flexDirection: "row", justifyContent: "space-between", gap: spacing[4], paddingHorizontal: spacing[3], paddingVertical: 10 },
  name: { flex: 1 },
  right: { textAlign: "right" },
  gone: { textDecorationLine: "line-through" }
});
