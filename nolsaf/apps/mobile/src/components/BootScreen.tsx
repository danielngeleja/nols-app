import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

import { bootLogoPlace } from "../lib/bootGlide";
import { CONNECTION_WORDS, useConnection } from "../lib/useConnection";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors } from "../theme";
import { BootSlogan } from "./BootSlogan";
import { NolsafLogoMark } from "./NolsafLogoMark";
import { RunningLogo } from "./RunningLogo";

// The mark as drawn by the native splash (assets/Splash.png at imageWidth 240):
// about 93 x 103 dp, sitting 4 dp above and left of centre. The first frame here
// matches it exactly, so the native splash hands over without a visible jump.
const MARK_W = 93;
const MARK_H = 103;
const MARK_NUDGE = -4;
/** It settles a little smaller while it loads. */
const SETTLED = 0.62;
/** Set once the slogan has been written to its last word on this phone. */
const SLOGAN_KEY = "nolsaf.sloganSeen";
/** Nothing about the slogan may ever keep the app closed. */
const SLOGAN_LIMIT = 5000;

/**
 * The app opening, mounted once above it for the whole start: the splash logo on
 * white comes alive with a running light, and when the app is ready it glides to
 * the logo of the first screen while the white clears. The very first opening on
 * a phone also writes our slogan; after that, words only when something is wrong.
 * `onShown` fires once the first frame is up, so the caller can hide the native
 * splash; `onFinished` when this layer can go.
 */
export function BootScreen({ ready, mayAsk, onShown, onFinished }: { ready: boolean; mayAsk: boolean; onShown: () => void; onFinished: () => void }) {
  const still = useReducedMotion();
  const net = useConnection(mayAsk);
  const root = useRef<View>(null);
  const settle = useRef(new Animated.Value(0)).current;
  const go = useRef(new Animated.Value(0)).current;
  const clear = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(false);
  const [settled, setSettled] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** From the middle of the screen to the first screen's logo; null is a plain fade. */
  const [road, setRoad] = useState<{ x: number; y: number; scale: number } | null>(null);
  /** null until the phone has said whether the slogan was seen before. */
  const [slogan, setSlogan] = useState<"write" | "written" | "none" | null>(null);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    let live = true;
    const decide = (first: boolean) => { if (live) setSlogan((now) => now ?? (first ? "write" : "none")); };
    const quick = setTimeout(() => decide(false), 600);
    AsyncStorage.getItem(SLOGAN_KEY).then((seen) => decide(!seen), () => decide(false));
    return () => { live = false; clearTimeout(quick); };
  }, []);

  const writing = slogan === "write";
  const sloganWritten = useCallback(() => {
    setSlogan("written");
    void AsyncStorage.setItem(SLOGAN_KEY, "1").catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!writing) return;
    const limit = setTimeout(() => setSlogan("none"), SLOGAN_LIMIT);
    return () => clearTimeout(limit);
  }, [writing]);

  useEffect(() => {
    if (!shown) return;
    const move = Animated.timing(settle, { toValue: 1, duration: 420, delay: 60, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    move.start(() => setSettled(true));
    return () => move.stop();
  }, [settle, shown]);

  useEffect(() => {
    if (!ready || !settled || leaving || slogan === null || writing) return;
    let live = true;
    void Promise.all([still ? null : bootLogoPlace(), new Promise<{ x: number; y: number } | null>((done) => {
      const limit = setTimeout(() => done(null), 200);
      root.current?.measureInWindow((x, y, w, h) => { clearTimeout(limit); done({ x: x + w / 2 + MARK_NUDGE, y: y + h / 2 + MARK_NUDGE }); });
    })]).then(([to, from]) => {
      if (!live) return;
      if (to && from) setRoad({ x: to.x - from.x, y: to.y - from.y, scale: to.width / MARK_W });
      setLeaving(true);
    });
    return () => { live = false; };
  }, [leaving, ready, settled, slogan, still, writing]);

  useEffect(() => {
    if (!leaving) return;
    const end = () => finished.current();
    const move = Animated.parallel([
      Animated.timing(clear, { toValue: 1, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(go, { toValue: 1, duration: road ? 640 : 280, easing: Easing.bezier(0.65, 0, 0.2, 1), useNativeDriver: true })
    ]);
    move.start(end);
    // The app must open even if an animation is ever cut short.
    const limit = setTimeout(end, 1300);
    return () => clearTimeout(limit);
  }, [clear, go, leaving, road]);

  const scale = road
    ? go.interpolate({ inputRange: [0, 1], outputRange: [SETTLED, road.scale] })
    : settle.interpolate({ inputRange: [0, 1], outputRange: [1, SETTLED] });
  const move = road
    ? [{ translateX: go.interpolate({ inputRange: [0, 1], outputRange: [0, road.x] }) }, { translateY: go.interpolate({ inputRange: [0, 1], outputRange: [0, road.y] }) }]
    : [];
  // The slogan is never cut short; a message takes its place once it is written.
  const words = leaving || writing || slogan === null ? "" : CONNECTION_WORDS[net] || (still && slogan === "none" ? "Loading" : "");
  // Once a message has taken its place the slogan does not come back.
  useEffect(() => { if (words && slogan === "written") setSlogan("none"); }, [slogan, words]);

  return (
    <View
      ref={root}
      collapsable={false}
      // The app behind cannot be touched until it shows.
      pointerEvents={leaving ? "none" : "auto"}
      onLayout={() => {
        if (shown) return;
        setShown(true);
        onShown();
      }}
      style={[StyleSheet.absoluteFill, styles.root]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.sheet, { opacity: clear.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]} />
      <Animated.View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Opening NoLSAF"
        style={[styles.mark, { opacity: go.interpolate({ inputRange: [0, road ? 0.88 : 0.01, 1], outputRange: [1, 1, 0] }), transform: [...move, { scale }] }]}
      >
        <RunningLogo width={MARK_W} net={writing ? "on" : net} run={shown && !leaving} />
        {/* The first screen's logo is white, so it turns white on its way there. */}
        {road ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: go.interpolate({ inputRange: [0, 0.45, 0.8, 1], outputRange: [0, 0, 1, 1] }) }]}>
            <NolsafLogoMark color={colors.white} width={MARK_W} height={MARK_H} />
          </Animated.View>
        ) : null}
      </Animated.View>
      {settled && !words && (writing || slogan === "written") ? (
        <Animated.View style={[styles.slogan, { opacity: clear.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: "clamp" }) }]}>
          <BootSlogan still={still} onWritten={sloganWritten} />
        </Animated.View>
      ) : null}
      {words ? <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.35} style={styles.words}>{words}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 100, elevation: 100, alignItems: "center", justifyContent: "center" },
  sheet: { backgroundColor: colors.white },
  mark: { width: MARK_W, height: MARK_H, marginLeft: MARK_NUDGE * 2, marginTop: MARK_NUDGE * 2 },
  slogan: { position: "absolute", top: "50%", left: 0, right: 0, marginTop: (MARK_H * SETTLED) / 2 + MARK_NUDGE },
  // Hangs below the logo and never pushes it. The system font: ours may still be loading.
  words: { position: "absolute", top: "50%", left: 24, right: 24, marginTop: (MARK_H * SETTLED) / 2 + 20, textAlign: "center", color: "#566b65", fontSize: 13, lineHeight: 19 }
});
