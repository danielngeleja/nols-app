import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { fetchBookingDetail } from "../bookings";
import { AppButton, AppStack, AppText, BottomActionBar, LoadProblem, PageLoading, SafeScreen, ScreenHeader, TransportBundle, type TransportSelection } from "../components";
import { formatCurrency } from "../currency";
import type { ApiError } from "../lib/apiClient";
import { fetchTransportAvailability } from "../lib/serviceAvailability";
import { RootStackParamList } from "../navigation/types";
import { addRideToStay, eatDay } from "../transport";

type Props = NativeStackScreenProps<RootStackParamList, "AddTransport">;
type Stay = { spot: { latitude: number; longitude: number } | null; from: string; open: boolean; reason: string | null };
const inTzs = (amount: number) => formatCurrency(amount, "TZS");

/** A ride for a stay that is already booked: chosen the same way as while booking, then paid on its own. */
export function AddTransportScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { bookingId, bookingRef, propertyId, propertyTitle, way } = route.params;
  const booking = String(bookingRef || bookingId);
  const [stay, setStay] = useState<Stay | null>(null);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const [ride, setRide] = useState<TransportSelection | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadProblem(null);
    if (!token) { setLoadProblem("Please sign in to add a ride."); return; }
    try {
      const [detail, gate] = await Promise.all([
        fetchBookingDetail(token, booking),
        // No answer leaves it open; the server checks again when the ride is saved.
        propertyId ? fetchTransportAvailability(propertyId).catch(() => null) : null
      ]);
      const { latitude, longitude } = detail.property ?? {};
      const today = eatDay(), checkIn = detail.checkIn ? eatDay(Date.parse(detail.checkIn)) : today;
      const spot = latitude != null && longitude != null ? { latitude: Number(latitude), longitude: Number(longitude) } : null;
      setStay({ spot, from: checkIn > today ? checkIn : today, open: Boolean(spot) && gate?.enabled !== false, reason: spot ? gate?.reason ?? null : "This stay has no spot on the map yet, so we cannot plan a ride to it." });
    } catch (error) {
      setLoadProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }, [booking, propertyId, token]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!token || !ride?.include || !ride.ready || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const added = await addRideToStay(token, booking, ride.fields);
      navigation.navigate("RidePayment", { id: added.id, ref: added.rideReference });
    } catch (error) {
      const answer = error as Partial<ApiError>;
      setProblem(answer.status === 404 ? "You cannot add a ride to this stay yet. Please try again later." : answer.message || "We could not save your ride. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.page}>
      <SafeScreen>
        <AppStack gap={4}>
          <ScreenHeader title="Add a ride" subtitle={propertyTitle} onBack={() => navigation.goBack()} />
          {stay ? (
            <TransportBundle destination={stay.spot} currency="TZS" defaultArrivalDate={stay.from} available={stay.open} unavailableReason={stay.reason} way={way} format={inTzs} onChange={setRide} />
          ) : (
            <View style={styles.middle}>{loadProblem ? <LoadProblem what="Your stay" message={loadProblem} onRetry={() => void load()} /> : <PageLoading label="Loading your stay" />}</View>
          )}
        </AppStack>
      </SafeScreen>
      {stay?.open ? (
        <BottomActionBar>
          {problem ? <AppText accessibilityLiveRegion="polite" variant="label" tone="danger">{problem}</AppText> : null}
          <AppButton title={ride?.include && ride.ready ? `Go to payment, ${inTzs(ride.fare)}` : ride?.include ? "Finish the steps above" : "Choose a vehicle"} disabled={!ride?.include || !ride.ready} loading={saving} onPress={() => void save()} />
        </BottomActionBar>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1 }, middle: { paddingVertical: 60 } });
