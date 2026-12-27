import { CommonActions } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppCard, AppStack, AppText, LoadProblem, PageLoading, RidePay, SafeScreen, ScreenHeader } from "../components";
import { formatCurrency } from "../currency";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { fetchRidePayment, type RidePayment } from "../transport";

type Props = NativeStackScreenProps<RootStackParamList, "RidePayment">;

/** Pays for a ride added to a booked stay, then shows the search for a driver. */
export function RidePaymentScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const { id, ref } = route.params;
  const key = ref || id;
  const [payment, setPayment] = useState<RidePayment | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    setProblem(null);
    if (!token) { setProblem("Please sign in to pay for this ride."); return; }
    fetchRidePayment(token, key).then(setPayment).catch((error) => setProblem(error instanceof Error ? error.message : "Please try again."));
  }, [key, token]);
  useEffect(load, [load]);

  const paid = payment?.paid ?? false;
  useEffect(() => {
    if (!paid) return;
    // Paid: the steps that led here are over, so going back does not open them again.
    navigation.dispatch((state) => {
      const routes = state.routes.filter((page) => !["AddTransport", "RidePayment", "RideDetail"].includes(page.name));
      return CommonActions.reset({ ...state, routes: [...routes, { name: "RideDetail", params: { id, ref } }], index: routes.length } as Parameters<typeof CommonActions.reset>[0]);
    });
  }, [id, navigation, paid, ref]);

  return (
    <SafeScreen>
      <AppStack gap={4}>
        <ScreenHeader title="Pay for your ride" onBack={() => navigation.goBack()} />
        {!payment || paid ? (
          <View style={styles.middle}>{problem ? <LoadProblem what="Your ride" message={problem} onRetry={load} /> : <PageLoading label="Loading your ride" />}</View>
        ) : (
          <AppCard>
            <AppStack gap={4}>
              <View>
                <AppText variant="label" tone="muted">Ride to {payment.stay || "your stay"}</AppText>
                <AppText variant="headline" weight="bold" tone="primary">{formatCurrency(payment.amount, "TZS")}</AppText>
                <AppText variant="label" tone="muted">We ask drivers as soon as it is paid.</AppText>
              </View>
              {payment.problem || !token
                ? <AppText variant="bodySmall">{payment.problem}</AppText>
                : <RidePay token={token} rideKey={key} payment={payment} onPayment={setPayment} />}
            </AppStack>
          </AppCard>
        )}
      </AppStack>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({ middle: { paddingVertical: 60 } });
