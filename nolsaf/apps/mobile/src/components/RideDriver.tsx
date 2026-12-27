import { BadgeCheck, ChevronRight, MessageCircle, Phone, Star } from "lucide-react-native";
import { useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { type RideDriverDetail, whatsappNumber } from "../transport";
import { AppText } from "./AppText";
import { DriverCheck } from "./DriverCheck";
import { Way } from "./RideCard";

/** Who drives, and what to compare before getting in: the plate and the code on the driver's NoLSAF card. */
export function RideDriver({ driver, line, coming, onHelp }: { driver: RideDriverDetail; line: string; coming: boolean; onHelp: () => void }) {
  const [noFace, setNoFace] = useState(false);
  const [checking, setChecking] = useState(false);
  const plate = driver.plateNumber || driver.vehiclePlate;
  const car = [driver.vehicleMake, driver.vehicleType].filter(Boolean).join(", ");
  const { phone } = driver;
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.face}>
          {driver.avatarUrl && !noFace
            ? <Image source={{ uri: driver.avatarUrl }} style={styles.photo} onError={() => setNoFace(true)} accessibilityIgnoresInvertColors />
            : <AppText variant="title" weight="bold" tone="primary">{(driver.name || "D").trim().charAt(0).toUpperCase()}</AppText>}
        </View>
        <View style={styles.flex}>
          <View style={styles.pair}>
            <AppText variant="body" weight="bold" numberOfLines={1} style={styles.shrink}>{driver.name || "Your driver"}</AppText>
            {driver.rating ? (
              <View accessible accessibilityLabel={`${driver.rating.toFixed(1)} out of 5`} style={styles.stars}>
                <Star color={colors.primary} fill={colors.primary} size={13} />
                <AppText variant="label" weight="semiBold">{driver.rating.toFixed(1)}</AppText>
              </View>
            ) : null}
          </View>
          <AppText variant="label" tone="muted">{line}</AppText>
        </View>
      </View>

      {plate || car ? (
        <View style={[styles.row, styles.split]}>
          {plate ? <View style={styles.plate}><AppText accessibilityLabel={`Number plate ${plate}`} variant="body" weight="bold">{plate}</AppText></View> : null}
          {car ? <AppText variant="label" tone="muted" numberOfLines={2} style={styles.flex}>{car}</AppText> : null}
        </View>
      ) : null}

      {coming ? (
        <Pressable accessibilityRole="button" onPress={() => setChecking(true)} style={({ pressed }) => [styles.check, pressed && styles.pressed]}>
          <BadgeCheck color={colors.primary} size={20} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold" tone="primary">Check your driver</AppText>
            <AppText variant="caption" tone="muted">Before you get in</AppText>
          </View>
          <ChevronRight color={colors.primary} size={18} />
        </Pressable>
      ) : driver.verificationCode ? (
        <View style={styles.code}>
          <BadgeCheck color={colors.primary} size={18} />
          <View style={styles.flex}>
            <AppText selectable variant="label" weight="semiBold">{driver.verificationCode}</AppText>
            <AppText variant="caption" tone="muted">The code on the driver's NoLSAF card.</AppText>
          </View>
        </View>
      ) : null}

      {coming && phone ? (
        <View style={styles.ways}>
          <Way Icon={Phone} name="Call" strong onPress={() => open(`tel:${phone}`)} />
          <Way Icon={MessageCircle} name="WhatsApp" onPress={() => open(`https://wa.me/${whatsappNumber(phone)}`)} />
        </View>
      ) : null}
      {checking ? <DriverCheck driver={driver} onClose={() => setChecking(false)} onHelp={() => { setChecking(false); onHelp(); }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3], padding: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  split: { paddingTop: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  pair: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  stars: { flexDirection: "row", alignItems: "center", gap: 3 },
  face: { width: 52, height: 52, borderRadius: 26, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  photo: { width: "100%", height: "100%" },
  plate: { minHeight: 36, justifyContent: "center", paddingHorizontal: spacing[3], borderRadius: radius.sm, borderWidth: 2, borderColor: colors.ink },
  check: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  pressed: { opacity: 0.6 },
  code: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] },
  ways: { flexDirection: "row", gap: spacing[2] }
});
