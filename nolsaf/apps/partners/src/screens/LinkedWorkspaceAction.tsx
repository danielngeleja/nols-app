import { AppText, colors } from "@nolsaf/native-ui";
import { ExternalLink } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

/** Task-based entry to an existing workflow; the external-link affordance stays visible. */
export function LinkedWorkspaceAction({ title, description, icon, onPress }: { title: string; description: string; icon: ReactNode; onPress: () => void }) {
  return <Pressable accessibilityRole="link" accessibilityLabel={title} accessibilityHint="Opens the linked operator workspace in your browser" onPress={onPress} style={({ pressed }) => [styles.action, pressed && { backgroundColor: "#EDF5F1" }]}>
    <View style={styles.icon}>{icon}</View><View style={styles.copy}><AppText variant="bodySmall" weight="semiBold">{title}</AppText><AppText variant="caption" tone="muted" style={{ lineHeight: 17 }}>{description}</AppText></View><ExternalLink size={16} color={colors.primary} />
  </Pressable>;
}
const styles = StyleSheet.create({ action: { flexDirection: "row", alignItems: "center", gap: 11, padding: 12, minHeight: 68, borderRadius: 8, backgroundColor: "#FAFCFB", borderWidth: 1, borderColor: "#DCE7E1" }, icon: { width: 35, height: 37, borderRadius: 7, backgroundColor: "#E9F2ED", alignItems: "center", justifyContent: "center" }, copy: { flex: 1, minWidth: 0, gap: 3 } });
