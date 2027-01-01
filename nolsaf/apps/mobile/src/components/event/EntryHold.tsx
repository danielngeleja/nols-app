import { Hourglass, Ticket } from "lucide-react-native";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { entryWord, type EventOnBill, HOLD_MS, holdLeft } from "../../events/eventEntry";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";

/** Entries wait for this guest for a short time: how much is left, or what happens now that it is over. */
export function EntryHold({ event }: { event: EventOnBill }) {
  const [now, setNow] = useState(() => Date.now());
  const waits = Boolean(event.entries) && (event.state === "HELD" || event.state === "LAPSED");
  useEffect(() => {
    if (!waits) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [waits]);
  if (!waits) return null;
  const left = event.state === "HELD" ? holdLeft(event.heldUntil, now) : null, part = Math.max(0, Math.min(1, (Date.parse(event.heldUntil) - now) / HOLD_MS));
  const late = !left || part < 0.17, ink = late ? "#8a4526" : colors.primary, Icon = left ? Ticket : Hourglass;
  return (
    <View style={[styles.hold, late && styles.late]}>
      <Icon color={ink} size={22} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">{left ? `${entryWord(event.entries)} kept for you` : "Your 30 minutes are over"}</AppText>
        <AppText variant="label" tone="muted" numberOfLines={2}>{left ? event.title : "You can still pay. If entries are left, they are yours."}</AppText>
      </View>
      {left ? <AppText accessibilityLabel={`${left} left`} variant="title" weight="extraBold" style={[styles.clock, { color: ink }]}>{left}</AppText> : null}
      {left ? <View style={[styles.gone, { width: `${part * 100}%`, backgroundColor: ink }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  hold: { flexDirection: "row", alignItems: "center", gap: spacing[3], overflow: "hidden", padding: spacing[4], borderRadius: radius.lg, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  late: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  clock: { fontVariant: ["tabular-nums"] },
  gone: { position: "absolute", left: 0, bottom: 0, height: 3 }
});
