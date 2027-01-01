import { Bus, Flag, GraduationCap, HeartPulse, type LucideIcon, MapPin, Plane, Trophy } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

import type { PlaceKind } from "../../near/nearPlace";
import { colors } from "../../theme";
import { AppText } from "../AppText";

export const KIND_ICONS: Record<PlaceKind, LucideIcon> = { university: GraduationCap, hospital: HeartPulse, airport: Plane, venue: Trophy, bus: Bus, place: MapPin, area: MapPin };
export type Side = "right" | "left" | "up" | "down";

/** A name beside its dot, on the side where there is room. The middle of the dot is the place itself. */
function Name({ side, text, off }: { side: Side; text: string; off: number }) {
  const across = side === "up" || side === "down";
  return (
    <View style={[styles.name, across ? { left: -80, alignItems: "center", [side === "up" ? "bottom" : "top"]: off - 2 } : side === "left" ? { right: off - 1, top: -12, alignItems: "flex-end" } : { left: off - 1, top: -12, alignItems: "flex-start" }]}>
      <AppText variant="caption" weight="bold" maxFontSizeMultiplier={1} numberOfLines={1} style={styles.nameText}>{text}</AppText>
    </View>
  );
}
/** A town with the number of places people come for, or places that stand too close to tell apart. */
export function TownMark({ count, name, side = "right", on }: { count: number; name?: string; side?: Side; on: boolean }) {
  return <><View style={[styles.dot, on && styles.dotOn]}><AppText variant="caption" weight="extraBold" maxFontSizeMultiplier={1} style={on ? styles.white : styles.green}>{count}</AppText></View>{name ? <Name side={side} text={name} off={14} /> : null}</>;
}
export function PlaceMark({ kind, name, side = "right", on }: { kind: PlaceKind; name: string; side?: Side; on: boolean }) {
  const Icon = KIND_ICONS[kind] ?? MapPin;
  return <><View style={[styles.dot, styles.place, on && styles.dotOn]}><Icon color={on ? colors.white : colors.primary} size={14} /></View>{on ? <Name side={side} text={name} off={15} /> : null}</>;
}
/** Where the visitor is going. */
export const GoalMark = () => <View style={styles.goal}><Flag color={colors.white} fill={colors.white} size={15} /></View>;
export const SpotMark = () => <View style={[styles.goal, styles.spot]}><MapPin color={colors.white} size={17} /></View>;
/** What a stay costs, standing on its point. Touching pins show how many there are. */
export function PriceMark({ price, on }: { price: string; on: boolean }) {
  return (
    <View style={styles.pin}>
      <View style={[styles.price, on && styles.priceOn]}><AppText variant="label" weight="bold" maxFontSizeMultiplier={1} numberOfLines={1} style={on ? styles.white : styles.green}>{price}</AppText></View>
      <View style={[styles.tail, on && styles.tailOn]} />
    </View>
  );
}

const styles = StyleSheet.create({
  white: { color: colors.white },
  green: { color: colors.primary },
  dot: { position: "absolute", left: -13, top: -13, width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  dotOn: { backgroundColor: colors.primary, borderColor: colors.white },
  place: { left: -14, top: -14, width: 28, height: 28, borderRadius: 14 },
  name: { position: "absolute", width: 160 },
  nameText: { overflow: "hidden", minHeight: 24, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7, backgroundColor: colors.white, color: colors.ink },
  goal: { position: "absolute", left: -17, top: -17, width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: colors.white, backgroundColor: "#063f3a" },
  spot: { backgroundColor: "#c07a2c" },
  pin: { position: "absolute", left: -55, bottom: 0, width: 110, alignItems: "center" },
  price: { maxWidth: 110, minHeight: 28, justifyContent: "center", paddingHorizontal: 9, borderRadius: 7, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  priceOn: { borderColor: colors.white, backgroundColor: colors.primary },
  tail: { width: 9, height: 9, marginTop: -5, transform: [{ rotate: "45deg" }], borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  tailOn: { borderColor: colors.white, backgroundColor: colors.primary }
});
