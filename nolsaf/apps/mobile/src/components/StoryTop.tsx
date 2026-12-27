import { useIsFocused } from "@react-navigation/native";
import { BedDouble, MapPin, Moon } from "lucide-react-native";
import { Fragment, useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const LIGHT = 24;
const named = (count: number, one: string) => (count === 1 ? one : `${one}s`);

/** The travels so far on one road: stays, nights, places. A light goes along it, stop by stop. */
export function StoryTop({ stays, nights, places, since }: { stays: number; nights: number; places: number; since?: string | null }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const go = useRef(new Animated.Value(0)).current;
  const moving = stays > 0 && !still && focused;

  useEffect(() => {
    if (!moving) return;
    go.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: 2, duration: 2600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(1200)
    ]));
    loop.start();
    return () => loop.stop();
  }, [go, moving]);

  const stops = [
    { Icon: BedDouble, count: stays, name: named(stays, "stay") },
    { Icon: Moon, count: nights, name: named(nights, "night") },
    { Icon: MapPin, count: places, name: named(places, "place") }
  ];
  const title = since ? `With NoLSAF since ${since}` : "Your story starts with your first stay";

  return (
    <View accessible accessibilityLabel={`${title}. ${stops.map(({ count, name }) => `${count} ${name}`).join(", ")}`} style={styles.card}>
      <AppText variant="body" weight="semiBold" tone="inverse" style={styles.center}>{title}</AppText>
      <View style={styles.road}>
        {stops.map(({ Icon, count, name }, i) => (
          <Fragment key={i}>
            {i ? (
              <View style={styles.line}>
                {moving ? <Light go={go} from={i - 1} /> : null}
              </View>
            ) : null}
            <View style={styles.stop}>
              <View style={styles.mark}><Icon color={colors.brand[200]} size={19} /></View>
              <AppText variant="title" weight="bold" tone="inverse">{Number(count).toLocaleString("en-GB")}</AppText>
              <AppText variant="label" style={styles.soft}>{name}</AppText>
            </View>
          </Fragment>
        ))}
      </View>
    </View>
  );
}

function Light({ go, from }: { go: Animated.Value; from: number }) {
  return <Animated.View style={[styles.light, { transform: [{ translateX: go.interpolate({ inputRange: [from, from + 1], outputRange: [-LIGHT, 120], extrapolate: "clamp" }) }] }]} />;
}

const styles = StyleSheet.create({
  card: { gap: spacing[4], borderRadius: radius.md, backgroundColor: colors.primaryDeep, paddingHorizontal: spacing[4], paddingVertical: spacing[4] },
  center: { textAlign: "center" },
  road: { flexDirection: "row" },
  stop: { width: 62, alignItems: "center" },
  mark: { width: 42, height: 42, marginBottom: 6, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.brand[500] },
  line: { flex: 1, height: 2, marginTop: 20, marginHorizontal: -10, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.16)" },
  light: { width: LIGHT, height: 2, borderRadius: 1, backgroundColor: colors.brand[300] },
  soft: { color: colors.brand[200] }
});
