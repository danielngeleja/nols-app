import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Check, CreditCard, KeyRound, Landmark, LockKeyhole, type LucideIcon, MessageSquare, Smartphone } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, type ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";

import { AppText, type LineStep, SafeScreen, ScreenHeader, StepLine } from "../components";
import { BANK_OTP_INSTRUCTIONS, type BankOtpCode } from "../lib/bankOtp";
import { fetchPaymentMethodAvailability, toAvailabilityMap } from "../lib/serviceAvailability";
import { useReducedMotion } from "../lib/useReducedMotion";
import { RootStackParamList } from "../navigation/types";
import { MNO_PROVIDER_LABELS } from "../payments";
import { colors, radius, spacing } from "../theme";

import airtelLogo from "../../assets/payments/airtel.png";
import azampesaLogo from "../../assets/payments/azampesa.png";
import crdbLogo from "../../assets/payments/crdb.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mastercardLogo from "../../assets/payments/mastercard.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import nmbLogo from "../../assets/payments/nmb.png";
import visaLogo from "../../assets/payments/visa.png";

type Props = NativeStackScreenProps<RootStackParamList, "Payments">;
/** `id` is the server's name for the switch that opens or closes this way to pay. */
type Brand = { id: string; name: string; logo: ImageSourcePropType };
type Way = { name: string; Icon: LucideIcon; brands: Brand[]; pays: string };

// Which services take each way is what their own checkouts offer.
const WAYS: Way[] = [
  {
    name: "Phone", Icon: Smartphone, pays: "Stays, tours, groups and rides",
    brands: [
      { id: "Mpesa", name: MNO_PROVIDER_LABELS.Mpesa, logo: mpesaLogo },
      { id: "Tigo", name: MNO_PROVIDER_LABELS.Tigo, logo: mixxLogo },
      { id: "Airtel", name: MNO_PROVIDER_LABELS.Airtel, logo: airtelLogo },
      { id: "Halopesa", name: MNO_PROVIDER_LABELS.Halopesa, logo: halopesaLogo },
      { id: "Azampesa", name: MNO_PROVIDER_LABELS.Azampesa, logo: azampesaLogo }
    ]
  },
  {
    name: "Bank", Icon: Landmark, pays: "Stays, tours and groups",
    brands: [{ id: "BANK_CRDB", name: "CRDB Bank", logo: crdbLogo }, { id: "BANK_NMB", name: "NMB Bank", logo: nmbLogo }]
  },
  {
    name: "Card", Icon: CreditCard, pays: "Stays, long stays, tours, groups and rides",
    brands: [{ id: "CARD", name: "Visa", logo: visaLogo }, { id: "CARD", name: "Mastercard", logo: mastercardLogo }]
  }
];

function stepsFor(way: number, bank: BankOtpCode): LineStep[] {
  if (way === 0) return [
    { Icon: Smartphone, title: "Enter your phone number" },
    { Icon: MessageSquare, title: "A message comes to your phone", text: "It shows NoLSAF's request and the amount." },
    { Icon: Check, title: "Enter your PIN there, and it is paid" }
  ];
  if (way === 1) return [
    { Icon: KeyRound, title: `Get a code from ${bank}`, list: BANK_OTP_INSTRUCTIONS[bank].steps },
    { Icon: Landmark, title: "Enter the code and your account number", text: "Use the phone number your bank knows." },
    { Icon: Check, title: "We confirm it, and it is paid" }
  ];
  return [
    { Icon: LockKeyhole, title: "Enter your card on the secure page", text: "NoLSAF never sees your card number." },
    { Icon: MessageSquare, title: "Approve it if your bank asks" },
    { Icon: Check, title: "You come back here, and it is paid" }
  ];
}

export function PaymentsScreen({ navigation }: Props) {
  const still = useReducedMotion();
  const [at, setAt] = useState(0);
  const [bank, setBank] = useState<BankOtpCode>("CRDB");
  const [width, setWidth] = useState(0);
  const [switches, setSwitches] = useState<ReturnType<typeof toAvailabilityMap>>(new Map());
  const slide = useRef(new Animated.Value(0)).current;
  const show = useRef(new Animated.Value(1)).current;
  const way = WAYS[at] ?? WAYS[0]!;
  const closed = way.brands.filter((brand) => switches.get(brand.id)?.isEnabled === false);

  useEffect(() => {
    let open = true;
    // No answer leaves every way shown; the checkout itself still refuses one that is closed.
    fetchPaymentMethodAvailability().then((rows) => { if (open) setSwitches(toAvailabilityMap(rows)); }).catch(() => undefined);
    return () => { open = false; };
  }, []);

  function choose(next: number) {
    if (next === at) return;
    setAt(next);
    Animated.timing(slide, { toValue: next, duration: still ? 0 : 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (still) return;
    show.setValue(0);
    Animated.timing(show, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }

  return (
    <SafeScreen contentStyle={styles.body}>
      <ScreenHeader title="How you pay" onBack={() => navigation.goBack()} />

      <View style={styles.card}>
        <View accessibilityRole="tablist" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.tabs}>
          {WAYS.map(({ name, Icon }, i) => (
            <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => choose(i)} style={styles.tab}>
              <Icon color={i === at ? colors.primary : colors.mutedText} size={19} />
              <AppText variant="bodySmall" weight={i === at ? "bold" : "regular"} tone={i === at ? "primary" : "muted"}>{name}</AppText>
            </Pressable>
          ))}
          <Animated.View pointerEvents="none" style={[styles.under, { width: width / WAYS.length, transform: [{ translateX: Animated.multiply(slide, width / WAYS.length) }] }]} />
        </View>

        <Animated.View style={[styles.panel, { opacity: show, transform: [{ translateY: show.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
          <View style={styles.brands}>
            {way.brands.map((brand) => {
              const off = closed.includes(brand);
              const picked = at === 1 && brand.id === `BANK_${bank}`;
              const logo = <Image source={brand.logo} resizeMode="contain" style={[styles.logo, at > 0 && styles.wide, off && styles.off]} />;
              return at === 1 ? (
                <Pressable key={brand.name} accessibilityRole="button" accessibilityLabel={off ? `${brand.name}, closed now` : brand.name} accessibilityState={{ selected: picked }}
                  onPress={() => setBank(brand.id === "BANK_NMB" ? "NMB" : "CRDB")} style={[styles.brand, styles.bank, picked && styles.picked]}>{logo}</Pressable>
              ) : (
                <View key={brand.name} accessible accessibilityLabel={off ? `${brand.name}, closed now` : brand.name} style={styles.brand}>{logo}</View>
              );
            })}
          </View>
          {closed.length ? (
            <AppText variant="label" weight="semiBold" tone="warning">
              {closed.length === way.brands.length ? `${way.name} payments are closed for now. Choose another way.` : `Closed for now: ${closed.map((brand) => brand.name).join(", ")}`}
            </AppText>
          ) : null}
          <StepLine key={`${at}${bank}`} steps={stepsFor(at, bank)} />
          <View style={styles.pays}>
            <AppText variant="label" tone="muted">Pays for</AppText>
            <AppText variant="label" weight="semiBold" style={styles.flex}>{way.pays}</AppText>
          </View>
        </Animated.View>
      </View>

      <View style={styles.safe}>
        <LockKeyhole color={colors.primary} size={18} />
        <AppText variant="label" tone="muted" style={styles.flex}>Pay only inside NoLSAF. We never ask for your PIN.</AppText>
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing[4], paddingBottom: spacing[6] },
  flex: { flex: 1, minWidth: 0 },
  card: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white, overflow: "hidden" },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.brand[100] },
  tab: { flex: 1, minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2] },
  under: { position: "absolute", left: 0, bottom: -1, height: 2, backgroundColor: colors.primary },
  panel: { gap: spacing[5], padding: spacing[4] },
  brands: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  brand: { flex: 1, minWidth: 0, height: 44, alignItems: "center", justifyContent: "center" },
  bank: { height: 52, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  picked: { borderWidth: 1.5, borderColor: colors.primary },
  logo: { width: "100%", height: 28 },
  wide: { width: 84, height: 32 },
  off: { opacity: 0.3 },
  pays: { flexDirection: "row", gap: spacing[2], paddingTop: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] },
  safe: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[1] }
});
