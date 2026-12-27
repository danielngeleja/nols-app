import { CreditCard, Smartphone, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Image, type ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";

import airtelLogo from "../../assets/payments/airtel.png";
import azampesaLogo from "../../assets/payments/azampesa.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import type { MnoProvider } from "../bookings";
import { formatCurrency } from "../currency";
import { classifyCardCheckoutResult } from "../lib/cardCheckout";
import { fetchPaymentMethodAvailability, toAvailabilityMap } from "../lib/serviceAvailability";
import { capTanzaniaMnoNationalInput, inspectTanzaniaMnoInput, MNO_PROVIDER_LABELS, withTanzaniaMnoCountryCode } from "../payments";
import { colors, radius, spacing } from "../theme";
import { fetchRidePayment, payRideByCard, payRideByPhone, type RidePayment, rideTryIsFresh } from "../transport";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { MnoPhoneStatus } from "./MnoPhoneStatus";
import { SearchPulse } from "./RideNow";

const CARD_RETURN = "nolsaf://card-return";
const EVERY = 5_000;
const WAIT = 4 * 60_000;
type Way = MnoProvider | "CARD";
const WALLETS: Array<{ id: MnoProvider; logo: ImageSourcePropType }> = [
  { id: "Mpesa", logo: mpesaLogo }, { id: "Tigo", logo: mixxLogo }, { id: "Airtel", logo: airtelLogo }, { id: "Halopesa", logo: halopesaLogo }, { id: "Azampesa", logo: azampesaLogo }
];
const wayName = (way: Way) => way === "CARD" ? "Card" : MNO_PROVIDER_LABELS[way];
const said = (error: unknown, otherwise: string) => error instanceof Error && error.message && !/^[a-z_]+$/.test(error.message) ? error.message : otherwise;

type Props = { token: string; rideKey: string | number; payment: RidePayment; onPayment: (payment: RidePayment) => void };

/** Paying for a ride: choose a wallet or a card, then wait for the answer. The page above decides what happens once it is paid. */
export function RidePay({ token, rideKey, payment, onPayment }: Props) {
  const [way, setWay] = useState<Way | null>(null);
  const [phone, setPhone] = useState("");
  const [closed, setClosed] = useState<Map<string, { isEnabled: boolean; reason: string | null }>>(new Map());
  const [starting, setStarting] = useState(false);
  const [waiting, setWaiting] = useState(() => rideTryIsFresh(payment));
  const [slow, setSlow] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const since = useRef(Date.now());
  const price = formatCurrency(payment.amount, "TZS");

  useEffect(() => {
    let open = true;
    // No answer leaves every way open; the server still refuses one that is switched off.
    fetchPaymentMethodAvailability().then((rows) => { if (open) setClosed(toAvailabilityMap(rows)); }).catch(() => undefined);
    return () => { open = false; };
  }, []);
  const off = (id: Way) => closed.get(id)?.isEnabled === false;

  const look = useCallback(async () => {
    const next = await fetchRidePayment(token, rideKey);
    onPayment(next);
    return next;
  }, [onPayment, rideKey, token]);

  useEffect(() => {
    if (!waiting) return;
    let busy = false, open = true;
    const timer = setInterval(() => {
      if (busy || AppState.currentState !== "active") return;
      busy = true;
      look().then((next) => {
        if (!open || next.paid) return;
        if (next.lastTry === "FAILED") { setWaiting(false); setProblem("The payment did not go through. You were not charged. Try again or choose another way."); }
        else if (Date.now() - since.current > WAIT) setSlow(true);
      }).catch(() => undefined).finally(() => { busy = false; });
    }, EVERY);
    return () => { open = false; clearInterval(timer); };
  }, [look, waiting]);

  const number = way && way !== "CARD" ? inspectTanzaniaMnoInput(withTanzaniaMnoCountryCode(phone), way) : null;
  const ready = way === "CARD" || Boolean(number?.canSubmit && number.normalizedPhone);

  function wait() {
    since.current = Date.now();
    setSlow(false);
    setWaiting(true);
  }

  async function pay() {
    if (!way || starting) return;
    setProblem(null);
    setStarting(true);
    try {
      if (way === "CARD") {
        const { checkoutUrl } = await payRideByCard(token, rideKey);
        const end = classifyCardCheckoutResult(await WebBrowser.openAuthSessionAsync(checkoutUrl, CARD_RETURN));
        const now = await look().catch(() => null);
        if (now?.paid) return;
        if (end.kind === "closed") setProblem(now ? "The card page was closed before a payment arrived. Paid already? Wait a minute before you try again." : "We could not check your payment. Look at your internet before you pay again.");
        else if (end.status === "failed") setProblem("The card payment did not go through. Try again or choose another way.");
        else wait();
      } else if (number?.normalizedPhone) {
        await payRideByPhone(token, rideKey, number.normalizedPhone, way);
        wait();
      }
    } catch (error) {
      setProblem(said(error, "The payment could not start. Please try again."));
    } finally {
      setStarting(false);
    }
  }

  if (waiting) {
    const Icon = way && way !== "CARD" ? Smartphone : Wallet;
    return (
      <View accessibilityLiveRegion="polite" style={styles.wait}>
        <SearchPulse on={!slow} size={56}><Icon color={colors.white} size={24} /></SearchPulse>
        <AppText variant="body" weight="bold" style={styles.center}>{slow ? "No answer yet" : way && way !== "CARD" ? "Look at your phone" : "We are checking your payment"}</AppText>
        <AppText variant="label" tone="muted" style={styles.center}>
          {slow ? "If money left your account, do not pay again. We keep checking, and the ride starts by itself." : way && way !== "CARD" ? `Enter your ${wayName(way)} PIN to pay ${price}.` : "This takes a moment."}
        </AppText>
        {slow || !way ? <Pressable accessibilityRole="button" onPress={() => setWaiting(false)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}><AppText variant="label" weight="semiBold" tone="primary">I have not paid. Choose again</AppText></Pressable> : null}
      </View>
    );
  }

  return (
    <View style={styles.pay}>
      <View accessibilityRole="radiogroup" style={styles.ways}>
        {[...WALLETS, { id: "CARD" as const, logo: null }].map(({ id, logo }) => {
          const on = way === id;
          return (
            <Pressable key={id} accessibilityRole="radio" accessibilityLabel={`${wayName(id)}${off(id) ? ", closed now" : ""}`} accessibilityState={{ checked: on }}
              onPress={() => { if (off(id)) { setProblem(closed.get(id)?.reason || `${wayName(id)} is closed now. Choose another way.`); return; } setProblem(null); setWay(id); }}
              style={({ pressed }) => [styles.way, on && styles.wayOn, pressed && styles.pressed]}>
              {logo ? <Image source={logo} resizeMode="contain" style={[styles.logo, off(id) && styles.off]} accessibilityIgnoresInvertColors /> : <View style={[styles.logo, styles.card, off(id) && styles.off]}><CreditCard color={colors.primary} size={22} /></View>}
              <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{off(id) ? "Closed now" : wayName(id)}</AppText>
            </Pressable>
          );
        })}
      </View>
      {number ? (
        <View style={styles.number}>
          <AppInput label={`Your ${wayName(way!)} number`} prefix="+255" value={phone} onChangeText={(value) => setPhone(capTanzaniaMnoNationalInput(value))} placeholder="765 012 370" keyboardType="phone-pad" maxLength={13} />
          <MnoPhoneStatus state={number} selectedProvider={way as MnoProvider} />
        </View>
      ) : way ? <AppText variant="label" tone="muted">You pay on the secure card page, then come back here.</AppText> : null}
      {problem ? <AppText accessibilityLiveRegion="polite" variant="label" tone="danger">{problem}</AppText> : null}
      <AppButton title={way ? `Pay ${price}` : "Choose how to pay"} disabled={!ready} loading={starting} onPress={() => void pay()} />
    </View>
  );
}

const styles = StyleSheet.create({
  pay: { gap: spacing[4] },
  ways: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  way: { width: "31%", flexGrow: 1, minHeight: 72, alignItems: "center", justifyContent: "center", gap: 5, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.white, paddingHorizontal: 6 },
  wayOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  logo: { width: 60, height: 28 },
  card: { alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.35 },
  number: { gap: spacing[2] },
  wait: { alignItems: "center", gap: spacing[2], paddingVertical: spacing[5] },
  center: { textAlign: "center", maxWidth: 300 },
  link: { minHeight: 44, justifyContent: "center" },
  pressed: { opacity: 0.6 }
});
