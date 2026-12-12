import { AppButton, AppInput, AppText, colors, radius, spacing } from "@nolsaf/native-ui";
import { ChevronDown, ChevronRight, X } from "lucide-react-native";
import { useState, type PropsWithChildren } from "react";
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export function Section({ title, hint, children, collapsed = false }: PropsWithChildren<{ title: string; hint?: string; collapsed?: boolean }>) {
  const [open, setOpen] = useState(!collapsed);
  return <View style={formStyles.section}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={formStyles.heading}>
      <View style={formStyles.flex}><AppText variant="bodySmall" weight="bold">{title}</AppText>{hint ? <AppText variant="caption" tone="muted">{hint}</AppText> : null}</View>
      {open ? <ChevronDown size={17} color={colors.softText} /> : <ChevronRight size={17} color={colors.softText} />}
    </Pressable>
    {open ? <View style={formStyles.body}>{children}</View> : null}
  </View>;
}
export function Choice({ label, value, options, onChange, disabled }: { label: string; value: string; options: readonly { key: string; label: string }[]; onChange: (key: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false); const [query, setQuery] = useState("");
  return <>
    <AppText variant="caption" weight="semiBold" tone="muted">{label}</AppText>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${options.find(o => o.key === value)?.label || "Select"}`} disabled={disabled} onPress={() => { setQuery(""); setOpen(true); }} style={[formStyles.choice, disabled && { opacity: 0.5 }]}>
      <AppText variant="bodySmall" style={formStyles.flex}>{options.find(o => o.key === value)?.label || value || "Select"}</AppText><ChevronDown size={16} color={colors.softText} />
    </Pressable>
    <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <SafeAreaView style={formStyles.screen}><View style={formStyles.modalHeader}><AppText variant="titleSm" weight="bold" style={formStyles.flex}>{label}</AppText><Pressable accessibilityLabel="Close choices" accessibilityRole="button" onPress={() => setOpen(false)} style={formStyles.icon}><X size={20} color={colors.ink} /></Pressable></View>
        <View style={{ padding: spacing[4] }}><AppInput label="Search" value={query} onChangeText={setQuery} autoCorrect={false} /></View>
        <FlatList data={options.filter(o => o.label.toLowerCase().includes(query.toLowerCase()))} keyExtractor={o => o.key} keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: value === item.key }} onPress={() => { onChange(item.key); setOpen(false); }} style={[formStyles.option, value === item.key && { backgroundColor: colors.brand[50] }]}><AppText variant="bodySmall">{item.label}</AppText></Pressable>} />
      </SafeAreaView>
    </Modal>
  </>;
}
export function Toggle({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <View style={formStyles.heading}><View style={formStyles.flex}><AppText variant="bodySmall" weight="medium">{label}</AppText>{hint ? <AppText variant="caption" tone="muted">{hint}</AppText> : null}</View><Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ false: colors.border, true: colors.brand[300] }} thumbColor={colors.white} /></View>;
}
export function Chips({ label, options, values, onChange }: { label: string; options: readonly string[]; values: string[]; onChange: (values: string[]) => void }) {
  return <><AppText variant="caption" tone="muted" weight="semiBold">{label}</AppText><View style={formStyles.chips}>{options.map(option => <Pressable key={option} accessibilityRole="checkbox" accessibilityState={{ checked: values.includes(option) }} onPress={() => onChange(values.includes(option) ? values.filter(v => v !== option) : [...values, option])} style={[formStyles.chip, values.includes(option) && formStyles.selected]}><AppText variant="caption" tone={values.includes(option) ? "primary" : "muted"}>{option}</AppText></Pressable>)}</View></>;
}
export const options = (values: readonly (string | number)[]) => values.map(value => ({ key: String(value), label: String(value).replaceAll("_", " ") }));
export function StepPage({ children }: PropsWithChildren) { return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={formStyles.page} showsVerticalScrollIndicator={false}>{children}</ScrollView>; }
export function Continue({ onNext, saving, title = "Save and continue" }: { onNext: () => void; saving: boolean; title?: string }) { return <AppButton title={title} loading={saving} onPress={onNext} />; }
export const formStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface }, flex: { flex: 1, minWidth: 0 },
  page: { padding: spacing[4], paddingBottom: spacing[8], gap: spacing[4] },
  section: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.white, overflow: "hidden" },
  heading: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3] },
  body: { padding: spacing[3], paddingTop: 0, gap: spacing[3] },
  choice: { flexDirection: "row", alignItems: "center", minHeight: 48, gap: spacing[2], borderWidth: 1, borderColor: colors.inputBorder, borderRadius: radius.md, paddingHorizontal: spacing[3], backgroundColor: colors.white },
  option: { minHeight: 52, justifyContent: "center", padding: spacing[4], borderBottomWidth: 1, borderBottomColor: colors.border },
  modalHeader: { flexDirection: "row", alignItems: "center", padding: spacing[3] }, icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }, chip: { paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm }, selected: { backgroundColor: colors.brand[50], borderColor: colors.primary },
  row: { flexDirection: "row", gap: spacing[3] }
});
