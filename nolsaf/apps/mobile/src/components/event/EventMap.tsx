import { Car, Flag, Minus, Plus } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Line, Polyline } from "react-native-svg";

import { MAP_STYLE } from "../../near/mapView";
import { fetchEventDrive } from "../../events/eventsApi";
import { distance, fitMap, type MapView, onMap, spreadPins } from "../../events/eventStays";
import type { Drive, EventStay } from "../../events/types";
import { env } from "../../lib/env";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { MapCredit } from "../MapCredit";

const HEIGHT = 330, PIN = 34;
export const canMap = Boolean(env.mapboxToken);

type Props = { event: string; city: string | null; stays: EventStay[]; venue: [number, number]; venueName: string; chosen: EventStay; onPick: (slug: string) => void };

/** Every place and the venue on one quiet picture, with the road from the chosen place. A picture, not a live map, so it is light on data and battery. */
export function EventMap({ event, city, stays, venue, venueName, chosen, onPick }: Props) {
  const [width, setWidth] = useState(0);
  const [steps, setSteps] = useState(0);
  const [failed, setFailed] = useState("");
  const [drives, setDrives] = useState<Record<string, Drive | null>>({});
  const seen = useRef(new Animated.Value(0)).current;
  const shown = useMemo(() => stays.filter((s): s is EventStay & { at: [number, number] } => Boolean(s.at)), [stays]);
  const drive = drives[chosen.slug];

  // The road is asked for once for each place; without it a straight line stands.
  useEffect(() => {
    if (drive !== undefined || chosen.km === 0) return;
    let mounted = true;
    fetchEventDrive(event, chosen.slug, city).catch(() => null).then((found) => { if (mounted) setDrives((all) => ({ ...all, [chosen.slug]: found })); });
    return () => { mounted = false; };
  }, [chosen.km, chosen.slug, city, drive, event]);

  // Narrower than it is, so no pin lies under the zoom buttons.
  const fit = useMemo(() => (width ? fitMap([venue, ...shown.map((s) => s.at)], width - 44, HEIGHT) : null), [shown, venue, width]);
  function picture(fit: MapView) {
    // Zoomed in, the picture stands on the way between the venue and the chosen place.
    const middle: [number, number] = chosen.at ? [(venue[0] + chosen.at[0]) / 2, (venue[1] + chosen.at[1]) / 2] : venue;
    const view = { center: steps > 0 ? middle : fit.center, zoom: Math.min(16, fit.zoom + steps) };
    const url = `${MAP_STYLE}/${view.center[0].toFixed(5)},${view.center[1].toFixed(5)},${view.zoom.toFixed(2)},0/${width}x${HEIGHT}@2x?attribution=false&logo=false&access_token=${encodeURIComponent(env.mapboxToken)}`;
    const at = (point: [number, number]) => onMap(point, view, width, HEIGHT);
    const door = at(venue), real = shown.map((s) => at(s.at)), pins = spreadPins([door, ...real], PIN + 6).slice(1), mine = shown.findIndex((s) => s.slug === chosen.slug);
    const road = (drive?.line.map(at) ?? (mine >= 0 ? [real[mine], door] : [])).map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ");
    const inside = ([x, y]: [number, number]) => x > -PIN && y > -PIN && x < width + PIN && y < HEIGHT + PIN;
    return (
      <>
        {failed === url ? null : <Animated.View style={[StyleSheet.absoluteFill, { opacity: seen }]}>
          <Image source={{ uri: url }} style={styles.fill} onError={() => setFailed(url)} onLoad={() => Animated.timing(seen, { toValue: 1, duration: 300, useNativeDriver: true }).start()} accessibilityLabel={`Map of the places near ${venueName}`} />
        </Animated.View>}
        <Svg pointerEvents="none" width={width} height={HEIGHT} style={StyleSheet.absoluteFill}>
          <Polyline points={road} fill="none" stroke="#ffffff" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
          <Polyline points={road} fill="none" stroke={colors.primary} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={drive ? undefined : "2 9"} />
          {pins.map((p, i) => <Line key={shown[i].slug} x1={real[i][0]} y1={real[i][1]} x2={p[0]} y2={p[1]} stroke="#8cc4b5" strokeWidth={2} />)}
        </Svg>
        {inside(door) ? <View pointerEvents="none" style={[styles.pin, styles.venue, { left: door[0] - PIN / 2, top: door[1] - PIN / 2 }]}><Flag color={colors.white} fill={colors.white} size={15} /></View> : null}
        {shown.map((stay, i) => !inside(pins[i]) ? null : (
          <Pressable key={stay.slug} accessibilityRole="button" accessibilityLabel={`${stay.title}, ${distance(stay)}`} accessibilityState={{ selected: i === mine }} hitSlop={6} onPress={() => onPick(stay.slug)}
            style={[styles.pin, i === mine && styles.pinOn, { left: pins[i][0] - PIN / 2, top: pins[i][1] - PIN / 2 }]}>
            <AppText variant="label" weight="bold" maxFontSizeMultiplier={1} style={i === mine ? styles.white : styles.green}>{stays.indexOf(stay) + 1}</AppText>
          </Pressable>
        ))}
        <View style={styles.tools}>
          <Tool Icon={Plus} label="Zoom in" off={steps >= 3} onPress={() => setSteps(steps + 1)} />
          <Tool Icon={Minus} label="Zoom out" off={steps <= -1} onPress={() => setSteps(steps - 1)} />
        </View>
      </>
    );
  }

  return (
    <View style={styles.box}>
      <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} style={styles.map}>{fit ? picture(fit) : null}</View>
      <View style={styles.words}>
        <Flag color="#063f3a" fill="#063f3a" size={14} />
        <AppText variant="label" weight="bold" numberOfLines={1} style={styles.shrink}>{venueName}</AppText>
        <View style={styles.wire} />
        <Car color={colors.primary} size={16} />
        <AppText variant="label" weight="bold" tone="primary" numberOfLines={1}>{drive ? `${drive.minutes} min, ${drive.km} km` : distance(chosen)}</AppText>
      </View>
      <View style={styles.credit}><MapCredit /></View>
    </View>
  );
}

const Tool = ({ Icon, label, off, onPress }: { Icon: typeof Plus; label: string; off: boolean; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} onPress={onPress} style={styles.tool}><Icon color={off ? "#a9cfc3" : colors.primary} size={19} /></Pressable>
);

const styles = StyleSheet.create({
  box: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  map: { height: HEIGHT, overflow: "hidden", backgroundColor: "#eef8f5" },
  fill: { width: "100%", height: "100%" },
  pin: { position: "absolute", width: PIN, height: PIN, borderRadius: PIN / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  pinOn: { zIndex: 2, borderColor: colors.white, backgroundColor: colors.primary },
  venue: { zIndex: 1, borderColor: colors.white, backgroundColor: "#063f3a" },
  white: { color: colors.white },
  green: { color: colors.primary },
  tools: { position: "absolute", right: spacing[2], bottom: spacing[2], overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  tool: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  words: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: spacing[3], paddingTop: spacing[3] },
  shrink: { flexShrink: 1 },
  wire: { flex: 1, minWidth: 12, height: 2, backgroundColor: "#a9cfc3" },
  credit: { paddingHorizontal: spacing[3], paddingVertical: spacing[2] }
});
