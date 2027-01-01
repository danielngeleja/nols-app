import { ChevronRight, Ticket } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { entryWord } from "../../events/eventEntry";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";

/** The way from a stay to the tickets bought with it. `alone` stands by itself, outside a stay. */
export function TicketRow({ title, entries, note, alone, onOpen }: { title: string; entries: number; note?: string; alone?: boolean; onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${entryWord(entries)} for ${title}`} onPress={onOpen} style={({ pressed }) => [styles.row, alone && styles.alone, pressed && styles.pressed]}>
      <View style={styles.badge}><Ticket color={colors.white} size={16} /></View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{title}</AppText>
        <AppText variant="caption" tone="muted" numberOfLines={1}>{note ?? entryWord(entries)}</AppText>
      </View>
      <AppText variant="caption" weight="bold" tone="primary">{entries === 1 ? "Ticket" : "Tickets"}</AppText>
      <ChevronRight color={colors.primary} size={16} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderTopWidth: 1, borderColor: "#cfe3dc", backgroundColor: "#eef8f5" },
  alone: { borderWidth: 1, borderColor: "#a9cfc3", borderRadius: radius.md },
  pressed: { opacity: 0.7 },
  badge: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
