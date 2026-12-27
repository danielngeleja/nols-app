import { ArrowRight, MapPin } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius } from "../theme";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";

const GAP = 6;
const HEIGHT = 136;
/** How many narrow photos fit in the wide one. */
const WIDE = 2.6;

export type CityPhoto = { key: string; name: string; stays: number; image: string | null };

/** Cities sharing the whole width. Touching a narrow photo widens it, touching the wide one opens its stays. */
export function CityPhotos({ cities, loading, width, onOpen }: { cities: CityPhoto[]; loading: boolean; width: number; onOpen: (city: CityPhoto) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const items: Array<CityPhoto | null> = loading ? [null, null] : cities;
  const at = Math.max(0, cities.findIndex((city) => city.key === chosen));
  const narrow = (width - GAP * (items.length - 1)) / (WIDE + items.length - 1);
  const wide = items.length === 1 ? width : narrow * WIDE;
  return (
    <View style={styles.row}>
      {items.map((city, i) => (
        <City key={city?.key ?? `wait-${i}`} city={city} on={i === at} last={i === items.length - 1} narrow={narrow} wide={wide}
          onPress={() => { if (!city) return; if (i === at) onOpen(city); else setChosen(city.key); }} />
      ))}
    </View>
  );
}

function City({ city, on, last, narrow, wide, onPress }: { city: CityPhoto | null; on: boolean; last: boolean; narrow: number; wide: number; onPress: () => void }) {
  const still = useReducedMotion();
  const open = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    // Width cannot run on the native driver; it is one short move after a touch.
    const move = Animated.timing(open, { toValue: on ? 1 : 0, duration: still ? 0 : 420, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [on, open, still]);

  const stays = city ? `${city.stays} ${city.stays === 1 ? "stay" : "stays"}` : "";
  return (
    <Animated.View style={{ width: open.interpolate({ inputRange: [0, 1], outputRange: [narrow, wide] }) }}>
      <Pressable accessibilityRole="button" accessibilityLabel={city ? `${city.name}, ${stays}` : "Loading cities"} accessibilityHint={city ? (on ? "Opens the stays" : "Makes this photo bigger") : undefined}
        accessibilityState={{ selected: on, busy: !city }} disabled={!city} onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
        {/* The photo keeps its size and only more of it shows, so nothing stretches. */}
        <View style={styles.photo}>
          {city ? <RemoteImage uri={city.image} style={{ width: wide, height: HEIGHT }} fallback={<MapPin color={colors.brand[300]} size={24} />} /> : null}
        </View>
        <View style={styles.rail}>
          <View style={[styles.line, last && styles.lineEnd]} />
          <View style={[styles.dot, on && styles.dotOn]} />
        </View>
        {city ? (
          <View style={styles.words}>
            <View style={styles.flex}>
              <AppText variant={on ? "bodySmall" : "label"} weight={on ? "semiBold" : "regular"} numberOfLines={1} maxFontSizeMultiplier={1.2}>{city.name}</AppText>
              <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>{stays}</AppText>
            </View>
            {on ? <ArrowRight color={colors.primary} size={18} /> : null}
          </View>
        ) : <View style={styles.wait} />}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: GAP },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.85 },
  photo: { height: HEIGHT, alignItems: "center", borderRadius: radius.sm, overflow: "hidden", backgroundColor: colors.brand[50] },
  rail: { height: 20, justifyContent: "center" },
  line: { position: "absolute", left: 0, right: -GAP, height: 2, backgroundColor: colors.brand[100] },
  lineEnd: { right: 0 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  dotOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  words: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 4 },
  wait: { width: "70%", height: 12, marginVertical: 13, borderRadius: 4, backgroundColor: colors.brand[50] }
});
