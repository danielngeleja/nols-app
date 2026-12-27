import { Check, ChevronDown, Search, X } from "lucide-react-native";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";

import { COUNTRIES, countryName } from "../lib/countries";
import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** A country chosen by its name, never by a code. */
export function CountryField({ label, value, error, disabled, onChange }: {
  label: string; value: string; error?: string; disabled?: boolean; onChange: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.root}>
      <AppText variant="label" weight="medium">{label}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${countryName(value) ?? "Not chosen"}`} disabled={disabled} onPress={() => setOpen(true)} style={[styles.field, error && styles.wrong]}>
        <AppText variant="bodySmall" tone={value ? "default" : "soft"} style={styles.flex}>{countryName(value) ?? "Choose a country"}</AppText>
        <ChevronDown size={18} color={colors.primary} />
      </Pressable>
      {error ? <AppText variant="label" tone="danger">{error}</AppText> : null}
      {open ? <CountrySheet label={label} value={value} onClose={() => setOpen(false)} onPick={(code) => { onChange(code); setOpen(false); }} /> : null}
    </View>
  );
}

function CountrySheet({ label, value, onClose, onPick }: { label: string; value: string; onClose: () => void; onPick: (code: string) => void }) {
  const bottom = useSheetBottomInset(spacing[2]);
  const [text, setText] = useState("");
  const wanted = plain(text.trim());
  const found = wanted ? COUNTRIES.filter(({ name }) => plain(name).includes(wanted)) : COUNTRIES;
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.header}>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>{label}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}><X size={20} color={colors.ink} /></Pressable>
          </View>
          <View style={styles.search}>
            <Search size={18} color={colors.primary} />
            <TextInput accessibilityLabel="Find a country" value={text} onChangeText={setText} placeholder="Find a country" placeholderTextColor={colors.softText} autoCorrect={false} style={styles.input} />
          </View>
          <FlatList data={found} keyExtractor={(item) => item.code} keyboardShouldPersistTaps="handled" initialNumToRender={14} style={styles.list}
            ListEmptyComponent={<AppText variant="bodySmall" tone="muted" style={styles.none}>No country has that name.</AppText>}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: item.code === value }} onPress={() => onPick(item.code)} style={styles.row}>
                <AppText variant="bodySmall" weight={item.code === value ? "semiBold" : "regular"} tone={item.code === value ? "primary" : "default"} style={styles.flex}>{item.name}</AppText>
                {item.code === value ? <Check size={18} color={colors.primary} /> : null}
              </Pressable>
            )} />
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  root: { gap: spacing[1] },
  field: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.white },
  wrong: { borderColor: colors.danger },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { height: "78%", backgroundColor: colors.card, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingTop: spacing[2], paddingLeft: spacing[4], paddingRight: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  search: { flexDirection: "row", alignItems: "center", gap: spacing[2], marginHorizontal: spacing[4], borderBottomWidth: 1.5, borderColor: colors.primary },
  input: { flex: 1, minHeight: 44, fontSize: 15, color: colors.ink, fontFamily: fonts.regular },
  list: { flex: 1 },
  none: { padding: spacing[4], textAlign: "center" },
  row: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], borderBottomWidth: 1, borderColor: colors.brand[50] }
});
