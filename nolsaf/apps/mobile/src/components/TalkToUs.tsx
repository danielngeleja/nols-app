import { ChevronRight, MessageCircle } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, radius } from "../theme";
import { AppText } from "./AppText";

/** The way to a person, at the end of every help page. */
export function TalkToUs({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Talk to NoLSAF. WhatsApp, call or email" onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.mark}><MessageCircle color={colors.white} size={19} /></View>
      <View style={styles.flex}>
        <AppText variant="body" weight="bold">Talk to NoLSAF</AppText>
        <AppText variant="label" tone="muted">WhatsApp, call or email</AppText>
      </View>
      <ChevronRight color={colors.primary} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pressed: { backgroundColor: "#eef8f5" },
  mark: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
