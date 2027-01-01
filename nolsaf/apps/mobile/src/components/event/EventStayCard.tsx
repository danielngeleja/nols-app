import { ArrowRight, BedDouble, Heart, Star, Ticket } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { distance, fewRooms, nightWord, readable, roomsWords } from "../../events/eventStays";
import type { EventStay } from "../../events/types";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { RemoteImage } from "../RemoteImage";
import { useGuidePrice } from "./useGuidePrice";

type Props = {
  stay: EventStay; on: boolean; nights: number;
  /** One entry sold with this stay. 0 for none. */
  entry: number;
  /** Its distance beside the farthest one's, 0 to 1. */
  share: number;
  /** Entries are not open yet, so joining is the thing to say. */
  coming: boolean;
  /** Its number on the map. */
  number?: number;
  onPick: () => void; onDetails: () => void; onBook: () => void;
};

/** A place near the event. The chosen one opens: what the price is made of, its details, and booking. */
export function EventStayCard({ stay, on, nights, entry, share, coming, number, onPick, onDetails, onBook }: Props) {
  const { price, charged } = useGuidePrice(), total = stay.total + entry, paid = charged(total, stay.currency), rooms = roomsWords(stay.rooms), few = fewRooms(stay.rooms);
  const rank = stay.rank === "LEAD" ? ([Star, "Lead host"] as const) : stay.rank === "KEY" ? ([Heart, "Key host"] as const) : coming && stay.joined ? ([Ticket, "In the event"] as const) : null;
  const note = `${entry ? "stay and entry" : coming ? "stay only" : "stay"}, ${nightWord(nights)}`;
  const RankIcon = rank?.[0];
  return (
    <View style={[styles.card, on && styles.cardOn]}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPick} style={({ pressed }) => [styles.pick, pressed && styles.pressed]}
        accessibilityLabel={`${stay.title}, ${distance(stay)} from the venue. ${rooms ?? ""}. ${price(total, stay.currency)} ${entry ? "stay and entry" : "stay"}, ${nightWord(nights)}`}>
        <RemoteImage uri={stay.image} style={styles.photo} fallback={<BedDouble color={colors.primary} size={26} />} />
        {number ? <View style={styles.number}><AppText variant="caption" weight="bold" tone="inverse">{number}</AppText></View> : null}
        <View style={styles.words}>
          <AppText variant="body" weight="bold" numberOfLines={1}>{stay.title}</AppText>
          {rank && RankIcon ? (
            <View style={[styles.rank, stay.rank === "LEAD" && styles.lead]}><RankIcon color={stay.rank === "LEAD" ? colors.white : colors.primary} fill={stay.rank === "LEAD" ? colors.white : "none"} size={11} /><AppText variant="caption" weight="bold" style={stay.rank === "LEAD" ? styles.white : styles.green}>{rank[1]}</AppText></View>
          ) : null}
          <AppText variant="label" tone="muted" numberOfLines={1}>{[readable(stay.type), readable(stay.area)].filter(Boolean).join(", ")}</AppText>
          <View style={styles.row}>
            <View style={styles.way}><View style={[styles.gone, { width: `${Math.max(5, share * 100)}%` }]} /></View>
            <AppText variant="label" weight="semiBold" numberOfLines={1}>{distance(stay)}</AppText>
          </View>
        </View>
      </Pressable>
      <View style={styles.pay}>
        {rooms ? <View style={styles.row}><BedDouble color={few ? "#8a4526" : colors.primary} size={15} /><AppText variant="label" weight="semiBold" style={few ? styles.few : styles.green}>{rooms}</AppText></View> : <AppText variant="label" tone="muted">{note}</AppText>}
        <View style={styles.right}>
          <AppText variant="titleSm" weight="extraBold">{price(total, stay.currency)}</AppText>
          {rooms ? <AppText variant="caption" tone="muted">{note}</AppText> : null}
          {paid ? <AppText variant="caption" tone="muted">You pay {paid}</AppText> : null}
        </View>
      </View>
      {on ? (
        <View style={styles.open}>
          {entry ? (
            <View style={styles.parts}>
              <Part Icon={BedDouble} name="Stay" amount={price(stay.total, stay.currency)} />
              <View style={styles.join} />
              <Part Icon={Ticket} name="1 entry" amount={price(entry, stay.currency)} />
            </View>
          ) : null}
          <View style={styles.pair}>
            <Pressable accessibilityRole="button" accessibilityLabel={`See details of ${stay.title}`} onPress={onDetails} style={({ pressed }) => [styles.see, pressed && styles.pressed]}><AppText variant="bodySmall" weight="bold" tone="primary">See details</AppText></Pressable>
            <View style={styles.join} />
            <Pressable accessibilityRole="button" accessibilityLabel={`Book ${stay.title}`} onPress={onBook} style={({ pressed }) => [styles.book, pressed && styles.pressed]}><AppText variant="bodySmall" weight="bold" tone="inverse">Book this stay</AppText><ArrowRight color={colors.white} size={17} strokeWidth={2.4} /></Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const Part = ({ Icon, name, amount }: { Icon: typeof BedDouble; name: string; amount: string }) => (
  <View style={styles.part}><Icon color={colors.primary} size={15} /><AppText variant="label" tone="muted">{name}</AppText><AppText variant="label" weight="bold" numberOfLines={1}>{amount}</AppText></View>
);

const styles = StyleSheet.create({
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#d3e4de", backgroundColor: colors.white },
  cardOn: { borderColor: colors.primary },
  pressed: { opacity: 0.8 },
  pick: { flexDirection: "row", gap: spacing[3], padding: spacing[3] },
  photo: { width: 104, height: 96, borderRadius: radius.sm },
  number: { position: "absolute", top: spacing[3] + 6, left: spacing[3] + 6, minWidth: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  words: { flex: 1, minWidth: 0, justifyContent: "center", gap: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 7 },
  way: { flex: 1, maxWidth: 92, height: 4, borderRadius: 2, backgroundColor: "#dfebe7" },
  gone: { height: 4, borderRadius: 2, backgroundColor: colors.primary },
  rank: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 1, borderRadius: radius.xs, backgroundColor: "#dff2ec" },
  lead: { backgroundColor: colors.primary },
  white: { color: colors.white },
  green: { color: colors.primary },
  few: { color: "#8a4526" },
  pay: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3], marginHorizontal: spacing[3], paddingVertical: spacing[3], borderTopWidth: 1, borderColor: "#dfebe7" },
  right: { alignItems: "flex-end" },
  open: { gap: spacing[3], padding: spacing[3], backgroundColor: "#eef8f5" },
  parts: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  part: { flexDirection: "row", alignItems: "center", gap: 5 },
  join: { flex: 1, minWidth: 8, maxWidth: 26, height: 2, marginHorizontal: 4, backgroundColor: "#8cc4b5" },
  pair: { flexDirection: "row", alignItems: "center" },
  see: { flex: 5, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: "#8cc4b5", backgroundColor: colors.white },
  book: { flex: 6, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.sm, backgroundColor: colors.primary }
});
