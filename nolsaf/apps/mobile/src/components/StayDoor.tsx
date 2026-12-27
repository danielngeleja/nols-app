import { Check, CreditCard, House, Key, PenLine, Send } from "lucide-react-native";
import { Fragment, useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { StayDoor as Door } from "../properties/stayDoor";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

const STEPS = [
  { Icon: Send, label: "You asked" },
  { Icon: PenLine, label: "You both sign" },
  { Icon: CreditCard, label: "You pay" },
  { Icon: Key, label: "You get the keys" },
  { Icon: House, label: "Your home" }
];
/** How much of the doorway the door still covers at each step. */
const COVER = [1, 0.82, 0.62, 0.4, 0.13];

/** The home's door. It opens a little more with every step of the booking. */
export function StayDoor({ door }: { door: Door }) {
  const still = useReducedMotion();
  const cover = useRef(new Animated.Value(1)).current;
  const open = door.step == null ? 1 : COVER[door.step];
  useEffect(() => {
    const move = Animated.timing(cover, { toValue: open, duration: still ? 0 : 750, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [cover, open, still]);
  const ink = door.mood === "problem" ? colors.warning : door.mood === "over" ? colors.brand[300] : colors.primary;
  const last = STEPS.length - 1;
  return (
    <View style={styles.root}>
      <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.scene}>
        <Svg width={280} height={174}>
          <Path d="M20 171H260" stroke={colors.brand[200]} strokeWidth={2} />
          <Path d="M92 171V30H188V171" fill={colors.brand[50]} stroke={ink} strokeWidth={3} strokeLinejoin="round" />
          <Rect x={98} y={36} width={84} height={134} fill={colors.brand[50]} />
          <Path d="M126 58h28v26h-28zM140 58v26" fill={colors.white} stroke={ink} strokeWidth={2} />
          <Path d="M118 154h44v-14q0-6-6-6h-32q-6 0-6 6zM122 154v9M158 154v9" fill={colors.brand[300]} stroke={ink} strokeWidth={2} />
          <Path d="M222 172v-20q-14-4-14-22 14 2 14 22 0-20 14-26 2 20-14 26" fill={colors.brand[300]} stroke={ink} strokeWidth={2} />
          <Path d="M212 171l-2-13h24l-2 13z" fill={ink} />
        </Svg>
        <Animated.View style={[styles.door, { backgroundColor: ink, transform: [{ scaleX: cover }] }]}>
          <View style={styles.panel} /><View style={styles.panel} /><View style={styles.knob} />
        </Animated.View>
      </View>
      {door.step != null ? (
        <View accessible accessibilityLabel={`Step ${door.step + 1} of ${STEPS.length}. ${STEPS[door.step].label}`} style={styles.steps}>
          {STEPS.map(({ Icon, label }, i) => {
            const reached = i <= door.step!;
            const Mark = i < door.step! ? Check : Icon;
            const green = i === last ? colors.success : colors.primary;
            return (
              <Fragment key={label}>
                {i ? <View style={[styles.link, reached && { backgroundColor: green }]} /> : null}
                <View style={[styles.node, reached && { backgroundColor: green, borderColor: green }]}><Mark size={15} color={reached ? colors.white : colors.primary} /></View>
              </Fragment>
            );
          })}
        </View>
      ) : null}
      <View accessible accessibilityLiveRegion="polite" style={styles.words}>
        <AppText variant="titleSm" weight="bold" tone={door.mood === "home" ? "success" : door.mood === "problem" ? "warning" : "default"} style={styles.center}>{door.title}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>{door.words}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", gap: spacing[4] },
  center: { textAlign: "center" },
  scene: { width: 280, height: 174 },
  door: { position: "absolute", left: 98, top: 36, width: 84, height: 134, padding: 12, gap: 12, transformOrigin: "left center" },
  panel: { flex: 1, borderWidth: 2, borderColor: colors.brand[300] },
  knob: { position: "absolute", right: 3, top: 63, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.white },
  steps: { width: 280, flexDirection: "row", alignItems: "center" },
  node: { width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderColor: colors.brand[300], backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  link: { flex: 1, height: 2, backgroundColor: colors.brand[100] },
  words: { alignItems: "center", gap: 2, maxWidth: 340 }
});
