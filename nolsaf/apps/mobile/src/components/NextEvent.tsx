import { BedDouble, ChevronRight, MapPin, Ticket } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { dayParts, entryWords, placesLine, programmeOf, toGo } from "../events/eventWords";
import type { EventListItem } from "../events/types";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

/** The next event on the home page: a small ticket, its day on the part that tears off. */
export function NextEvent({ event, today, onPress }: { event: EventListItem; today: string; onPress: () => void }) {
  const day = event.startsOn ? dayParts(event.startsOn) : null, programme = programmeOf(event), entry = programme ? entryWords(programme) : null, left = toGo(event, today);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${event.name}, ${placesLine(event.places)}. ${left ?? "Dates to come"}`} onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.day}>
        {day ? <>
          <AppText tone="inverse" weight="extraBold" maxFontSizeMultiplier={1.1} style={styles.number}>{day.day}</AppText>
          <AppText variant="label" weight="bold" tone="inverse">{day.short}</AppText>
        </> : <AppText variant="label" weight="bold" tone="inverse" style={styles.center}>Dates soon</AppText>}
        <View pointerEvents="none" style={styles.tear}><Svg width={2} height="100%"><Line x1="1" y1="12" x2="1" y2="100%" stroke="#8cc4b5" strokeWidth={2} strokeDasharray="5 5" /></Svg></View>
      </View>
      <View style={styles.words}>
        <AppText variant="body" weight="bold" numberOfLines={1}>{event.name}</AppText>
        <View style={styles.row}><MapPin color={colors.primary} size={14} /><AppText variant="label" tone="muted" numberOfLines={1} style={styles.shrink}>{placesLine(event.places)}</AppText></View>
        <View style={styles.row}>
          <BedDouble color={colors.primary} size={16} />
          {entry ? <><View style={styles.join} /><Ticket color={entry.state === "soon" ? colors.warningText : entry.state === "shut" ? colors.mutedText : colors.primary} size={16} /></> : null}
          {left ? <AppText variant="label" weight="semiBold" tone="primary" numberOfLines={1} style={styles.shrink}>{left}</AppText> : null}
        </View>
      </View>
      <ChevronRight color={colors.primary} size={19} style={styles.go} />
      <View pointerEvents="none" style={[styles.notch, styles.notchTop]} /><View pointerEvents="none" style={[styles.notch, styles.notchBottom]} />
    </Pressable>
  );
}

const DAY = 84;
const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "stretch", overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#b9ddd1", backgroundColor: colors.white },
  pressed: { opacity: 0.85 },
  day: { width: DAY, alignItems: "center", justifyContent: "center", paddingVertical: spacing[3], backgroundColor: "#063f3a" },
  number: { fontSize: 32, lineHeight: 37, letterSpacing: -0.8 },
  center: { textAlign: "center" },
  tear: { position: "absolute", top: 0, bottom: 12, right: -1, width: 2 },
  words: { flex: 1, minWidth: 0, justifyContent: "center", gap: 4, paddingVertical: spacing[3], paddingLeft: spacing[4] },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  shrink: { flexShrink: 1 },
  join: { width: 16, height: 2, backgroundColor: "#a9cfc3" },
  go: { alignSelf: "center", marginHorizontal: spacing[3] },
  notch: { position: "absolute", left: DAY - 7, width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: "#b9ddd1", backgroundColor: colors.surface },
  notchTop: { top: -8 },
  notchBottom: { bottom: -8 }
});
