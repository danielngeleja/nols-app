import { BedDouble, CalendarDays, MapPin, ShieldCheck, Sofa, Undo2, Wallet, X } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

const POINTS = [
  { Icon: MapPin, title: "Area", words: "Pick a region, or write a place or the name of a home." },
  { Icon: BedDouble, title: "Beds", words: "2+ shows homes with two bedrooms or more." },
  { Icon: CalendarDays, title: "Months", words: "How long you want to stay. Each owner sets the shortest and longest lease, so you see only homes that accept yours." },
  { Icon: Wallet, title: "Rent", words: "The rent for one month. Some homes include water, power or internet, and others leave those bills to you." },
  { Icon: Sofa, title: "Furniture", words: "Furnished: move in with your clothes. Semi-furnished: some things stay, you bring the rest. Unfurnished: an empty home. Each home shows what stays." },
  { Icon: ShieldCheck, title: "Checked homes", words: "NoLSAF visits a home before anyone can book it. To see only those, touch the order button." }
];

/** What each choice means, with the deposit first in line: it is what surprises tenants most. */
export function LongStayGuide({ onClose }: { onClose: () => void }) {
  const bottom = useSheetBottomInset(spacing[3]);
  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.header}>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>Homes are not all the same</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}><X size={20} color={colors.ink} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            <View accessible style={styles.deposit}>
              <View style={styles.between}>
                <View style={styles.side}>
                  <AppText variant="bodySmall" weight="semiBold" style={styles.center}>No deposit</AppText>
                  <AppText variant="label" tone="muted" style={styles.center}>You pay rent and our service fee</AppText>
                </View>
                <View style={styles.split} />
                <View style={styles.side}>
                  <AppText variant="bodySmall" weight="semiBold" tone="primary" style={styles.center}>With a deposit</AppText>
                  <AppText variant="label" tone="muted" style={styles.center}>You also give the landlord money to hold</AppText>
                </View>
              </View>
              <View style={styles.back}>
                <Undo2 size={16} color={colors.primary} />
                <AppText variant="label" tone="muted" style={styles.flex}>The landlord returns a deposit within 14 days after you hand back the home. Damage beyond normal wear can be taken from it, with proof.</AppText>
              </View>
            </View>
            <View>
              <View pointerEvents="none" style={styles.line} />
              {POINTS.map(({ Icon, title, words }) => (
                <View key={title} accessible style={styles.point}>
                  <View style={styles.node}><Icon size={16} color={colors.primary} /></View>
                  <View style={styles.flex}>
                    <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
                    <AppText variant="label" tone="muted">{words}</AppText>
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.before}>
              <AppText variant="bodySmall" weight="bold">Before you book</AppText>
              <AppText variant="label" tone="muted">Open the home and touch “Every detail”. Read the deposit, the bills and the house rules, and ask us or visit if anything is not clear.</AppText>
            </View>
          </ScrollView>
          <View style={styles.foot}><AppButton title="I understand" onPress={onClose} /></View>
        </View>
      </View>
    </SheetModal>
  );
}

const NODE = 32;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { maxHeight: "88%", backgroundColor: colors.card, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingTop: spacing[2], paddingLeft: spacing[4], paddingRight: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[3], gap: spacing[4] },
  deposit: { gap: spacing[3], paddingBottom: spacing[4], borderBottomWidth: 1, borderColor: colors.brand[100] },
  between: { flexDirection: "row", gap: spacing[3] },
  side: { flex: 1, minWidth: 0, gap: 2 },
  split: { width: 1, backgroundColor: colors.brand[200] },
  back: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] },
  line: { position: "absolute", left: NODE / 2 - 1, top: NODE / 2, bottom: NODE, width: 2, backgroundColor: colors.brand[100] },
  point: { flexDirection: "row", gap: spacing[3], paddingBottom: spacing[3] },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.brand[300] },
  before: { gap: 2, borderTopWidth: 1, borderColor: colors.brand[100], paddingTop: spacing[3] },
  foot: { paddingHorizontal: spacing[4], paddingTop: spacing[2] }
});
