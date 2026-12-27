import { Check, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

type Props = { icons: LucideIcon[]; /** 0 is the first step; icons.length means all done. */ at: number; label: string; /** Words under the icons. */ names?: string[]; /** Lets a finished step be opened again. */ onBackTo?: (step: number) => void };

/** The steps of a form on one line. Done lines are green; a light runs towards the next step. */
export function AuthSteps({ icons, at, label, names, onBackTo }: Props) {
  return (
    <View accessible={!onBackTo} accessibilityLabel={label} style={[styles.row, names && styles.named]}>
      {icons.map((Icon, i) => {
        const back = onBackTo && i < at;
        return (
          <View key={i} style={i ? styles.part : undefined}>
            {i ? <Line done={i <= at} next={i === at + 1} /> : null}
            <Pressable disabled={!back} onPress={() => onBackTo?.(i)} hitSlop={8} accessibilityRole={back ? "button" : undefined}
              accessibilityLabel={`${names?.[i] ?? `Step ${i + 1}`}${i < at ? ", done" : i === at ? ", now" : ""}`} style={[styles.mark, i <= at && styles.on]}>
              {i < at ? <Check color={colors.white} size={18} strokeWidth={2.6} /> : <Icon color={i === at ? colors.white : colors.primary} size={18} />}
              {names?.[i] ? (
                <View pointerEvents="none" style={styles.name}>
                  <AppText variant="caption" weight={i === at ? "bold" : "regular"} tone={i <= at ? "primary" : "muted"} numberOfLines={1}>{names[i]}</AppText>
                </View>
              ) : null}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function Line({ done, next }: { done: boolean; next: boolean }) {
  const still = useReducedMotion();
  const filled = useRef(new Animated.Value(done ? 1 : 0)).current;
  const light = useRef(new Animated.Value(0)).current;
  const width = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(filled, { toValue: done ? 1 : 0, duration: still ? 0 : 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [done, filled, still]);

  useEffect(() => {
    if (!next || still) return;
    light.setValue(0);
    const run = Animated.loop(Animated.timing(light, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [light, next, still]);

  return (
    <View style={styles.line} onLayout={(event) => width.setValue(event.nativeEvent.layout.width)}>
      <Animated.View style={[styles.fill, { transform: [{ translateX: Animated.multiply(width, Animated.subtract(filled, 1)) }] }]} />
      {next && !still ? <Animated.View style={[styles.light, { transform: [{ translateX: Animated.multiply(width, light.interpolate({ inputRange: [0, 1], outputRange: [-0.4, 1] })) }] }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing[4] },
  named: { paddingBottom: 24 },
  name: { position: "absolute", top: 42, left: -22, width: 80, alignItems: "center" },
  part: { flex: 1, flexDirection: "row", alignItems: "center" },
  mark: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  line: { flex: 1, height: 2, overflow: "hidden", backgroundColor: colors.brand[100] },
  fill: { position: "absolute", left: 0, top: 0, width: "100%", height: 2, backgroundColor: colors.primary },
  light: { position: "absolute", left: 0, top: 0, width: "40%", height: 2, borderRadius: 1, backgroundColor: colors.primary }
});
