import { ArrowRight, BedDouble, MapPin } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { placesLine } from "../events/eventWords";
import type { EventListItem } from "../events/types";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { EventPicture } from "./EventPicture";

/** Any other event: the picture its page opens with, its name and the stays near it. */
export function EventCard({ event, onPress }: { event: EventListItem; onPress: () => void }) {
  const open = event.places.find((p) => p.open), stays = event.stays;
  const see = !open || stays === 0 ? "See the event" : stays ? `${stays} ${stays === 1 ? "stay" : "stays"} near` : "See stays";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${event.name}, ${placesLine(event.places)}. ${see}`} onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.sky}>
        <EventPicture name={event.name} story={event.story} region={(open ?? event.places[0])?.region ?? null} />
        {open && stays ? <View style={styles.stays}><BedDouble color={colors.primary} size={15} /><AppText variant="label" weight="bold" tone="primary">{see}</AppText></View> : null}
      </View>
      <View style={styles.words}>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold" numberOfLines={2}>{event.name}</AppText>
          <View style={styles.place}><MapPin color={colors.primary} size={14} /><AppText variant="label" tone="muted" numberOfLines={1}>{placesLine(event.places)}</AppText></View>
        </View>
        <View style={styles.go}><ArrowRight color={colors.white} size={18} strokeWidth={2.4} /></View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  pressed: { opacity: 0.85 },
  sky: { aspectRatio: 460 / 176, backgroundColor: "#e2f2ed" },
  stays: { position: "absolute", top: 8, left: 8, height: 26, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 13, backgroundColor: colors.white },
  go: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  words: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  place: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 }
});
