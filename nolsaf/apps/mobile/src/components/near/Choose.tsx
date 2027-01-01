import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ANY_SIZE } from "../../near/nearPlace";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";

export type Option<T extends string> = { key: T; name: string; Icon?: LucideIcon; label?: string };
export const SIZES: Array<Option<string>> = [{ key: ANY_SIZE, name: "Any", label: "Any number of bedrooms" }, { key: "1", name: "1", label: "1 bedroom" }, { key: "2", name: "2", label: "2 bedrooms" }, { key: "3", name: "3+", label: "3 or more bedrooms" }];

/** Choices joined in one row, the chosen one filled. `none`: touching it again takes it back. */
export function Choose<T extends string>({ options, value, onChoose, none, off, label }: { options: Array<Option<T>>; value: T; onChoose: (key: T) => void; none?: T; off?: boolean; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map(({ key, name, Icon, label: said }, i) => {
        const on = key === value;
        return (
          <Pressable key={name} accessibilityRole="radio" accessibilityLabel={said ?? name} accessibilityState={{ checked: on, disabled: off }} disabled={off} onPress={() => (on ? none !== undefined && onChoose(none) : onChoose(key))} style={[styles.cell, i > 0 && styles.line, on && styles.on]}>
            {Icon ? <Icon color={on ? colors.white : colors.primary} size={15} /> : null}
            <AppText variant="label" weight={on ? "bold" : "semiBold"} tone={on ? "inverse" : "default"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{name}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One question on one line: its icon and name, then the answer. `tight`: where the page has little room. */
export function AskRow({ Icon, name, tight, children }: { Icon: LucideIcon; name: string; tight?: boolean; children: ReactNode }) {
  return (
    <View style={[styles.ask, tight && styles.tight]}>
      <View style={styles.name}><Icon color={colors.primary} size={17} /><AppText variant="label" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.15}>{name}</AppText></View>
      <View style={styles.answer}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: 9, borderTopWidth: 1, borderColor: "#dfebe7" },
  tight: { minHeight: 50, paddingVertical: 4 },
  name: { width: 98, flexDirection: "row", alignItems: "center", gap: 8 },
  answer: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  cell: { flexGrow: 1, flexShrink: 1, minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 7 },
  line: { borderLeftWidth: 1, borderColor: "#d3e4de" },
  on: { backgroundColor: colors.primary }
});
