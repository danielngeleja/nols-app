import { useIsFocused } from "@react-navigation/native";
import { Check, House, KeyRound, Landmark, PenLine } from "lucide-react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, AppState, Dimensions, Easing, Image, type ImageSourcePropType, Pressable, StyleSheet, View } from "react-native";

import airtelLogo from "../../assets/payments/airtel.png";
import halopesaLogo from "../../assets/payments/halopesa.png";
import mastercardLogo from "../../assets/payments/mastercard.png";
import mixxLogo from "../../assets/payments/mixx.png";
import mpesaLogo from "../../assets/payments/mpesa.png";
import visaLogo from "../../assets/payments/visa.png";
import { useReducedMotion } from "../lib/useReducedMotion";
import type { LongStayDetails } from "../properties";
import { type LeaseMoment, leaseMoments } from "../properties/leaseMoments";
import { colors, radius, spacing } from "../theme";
import { AmountText } from "./AmountText";
import { AppText } from "./AppText";
import { AtHome } from "./AtHome";

const ICONS = { sign: PenLine, keys: KeyRound, live: House };
const NODE = 40;
const ROW = 12;
/** How long each moment stays before the next one: enough to read its words. */
const STAND = 5000;
/** A touched moment stays this long before the walk goes on. */
const HOLD = 15000;
/** Paid and moved in: the only bright green on the way. */
const DONE = colors.success;

/** Signing, the keys, living there: what is paid at each, to whom, and which months it covers. */
export function LeaseMoments({ terms }: { terms: LongStayDetails }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  // As tall as the longest words so far, so the page below does not move with each moment.
  const [tall, setTall] = useState(128);
  const block = useRef<View>(null);
  const steps = leaseMoments(terms);
  const now = steps[at];
  /** Nothing is left to pay once they live there. */
  const settled = steps[steps.length - 1].amount == null;
  const inks = [colors.brand[500], colors.primary, settled ? DONE : colors.primary];
  const last = steps.length - 1;
  const walks = focused && !still && !held;
  useEffect(() => {
    if (!walks) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      // Scrolled away: it waits until the moments are on the screen again.
      block.current?.measureInWindow((_x, y, _w, height) => {
        if (height > 0 && y + height > 0 && y < Dimensions.get("window").height) setAt((now) => (now === last ? 0 : now + 1));
      });
    }, STAND);
    return () => clearInterval(timer);
  }, [at, last, walks]);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(false), HOLD);
    return () => clearTimeout(timer);
  }, [at, held]);
  return (
    <View ref={block} collapsable={false}>
      <View accessibilityRole="tablist" style={styles.steps}>
        <View pointerEvents="none" style={styles.track}>
          {steps.slice(1).map((step, i) => {
            const state = i < at ? "full" : i === at && walks ? "filling" : "empty";
            return <Segment key={`${step.key}-${state}`} state={state} color={inks[i + 1]} />;
          })}
        </View>
        {steps.map((step, i) => {
          const reached = i <= at;
          const happy = settled && i === last && i === at;
          const Icon = i < at ? Check : ICONS[step.key];
          return (
            <Pressable key={step.key} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => { setHeld(true); setAt(i); }} style={styles.step}>
              {happy ? <View pointerEvents="none" style={styles.halo} /> : null}
              <View style={[styles.node, reached && { backgroundColor: inks[i], borderColor: inks[i] }]}><Icon size={19} color={reached ? colors.white : colors.primary} /></View>
              <AppText variant="label" weight={i === at ? "semiBold" : "regular"} tone={happy ? "success" : i === at ? "primary" : "muted"} style={styles.center}>{step.title}</AppText>
            </Pressable>
          );
        })}
      </View>
      <Words key={now.key} spoken={held} tall={tall} onTall={(height) => setTall((most) => Math.max(most, height))}>
        {now.amount != null ? (
          <View style={styles.amount}>
            <AmountText amount={now.amount} currency={terms.currency} variant="titleSm" style={styles.shrink} />
            {now.each ? <AppText variant="label" tone="muted">each month</AppText> : null}
          </View>
        ) : now.key === "live" ? <AtHome /> : <AppText variant="titleSm" weight="bold">{terms.depositAmount == null ? "No more rent to pay" : "Nothing more to pay"}</AppText>}
        {now.key === "live" && settled ? (
          <View style={styles.covered}><Check size={16} color={DONE} strokeWidth={3} /><AppText variant="label" weight="semiBold" tone="success">{now.words}</AppText></View>
        ) : <AppText variant="label" tone="muted">{now.words}</AppText>}
        <Ways moment={now} />
      </Words>
      <Months total={terms.minTermMonths} covered={now.covered} ink={inks[at]} />
    </View>
  );
}

/** One stretch of the line. Each state is drawn afresh, so it always starts from the right place. */
function Segment({ state, color }: { state: "full" | "filling" | "empty"; color: string }) {
  const fill = useRef(new Animated.Value(state === "full" ? 1 : 0)).current;
  useEffect(() => {
    if (state !== "filling") return;
    const move = Animated.timing(fill, { toValue: 1, duration: STAND, easing: Easing.linear, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [fill, state]);
  return <View style={styles.segment}><Animated.View style={[styles.done, { backgroundColor: color, transform: [{ scaleX: fill }] }]} /></View>;
}

/** The words of one moment slide in. They are never see-through, so nothing can leave them hidden. */
function Words({ spoken, tall, onTall, children }: { spoken: boolean; tall: number; onTall: (height: number) => void; children: ReactNode }) {
  const still = useReducedMotion();
  const from = useRef(new Animated.Value(12)).current;
  useEffect(() => {
    const move = Animated.timing(from, { toValue: 0, duration: still ? 0 : 280, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [from, still]);
  return (
    <Animated.View accessible accessibilityLiveRegion={spoken ? "polite" : "none"} onLayout={(event) => onTall(Math.ceil(event.nativeEvent.layout.height))}
      style={[styles.words, { minHeight: tall, transform: [{ translateX: from }] }]}>
      {children}
    </Animated.View>
  );
}

function Ways({ moment }: { moment: LeaseMoment }) {
  if (moment.amount == null || moment.key === "live") return null;
  return moment.key === "sign" ? (
    <View style={styles.ways}><Logo source={visaLogo} name="Visa" /><Logo source={mastercardLogo} name="Mastercard" /></View>
  ) : (
    <View style={styles.ways}>
      <View accessible accessibilityLabel="Bank transfer" style={styles.logo}><Landmark size={18} color={colors.primary} /></View>
      <Logo source={mpesaLogo} name="M-Pesa" /><Logo source={mixxLogo} name="Mixx by Yas" />
      <Logo source={airtelLogo} name="Airtel Money" /><Logo source={halopesaLogo} name="HaloPesa" />
      <AppText variant="caption" tone="muted" style={styles.agreed}>as your lease says</AppText>
    </View>
  );
}

function Logo({ source, name }: { source: ImageSourcePropType; name: string }) {
  return <View accessible accessibilityLabel={name} style={styles.logo}><Image source={source} style={styles.logoImage} resizeMode="contain" /></View>;
}

/** The months of the shortest lease, green once they are paid. */
function Months({ total, covered, ink }: { total: number; covered: number; ink: string }) {
  if (total < 2) return null;
  const across = Math.min(total, ROW);
  const rows = Array.from({ length: Math.ceil(total / across) }, (_, r) => r);
  return (
    <View accessible accessibilityLabel={`${covered} of ${total} months paid`} style={styles.months}>
      {rows.map((row) => (
        <View key={row} style={styles.monthRow}>
          {Array.from({ length: across }, (_, i) => row * across + i + 1).map((month) => (
            <View key={month} style={[styles.month, month <= covered && { backgroundColor: ink }, month > total && styles.none]}>
              <AppText variant="caption" maxFontSizeMultiplier={1.1} tone={month <= covered ? "inverse" : "muted"}>{month}</AppText>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The home sizes let by the month, on one line with a marker that slides under the chosen one. */
export function LeaseSizes({ options, value, onChange }: { options: Array<{ code: string; label: string }>; value: string | null; onChange: (code: string) => void }): ReactNode {
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const at = Math.max(0, options.findIndex((option) => option.code === value));
  const place = useRef(new Animated.Value(at)).current;
  const each = width / options.length;
  useEffect(() => {
    const move = Animated.timing(place, { toValue: at, duration: still ? 0 : 300, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [at, place, still]);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Home size" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.sizes}>
      {options.map((option, i) => (
        <Pressable key={option.code} accessibilityRole="radio" accessibilityState={{ checked: i === at }} onPress={() => onChange(option.code)} style={styles.size}>
          <AppText variant="label" weight={i === at ? "semiBold" : "regular"} tone={i === at ? "primary" : "muted"} numberOfLines={2} style={styles.center}>{option.label}</AppText>
        </Pressable>
      ))}
      {width ? <Animated.View pointerEvents="none" style={[styles.marker, { width: each, transform: [{ translateX: Animated.multiply(place, each) }] }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: "row", paddingTop: 5 },
  step: { flex: 1, minWidth: 0, alignItems: "center", gap: spacing[1] },
  // From the middle of the first moment to the middle of the last.
  track: { position: "absolute", left: "16.67%", right: "16.67%", top: NODE / 2 + 4, height: 2, flexDirection: "row" },
  segment: { flex: 1, backgroundColor: colors.brand[100] },
  done: { height: 2, transformOrigin: "left" },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.brand[200] },
  halo: { position: "absolute", top: -5, alignSelf: "center", width: NODE + 10, height: NODE + 10, borderRadius: NODE / 2 + 5, backgroundColor: "rgba(22, 163, 74, 0.16)" },
  covered: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[1] },
  center: { textAlign: "center" },
  words: { marginTop: spacing[3], gap: spacing[1] },
  amount: { flexDirection: "row", alignItems: "baseline", gap: spacing[2] },
  shrink: { flexShrink: 1 },
  ways: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[1], marginTop: spacing[1] },
  logo: { width: 38, height: 28, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.sm - 2, backgroundColor: colors.white },
  logoImage: { width: 28, height: 19 },
  agreed: { marginLeft: spacing[1] },
  months: { gap: spacing[1], marginTop: spacing[2] },
  monthRow: { flexDirection: "row", gap: spacing[1] },
  month: { flex: 1, height: 22, borderRadius: 4, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  none: { opacity: 0 },
  sizes: { flexDirection: "row", borderBottomWidth: 2, borderColor: colors.brand[100] },
  size: { flex: 1, minWidth: 0, minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing[1] },
  marker: { position: "absolute", left: 0, bottom: -2, height: 2, backgroundColor: colors.primary }
});
