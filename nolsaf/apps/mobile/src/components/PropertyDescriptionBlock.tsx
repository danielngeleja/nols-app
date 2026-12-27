import { ChevronDown } from "lucide-react-native";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { textBlocks } from "../properties/textBlocks";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type Props = {
  description: string;
  /** Already inside a card, as in a room: only the words, no box of its own. */
  bare?: boolean;
};

/**
 * The owner's words in even blocks that fill both sides. The first is always whole;
 * a chevron on the line below opens the others.
 */
export function PropertyDescriptionBlock({ description, bare = false }: Props) {
  const [open, setOpen] = useState(false);
  const still = useReducedMotion();
  const turn = useRef(new Animated.Value(0)).current;
  const blocks = useMemo(() => textBlocks(description), [description]);

  useEffect(() => {
    const move = Animated.timing(turn, { toValue: open ? 1 : 0, duration: still ? 0 : 280, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [open, still, turn]);

  if (!blocks.length) return null;
  const more = blocks.length > 1;

  return (
    <View style={bare ? null : [styles.card, more && styles.cardMore]}>
      <Block>{blocks[0]}</Block>
      {open ? blocks.slice(1).map((block, i) => <Arriving key={i} place={i} still={still}><Block>{block}</Block></Arriving>) : null}
      {more ? (
        <Pressable accessibilityRole="button" accessibilityLabel={open ? "Show less of the description" : "Read more of the description"} accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <View style={styles.line} />
          <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] }}>
            <ChevronDown size={20} color={colors.primary} />
          </Animated.View>
          <View style={styles.line} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Long words part at the end of a line, so filling both sides leaves no wide gaps. */
function Block({ children }: { children: string }) {
  return <AppText variant="bodySmall" tone="muted" android_hyphenationFrequency="full" textBreakStrategy="highQuality" lineBreakStrategyIOS="standard" style={styles.words}>{children}</AppText>;
}

/** Each block comes in just after the one before it. */
function Arriving({ place, still, children }: { place: number; still: boolean; children: ReactNode }) {
  const seen = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) { seen.setValue(1); return; }
    const move = Animated.timing(seen, { toValue: 1, duration: 300, delay: Math.min(place, 5) * 80, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [place, seen, still]);
  return <Animated.View style={[styles.next, { opacity: seen, transform: [{ translateY: seen.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, padding: 14 },
  cardMore: { paddingBottom: 0 },
  words: { textAlign: "justify", lineHeight: 22 },
  next: { marginTop: spacing[3] },
  more: { height: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  line: { flex: 1, height: 1, backgroundColor: colors.brand[100] },
  pressed: { opacity: 0.55 }
});
