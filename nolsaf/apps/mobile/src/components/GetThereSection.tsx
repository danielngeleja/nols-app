import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { BedDouble, Bus, LocateFixed, type LucideIcon, Plane, Ship } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useAuth } from "../auth";
import type { BookingListItem } from "../bookings";
import { useReducedMotion } from "../lib/useReducedMotion";
import type { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";
import { fetchMyRides, rideFor, type RideListItem, type RideStart } from "../transport";
import { AppText } from "./AppText";

const STARTS: Array<{ way: RideStart; name: string; Icon: LucideIcon }> = [
  { way: "airport", name: "Airport", Icon: Plane }, { way: "bus_terminal", name: "Bus", Icon: Bus }, { way: "ferry_port", name: "Ferry", Icon: Ship }, { way: "here", name: "Here", Icon: LocateFixed }
];
const ROAD = 58;
const Drawn = Animated.createAnimatedComponent(Path);

/** A ride to the stay: touch where it starts and the road to the stay is drawn. */
export function GetThereSection({ stay }: { stay: BookingListItem | null }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { token } = useAuth();
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [width, setWidth] = useState(0);
  const [ride, setRide] = useState<RideListItem | null>(null);
  const drawn = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    drawn.setValue(still ? 1 : 0);
    if (still) return;
    // A path is not drawn on the native driver; it is one short move after a touch.
    const move = Animated.timing(drawn, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    move.start();
    return () => move.stop();
  }, [at, drawn, still]);

  useFocusEffect(useCallback(() => {
    if (!token || !stay) { setRide(null); return; }
    let open = true;
    fetchMyRides(token, { page: 1, pageSize: 50 })
      .then(({ items }) => { if (open) setRide(rideFor({ propertyId: stay.property?.id, checkIn: stay.checkIn, checkOut: stay.checkOut }, items ?? [])); })
      .catch(() => undefined);
    return () => { open = false; };
  }, [stay, token]));

  const unpaid = ride?.status === "PAYMENT_PENDING";
  const { way } = STARTS[at];
  const name = stay?.property?.title || "Your stay";
  const line = !stay ? "Book a stay, then add the ride to it." : unpaid ? "Your ride is not paid yet." : ride ? "Your ride is set." : way === "here" ? "We find you and send a driver." : "The driver waits when you arrive.";
  function go() {
    if (!stay) navigation.navigate("VerifiedStays");
    else if (ride) navigation.navigate("RideDetail", { id: ride.id, ref: ride.rideReference });
    else navigation.navigate("AddTransport", { bookingId: stay.id, bookingRef: stay.bookingReference, propertyId: stay.property?.id ?? null, propertyTitle: name, way });
  }

  // A little longer than the longest road, so one dash covers it.
  const long = Math.hypot(width / 2, ROAD) * 1.25;
  const road = (index: number) => {
    const x = (width / STARTS.length) * (index + 0.5), end = width / 2;
    return `M ${x} 0 C ${x} ${ROAD * 0.7} ${end} ${ROAD * 0.3} ${end} ${ROAD}`;
  };
  return (
    <View style={styles.wrap}>
      <AppText accessibilityRole="header" variant="title" weight="extraBold" numberOfLines={1}>A ride to your stay</AppText>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <View accessibilityRole="radiogroup" style={styles.starts}>
          {STARTS.map(({ way: from, name: label, Icon }, index) => {
            const on = index === at;
            return (
              <Pressable key={from} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={() => setAt(index)} style={styles.start}>
                <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} maxFontSizeMultiplier={1.2}>{label}</AppText>
                <View style={[styles.round, on && styles.roundOn]}><Icon color={on ? colors.white : colors.primary} size={20} /></View>
              </Pressable>
            );
          })}
        </View>
        <View pointerEvents="none" style={styles.road}>
          {width ? (
            <Svg width={width} height={ROAD}>
              {STARTS.map(({ way: from }, index) => <Path key={from} d={road(index)} stroke={colors.brand[100]} strokeWidth={2} fill="none" />)}
              <Drawn key={way} d={road(at)} stroke={colors.primary} strokeWidth={3} strokeLinecap="round" fill="none" strokeDasharray={[long, long]}
                strokeDashoffset={drawn.interpolate({ inputRange: [0, 1], outputRange: [long, 0] })} />
            </Svg>
          ) : null}
        </View>
        <View style={styles.end}><View style={[styles.round, styles.roundOn]}><BedDouble color={colors.white} size={20} /></View></View>
      </View>
      <View style={styles.foot}>
        <View style={styles.flex}>
          <AppText variant="body" weight="bold" numberOfLines={1}>{name}</AppText>
          <AppText variant="label" tone="muted">{line}</AppText>
        </View>
        <Pressable accessibilityRole="button" onPress={go} style={({ pressed }) => [styles.go, pressed && styles.pressed]}>
          <AppText variant="label" weight="semiBold" tone="inverse">{!stay ? "Find a stay" : unpaid ? "Pay" : ride ? "See the ride" : "Add a ride"}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing[3] },
  starts: { flexDirection: "row" },
  start: { flex: 1, alignItems: "center", gap: 6 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.brand[100], backgroundColor: colors.white },
  roundOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  road: { height: ROAD },
  end: { alignItems: "center" },
  foot: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  go: { minHeight: 44, justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.primary, paddingHorizontal: spacing[4] },
  pressed: { opacity: 0.75 }
});
