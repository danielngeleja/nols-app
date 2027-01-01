import { BadgeCheck, BedDouble, Bookmark, Building2, CalendarCheck, CalendarX2, Home, Star } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";

import { getPropertyCommission, priceWithCommission } from "../bookings/priceUtils";
import { cardSize, PublicPropertyCard } from "../properties";
import { cardKind, cardPlace } from "../properties/cardWords";
import { cardRent, isMonthlyCard } from "../properties/monthlyHome";
import { colors, radius, spacing } from "../theme";
import { furnishingKind } from "../properties/furnishing";
import { StayPrice } from "./DisplayPrice";
import { AppText } from "./AppText";
import { FurnitureLine, OWN } from "./FurnitureLine";

type PropertyCardProps = {
  property: PublicPropertyCard;
  onPress?: () => void;
  /** Notifies the parent rail when this tile is hovered or pressed, so the row
   *  can pause its own auto rotation while the user is engaging. */
  onInteractChange?: (active: boolean) => void;
  /** When true the image cycles through the gallery while idle. Off by default
   *  so the main grid stays calm; only the featured rail enables it. */
  autoSlidePhotos?: boolean;
  /** System default commission percent, used when the property has no override. */
  systemCommission?: number;
  /** Whether the traveller has saved this property. Omit the bookmark entirely when undefined. */
  saved?: boolean;
  /** Toggles the saved state for this property. */
  onToggleSave?: () => void;
  /** One of a sliding row, where the photo is nearly square. */
  tile?: boolean;
  /** Shorter tile for constrained viewports such as phone landscape. */
  compact?: boolean;
};

const PHOTO_INTERVAL_MS = 10000;
const useNativeDriver = Platform.OS !== "web";

/**
 * A stay in one glance: name and place on one row each, the photo with its
 * rating in the corner, the bedrooms in words, then the price. With dates
 * chosen, a strip below says what is free. The photo changes every 10 seconds
 * where a row asks for it, and the whole card springs on press.
 */
export function PropertyCard({ property, onPress, onInteractChange, autoSlidePhotos = false, systemCommission = 0, saved, onToggleSave, tile = false, compact = false }: PropertyCardProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [photoIndex, setPhotoIndex] = useState(0);
  const [interacting, setInteracting] = useState(false);

  const photos = useMemo(() => {
    const gallery = (property.images || []).filter(Boolean) as string[];
    if (gallery.length) return gallery;
    return property.primaryImage ? [property.primaryImage] : [];
  }, [property.images, property.primaryImage]);

  // Auto advance the photo every 10s, but only while idle. Hover or press pauses
  // it so the slide is purely for attention when the user is not engaging.
  useEffect(() => {
    if (!autoSlidePhotos || photos.length <= 1 || interacting) return;
    const id = setInterval(() => {
      setPhotoIndex((current) => (current + 1) % photos.length);
    }, PHOTO_INTERVAL_MS);
    return () => clearInterval(id);
  }, [autoSlidePhotos, photos.length, interacting]);

  // Fade each new photo in for attention.
  useEffect(() => {
    fade.setValue(0.35);
    const animation = Animated.timing(fade, { toValue: 1, duration: 600, useNativeDriver });
    animation.start();
    return () => animation.stop();
  }, [photoIndex, fade]);

  function animateTo(toValue: number) {
    Animated.spring(scale, { toValue, useNativeDriver, speed: 30, bounciness: toValue < 1 ? 0 : 10 }).start();
  }

  function setInteract(active: boolean) {
    setInteracting(active);
    onInteractChange?.(active);
  }

  const currentPhoto = photos[photoIndex] ?? null;

  const commission = getPropertyCommission(property.services, systemCommission);
  const monthly = isMonthlyCard(property);
  const rent = monthly ? cardRent(property) : null;
  const displayPrice = monthly ? rent?.monthlyRent ?? null
    : property.basePrice != null ? priceWithCommission(Number(property.basePrice), commission) : null;
  // The sizes it lets, never the bedrooms of the whole building added up.
  const size = cardSize(property) || (monthly && property.totalBedrooms ? `${property.totalBedrooms} ${property.totalBedrooms === 1 ? "bedroom" : "bedrooms"}` : "");
  const kind = size || cardKind(property);
  const KindIcon = size ? BedDouble : Building2;
  const rating = property.rating?.count ? property.rating : null;
  const note = monthly ? null : property.stayNote;
  const furnishing = rent?.furnishing, comes = furnishingKind(furnishing?.kind);
  const currency = monthly ? rent?.currency : property.currency;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        onPressIn={() => {
          setInteract(true);
          animateTo(0.95);
        }}
        onPressOut={() => {
          setInteract(false);
          animateTo(1);
        }}
        onHoverIn={() => {
          setInteract(true);
          animateTo(1.03);
        }}
        onHoverOut={() => {
          setInteract(false);
          animateTo(1);
        }}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        <View style={styles.top}>
          <View style={styles.name}>
            <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.shrink}>{property.title || "Verified stay"}</AppText>
            {monthly ? null : <View accessible accessibilityLabel="Verified"><BadgeCheck color={colors.primary} size={15} /></View>}
          </View>
          <AppText variant="caption" tone="muted" numberOfLines={1}>{cardPlace(property)}</AppText>
        </View>

        <View style={[styles.photo, tile && styles.photoTile, compact && styles.photoCompact]}>
          {currentPhoto ? (
            <Animated.Image source={{ uri: currentPhoto }} style={[styles.image, { opacity: fade }]} resizeMode="cover" />
          ) : (
            <View style={styles.placeholder}><Home color={colors.primary} size={26} /></View>
          )}
          {comes ? <View style={styles.comes}><AppText variant="caption" weight="bold" tone="primary" style={comes.key === "UNFURNISHED" && styles.own}>{comes.name}</AppText></View> : null}
          {onToggleSave ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={saved ? "Remove from saved" : "Save"}
              hitSlop={7}
              onPress={(e) => {
                e.stopPropagation();
                onToggleSave();
              }}
              style={[styles.save, saved && styles.saveOn]}
            >
              <Bookmark color={saved ? colors.white : colors.primary} size={16} fill={saved ? colors.white : "transparent"} />
            </Pressable>
          ) : null}
          {rating ? (
            <View accessible accessibilityLabel={`${rating.average} out of 5 from ${rating.count} ${rating.count === 1 ? "review" : "reviews"}`} style={styles.rating}>
              <Star color={colors.primary} fill={colors.primary} size={12} />
              <AppText variant="caption" weight="bold">{rating.average}</AppText>
              <AppText variant="caption" tone="muted">{`(${rating.count})`}</AppText>
            </View>
          ) : null}
        </View>

        <View style={[styles.foot, !tile && furnishing && styles.footWide]}>
          <View style={styles.words}>
          <View style={styles.kind}>
            <KindIcon color={colors.primary} size={16} />
            <AppText variant="label" weight="semiBold" numberOfLines={1} style={styles.shrink}>{kind}</AppText>
          </View>
          {displayPrice != null ? (
            <View style={styles.price}>
              <StayPrice amount={displayPrice} currency={currency || "TZS"} showSettlementNote={false} variant="bodySmall" weight="bold" tone="primary" containerStyle={styles.shrink} />
              <AppText variant="caption" tone="muted">{monthly ? "a month" : "a night"}</AppText>
            </View>
          ) : <AppText variant="label" weight="semiBold" tone="muted">Price on details</AppText>}
          </View>
          {!tile && furnishing ? <FurnitureLine items={furnishing.items} height={21} /> : null}
        </View>

        {note ? (
          <View style={[styles.note, !note.free && styles.noteFull]}>
            {note.free ? <CalendarCheck color={colors.brand[700]} size={14} /> : <CalendarX2 color={colors.mutedText} size={14} />}
            <AppText variant="caption" weight="semiBold" tone={note.free ? "primary" : "muted"} numberOfLines={1} style={styles.shrink}>{note.words}</AppText>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Cards of one row share the height of the tallest.
  wrap: { width: "100%", minWidth: 0, flexGrow: 1 },
  card: { width: "100%", minWidth: 0, flexGrow: 1, paddingTop: 7, borderRadius: 10, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.card, overflow: "hidden" },
  cardPressed: { borderColor: colors.brand[200], backgroundColor: colors.brand[50] },
  shrink: { flexShrink: 1, minWidth: 0 },
  top: { paddingHorizontal: 10, paddingBottom: 6 },
  name: { flexDirection: "row", alignItems: "center", gap: 4 },
  photo: { aspectRatio: 1.6, marginHorizontal: 6, borderRadius: radius.sm, overflow: "hidden", backgroundColor: colors.brand[50] },
  photoTile: { aspectRatio: 1.24 },
  photoCompact: { aspectRatio: 1.55 },
  image: { width: "100%", height: "100%" },
  placeholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  save: { position: "absolute", top: 6, right: 6, width: 30, height: 30, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  saveOn: { backgroundColor: colors.primary },
  rating: { position: "absolute", left: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 3, paddingLeft: 3, paddingRight: spacing[2], paddingTop: 3, borderTopRightRadius: radius.sm, backgroundColor: colors.card },
  comes: { position: "absolute", top: 6, left: 6, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, backgroundColor: colors.white },
  own: { color: OWN },
  footWide: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  words: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 },
  foot: { flexGrow: 1, gap: 2, paddingHorizontal: 10, paddingTop: 7, paddingBottom: 8 },
  kind: { flexDirection: "row", alignItems: "center", gap: 6 },
  price: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  note: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, backgroundColor: colors.brand[50] },
  noteFull: { backgroundColor: colors.surface }
});
