import { useIsFocused } from "@react-navigation/native";
import type { LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

export type LineStep = { Icon: LucideIcon; title: string; text?: string; /** Small numbered instructions under the step. */ list?: string[] };

const MARK = 36;
const LIGHT = 40;

/** What happens, one step after another, on a line with a light running down to the last step. */
export function StepLine({ steps }: { steps: LineStep[] }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const go = useRef(new Animated.Value(0)).current;
  const [length, setLength] = useState(0);
  useEffect(() => {
    if (still || !focused || !length) return;
    go.setValue(0);
    const run = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(700)
    ]));
    run.start();
    return () => run.stop();
  }, [focused, go, length, still]);
  return (
    <View>
      <View pointerEvents="none" style={[styles.line, { height: length }]}>
        {still ? null : <Animated.View style={[styles.light, { transform: [{ translateY: go.interpolate({ inputRange: [0, 1], outputRange: [-LIGHT, length || 1] }) }] }]} />}
      </View>
      {steps.map(({ Icon, title, text, list }, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={title} onLayout={last ? (event) => setLength(event.nativeEvent.layout.y) : undefined} style={[styles.row, !last && styles.gap]}>
            <View style={[styles.mark, last && styles.end]}><Icon color={last ? colors.white : colors.primary} size={17} /></View>
            <View style={styles.words}>
              <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
              {text ? <AppText variant="label" tone="muted">{text}</AppText> : null}
              {list?.map((line, at) => <AppText key={line} variant="label" tone="muted">{`${at + 1}. ${line}`}</AppText>)}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { position: "absolute", left: MARK / 2 - 1, top: MARK / 2, width: 2, overflow: "hidden", backgroundColor: colors.brand[100] },
  light: { width: 2, height: LIGHT, backgroundColor: colors.primary },
  row: { flexDirection: "row", gap: spacing[3] },
  gap: { paddingBottom: spacing[5] },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  end: { borderColor: colors.primary, backgroundColor: colors.primary },
  words: { flex: 1, minWidth: 0, minHeight: MARK, justifyContent: "center", gap: 3 }
});
