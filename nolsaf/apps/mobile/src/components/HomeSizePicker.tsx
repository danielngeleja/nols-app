import { BedDouble, Sofa } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { HOME_SIZES } from "../properties";
import { colors } from "../theme";
import { AppText } from "./AppText";

type HomeSizePickerProps = {
  value: string;
  /** Places per size; undefined until they are known. */
  sizes?: Record<string, number>;
  onChange: (value: string) => void;
};

/**
 * Bedrooms, chosen on a home seen from above. The plan gains or loses rooms as
 * the size changes, and the stops under it are joined to it. A size nobody has
 * cannot be picked; pressing the chosen one again goes back to any size.
 */
export function HomeSizePicker({ value, sizes, onChange }: HomeSizePickerProps) {
  const rooms = value === "0" ? 1 : Number(value) || 0;
  return (
    <View>
      <View style={styles.plan} accessible={false} importantForAccessibility="no-hide-descendants">
        {[1, 2, 3, 4].map((room) => <Room key={room} shown={room <= rooms} more={value === "4" && room === 4} />)}
        <View style={[styles.living, value === "0" && styles.livingShared]}>
          <Sofa color={value === "0" ? colors.softText : colors.primary} size={19} strokeWidth={1.7} />
          <AppText variant="caption" tone="muted" numberOfLines={1}>{value === "0" ? "Shared" : rooms ? "Living" : "Any size"}</AppText>
        </View>
      </View>

      <View style={styles.stops}>
        <View style={styles.line} />
        {HOME_SIZES.map((size) => {
          const on = value === size.value;
          const count = sizes ? sizes[size.value] ?? 0 : null;
          const none = count === 0 && !on;
          return (
            <Pressable
              key={size.value}
              accessibilityRole="button"
              accessibilityLabel={count == null ? size.name : `${size.name}, ${count} ${count === 1 ? "place" : "places"}`}
              accessibilityState={{ selected: on, disabled: none }}
              disabled={none}
              onPress={() => onChange(on ? "" : size.value)}
              style={styles.stop}
            >
              <View style={[styles.dot, on && styles.dotOn, none && styles.dotNone]}>
                {size.value === "0"
                  ? <BedDouble color={on ? colors.white : none ? "#a9b8b4" : colors.primary} size={18} />
                  : <AppText variant="bodySmall" weight="bold" maxFontSizeMultiplier={1.1} tone={on ? "inverse" : "primary"} style={none && styles.faint}>{size.label}</AppText>}
              </View>
              <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.1} style={none && styles.faint}>
                {size.value === "0" ? "Room" : count == null ? "bed" : count === 0 ? "None" : count === 1 ? "1 home" : `${count} homes`}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** One bedroom, which opens into the plan and closes out of it. */
function Room({ shown, more }: { shown: boolean; more: boolean }) {
  const still = useReducedMotion();
  const open = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    const move = Animated.timing(open, { toValue: shown ? 1 : 0, duration: still ? 0 : 340, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [open, shown, still]);
  return (
    <Animated.View style={[styles.room, { flexGrow: open, opacity: open, borderRightWidth: open.interpolate({ inputRange: [0, 1], outputRange: [0, 2] }) }]}>
      <BedDouble color={colors.primary} size={20} strokeWidth={1.7} />
      {more ? <AppText variant="caption" weight="bold" tone="primary" style={styles.more}>+</AppText> : null}
    </Animated.View>
  );
}

const WALL = "#7fb8a8";

const styles = StyleSheet.create({
  plan: { height: 60, flexDirection: "row", overflow: "hidden", borderWidth: 2, borderColor: WALL, borderRadius: 8, backgroundColor: colors.white },
  room: { flexBasis: 0, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, overflow: "hidden", borderColor: WALL, backgroundColor: "#dff2ec" },
  more: { marginLeft: 1 },
  living: { flex: 1.25, minWidth: 66, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  livingShared: { backgroundColor: "#f4f7f6" },
  stops: { flexDirection: "row", marginTop: 11 },
  line: { position: "absolute", top: 19, left: "10%", right: "10%", height: 2, backgroundColor: "#cfe2dc" },
  stop: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  dotOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  dotNone: { borderColor: "#dfe9e6", backgroundColor: "#f7faf9" },
  faint: { color: "#8d9d99" }
});
