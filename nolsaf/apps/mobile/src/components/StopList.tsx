import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, radius } from "../theme";
import { AppText } from "./AppText";

export type StopItem = { key: string; Icon: LucideIcon; title: string; text: string; /** A small last line; `fresh` makes it green. */ note?: string; fresh?: boolean };

/** Pages to open, as stops on one line in one card. */
export function StopList({ items, onOpen }: { items: StopItem[]; onOpen: (key: string) => void }) {
  return (
    <View style={styles.card}>
      {items.map(({ key, Icon, title, text, note, fresh }, i) => (
        <Pressable key={key} accessibilityRole="button" accessibilityLabel={[title, text, note].filter(Boolean).join(". ")} onPress={() => onOpen(key)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          {i > 0 ? <View style={[styles.road, styles.up]} /> : null}
          {i < items.length - 1 ? <View style={[styles.road, styles.down]} /> : null}
          <View style={styles.stop}><Icon color={colors.primary} size={19} /></View>
          <View style={[styles.words, note !== undefined && styles.tall, i > 0 && styles.ruled]}>
            <View style={styles.flex}>
              <AppText variant="body" weight="bold">{title}</AppText>
              <AppText variant="label" tone="muted">{text}</AppText>
              {note ? <AppText variant="caption" weight={fresh ? "bold" : "regular"} tone={fresh ? "primary" : "soft"}>{note}</AppText> : null}
            </View>
            <ChevronRight color={colors.primary} size={18} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 14, gap: 12 },
  pressed: { backgroundColor: "#eef8f5" },
  road: { position: "absolute", left: 33, width: 2, backgroundColor: "#b9dace" },
  up: { top: 0, bottom: "50%" },
  down: { top: "50%", bottom: 0 },
  stop: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#8cc4b5", backgroundColor: "#eef8f5" },
  words: { flex: 1, minWidth: 0, minHeight: 68, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingRight: 14 },
  tall: { minHeight: 80 },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" }
});
