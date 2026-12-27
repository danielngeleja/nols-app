import { AppText, colors } from "@nolsaf/native-ui";
import { LinearGradient } from "expo-linear-gradient";
import { MapPin, Power } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View } from "react-native";

type AvailabilitySwitchProps = {
  available: boolean;
  loading?: boolean;
  locationState: "off" | "live" | "waiting" | "stale" | "error";
  locationDetail: string;
  onToggle: (next: boolean) => void;
  onRefreshLocation: () => void;
  locationRefreshing?: boolean;
};

export function AvailabilitySwitch({ available, loading = false, locationState, locationDetail, onToggle, onRefreshLocation, locationRefreshing = false }: AvailabilitySwitchProps) {
  const entrance = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(entrance, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [entrance]);

  useEffect(() => {
    if (locationState !== "live") { pulse.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true })
    ]));
    animation.start();
    return () => animation.stop();
  }, [locationState, pulse]);

  return <Animated.View style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
    <LinearGradient colors={["#143d48", "#08675f"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.panel}>
      <View style={styles.topRow}>
        <View style={styles.copy}>
          <View style={styles.statusLine}><View style={[styles.statusDot, available && styles.onlineDot]} /><AppText variant="caption" weight="bold" style={styles.eyebrow}>{available ? "ONLINE" : "OFFLINE"}</AppText></View>
          <AppText variant="titleSm" weight="bold" style={styles.title}>{available ? "Available for trips" : "You're offline"}</AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={available ? "Go offline" : "Go online"} accessibilityState={{ disabled: loading, busy: loading }} disabled={loading} onPress={() => onToggle(!available)} style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
          {loading ? <ActivityIndicator color={colors.primary} size="small" /> : <Power color={colors.primary} size={17} />}
          <AppText variant="caption" weight="bold" style={styles.toggleText}>{loading ? "Saving" : available ? "Go offline" : "Go online"}</AppText>
        </Pressable>
      </View>
      <View style={styles.locationLine}>
        <View style={styles.locationIcon}>
          {locationState === "live" ? <Animated.View style={[styles.pulse, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }] }]} /> : null}
          <MapPin color={locationState === "live" ? "#9ff0d0" : "#bdd8d5"} size={15} />
        </View>
        <AppText variant="caption" style={[styles.locationText, locationState === "live" && styles.locationLive]} numberOfLines={2}>{locationDetail}</AppText>
        {available && locationState !== "live" ? <Pressable accessibilityRole="button" accessibilityLabel="Retry location sharing" disabled={locationRefreshing} onPress={onRefreshLocation} style={styles.retry}>{locationRefreshing ? <ActivityIndicator color={colors.white} size="small" /> : <AppText variant="caption" weight="bold" style={styles.retryText}>Retry</AppText>}</Pressable> : null}
      </View>
    </LinearGradient>
  </Animated.View>;
}

const styles = StyleSheet.create({
  panel: { borderRadius: 13, paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  statusLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#eec688" },
  onlineDot: { backgroundColor: "#9ff0d0" },
  eyebrow: { color: "#c6e5df", fontSize: 9, letterSpacing: 1 },
  title: { color: colors.white, fontSize: 20, lineHeight: 23 },
  toggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minWidth: 91, height: 37, paddingHorizontal: 9, borderRadius: 8, backgroundColor: colors.white },
  toggleText: { color: colors.primary, fontSize: 11 },
  pressed: { opacity: 0.82 },
  locationLine: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.19)", paddingTop: 10 },
  locationIcon: { width: 17, height: 17, alignItems: "center", justifyContent: "center" },
  pulse: { position: "absolute", width: 14, height: 14, borderRadius: 7, backgroundColor: "#9ff0d0" },
  locationText: { flex: 1, color: "#c8e2de", lineHeight: 16 },
  locationLive: { color: "#e8fff5" },
  retry: { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5, borderWidth: 1, borderColor: "rgba(255,255,255,0.38)" },
  retryText: { color: colors.white }
});
