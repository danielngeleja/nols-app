import { X } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

/** The whole lease, with the signature under it. `onSign` is null when it is only for reading. */
export function LeaseSheet({ text, note, error, signing, onSign, onClose }: {
  text: string; note: string; error: string; signing: boolean; onSign: (() => void) | null; onClose: () => void;
}) {
  const bottom = useSheetBottomInset(spacing[3]);
  const close = signing ? () => undefined : onClose;
  return (
    <SheetModal visible onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.header}>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>Your lease</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.close}><X size={20} color={colors.ink} /></Pressable>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.body}><AppText variant="bodySmall" selectable>{text}</AppText></ScrollView>
          <View style={styles.foot}>
            {error ? <AppText variant="label" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
            <AppText variant="label" tone="muted">{note}</AppText>
            {onSign ? <AppButton title="I accept and sign this lease" loading={signing} onPress={onSign} /> : null}
          </View>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { maxHeight: "92%", backgroundColor: colors.card, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingTop: spacing[2], paddingLeft: spacing[4], paddingRight: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  scroll: { flexShrink: 1 },
  body: { paddingHorizontal: spacing[4], paddingTop: spacing[1], paddingBottom: spacing[4] },
  foot: { gap: spacing[2], paddingHorizontal: spacing[4], paddingTop: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] }
});
