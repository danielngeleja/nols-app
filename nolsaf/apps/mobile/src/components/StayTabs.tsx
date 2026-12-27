import { BedDouble, Building2, DoorOpen, House, LayoutGrid, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { STAY_TABS, type StayTab } from "../properties/stayFilters";
import { colors } from "../theme";
import { AppText } from "./AppText";

const ICONS: Record<StayTab, LucideIcon> = { ALL: LayoutGrid, HOTELS: Building2, HOMES: House, "1": BedDouble, "2": BedDouble, "3": BedDouble, "4": BedDouble, "0": DoorOpen };

/** Kinds of stay and home sizes in one sliding row; the line glides to the one chosen. `edge` lets it run to the sides of the screen. */
export function StayTabs({ value, onChange, edge }: { value: StayTab; onChange: (tab: StayTab) => void; edge: number }) {
  const still = useReducedMotion();
  const row = useRef<ScrollView>(null);
  const seen = useRef(0);
  const at = useRef(new Animated.Value(0)).current;
  const size = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const [boxes, setBoxes] = useState<Partial<Record<StayTab, { x: number; w: number }>>>({});
  const box = boxes[value];

  useEffect(() => {
    if (!box) return;
    const duration = placed.current && !still ? 240 : 0;
    placed.current = true;
    const slide = (v: Animated.Value, toValue: number) => Animated.timing(v, { toValue, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    // Drawn 100 wide around its middle, then scaled to the tab.
    const move = Animated.parallel([slide(at, box.x + box.w / 2 - 50), slide(size, box.w / 100)]);
    move.start();
    row.current?.scrollTo({ x: Math.max(0, box.x + box.w / 2 - seen.current / 2), animated: duration > 0 });
    return () => move.stop();
  }, [at, box, size, still]);

  return (
    <View style={[styles.wrap, { marginHorizontal: -edge }]}>
      <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        onLayout={(e) => { seen.current = e.nativeEvent.layout.width; }} contentContainerStyle={[styles.row, { paddingHorizontal: edge }]}>
        {STAY_TABS.map(({ value: tab, label }) => {
          const on = tab === value;
          const Icon = ICONS[tab];
          return (
            <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(tab)}
              onLayout={(e) => {
                const { x, width: w } = e.nativeEvent.layout;
                setBoxes((now) => now[tab]?.x === x && now[tab]?.w === w ? now : { ...now, [tab]: { x, w } });
              }}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
              <Icon color={on ? colors.primary : colors.softText} size={20} strokeWidth={on ? 2 : 1.6} />
              <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"}>{label}</AppText>
            </Pressable>
          );
        })}
        <Animated.View pointerEvents="none" style={[styles.line, { transform: [{ translateX: at }, { scaleX: size }] }]} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1, borderColor: colors.brand[100] },
  row: { gap: 6 },
  tab: { minHeight: 52, minWidth: 52, alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 8, paddingBottom: 4 },
  pressed: { opacity: 0.55 },
  line: { position: "absolute", left: 0, bottom: 0, width: 100, height: 2, backgroundColor: colors.primary }
});
