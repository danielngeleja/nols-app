import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Ambulance, ArrowLeft, BedDouble, CarFront, CloudLightning, Flame, Mail, MessageCircle, Phone, Route as RouteIcon, Share2, Siren, UsersRound } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, Share, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppText, LoadProblem, SafeScreen } from "../components";
import { PoliceCall } from "../components/PoliceCall";
import { Way } from "../components/RideCard";
import { RootStackParamList } from "../navigation/types";
import { placeName } from "../properties/placeWords";
import { colors, radius, spacing } from "../theme";
import { rideWhen, whatsappNumber } from "../transport";
import { createTripShare, emergencyNumbers, type EmergencyKind, fetchTripSafety, revokeTripShare, type SafetyTrip, type TripSafetyResponse } from "../tripSafety";

type Props = NativeStackScreenProps<RootStackParamList, "SafetyCenter">;

const HELP: Record<EmergencyKind, typeof Phone> = { police: Siren, fire: Flame, ambulance: Ambulance, disaster: CloudLightning, other: Phone };
const TRIPS: Record<SafetyTrip["serviceKind"], { name: string; Icon: typeof Phone }> = {
  STAY: { name: "Stay", Icon: BedDouble }, TOUR: { name: "Tour", Icon: RouteIcon }, GROUP_STAY: { name: "Group stay", Icon: UsersRound }, RIDE: { name: "Ride", Icon: CarFront }
};
const keyOf = (trip: SafetyTrip) => `${trip.serviceKind}:${trip.serviceId}`;
const dial = (phone: string) => phone.replace(/[^+\d]/g, "");

/** The phone may have no app for it; the number is then shown so nobody is left without it. */
const open = (url: string, shown: string) => void Linking.openURL(url).catch(() => Alert.alert("Could not open", shown));

export function SafetyCenterScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [data, setData] = useState<TripSafetyResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    if (!token) return;
    const mine = ++turn.current;
    setFailed(false);
    try {
      const next = await fetchTripSafety(token);
      if (mine === turn.current) setData(next);
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  }, [token]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const setShare = (trip: SafetyTrip, activeShare: SafetyTrip["activeShare"]) => {
    turn.current += 1;
    setData((now) => now && { ...now, trips: now.trips.map((one) => (keyOf(one) === keyOf(trip) ? { ...one, activeShare } : one)) });
  };

  async function share(trip: SafetyTrip) {
    if (!token || busy) return;
    setBusy(keyOf(trip));
    try {
      const link = await createTripShare(token, { serviceKind: trip.serviceKind, serviceId: trip.serviceId });
      setShare(trip, { token: link.token, url: link.url, expiresAt: link.expiresAt });
      await Share.share({ title: "My NoLSAF trip", message: `Follow my trip with NoLSAF: ${link.url}`, url: link.url });
    } catch (cause) {
      Alert.alert("Share my trip", cause instanceof Error ? cause.message : "We could not make the link. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function stop(trip: SafetyTrip) {
    if (!token || busy || !trip.activeShare) return;
    setBusy(keyOf(trip));
    try {
      await revokeTripShare(token, trip.activeShare.token);
      setShare(trip, null);
    } catch (cause) {
      Alert.alert("Stop sharing", cause instanceof Error ? cause.message : "The link is still on. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const openTrip = (trip: SafetyTrip) => {
    if (trip.serviceKind === "STAY") navigation.navigate("MyBookings");
    else if (trip.serviceKind === "TOUR") navigation.navigate("TourDetail", { id: trip.serviceId });
    else if (trip.serviceKind === "GROUP_STAY") navigation.navigate("GroupStayDetail", { id: trip.serviceId });
    else navigation.navigate("RideDetail", { id: trip.serviceId });
  };

  const numbers = emergencyNumbers(data?.emergencyContacts);
  const police = numbers.find((one) => one.kind === "police")!;
  const others = numbers.filter((one) => one !== police);
  const phone = data?.support.phone ? dial(data.support.phone) : "";
  const email = data?.support.email ?? "";

  return (
    <SafeScreen padded={false} contentStyle={styles.page}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} onPress={() => navigation.goBack()} style={({ pressed }) => [styles.back, pressed && styles.dim]}>
          <ArrowLeft color={colors.ink} size={22} />
        </Pressable>
        <AppText accessibilityRole="header" variant="titleSm" weight="bold">Safety and help</AppText>
      </View>

      <View style={styles.part}>
        <AppText variant="bodySmall" weight="bold">In danger? Call now.</AppText>
        <PoliceCall number={police.phone} />
        <View style={styles.strip}>
          {others.map((one, i) => {
            const Icon = HELP[one.kind];
            return (
              <Pressable key={`${one.kind}${one.phone}`} accessibilityRole="button" accessibilityLabel={`Call ${one.name}, ${one.phone}`} onPress={() => open(`tel:${dial(one.phone)}`, `Dial ${one.phone}`)}
                style={({ pressed }) => [styles.number, i > 0 && styles.split, pressed && styles.touched]}>
                <Icon color={colors.primary} size={20} />
                <AppText variant="titleSm" weight="bold">{one.phone}</AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1}>{one.name}</AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {token && !data && !failed ? <ActivityIndicator accessibilityLabel="Loading NoLSAF contacts and your trips" color={colors.primary} /> : null}
      {failed ? <LoadProblem slim what={data ? "The latest" : "NoLSAF contacts and your trips"} onRetry={() => void load()} /> : null}

      {phone || email ? (
        <View style={styles.part}>
          <View>
            <AppText accessibilityRole="header" variant="body" weight="bold">Talk to NoLSAF</AppText>
            <AppText variant="label" tone="muted">Have your booking reference ready and we find your trip faster.</AppText>
          </View>
          <View style={styles.ways}>
            {phone ? <Way Icon={Phone} name="Call" strong onPress={() => open(`tel:${phone}`, phone)} /> : null}
            {phone ? <Way Icon={MessageCircle} name="WhatsApp" onPress={() => open(`https://wa.me/${whatsappNumber(phone)}`, phone)} /> : null}
            {email ? <Way Icon={Mail} name="Email" onPress={() => open(`mailto:${email}`, email)} /> : null}
          </View>
          <AppText selectable variant="label" tone="muted">{[phone, email].filter(Boolean).join("  ·  ")}</AppText>
        </View>
      ) : null}

      {data ? (
        <View style={styles.part}>
          <View>
            <AppText accessibilityRole="header" variant="body" weight="bold">Let someone follow your trip</AppText>
            <AppText variant="label" tone="muted">They see where and when. They never see payments, codes or where you are standing.</AppText>
          </View>
          {data.trips.length ? (
            <View>
              {data.trips.map((trip, i) => {
                const { name, Icon } = TRIPS[trip.serviceKind];
                const key = keyOf(trip);
                const on = trip.activeShare;
                const theirs = trip.provider?.phone;
                return (
                  <View key={key} style={styles.trip}>
                    <View style={styles.rail}>
                      <View style={[styles.mark, on && styles.markOn]}><Icon color={on ? colors.white : colors.primary} size={16} /></View>
                      {i < data.trips.length - 1 ? <View style={styles.line} /> : null}
                    </View>
                    <View style={styles.words}>
                      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${name}, ${trip.title}`} onPress={() => openTrip(trip)} style={({ pressed }) => pressed && styles.dim}>
                        <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{placeName(trip.title)}</AppText>
                        <AppText variant="caption" tone="muted" numberOfLines={1}>{`${name}, ${rideWhen(trip.startAt ? Date.parse(trip.startAt) : NaN)}`}</AppText>
                      </Pressable>
                      {on ? <AppText variant="caption" weight="semiBold" tone="primary">{`Shared until ${rideWhen(Date.parse(on.expiresAt))}`}</AppText> : null}
                      <View style={styles.links}>
                        <Link name={busy === key ? "One moment" : on ? "Share again" : "Share"} Icon={Share2} off={Boolean(busy)} onPress={() => void share(trip)} />
                        {on ? <Link name="Stop sharing" off={Boolean(busy)} onPress={() => void stop(trip)} /> : null}
                        {theirs ? <Link name={trip.serviceKind === "RIDE" ? "Call driver" : trip.serviceKind === "TOUR" ? "Call operator" : "Call the stay"} Icon={Phone} onPress={() => open(`tel:${dial(theirs)}`, theirs)} /> : null}
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : <AppText variant="bodySmall" tone="muted">When you have a trip ahead, you can share it here.</AppText>}
        </View>
      ) : null}
    </SafeScreen>
  );
}

function Link({ name, Icon, off, onPress }: { name: string; Icon?: typeof Phone; off?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(off) }} disabled={off} hitSlop={6} onPress={onPress} style={({ pressed }) => [styles.link, (pressed || off) && styles.dim]}>
      {Icon ? <Icon color={colors.primary} size={15} /> : null}
      <AppText variant="label" weight="semiBold" tone="primary">{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing[5], paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[8] },
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  back: { width: 36, height: 44, justifyContent: "center" },
  dim: { opacity: 0.55 },
  part: { gap: spacing[3] },
  strip: { flexDirection: "row", borderRadius: 10, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card, overflow: "hidden" },
  number: { flex: 1, minWidth: 0, alignItems: "center", gap: 2, paddingVertical: spacing[3], paddingHorizontal: 4 },
  split: { borderLeftWidth: 1, borderColor: colors.brand[100] },
  touched: { backgroundColor: colors.brand[50] },
  ways: { flexDirection: "row", gap: spacing[2] },
  trip: { flexDirection: "row", gap: spacing[3] },
  rail: { width: 32, alignItems: "center" },
  mark: { width: 32, height: 32, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card },
  markOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  line: { flex: 1, width: 2, backgroundColor: colors.brand[100] },
  words: { flex: 1, minWidth: 0, gap: 2, paddingBottom: spacing[4] },
  links: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing[4] },
  link: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6 }
});
