import { BadgeCheck, MapPin, ShieldCheck, Star, TicketsPlane } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { type FeaturedTourOperator, formatTourPrice, photoUrl, tidyPlace } from "../tours";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";
import { PhotoScrim } from "./TourPieces";

const DOT = 14;
/** Red, amber, green: the same rule as the trust card on the trip page. */
const scoreTone = (score: number) => (score < 40 ? colors.danger : score < 60 ? colors.warning : colors.primary);

/** A tour operator in one glance: who on the photo, where on the road under it, then the trips and the price. */
export function TourOperatorCard({ item, onPress }: { item: FeaturedTourOperator; onPress: () => void }) {
  const { operatorName, dayRange, packageCount, trustScore, averageRating, totalRatings, stops } = item;
  const price = formatTourPrice(item.lowestPricePerPerson, item.currency), where = tidyPlace(item.where || item.location);
  const days = dayRange ? dayRange.min === dayRange.max ? `${dayRange.min} ${dayRange.min === 1 ? "day" : "days"}` : `${dayRange.min} to ${dayRange.max} days` : "";
  const trips = `${packageCount} ${packageCount === 1 ? "trip" : "trips"}`, rated = Boolean(averageRating && totalRatings);
  const places = stops.map((stop) => stop.name);
  const said = [`Open ${operatorName}, verified`, where, places.length ? `goes to ${places.join(", ")}` : "", trips, days, price ? `from ${price} per person` : "price on request", rated ? `${averageRating} out of 5 from ${totalRatings}` : "", trustScore != null ? `NoLSAF Trust Score ${trustScore}` : ""].filter(Boolean).join(", ");
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={said} onPress={onPress} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.photo}>
        <RemoteImage uri={photoUrl(item.cardPhotos[0] || item.images[0] || item.image)} style={StyleSheet.absoluteFill} placeholderColor="#2b7f83" fallback={<TicketsPlane color="#8fd0c0" size={38} strokeWidth={1.6} />} />
        <PhotoScrim />
        {trustScore != null ? <View style={styles.score}><ShieldCheck color={scoreTone(trustScore)} size={14} strokeWidth={2.4} /><AppText variant="label" weight="bold" style={{ color: scoreTone(trustScore) }}>{trustScore}</AppText></View> : null}
        <View style={styles.who}>
          <View style={styles.row}>
            <AppText variant="titleSm" weight="extraBold" tone="inverse" numberOfLines={1} style={styles.shrink}>{operatorName}</AppText>
            <View style={styles.fixed}><BadgeCheck color="#a8e6d6" size={18} /></View>
          </View>
          <View style={styles.row}>
            {where ? <><MapPin color={colors.white} size={13} /><AppText variant="label" tone="inverse" numberOfLines={1} style={styles.shrink}>{where}</AppText></> : null}
            {rated ? <View style={[styles.row, styles.rated]}><Star color={colors.white} fill={colors.white} size={12} /><AppText variant="label" weight="bold" tone="inverse">{averageRating!.toFixed(1)}</AppText><AppText variant="label" tone="inverse">({totalRatings})</AppText></View> : null}
          </View>
        </View>
      </View>

      {/* The edge of the photo is the road its tours take. */}
      <View style={styles.road} />
      {places.length ? (
        <View style={styles.stops}>
          {places.map((name) => <View key={name} style={styles.stop}><View style={styles.dot} /><AppText variant="label" weight="semiBold" numberOfLines={1}>{name}</AppText></View>)}
        </View>
      ) : null}

      <View style={[styles.foot, !places.length && styles.footAlone]}>
        <AppText variant="label" tone="muted" numberOfLines={1} style={styles.shrink}>{[trips, days].filter(Boolean).join(" · ")}</AppText>
        {price ? <AppText variant="label" tone="muted" numberOfLines={1}>from <AppText variant="body" weight="extraBold" tone="primary">{price}</AppText> each</AppText> : <AppText variant="label" weight="semiBold" tone="muted">Price on request</AppText>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%", minWidth: 0, overflow: "hidden", borderRadius: 12, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  pressed: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  photo: { aspectRatio: 1.95, justifyContent: "flex-end" },
  score: { position: "absolute", top: 0, right: 0, minHeight: 30, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, borderBottomLeftRadius: 12, backgroundColor: colors.card },
  who: { gap: 1, paddingHorizontal: spacing[3], paddingBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },
  rated: { marginLeft: spacing[2] },
  shrink: { flexShrink: 1, minWidth: 0 },
  fixed: { flexShrink: 0 },
  road: { height: 3, backgroundColor: colors.primary },
  stops: { flexDirection: "row", gap: spacing[2], paddingHorizontal: spacing[3], marginTop: -(DOT + 3) / 2 },
  stop: { flex: 1, minWidth: 0, gap: 3 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.white },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: spacing[3], paddingHorizontal: spacing[3], paddingTop: 4, paddingBottom: 10 },
  footAlone: { paddingTop: 9 }
});
