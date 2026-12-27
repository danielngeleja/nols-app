import { useIsFocused } from "@react-navigation/native";
import { BedDouble, CalendarCheck, CarFront, ChevronRight, Headset, MessageCircle, Phone, Search, UserCheck, Wallet } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { placeName } from "../properties/placeWords";
import { colors, radius, spacing } from "../theme";
import { listStage, type RideDetail, onTheWay, rideAt, type RideListItem, rideMoves, type RideStage, rideUntil, rideWhen, rideWords, whatsappNumber } from "../transport";
import { AmountText } from "./AmountText";
import { AppText } from "./AppText";
import { SearchPulse } from "./RideNow";

const ICONS = { looking: Search, team: Headset, planned: CalendarCheck, unpaid: Wallet, late: Headset, driver: UserCheck, over: CarFront } satisfies Record<RideStage, unknown>;
const HALF_HOUR = 30 * 60_000;
const CAR = 30;

const short = (address: string | null | undefined) => placeName((address ?? "").replace(/,\s*Tanzania\s*$/i, ""));
type Ends = Pick<RideDetail, "fromAddress" | "toAddress"> & { property?: { title: string | null } | null; toRegion?: string | null };
export const rideFrom = (ride: Ends) => short(ride.fromAddress) || "Pickup point";
export const rideTo = (ride: Ends) => placeName(ride.property?.title ?? "") || short(ride.toAddress) || placeName(ride.toRegion ?? "") || "Your stay";

/** The road from the pickup to the stay. The car drives it slowly for the ride that comes first. */
function Road({ moving }: { moving: boolean }) {
  const still = useReducedMotion();
  const open = useIsFocused();
  const drive = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const runs = moving && open && !still && width > 0;
  useEffect(() => {
    drive.setValue(0);
    if (!runs) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(900),
      Animated.timing(drive, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      Animated.delay(1400)
    ]));
    loop.start();
    return () => loop.stop();
  }, [drive, runs]);
  const far = Math.max(0, width - CAR);
  return (
    <View style={styles.road}>
      <View style={styles.start} />
      <View style={styles.lane} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <View style={styles.line} />
        <Animated.View style={[styles.car, {
          opacity: drive.interpolate({ inputRange: [0, 0.9, 1], outputRange: [1, 1, 0] }),
          transform: [{ translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [0, far] }) }]
        }]}>
          <CarFront color={colors.primary} size={20} />
        </Animated.View>
      </View>
      <View style={styles.end}><BedDouble color={colors.white} size={16} /></View>
    </View>
  );
}

type Props = { ride: RideListItem; first: boolean; onOpen: () => void; onPay: () => void; onHelp: () => void };

/** A ride still ahead: when, the road to the stay, where the driver search stands, and the one thing to do next. */
export function RideCard({ ride, first, onOpen, onPay, onHelp }: Props) {
  const stage = listStage(ride);
  const at = rideAt(ride);
  const going = onTheWay(ride);
  const words = going ? { title: "You are on the way", line: "Have a good trip to your stay." } : rideWords(stage, at - Date.now() > HALF_HOUR);
  const Icon = ICONS[stage];
  const phone = ride.driver?.phone;
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Ride to ${rideTo(ride)}, ${rideWhen(at)}`} onPress={onOpen} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.top}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.flex}>{rideWhen(at)}</AppText>
        <AppText variant="label" weight="semiBold" tone="primary">{going ? "On the way" : rideUntil(at)}</AppText>
      </View>

      <View>
        <Road moving={first} />
        <View style={styles.ends}>
          <AppText variant="label" tone="muted" numberOfLines={2} style={styles.flex}>{rideFrom(ride)}</AppText>
          <AppText variant="label" weight="semiBold" numberOfLines={2} style={[styles.flex, styles.right]}>{rideTo(ride)}</AppText>
        </View>
      </View>

      <View style={styles.state}>
        <SearchPulse on={rideMoves(stage)} size={36}><Icon color={colors.white} size={17} /></SearchPulse>
        <View accessibilityLiveRegion="polite" style={styles.flex}>
          <AppText variant="bodySmall" weight="bold">{words.title}</AppText>
          {ride.driver?.name ? <AppText variant="label" weight="semiBold" numberOfLines={1}>{ride.driver.name}</AppText> : null}
          <AppText variant="label" tone="muted">{words.line}</AppText>
        </View>
      </View>

      {phone ? (
        <View style={styles.ways}>
          <Way Icon={Phone} name="Call" strong onPress={() => open(`tel:${phone}`)} />
          <Way Icon={MessageCircle} name="WhatsApp" onPress={() => open(`https://wa.me/${whatsappNumber(phone)}`)} />
        </View>
      ) : stage === "unpaid" ? <View style={styles.ways}><Way Icon={Wallet} name="Pay for the ride" strong onPress={onPay} /></View>
        : stage === "late" ? <View style={styles.ways}><Way Icon={Headset} name="Get help" strong onPress={onHelp} /></View> : null}

      <View style={styles.foot}>
        {ride.amount != null ? <AmountText amount={ride.amount} variant="bodySmall" weight="bold" /> : <View />}
        <View style={styles.more}>
          <AppText variant="label" weight="semiBold" tone="primary">See the ride</AppText>
          <ChevronRight color={colors.primary} size={15} />
        </View>
      </View>
    </Pressable>
  );
}

export function Way({ Icon, name, strong, onPress }: { Icon: typeof Phone; name: string; strong?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.way, strong && styles.strong, pressed && styles.dim]}>
      <Icon color={strong ? colors.white : colors.primary} size={16} />
      <AppText variant="label" weight="semiBold" tone={strong ? "inverse" : "primary"}>{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3], padding: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  pressed: { backgroundColor: colors.brand[50] },
  flex: { flex: 1, minWidth: 0 },
  right: { textAlign: "right" },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  road: { height: CAR, flexDirection: "row", alignItems: "center" },
  start: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.card },
  lane: { flex: 1, height: CAR, justifyContent: "center" },
  line: { height: 2, backgroundColor: colors.brand[200] },
  car: { position: "absolute", left: 0, top: 0, width: CAR, height: CAR, alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  end: { width: 28, height: 28, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  ends: { flexDirection: "row", gap: spacing[5], marginTop: 2 },
  state: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingTop: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] },
  ways: { flexDirection: "row", gap: spacing[2] },
  way: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary },
  strong: { backgroundColor: colors.primary },
  dim: { opacity: 0.7 },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTopWidth: 1, borderColor: colors.brand[100] },
  more: { minHeight: 24, flexDirection: "row", alignItems: "center", gap: 2 }
});
