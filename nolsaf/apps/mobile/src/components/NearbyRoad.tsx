import { Building2, Bus, ChevronDown, ChevronUp, Fuel, House, type LucideIcon, MapPin, Plane, Route, ShieldCheck, Stethoscope, TrainFront } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { nearbyStops } from "../properties/nearby";
import type { NearbyFacility } from "../properties/propertyServices";
import { colors, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";

const ICONS: Array<[RegExp, LucideIcon]> = [
  [/police/, ShieldCheck], [/hospital|clinic|pharmac|health/, Stethoscope], [/petrol|fuel|gas/, Fuel], [/airport/, Plane], [/train|rail|sgr/, TrainFront], [/bus|station/, Bus],
  [/road/, Route], [/center|centre|conference|stadium/, Building2]
];
const DOT = 34;
const FEW = 6;

/** One road down from the stay to each place around it, nearest first. */
export function NearbyRoad({ places, alsoClose }: { places: NearbyFacility[]; alsoClose: string[] }) {
  const [all, setAll] = useState(false);
  const stops = useMemo(() => nearbyStops(places), [places]);
  if (!stops.length && !alsoClose.length) return null;
  const shown = all ? stops : stops.slice(0, FEW);
  const Arrow = all ? ChevronUp : ChevronDown;

  return (
    <AppCard>
      <AppText accessibilityRole="header" variant="body" weight="bold" style={styles.title}>What is close by</AppText>
      {stops.length ? (
        <View style={styles.start}>
          <View style={[styles.dot, styles.home]}><House color={colors.white} size={17} /></View>
          <AppText variant="bodySmall" weight="semiBold">Your stay</AppText>
        </View>
      ) : null}
      {shown.map((stop, i) => {
        const Icon = ICONS.find(([word]) => word.test(`${stop.kind} ${stop.name}`.toLowerCase()))?.[1] ?? MapPin;
        return (
          <View key={i} accessible accessibilityLabel={[stop.name, stop.kind, stop.km, stop.ways].filter(Boolean).join(", ")}>
            <View style={[styles.road, { height: stop.road }, stop.far && styles.broken]} />
            <View style={styles.stop}>
              {/* The road goes on beside the words of every place but the last. */}
              {i < shown.length - 1 ? <View style={styles.beside} /> : null}
              <View style={styles.dot}><Icon color={colors.primary} size={17} strokeWidth={1.9} /></View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold">{stop.name}</AppText>
                {stop.kind ? <AppText variant="caption" tone="muted">{stop.kind}</AppText> : null}
                {stop.ways ? <AppText variant="caption" tone="muted">{stop.ways}</AppText> : null}
              </View>
              {stop.km ? <AppText variant="label" weight="semiBold" tone="primary" style={styles.km}>{stop.km}</AppText> : null}
            </View>
          </View>
        );
      })}
      {stops.length > FEW ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: all }} onPress={() => setAll(!all)} style={styles.more}>
          <AppText variant="label" weight="semiBold" tone="primary">{all ? "Show fewer" : `${stops.length - FEW} more`}</AppText>
          <Arrow color={colors.primary} size={16} />
        </Pressable>
      ) : null}
      {alsoClose.length ? (
        <AppText variant="label" tone="muted" style={stops.length ? styles.also : undefined}>{stops.length ? "Also close by: " : ""}{alsoClose.join(", ")}</AppText>
      ) : null}
    </AppCard>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: spacing[3] },
  start: { flexDirection: "row", alignItems: "center", gap: 12 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1.5, borderColor: colors.brand[200], backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  home: { borderColor: colors.primary, backgroundColor: colors.primary },
  road: { width: 0, marginLeft: DOT / 2 - 1, borderLeftWidth: 2, borderColor: colors.brand[200] },
  broken: { borderStyle: "dashed", borderWidth: 1, borderColor: colors.brand[300] },
  stop: { flexDirection: "row", gap: 12, minHeight: DOT },
  beside: { position: "absolute", left: DOT / 2 - 1, top: DOT, bottom: 0, width: 2, backgroundColor: colors.brand[200] },
  flex: { flex: 1, minWidth: 0 },
  km: { marginTop: 1 },
  more: { alignSelf: "flex-start", minHeight: 44, marginLeft: DOT + 12, flexDirection: "row", alignItems: "center", gap: 3 },
  also: { borderTopWidth: 1, borderColor: colors.brand[50], marginTop: spacing[3], paddingTop: spacing[3] }
});
