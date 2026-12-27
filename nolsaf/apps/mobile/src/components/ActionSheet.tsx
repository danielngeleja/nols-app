import { X } from "lucide-react-native";
import { PropsWithChildren } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

/** A bottom sheet for one decision: a title, what to know, and the buttons. It stays while something is being sent. */
export function ActionSheet({ title, busy, onClose, children }: PropsWithChildren<{ title: string; busy?: boolean; onClose: () => void }>) {
  const bottom = useSheetBottomInset(spacing[4]);
  const close = busy ? () => undefined : onClose;
  return (
    <SheetModal visible onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable accessible={false} onPress={close} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.header}>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>{title}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.close}><X size={20} color={colors.ink} /></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.body, { paddingBottom: bottom }]}>{children}</ScrollView>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { maxHeight: "90%", backgroundColor: colors.card, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingTop: spacing[2], paddingLeft: spacing[4], paddingRight: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[1] }
});
