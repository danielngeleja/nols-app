import { useIsFocused } from "@react-navigation/native";
import { BadgeCheck, Camera, ChevronRight } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Easing, Image, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const SIZE = 88;
const STROKE = 4;
const R = (SIZE - STROKE) / 2;
const ROUND = 2 * Math.PI * R;
const GAP = 9;

type Props = {
  name: string;
  about: string;
  photo?: string | null;
  uploading: boolean;
  onPhoto: () => void;
  /** Each thing a full profile has; one piece of the ring stands for each. */
  done: boolean[];
  /** The first thing still missing. */
  next?: string;
  onNext: () => void;
};

/** Who this is. The ring round the photo has one piece for each part of the profile, and the next one glows. */
export function ProfileTop({ name, about, photo, uploading, onPhoto, done, next, onNext }: Props) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const glow = useRef(new Animated.Value(1)).current;
  const count = done.filter(Boolean).length;
  const piece = ROUND / done.length;

  useEffect(() => {
    if (!next || still || !focused) {
      glow.setValue(1);
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.2, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(glow, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [focused, glow, next, still]);

  const arc = (i: number, color: string) => (
    <Circle key={i} cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={color} strokeWidth={STROKE} strokeLinecap="round"
      strokeDasharray={[piece - GAP, ROUND - piece + GAP]} strokeDashoffset={-(piece * i + GAP / 2)} />
  );

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" accessibilityState={{ busy: uploading }} disabled={uploading} onPress={onPhoto} style={({ pressed }) => [styles.ring, pressed && styles.pressed]}>
          <View pointerEvents="none" style={styles.turn}>
            {/* The done pieces come first, so the ring fills the way a clock goes. */}
            <Svg width={SIZE} height={SIZE}>{done.map((_, i) => arc(i, i < count ? colors.brand[300] : "rgba(255,255,255,0.16)"))}</Svg>
            {next ? <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow }]}><Svg width={SIZE} height={SIZE}>{arc(count, colors.brand[500])}</Svg></Animated.View> : null}
          </View>
          <View style={styles.face}>
            {photo ? <Image source={{ uri: photo }} style={styles.image} /> : <AppText variant="headline" weight="bold" tone="inverse">{name.trim().charAt(0).toUpperCase() || "N"}</AppText>}
            {uploading ? <View style={styles.wait}><ActivityIndicator color={colors.white} /></View> : null}
          </View>
          <View style={styles.camera}><Camera color={colors.primary} size={14} strokeWidth={2.3} /></View>
        </Pressable>
        <View style={styles.words}>
          <AppText variant="title" weight="bold" tone="inverse" numberOfLines={2}>{name}</AppText>
          <AppText variant="label" numberOfLines={1} style={styles.soft}>{about}</AppText>
          {next ? null : <View style={styles.full}><BadgeCheck color={colors.brand[300]} size={16} /><AppText variant="label" weight="semiBold" style={styles.bright}>Profile complete</AppText></View>}
        </View>
      </View>
      {next ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${next}. ${count} of ${done.length} done`} onPress={onNext} style={({ pressed }) => [styles.next, pressed && styles.pressed]}>
          <AppText variant="bodySmall" weight="semiBold" tone="inverse" style={styles.words}>{next}</AppText>
          <AppText variant="label" style={styles.soft}>{count} of {done.length}</AppText>
          <ChevronRight color={colors.brand[300]} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, backgroundColor: colors.primaryDeep, paddingHorizontal: spacing[4] },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[4], paddingVertical: spacing[4] },
  pressed: { opacity: 0.7 },
  ring: { width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" },
  turn: { position: "absolute", left: 0, top: 0, width: SIZE, height: SIZE, transform: [{ rotate: "-90deg" }] },
  face: { width: SIZE - 18, height: SIZE - 18, borderRadius: SIZE / 2, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  image: { width: "100%", height: "100%" },
  wait: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(1,42,38,0.55)" },
  camera: { position: "absolute", right: 0, bottom: 0, width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primaryDeep, backgroundColor: colors.white },
  words: { flex: 1, minWidth: 0, gap: 2 },
  soft: { color: colors.brand[200] },
  bright: { color: colors.brand[300] },
  full: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  next: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[2], borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.14)" }
});
