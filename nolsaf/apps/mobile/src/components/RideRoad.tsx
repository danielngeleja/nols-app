import { BedDouble } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

/** The way from where the guest is picked up to the stay, on one line. */
export function RideRoad({ from, middle, change, onChange }: { from: string; middle: string; change: string; onChange: () => void }) {
  return (
    <View>
      <View style={styles.line} />
      <View style={styles.row}>
        <View style={styles.mark}><View style={styles.start} /></View>
        <AppText variant="bodySmall" weight="semiBold" numberOfLines={2} style={styles.words}>{from}</AppText>
        <Pressable accessibilityRole="button" onPress={onChange} hitSlop={12}><AppText variant="label" weight="semiBold" tone="primary">{change}</AppText></Pressable>
      </View>
      {middle ? <AppText variant="caption" tone="muted" style={styles.middle}>{middle}</AppText> : <View style={styles.space} />}
      <View style={styles.row}>
        <View style={styles.mark}><BedDouble color={colors.primary} size={18} /></View>
        <AppText variant="bodySmall" weight="semiBold" style={styles.words}>Your stay</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { position: "absolute", left: 11, top: 14, bottom: 14, width: 2, backgroundColor: colors.brand[100] },
  row: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  mark: { width: 24, height: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  start: { width: 12, height: 12, borderRadius: 6, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.white },
  words: { flex: 1, minWidth: 0 },
  middle: { marginLeft: 24 + spacing[2], paddingVertical: 4 },
  space: { height: 10 }
});
