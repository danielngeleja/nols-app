import { Fingerprint, Home, KeyRound, LockKeyhole, LockKeyholeOpen, ScanFace, ShieldCheck, Smartphone, Timer, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Linking, Platform, StyleSheet, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";

import { AppButton, AppText, AuthSteps } from "../components";
import type { BiometricKind } from "../lib/appLock";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { useAppLock } from "./AppLockProvider";

/** What this phone will ask for, in the words the phone itself uses. */
function methodOf(biometric: boolean, kind: BiometricKind): { name: string; Icon: LucideIcon } {
  if (!biometric) return { name: "phone PIN or pattern", Icon: KeyRound };
  if (kind === "face") return { name: Platform.OS === "ios" ? "Face ID" : "face", Icon: ScanFace };
  return { name: "fingerprint", Icon: Fingerprint };
}

function openScreenLockSettings() {
  if (Platform.OS === "android") {
    void Linking.sendIntent("android.settings.SECURITY_SETTINGS").catch(() => Linking.openSettings()).catch(() => undefined);
  } else {
    void Linking.openSettings().catch(() => undefined);
  }
}

/** The App Lock setting: a phone that opens or closes, what happens on opening, and one button. */
export function AppLockPanel() {
  const { enabled, supported, biometric, biometricKind, ready, enable, disable } = useAppLock();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { name, Icon } = methodOf(biometric, biometricKind);
  const missing = ready && !supported && !enabled;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (enabled) await disable();
      else if (!(await enable())) setProblem("Not confirmed, so App Lock is still off.");
    } catch {
      setProblem("That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <LockPhone on={enabled} Icon={Icon} />
      <View style={styles.words} accessibilityLiveRegion="polite">
        <AppText variant="title" weight="bold" style={styles.center}>{enabled ? "Only you can open it" : "App Lock is off"}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>
          {enabled ? `NoLSAF asks for your ${name} before it shows anything.` : "Anyone holding your open phone can see your bookings."}
        </AppText>
      </View>

      <AuthSteps
        icons={[Smartphone, Icon, Home]}
        names={["Open", "Confirm", "Continue"]}
        at={0}
        label={`You open NoLSAF, confirm with your ${name}, and continue where you were`}
      />

      <View>
        <Fact Icon={Timer} text="Asks again after 30 seconds away" />
        <Fact Icon={ShieldCheck} text="Your phone checks it. NoLSAF never sees it" line />
      </View>

      {missing ? (
        <View style={styles.missing}>
          <KeyRound color={colors.warning} size={20} />
          <AppText variant="bodySmall" style={styles.flex}>Your phone has no screen lock yet. Add a PIN or fingerprint first, then come back here.</AppText>
        </View>
      ) : null}
      {problem ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone="warning" style={styles.center}>{problem}</AppText> : null}

      {missing ? (
        <AppButton title="Open phone settings" onPress={openScreenLockSettings} />
      ) : (
        <AppButton title={enabled ? "Turn off" : "Turn on App Lock"} variant={enabled ? "secondary" : "primary"} loading={busy} disabled={!ready} onPress={() => void toggle()} />
      )}
    </View>
  );
}

function Fact({ Icon, text, line }: { Icon: LucideIcon; text: string; line?: boolean }) {
  return (
    <View style={[styles.fact, line && styles.factLine]}>
      <Icon color={colors.primary} size={19} />
      <AppText variant="bodySmall" style={styles.flex}>{text}</AppText>
    </View>
  );
}

/** Off, the bookings on the phone can be seen. On, a green cover closes over them and a light checks who it is. */
function LockPhone({ on, Icon }: { on: boolean; Icon: LucideIcon }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const close = useRef(new Animated.Value(on ? 1 : 0)).current;
  const scan = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const move = Animated.timing(close, { toValue: on ? 1 : 0, duration: still ? 0 : 420, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [close, on, still]);

  useEffect(() => {
    if (!on || still || !focused) return;
    scan.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(900),
      Animated.timing(scan, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [focused, on, scan, still]);

  const Badge = on ? LockKeyhole : LockKeyholeOpen;
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.scene}>
      <View style={styles.phone}>
        <View style={styles.photo} />
        {[62, 44, 54].map((width) => (
          <View key={width} style={styles.row}><View style={styles.dot} /><View style={[styles.bar, { width: width - 16 }]} /></View>
        ))}
        <Animated.View style={[styles.cover, { transform: [{ translateY: close.interpolate({ inputRange: [0, 1], outputRange: [-PHONE_H, 0] }) }] }]}>
          <Icon color={colors.white} size={38} strokeWidth={1.7} />
          <Animated.View style={[styles.scan, {
            opacity: scan.interpolate({ inputRange: [0, 0.12, 0.88, 1], outputRange: [0, 1, 1, 0] }),
            transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [-28, 28] }) }]
          }]} />
        </Animated.View>
      </View>
      <View style={[styles.badge, on && styles.badgeOn]}><Badge color={on ? colors.white : colors.primary} size={18} /></View>
    </View>
  );
}

const PHONE_W = 92;
const PHONE_H = 148;

const styles = StyleSheet.create({
  root: { gap: spacing[5] },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  words: { gap: spacing[1] },
  scene: { alignSelf: "center", width: PHONE_W + 24, height: PHONE_H + 12, alignItems: "center" },
  phone: { width: PHONE_W, height: PHONE_H, padding: 8, gap: 9, overflow: "hidden", borderRadius: 14, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  photo: { height: 52, borderRadius: 6, backgroundColor: colors.brand[100] },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand[300] },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.brand[100] },
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  scan: { position: "absolute", width: 54, height: 2, borderRadius: 1, backgroundColor: colors.brand[200] },
  badge: { position: "absolute", right: 0, bottom: 0, width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  badgeOn: { borderColor: colors.white, backgroundColor: colors.success },
  fact: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  factLine: { borderTopWidth: 1, borderTopColor: colors.border },
  missing: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], borderRadius: radius.sm, backgroundColor: "#fff4e8" }
});
