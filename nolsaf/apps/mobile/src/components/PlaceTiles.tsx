import { Mountain, type LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { placeNote, type Place } from "../properties/places";
import { colors, radius } from "../theme";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";

const GAP = 6;
const TALL = 196;
const SHORT = 112;

/** Places as one wall of photos: the fullest one large, two beside it, then rows of three. Touch one to see what is there. */
export function PlaceTiles({ places, onOpen }: { places: Place[] | null; onOpen: (place: Place) => void }) {
  const all: Array<Place | null> = places ?? Array.from({ length: 6 }, () => null);
  const [first, second, third, ...more] = all;
  const tile = (place: Place | null, i: number, large?: boolean) => <Tile key={place?.key ?? i} place={place} large={large} onOpen={onOpen} />;
  const rows: Array<Array<Place | null>> = [];
  // A last row of one would stand alone across the whole width, so the row before shares with it.
  for (let at = 0; at < more.length;) { const left = more.length - at, take = left === 4 || left === 2 ? 2 : Math.min(3, left); rows.push(more.slice(at, at + take)); at += take; }
  return (
    <View style={styles.wall}>
      <View style={[styles.row, { height: TALL }]}>
        {first !== undefined ? <View style={styles.wide}>{tile(first, 0, true)}</View> : null}
        {second !== undefined ? <View style={styles.pair}>{tile(second, 1)}{third !== undefined ? tile(third, 2) : null}</View> : null}
      </View>
      {rows.map((row, r) => <View key={r} style={[styles.row, { height: SHORT }]}>{row.map((place, i) => tile(place, 3 + r * 3 + i))}</View>)}
    </View>
  );
}

function Tile({ place, large, onOpen }: { place: Place | null; large?: boolean; onOpen: (place: Place) => void }) {
  if (!place) return <View style={[styles.tile, styles.wait]} accessibilityLabel="Loading places" />;
  const Icon: LucideIcon | null = place.kind === "park" ? Mountain : null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${place.name}, ${placeNote(place)}`} onPress={() => onOpen(place)} style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
      <RemoteImage uri={place.image} style={StyleSheet.absoluteFill} placeholderColor="#2b7f83" fallback={<Mountain color="#8fd0c0" size={large ? 54 : 32} strokeWidth={1.4} />} />
      <View pointerEvents="none" style={styles.shade}>
        <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 10 10">
          <Defs><LinearGradient id="placeShade" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#012a26" stopOpacity={0} /><Stop offset="1" stopColor="#012a26" stopOpacity={0.88} /></LinearGradient></Defs>
          <Rect width="10" height="10" fill="url(#placeShade)" />
        </Svg>
      </View>
      <View style={styles.words}>
        <View style={styles.name}>
          {Icon ? <Icon color="#a8e6d6" size={large ? 17 : 13} strokeWidth={2.4} /> : null}
          <AppText variant={large ? "titleSm" : "label"} weight="bold" tone="inverse" numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.shrink}>{large ? place.name : place.name.replace(/ (National Park|Conservation Area)$/i, "")}</AppText>
        </View>
        <AppText variant="caption" tone="inverse" numberOfLines={1} maxFontSizeMultiplier={1.15}>{large ? placeNote(place) : placeNote(place).split(" · ")[0]}</AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wall: { gap: GAP },
  row: { flexDirection: "row", gap: GAP },
  wide: { flex: 1.55, minWidth: 0 },
  pair: { flex: 1, minWidth: 0, gap: GAP },
  tile: { flex: 1, minWidth: 0, overflow: "hidden", justifyContent: "flex-end", borderRadius: radius.sm, backgroundColor: "#2b7f83" },
  wait: { backgroundColor: colors.brand[50] },
  pressed: { opacity: 0.82 },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 84 },
  words: { paddingHorizontal: 9, paddingBottom: 8 },
  name: { flexDirection: "row", alignItems: "center", gap: 5 },
  shrink: { flexShrink: 1, minWidth: 0 }
});
