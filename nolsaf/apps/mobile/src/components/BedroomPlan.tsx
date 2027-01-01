import { type ReactNode, useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { BEDS, bedList, bedWords, type BedName, planRows } from "../properties/sleeping";
import { colors } from "../theme";
import { AppText } from "./AppText";
import { OWN } from "./FurnitureLine";

type Bedroom = { name: string; bedsSummary: string; sleeps: number | null; /** The tenant brings the bed. */ ownBed?: boolean };

const HEIGHT = 48;
const GAP = 22;
const LONG = 203;

/** The bedrooms seen from above, sharing their walls, each with its beds drawn to size. A drawing, not the real shape. */
export function BedroomPlan({ bedrooms }: { bedrooms: Bedroom[] }) {
  const rows = planRows(bedrooms);
  return (
    <View style={styles.plan}>
      {rows.map((row, r) => (
        <View key={r} style={[styles.row, r > 0 && styles.below]}>
          {row.map((room, i) => {
            const place = rows.slice(0, r).reduce((sum, one) => sum + one.length, 0) + i;
            const named = !/^bedroom\s*\d*$/i.test(room.name);
            return (
              <View key={place} accessible accessibilityLabel={`${room.name}. ${room.bedsSummary || (room.ownBed ? "You bring the bed" : "Beds not listed")}${room.sleeps ? `. Sleeps ${room.sleeps}` : ""}`} style={[styles.room, i > 0 && styles.beside]}>
                <Settle place={place}>{room.ownBed && !room.bedsSummary ? <OwnBed /> : <Beds summary={room.bedsSummary} />}</Settle>
                {named ? <AppText variant="caption" tone="primary" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.center}>{room.name}</AppText> : null}
                <AppText variant="caption" weight="semiBold" tone={room.bedsSummary ? "default" : "soft"} maxFontSizeMultiplier={1.15} style={[styles.center, room.ownBed && !room.bedsSummary && styles.own]}>{room.ownBed && !room.bedsSummary ? "Your bed" : bedWords(room.bedsSummary)}</AppText>
                {room.sleeps ? <AppText variant="caption" tone="muted" maxFontSizeMultiplier={1.15} style={styles.center}>sleeps {room.sleeps}</AppText> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** The place a tenant's own bed takes. */
function OwnBed() {
  const { wide, long } = BEDS.Queen;
  return (
    <Svg width="100%" height={HEIGHT} viewBox={`0 0 ${wide + 8} ${LONG + 8}`}>
      <G x={4} y={4} fill="none" stroke={OWN} strokeWidth={6} strokeDasharray="16 13" strokeLinecap="round"><Rect width={wide} height={long} rx={14} /><Path d={`M4 70H${wide - 4}`} /></G>
    </Svg>
  );
}

/** One room on its own: its beds, with their names and sizes beside them. */
export function RoomBeds({ summary }: { summary: string }) {
  const beds = bedList(summary);
  if (!beds.length) return null;
  return (
    <View style={styles.alone}>
      <View style={[styles.plan, styles.small]}><Settle place={0}><Beds summary={summary} /></Settle></View>
      <View style={styles.flex}>
        {beds.map(({ bed, count }) => (
          <View key={bed} accessible style={styles.size}>
            <AppText variant="bodySmall" weight="semiBold">{count} {bed}</AppText>
            <AppText variant="caption" tone="muted">{BEDS[bed].wide} × {BEDS[bed].long} cm</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

/** All beds of one room in one drawing, so many beds shrink together and keep their sizes to each other. */
function Beds({ summary }: { summary: string }) {
  const beds = bedList(summary).flatMap(({ bed, count }) => Array<BedName>(count).fill(bed));
  if (!beds.length) return <View style={styles.none} />;
  const wide = beds.reduce((sum, bed) => sum + BEDS[bed].wide, 0) + (beds.length - 1) * GAP + 8;
  let x = 4;
  return (
    <Svg width="100%" height={HEIGHT} viewBox={`0 0 ${wide} ${LONG + 8}`}>
      {beds.map((bed, i) => {
        const { wide: w, long } = BEDS[bed];
        const left = x;
        x += w + GAP;
        const pillows = bed === "Twin" ? 1 : 2;
        const pillow = (w - 16 - (pillows - 1) * 8) / pillows;
        return (
          <G key={i} x={left} y={4}>
            <Rect width={w} height={long} rx={14} fill={colors.white} stroke={colors.primary} strokeWidth={6} />
            {Array.from({ length: pillows }, (_, p) => <Rect key={p} x={8 + p * (pillow + 8)} y={14} width={pillow} height={34} rx={10} fill={colors.brand[100]} />)}
            <Path d={`M3 70H${w - 3}V${long - 17}Q${w - 3} ${long - 3} ${w - 17} ${long - 3}H17Q3 ${long - 3} 3 ${long - 17}Z`} fill={colors.brand[400]} />
            <Rect x={3} y={70} width={w - 6} height={24} fill={colors.primary} />
          </G>
        );
      })}
    </Svg>
  );
}

/** The beds drop softly into place, once. */
function Settle({ place, children }: { place: number; children: ReactNode }) {
  const still = useReducedMotion();
  const down = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const move = Animated.timing(down, { toValue: 1, duration: still ? 0 : 480, delay: still ? 0 : Math.min(place, 8) * 90, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [down, place, still]);
  return <Animated.View style={{ opacity: down, transform: [{ translateY: down.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }] }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  plan: { borderWidth: 2, borderColor: colors.primary, borderRadius: 6, backgroundColor: "#f6fbf9", overflow: "hidden" },
  row: { flexDirection: "row" },
  below: { borderTopWidth: 1.5, borderColor: colors.brand[200] },
  room: { flex: 1, minWidth: 0, paddingTop: 10, paddingBottom: 9, paddingHorizontal: 6 },
  beside: { borderLeftWidth: 1.5, borderColor: colors.brand[200] },
  center: { textAlign: "center", marginTop: 3 },
  none: { height: HEIGHT },
  own: { color: OWN },
  alone: { flexDirection: "row", alignItems: "center", gap: 14 },
  small: { width: 112, paddingVertical: 9, paddingHorizontal: 6 },
  size: { marginVertical: 2 },
  flex: { flex: 1, minWidth: 0 }
});
