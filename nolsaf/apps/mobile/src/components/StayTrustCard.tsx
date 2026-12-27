import { Award, BedDouble, Camera, Check, ChevronRight, Clock3, House, LucideIcon, MapPin, UserCheck } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { trustChecks, TrustTopic } from "../properties";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

const ICONS: Record<TrustTopic, LucideIcon> = { details: House, location: MapPin, photos: Camera, rooms: BedDouble, host: UserCheck };
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 68;
const STROKE = 4.5;
const R = (RING - STROKE) / 2;
const AROUND = 2 * Math.PI * R;

type StayTrustCardProps = {
  pending: boolean;
  checklist: string[];
  /** The day of the check, already written out. Empty when it was not recorded. */
  checkedOn: string;
  /** Left out when the stay has no certificate. */
  onCertificate?: () => void;
};

/**
 * NoLSAF's seal: one part of the ring for each check, joined to what was checked.
 * It says "checked", never "visited": the record does not tell the two apart.
 * While a check is still open the ring stays open and nothing is claimed.
 */
export function StayTrustCard({ pending, checklist, checkedOn, onCertificate }: StayTrustCardProps) {
  const checks = trustChecks(checklist);
  const [at, setAt] = useState(0);
  const chosen = checks[Math.min(at, checks.length - 1)];

  return (
    <View style={styles.card}>
      <View style={styles.head} accessible>
        <Seal parts={checks.length} pending={pending} />
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold">{pending ? "Check in progress" : "Checked by NoLSAF"}</AppText>
          <AppText variant="label" tone="muted">
            {pending ? "NoLSAF is still checking this stay" : checkedOn ? `Checked on ${checkedOn}` : "Approved before you could book it"}
          </AppText>
        </View>
      </View>

      <View style={styles.stops}>
        <View style={[styles.line, { left: `${50 / checks.length}%`, right: `${50 / checks.length}%` }]} />
        {checks.map((check, index) => {
          const Icon = ICONS[check.topic];
          const on = !pending && check === chosen;
          return (
            <Pressable key={check.topic} accessibilityRole="button" accessibilityLabel={pending ? `${check.label}, not finished` : `${check.label}. ${check.text}`}
              accessibilityState={{ selected: on, disabled: pending }} disabled={pending} onPress={() => setAt(index)} style={styles.stop}>
              <View style={[styles.dot, on && styles.dotOn, pending && styles.dotOpen]}>
                <Icon color={on ? colors.white : pending ? "#8d9d99" : colors.primary} size={17} />
              </View>
              <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{check.label}</AppText>
            </Pressable>
          );
        })}
      </View>

      {pending ? null : <AppText accessibilityLiveRegion="polite" variant="bodySmall" tone="muted" style={styles.text}>{chosen.text}</AppText>}

      {onCertificate ? (
        <Pressable accessibilityRole="button" accessibilityLabel="See the verification certificate" onPress={onCertificate} style={({ pressed }) => [styles.certificate, pressed && styles.pressed]}>
          <Award color={colors.primary} size={19} />
          <AppText variant="bodySmall" weight="semiBold" tone="primary" style={styles.flex}>See the certificate</AppText>
          <ChevronRight color={colors.primary} size={17} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The ring closes part by part, once, when the card is first seen. */
function Seal({ parts, pending }: { parts: number; pending: boolean }) {
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  const box = useRef<View>(null);
  const [seen, setSeen] = useState(false);
  const drawn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (seen || pending) return;
    const timer = setInterval(() => box.current?.measureInWindow((_x, y, _w, h) => { if (h > 0 && y + h > 0 && y + h < height) setSeen(true); }), 400);
    return () => clearInterval(timer);
  }, [height, pending, seen]);

  useEffect(() => {
    if (!seen || pending) return;
    const move = Animated.timing(drawn, { toValue: parts, duration: still ? 0 : parts * 320, easing: Easing.inOut(Easing.quad), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [drawn, parts, pending, seen, still]);

  const each = AROUND / parts;
  const arc = parts === 1 ? each : each - 10;
  return (
    <View ref={box} collapsable={false} style={styles.seal}>
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        {Array.from({ length: parts }, (_, part) => {
          const place = { cx: RING / 2, cy: RING / 2, r: R, fill: "none", strokeWidth: STROKE, strokeLinecap: "round" as const,
            strokeDasharray: `${arc} ${AROUND}`, transform: `rotate(${-90 + (part * 360) / parts + 6} ${RING / 2} ${RING / 2})` };
          // Nothing to draw yet is hidden: a round end would show as a dot.
          return [
            <Circle key={`under-${part}`} {...place} stroke="#dcebe6" />,
            pending ? null : <AnimatedCircle key={part} {...place} stroke={colors.primary}
              strokeOpacity={drawn.interpolate({ inputRange: [part, part + 0.05], outputRange: [0, 1], extrapolate: "clamp" })}
              strokeDashoffset={drawn.interpolate({ inputRange: [part, part + 1], outputRange: [arc, 0], extrapolate: "clamp" })} />
          ];
        })}
      </Svg>
      <View style={[styles.core, pending && styles.coreOpen]}>
        {pending ? <Clock3 color={colors.mutedText} size={22} /> : <Check color={colors.primary} size={25} strokeWidth={3} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: "hidden", borderWidth: 1, borderColor: "#d3e4de", borderRadius: 10, backgroundColor: colors.white },
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: spacing[4], paddingTop: 14, paddingBottom: spacing[3] },
  seal: { width: RING, height: RING, alignItems: "center", justifyContent: "center" },
  core: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 24, backgroundColor: "#e3f3ed" },
  coreOpen: { backgroundColor: "#f1f5f4" },
  stops: { flexDirection: "row", marginHorizontal: spacing[2], paddingBottom: spacing[3] },
  line: { position: "absolute", top: 18, height: 2, backgroundColor: "#a9dcca" },
  stop: { flex: 1, minWidth: 0, minHeight: 58, alignItems: "center", gap: 5 },
  dot: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9dcca", borderRadius: 19, backgroundColor: colors.white },
  dotOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  dotOpen: { borderColor: "#dcebe6" },
  text: { minHeight: 40, marginHorizontal: spacing[4], marginBottom: spacing[3] },
  certificate: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[4], borderTopWidth: 1, borderTopColor: "#dcebe6", backgroundColor: "#f1f9f6" },
  pressed: { backgroundColor: "#dff2ec" }
});
