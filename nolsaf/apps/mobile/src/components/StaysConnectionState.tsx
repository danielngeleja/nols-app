import { RefreshCcw } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

export type StaysLoadIssue = "connection" | "service";

const tones = {
  connection: { accent: "#b9433d", surface: "#fff0ee" },
  service: { accent: "#9b6519", surface: "#fff5e7" }
} as const;

function ChainIcon({ color, connected = false, size = 48 }: { color: string; connected?: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {connected ? (
        <>
          <Path d="M20 26a10 10 0 0 0 15.08 1.08l6-6A10 10 0 0 0 26.94 6.94l-3.44 3.44" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M28 22a10 10 0 0 0-15.08-1.08l-6 6a10 10 0 0 0 14.14 14.14l3.44-3.44" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M16 24h16" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
        </>
      ) : (
        <>
          <Path d="M19 29.5l-3.7 3.7a8.2 8.2 0 0 1-11.6-11.6l8-8a8.2 8.2 0 0 1 11.6 0l1.5 1.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M29 18.5l3.7-3.7a8.2 8.2 0 0 1 11.6 11.6l-8 8a8.2 8.2 0 0 1-11.6 0l-1.5-1.5" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="m20 20-2.5-2.5m10.5 10.5 2.5 2.5M27 20l-6 7" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
        </>
      )}
    </Svg>
  );
}

export function StaysConnectionState({ issue, retrying, retryFailed, onRetry }: {
  issue: StaysLoadIssue;
  retrying: boolean;
  retryFailed: boolean;
  onRetry: () => void;
}) {
  const pulse = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();
  const tone = tones[issue];

  useEffect(() => {
    if (!retrying || reducedMotion) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return;
    }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.07, duration: 450, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 450, useNativeDriver: true })
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse, reducedMotion, retrying]);

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Animated.View style={[styles.icon, { backgroundColor: tone.surface, transform: [{ scale: pulse }] }]}>
        <ChainIcon color={tone.accent} />
      </Animated.View>
      <AppText variant="caption" weight="extraBold" style={[styles.state, { color: tone.accent }]}>
        {issue === "connection" ? "Connection interrupted" : "Service delay"}
      </AppText>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.center}>
        Stays couldn't load
      </AppText>
      <AppText variant="bodySmall" tone="muted" style={styles.message}>
        {issue === "connection"
          ? "The connection was interrupted. Your search is still here; try again when you're ready."
          : "NoLSAF couldn't load this search right now. Your filters are still here, so try again in a moment."}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Try again" disabled={retrying} onPress={onRetry}
        style={({ pressed }) => [styles.button, { backgroundColor: tone.accent, borderColor: tone.accent }, pressed && !retrying && styles.pressed, retrying && styles.disabled]}>
        {retrying ? <ActivityIndicator size="small" color={colors.white} /> : <RefreshCcw size={16} color={colors.white} />}
        <AppText variant="bodySmall" weight="semiBold" tone="inverse">{retrying ? "Checking…" : "Try again"}</AppText>
      </Pressable>
      {retryFailed ? (
        <AppText variant="caption" style={[styles.feedback, { color: tone.accent }]}>
          {issue === "connection" ? "Still unable to connect. Check Wi-Fi or mobile data." : "Still unavailable. Please try again shortly."}
        </AppText>
      ) : null}
    </View>
  );
}

export function StaysConnectedNotice() {
  return (
    <View style={styles.connected} accessibilityLiveRegion="polite">
      <View style={styles.connectedIcon}><ChainIcon color="#147a57" connected size={19} /></View>
      <View style={styles.connectedText}>
        <AppText variant="caption" weight="extraBold" style={styles.connectedTitle}>Connected</AppText>
        <AppText variant="caption" tone="muted">Connection restored. Results updated.</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { alignSelf: "center", width: "100%", maxWidth: 390, alignItems: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.white, paddingHorizontal: spacing[5], paddingVertical: spacing[6] },
  icon: { width: 82, height: 82, borderRadius: radius.full, alignItems: "center", justifyContent: "center", marginBottom: spacing[3] },
  state: { textAlign: "center", textTransform: "uppercase", letterSpacing: 1.2, marginBottom: spacing[2] },
  center: { textAlign: "center" },
  message: { textAlign: "center", maxWidth: 320, marginTop: spacing[2], marginBottom: spacing[5] },
  button: { minHeight: 44, minWidth: 148, borderRadius: 7, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], paddingHorizontal: spacing[4] },
  pressed: { transform: [{ translateY: 1 }] },
  disabled: { opacity: 0.75 },
  feedback: { textAlign: "center", marginTop: spacing[3] },
  connected: { alignSelf: "center", width: "100%", maxWidth: 390, flexDirection: "row", alignItems: "center", gap: spacing[3], borderWidth: 1, borderColor: "#cdebd9", borderRadius: radius.md, backgroundColor: "#e6f6ed", paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  connectedIcon: { width: 34, height: 34, borderRadius: radius.full, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  connectedText: { flex: 1, minWidth: 0 },
  connectedTitle: { color: "#147a57" }
});
