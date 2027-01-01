import { ArrowRight, Home } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { cardSize, type PublicPropertyCard } from "../properties";
import { furnishingKind } from "../properties/furnishing";
import { cardRent } from "../properties/monthlyHome";
import { colors, radius, spacing } from "../theme";
import { tidyPlace } from "../tours/display";
import { AppText } from "./AppText";
import { StayPrice } from "./DisplayPrice";
import { OWN } from "./FurnitureLine";
import { RemoteImage } from "./RemoteImage";

const HEIGHT = 196;
const SMALL = 54;
const GAP = 8;
const SHOWN = 3;

type Props = { homes: PublicPropertyCard[]; loading: boolean; /** More homes may follow. */ onMore: () => void; onOpen: (home: PublicPropertyCard) => void };

/** Homes let by the month: one large photo, the others beside it on a line. Touching a small photo makes it the large one, touching the large one opens the home. */
export function MonthlyHomes({ homes, loading, onMore, onOpen }: Props) {
  const [chosen, setChosen] = useState<number | null>(null);
  const home = homes.find((item) => item.id === chosen) ?? homes[0] ?? null;
  // The last photo stays under the new one while it fades in.
  const [under, setUnder] = useState<string | null>(null);
  const photo = home?.primaryImage ?? null;
  const last = useRef<string | null>(photo);
  useEffect(() => {
    if (last.current !== photo) setUnder(last.current);
    last.current = photo;
  }, [photo]);

  useEffect(() => { if (homes.length && homes.length <= SHOWN) onMore(); }, [homes.length, onMore]);

  if (!home) return <View accessibilityLabel="Loading homes" accessibilityState={{ busy: true }} style={[styles.big, styles.empty]} />;
  const rent = cardRent(home), comes = furnishingKind(rent?.furnishing?.kind);
  const rooms = home.totalBedrooms ? `${home.totalBedrooms} ${home.totalBedrooms === 1 ? "bedroom" : "bedrooms"}` : "";
  const place = [...new Set([home.ward, home.district, home.city, home.regionName].map((part) => tidyPlace(part)).filter(Boolean))];
  const about = [[place[0], place.length > 1 ? place[place.length - 1] : ""].filter(Boolean).join(", "), cardSize(home) || rooms].filter(Boolean).join(" · ");
  const name = home.title || "A home";
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}. Open`} onPress={() => onOpen(home)} style={({ pressed }) => [styles.big, pressed && styles.pressed]}>
          {under ? <RemoteImage uri={under} fadeMs={0} style={StyleSheet.absoluteFill} /> : null}
          <RemoteImage key={home.id} uri={photo} placeholderColor={under ? "transparent" : undefined} style={StyleSheet.absoluteFill} fallback={<View style={styles.none}><Home color={colors.brand[300]} size={30} /></View>} />
          {comes ? <View style={styles.comes}><AppText variant="caption" weight="bold" tone="primary" style={comes.key === "UNFURNISHED" && styles.own}>{comes.name}</AppText></View> : null}
        </Pressable>
        {homes.length > 1 ? (
          <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false} scrollEventThrottle={200} style={styles.side}
            onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => { if (contentOffset.y + layoutMeasurement.height > contentSize.height - SMALL) onMore(); }}>
            <View style={styles.line} />
            {homes.map((item) => {
              const on = item.id === home.id;
              return (
                <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title || "A home"} accessibilityHint="Makes this photo bigger" accessibilityState={{ selected: on }} onPress={() => setChosen(item.id)} style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
                  <View style={styles.mark}><View style={[styles.dot, on && styles.dotOn]} /></View>
                  <RemoteImage uri={item.primaryImage} style={[styles.small, on && styles.smallOn]} fallback={<View style={styles.none}><Home color={colors.brand[300]} size={18} /></View>} />
                </Pressable>
              );
            })}
            {loading ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading more homes" style={styles.more} /> : null}
          </ScrollView>
        ) : null}
      </View>
      <Pressable accessibilityRole="button" onPress={() => onOpen(home)} style={({ pressed }) => [styles.words, pressed && styles.pressed]}>
        <View style={styles.flex}>
          <AppText variant="body" weight="bold" numberOfLines={1}>{name}</AppText>
          {about ? <AppText variant="label" tone="muted" numberOfLines={1}>{about}</AppText> : null}
          {rent?.monthlyRent != null ? (
            <View style={styles.rent}>
              <StayPrice amount={rent.monthlyRent} currency={rent.currency || "TZS"} showSettlementNote={false} variant="title" weight="bold" tone="primary" />
              <AppText variant="label" tone="muted">a month</AppText>
            </View>
          ) : null}
        </View>
        <ArrowRight color={colors.primary} size={20} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing[3] },
  row: { flexDirection: "row", gap: GAP },
  big: { flex: 1, height: HEIGHT, borderRadius: 10, overflow: "hidden", backgroundColor: colors.brand[50] },
  comes: { position: "absolute", top: 8, left: 8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, backgroundColor: colors.white },
  own: { color: OWN },
  empty: { flex: 0, width: "100%" },
  none: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  side: { flexGrow: 0, width: SMALL + 18, height: HEIGHT },
  line: { position: "absolute", left: 5, top: SMALL / 2, bottom: SMALL / 2, width: 2, backgroundColor: colors.brand[100] },
  stop: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: (HEIGHT - SMALL * SHOWN) / (SHOWN - 1) },
  mark: { width: 12, alignItems: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  dotOn: { width: 12, height: 12, borderRadius: 6, borderColor: colors.primary, backgroundColor: colors.primary },
  small: { width: SMALL, height: SMALL, borderRadius: radius.sm, overflow: "hidden", borderWidth: 2, borderColor: colors.white },
  smallOn: { borderColor: colors.primary },
  more: { marginBottom: spacing[2] },
  words: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  flex: { flex: 1, minWidth: 0, gap: 1 },
  rent: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  pressed: { opacity: 0.75 }
});
