import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { ROAD_DOWN, sloganBend } from "../lib/sloganRoad";
import { colors } from "../theme";

const WORDS = ["Quality", "Stay", "for", "Every", "Wallet"];
const LAST = WORDS.length - 1;
const LIGHT = 46;
const LINE = 2;
/** The words rise over this much of the way after the light has reached them. */
const RISE = 0.16;

type Spot = { x: number; width: number };

/**
 * Our slogan, written once on the very first opening: the light leaves the logo,
 * runs under the words so each one rises, and stays as the line under Wallet.
 * Only opacity and movement change, so it stays smooth while the app starts.
 */
export function BootSlogan({ still, onWritten }: { still: boolean; onWritten: () => void }) {
  const go = useRef(new Animated.Value(0)).current;
  const [spots, setSpots] = useState<Array<Spot | undefined>>([]);
  const ready = WORDS.every((_, i) => spots[i]);
  const written = useRef(onWritten);
  written.current = onWritten;

  useEffect(() => {
    if (!ready) return;
    const move = still
      ? Animated.sequence([Animated.timing(go, { toValue: 1, duration: 0, useNativeDriver: true }), Animated.delay(1300)])
      : Animated.sequence([
          Animated.delay(180),
          Animated.timing(go, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.delay(550)
        ]);
    move.start(({ finished }) => { if (finished) written.current(); });
    return () => move.stop();
  }, [go, ready, still]);

  const wallet = spots[LAST];
  const width = wallet ? wallet.x + wallet.width : 0;
  const bend = useMemo(() => sloganBend(width), [width]);
  const total = bend.length + width || 1;
  const between = (from: number, to: number, a: number, b: number) => go.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: "clamp" });
  const along = (x: number) => (bend.length + x) / total;

  return (
    <View accessible accessibilityRole="text" accessibilityLabel="Quality Stay for Every Wallet" style={styles.root}>
      {ready && wallet ? (
        <>
          {bend.pieces.map(({ x, y, length, angle, at }) => (
            <Animated.View key={at} style={[styles.light, {
              left: x - (length + 1) / 2, top: y - LINE / 2, width: length + 1, transform: [{ rotate: `${angle}deg` }],
              opacity: go.interpolate({ inputRange: [at / total, at / total + 0.004, (at + LIGHT) / total, (at + LIGHT) / total + 0.004], outputRange: [0, 1, 1, 0], extrapolate: "clamp" })
            }]} />
          ))}
          <View style={[styles.window, { width: wallet.x }]}>
            <Animated.View style={[styles.bar, { width: LIGHT, transform: [{ translateX: between(along(0), 1, -LIGHT, width - LIGHT) }] }]} />
          </View>
          <View style={[styles.window, { left: wallet.x, width: wallet.width }]}>
            <Animated.View style={[styles.bar, { width: wallet.width, transform: [{ translateX: between(along(wallet.x), 1, -wallet.width, 0) }] }]} />
          </View>
        </>
      ) : null}
      <View style={styles.words}>
        {WORDS.map((word, i) => {
          const from = Math.min(along(spots[i]?.x ?? 0), 1 - RISE);
          return (
            <Animated.Text
              key={word}
              maxFontSizeMultiplier={1.15}
              onLayout={(event) => {
                const { x, width: wide } = event.nativeEvent.layout;
                setSpots((now) => { const next = [...now]; next[i] = { x, width: wide }; return next; });
              }}
              style={[styles.word, { opacity: between(from, from + RISE, 0, 1), transform: [{ translateY: between(from, from + RISE, 7, 0) }] }]}
            >
              {word}
            </Animated.Text>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: "center" },
  words: { flexDirection: "row", gap: 4, marginTop: ROAD_DOWN - 26 },
  // The system font: ours may still be loading.
  word: { color: colors.primary, fontSize: 16, lineHeight: 22, fontWeight: "600" },
  light: { position: "absolute", height: LINE, borderRadius: 1, backgroundColor: colors.primary },
  window: { position: "absolute", left: 0, top: ROAD_DOWN - LINE / 2, height: LINE, overflow: "hidden" },
  bar: { height: LINE, borderRadius: 1, backgroundColor: colors.primary }
});
