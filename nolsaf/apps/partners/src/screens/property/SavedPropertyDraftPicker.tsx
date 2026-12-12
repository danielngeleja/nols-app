import { AppText, colors, spacing } from "@nolsaf/native-ui";
import { Building2, ChevronRight, ExternalLink, Plus } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StoredPropertyDraft } from "./propertyDraftStore";

type OnlineDraft = { id: number; title: string };
type Props = {
  local: StoredPropertyDraft | null;
  online: OnlineDraft[];
  onLocal: () => void;
  onOnline: (id: number) => void;
  onNew: () => void;
  onWeb: () => void;
  disabled: boolean;
};

export function SavedPropertyDraftPicker({ local, online, onLocal, onOnline, onNew, onWeb, disabled }: Props) {
  // Prefer the recoverable local edits when the API also lists the same property.
  // Matching titles alone are insufficient: two properties may have the same name.
  const otherDrafts = online.filter(d => d.id !== local?.savedId);
  const hasOnlineCopy = Boolean(local?.savedId && online.some(d => d.id === local.savedId));
  const count = otherDrafts.length + (local ? 1 : 0);
  const row = (key: string, title: string, detail: string, onPress: () => void, icon: React.ReactNode, label: string) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}>
      <View style={styles.icon}>{icon}</View>
      <View style={styles.copy}><AppText variant="bodySmall" weight="semiBold" numberOfLines={2}>{title}</AppText><AppText variant="caption" tone="muted" style={styles.detail}>{detail}</AppText></View>
      <ChevronRight size={18} color={colors.softText} />
    </Pressable>
  );
  return <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
    <View style={styles.intro}><AppText variant="titleSm" weight="bold">Continue your listing</AppText><AppText variant="bodySmall" tone="muted">Choose where to pick up, or start something new.</AppText></View>
    <View style={styles.sectionHeading}><AppText variant="caption" tone="muted" weight="semiBold">Saved drafts</AppText><AppText variant="caption" tone="muted">{count}</AppText></View>
    <View>
      {local ? row("device", local.draft.title || "Untitled property", hasOnlineCopy ? "Device draft · Online copy available" : "Saved on this device", onLocal, <Building2 size={19} color={colors.primary} />, `Continue ${local.draft.title || "untitled property"} from this device`) : null}
      {otherDrafts.map(d => row(String(d.id), d.title || "Untitled property", "Saved online · Available across devices", () => onOnline(d.id), <Building2 size={19} color={colors.primary} />, `Continue ${d.title || "untitled property"} saved online`))}
    </View>
    <View style={styles.more}>
      <AppText variant="caption" tone="muted" weight="semiBold">More options</AppText>
      {row("new", "Start a new listing", "Add another property from the beginning", onNew, <Plus size={20} color={colors.primary} />, "Start a new property")}
      {row("web", "Continue on web", "Open the full listing workspace in your browser", onWeb, <ExternalLink size={18} color={colors.primary} />, "Continue listing on web")}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: spacing[5], paddingTop: spacing[6], paddingBottom: spacing[8] },
  intro: { gap: spacing[2], marginBottom: spacing[6] },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: spacing[2] },
  row: { minHeight: 80, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  copy: { flex: 1, minWidth: 0 }, detail: { marginTop: spacing[1], lineHeight: 18 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  more: { marginTop: spacing[8] }, pressed: { backgroundColor: colors.brand[50] }, disabled: { opacity: 0.5 }
});
