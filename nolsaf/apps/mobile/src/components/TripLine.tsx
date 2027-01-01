import { useIsFocused } from "@react-navigation/native";
import { Building2, CalendarHeart, Car, ChevronRight, House, type LucideIcon, Moon, TicketsPlane, UsersRound, Wallet } from "lucide-react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const MARK = 44;
const LIGHT = 56;
/** How far past the last stop the light runs before it starts again. */
const END = 1.2;

type Props = { signedIn: boolean; onNights: () => void; onMonths: () => void; onGroup: () => void; onRide: () => void; onTours: () => void; onEvents: () => void; onPay: () => void };

/** Everything a trip needs, as five stops on one line. A light travels down it and wakes each stop as it passes. */
export function TripLine({ signedIn, onNights, onMonths, onGroup, onRide, onTours, onEvents, onPay }: Props) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const go = useRef(new Animated.Value(-0.2)).current;
  const [tops, setTops] = useState([0, 0, 0, 0, 0]);
  const length = tops[4] ?? 0;
  const place = (i: number) => (y: number) => setTops((now) => now[i] === y ? now : now.map((old, at) => at === i ? y : old));
  const lit = (i: number) => {
    const at = length ? (tops[i] ?? 0) / length : 0;
    return go.interpolate({ inputRange: [at - 0.07, at, at + 0.16], outputRange: [0, 1, 0], extrapolate: "clamp" });
  };

  useEffect(() => {
    if (still || !focused || !length) return;
    go.setValue(-0.2);
    const run = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: END, duration: 7000, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(900)
    ]));
    run.start();
    return () => { run.stop(); go.setValue(-0.2); };
  }, [focused, go, length, still]);

  const signIn = signedIn ? "" : "Sign in first";
  return (
    <View>
      <View pointerEvents="none" style={[styles.line, { height: length }]}>
        <Animated.View style={[styles.light, { transform: [{ translateY: Animated.subtract(Animated.multiply(go, length), LIGHT) }] }]} />
      </View>
      <Stop Icon={Moon} title="Sleep" text="Hotels, lodges and homes" lit={lit(0)} onTop={place(0)}>
        <View style={styles.ways}>
          <Way Icon={Building2} name="By night" label="Stays by the night" onPress={onNights} />
          <Way Icon={House} name="By month" label="Homes by the month" onPress={onMonths} middle />
          <Way Icon={UsersRound} name="As a group" label={`Stay as a group. ${signIn}`} onPress={onGroup} />
        </View>
      </Stop>
      <Stop Icon={Car} title="Move" text={signIn || "Your airport and local rides"} lit={lit(1)} onTop={place(1)} onPress={onRide} />
      <Stop Icon={TicketsPlane} title="See" text="Tours from local operators" lit={lit(2)} onTop={place(2)} onPress={onTours} />
      <Stop Icon={CalendarHeart} title="Join" text="Races and events, with a bed near" lit={lit(3)} onTop={place(3)} onPress={onEvents} />
      <Stop Icon={Wallet} title="Pay" text="The ways to pay on NoLSAF" lit={lit(4)} onTop={place(4)} onPress={onPay} last />
    </View>
  );
}

type StopProps = { Icon: LucideIcon; title: string; text: string; lit: Animated.AnimatedInterpolation<number>; onTop: (y: number) => void; onPress?: () => void; last?: boolean; children?: ReactNode };

function Stop({ Icon, title, text, lit, onTop, onPress, last, children }: StopProps) {
  return (
    <View onLayout={(event) => onTop(event.nativeEvent.layout.y)} style={!last && styles.gap}>
      <Pressable accessibilityRole={onPress ? "button" : "header"} accessibilityLabel={`${title}. ${text}`} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
        <View style={styles.mark}>
          <Icon color={colors.primary} size={20} />
          <Animated.View style={[styles.markLit, { opacity: lit }]}><Icon color={colors.white} size={20} /></Animated.View>
        </View>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold">{title}</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{text}</AppText>
        </View>
        {onPress ? <ChevronRight color={colors.primary} size={19} /> : null}
      </Pressable>
      {children}
    </View>
  );
}

function Way({ Icon, name, label, onPress, middle }: { Icon: LucideIcon; name: string; label: string; onPress: () => void; middle?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.way, middle && styles.middle, pressed && styles.wayPressed]}>
      <Icon color={colors.primary} size={21} />
      <AppText variant="label" weight="semiBold" numberOfLines={1}>{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  line: { position: "absolute", left: MARK / 2 - 1, top: MARK / 2, width: 2, overflow: "hidden", backgroundColor: colors.brand[100] },
  light: { width: 2, height: LIGHT, backgroundColor: colors.primary },
  gap: { paddingBottom: spacing[6] },
  stop: { minHeight: MARK, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, overflow: "hidden", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  markLit: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  ways: { flexDirection: "row", marginLeft: MARK + spacing[3], marginTop: spacing[3], overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  way: { flex: 1, minWidth: 0, minHeight: 72, alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 4 },
  middle: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.brand[100] },
  wayPressed: { backgroundColor: colors.brand[50] },
  pressed: { opacity: 0.6 }
});
