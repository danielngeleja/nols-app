import { BedDouble, ChevronRight, Clock3, TicketsPlane, UsersRound, X } from "lucide-react-native";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { holdLeft } from "../bookings/holdLeft";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

export type PendingRow = { key: string; kind: "stay" | "tour" | "group"; title: string; /** When it is, such as 3 Jan to 5 Jan. */ days: string; /** Only when it is known. */ amount: string | null; /** When the place is given to others. */ until: string | null };
const ICON = { stay: BedDouble, tour: TicketsPlane, group: UsersRound };

/** Everything waiting for payment on one line, with what it costs and how long it is kept. */
export function PendingSheet({ visible, rows, now, opening, onClose, onOpen }: { visible: boolean; rows: PendingRow[]; now: number; opening: string | null; onClose: () => void; onOpen: (key: string) => void }) {
  const bottom = useSheetBottomInset(spacing[4]);
  return (
    <SheetModal visible={visible} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.head}>
            <View style={styles.flex}>
              <AppText accessibilityRole="header" variant="title" weight="bold">Finish paying</AppText>
              <AppText variant="label" tone="muted">{rows.length === 1 ? "One booking is waiting" : `${rows.length} bookings are waiting`}</AppText>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={styles.close}><X color={colors.ink} size={20} /></Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} style={styles.card} contentContainerStyle={styles.list}>
            {rows.map(({ key, kind, title, days, amount, until }, i) => {
              const Icon = ICON[kind], left = holdLeft(until, now), about = [days, kind === "group" ? "deposit" : null].filter(Boolean).join(", ");
              return (
                <Pressable key={key} accessibilityRole="button" accessibilityLabel={`Pay for ${title}${amount ? `, ${amount}` : ""}${left ? `, kept for ${left.text}` : ""}`} disabled={opening !== null} onPress={() => onOpen(key)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <View style={styles.rail}>
                    {i ? <View style={[styles.wire, styles.up]} /> : null}
                    {i < rows.length - 1 ? <View style={[styles.wire, styles.down]} /> : null}
                    <View style={[styles.node, left?.soon && styles.nodeSoon]}><Icon color={left?.soon ? colors.warningText : colors.primary} size={19} /></View>
                  </View>
                  <View style={[styles.body, i < rows.length - 1 && styles.ruled]}>
                    <View style={styles.flex}>
                      <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{title}</AppText>
                      {about ? <AppText variant="label" tone="muted" numberOfLines={1}>{about}</AppText> : null}
                      {amount ? <AppText variant="bodySmall" weight="extraBold" tone="primary" style={styles.money}>{amount}</AppText> : null}
                      {left ? <View style={styles.kept}><Clock3 color={left.soon ? colors.warningText : colors.mutedText} size={13} /><AppText variant="label" weight={left.soon ? "bold" : "regular"} tone={left.soon ? "warning" : "muted"}>Kept for {left.text}</AppText></View> : null}
                    </View>
                    {opening === key ? <ActivityIndicator color={colors.primary} /> : <View style={styles.pay}><AppText variant="label" weight="bold" tone="inverse">Pay</AppText><ChevronRight color={colors.white} size={15} /></View>}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </SheetModal>
  );
}

const NODE = 42;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(1,42,38,0.48)" },
  sheet: { maxHeight: "78%", gap: spacing[4], borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, backgroundColor: colors.white, paddingHorizontal: spacing[4], paddingTop: spacing[4] },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#c6ddd5" },
  card: { flexGrow: 0, flexShrink: 1, borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5" },
  list: { paddingLeft: spacing[3] },
  row: { flexDirection: "row" },
  pressed: { opacity: 0.6 },
  rail: { width: NODE, alignItems: "center", justifyContent: "center" },
  wire: { position: "absolute", left: NODE / 2 - 1, width: 2, height: "50%", backgroundColor: "#a9cfc3" },
  up: { top: 0 },
  down: { bottom: 0 },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  nodeSoon: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  body: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: spacing[2], marginLeft: spacing[3], paddingRight: spacing[3], paddingVertical: 14 },
  ruled: { borderBottomWidth: 1, borderColor: "#dfebe7" },
  money: { marginTop: 3 },
  kept: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  pay: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 3, borderRadius: radius.full, paddingLeft: 14, paddingRight: 9, backgroundColor: colors.primary }
});
