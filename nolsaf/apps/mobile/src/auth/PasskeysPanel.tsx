import { useIsFocused } from "@react-navigation/native";
import { formatPasskeyError, registerNativePasskey } from "@nolsaf/native-ui";
import { Check, Fingerprint, KeyRound, ScanFace, ShieldCheck, Trash2, type LucideIcon } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";

import { AppButton, AppText, LoadProblem, NolsafLogoMark, PageLoading } from "../components";
import { ActionSheet } from "../components/ActionSheet";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { useAuth } from "./AuthProvider";
import { AccountPasskey, deleteAccountPasskey, fetchAccountPasskeys } from "./authApi";

function addedOn(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? `Added ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "Added on this account";
}

/** The passkey setting: the phone joined to NoLSAF, the passkeys there are, and one button. */
export function PasskeysPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState<AccountPasskey[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(null);
  const [leaving, setLeaving] = useState<AccountPasskey | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeProblem, setRemoveProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try {
      setItems((await fetchAccountPasskeys(token)).items || []);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    if (!token || adding) return;
    setAdding(true);
    setNote(null);
    try {
      const { item } = await registerNativePasskey("/api/account/security/passkeys", token);
      if (item) setItems((now) => [item, ...(now || []).filter(({ id }) => id !== item.id)]);
      setNote({ text: "Passkey added. Use it next time you sign in.", good: true });
      void load();
    } catch (error) {
      setNote({ text: formatPasskeyError(error, "Could not add a passkey. Please try again."), good: false });
    } finally {
      setAdding(false);
    }
  }

  async function remove() {
    if (!token || !leaving || removing) return;
    setRemoving(true);
    setRemoveProblem(null);
    try {
      await deleteAccountPasskey(token, leaving.id);
      setItems((now) => (now || []).filter(({ id }) => id !== leaving.id));
      setNote({ text: "Passkey removed.", good: true });
      setLeaving(null);
    } catch (error) {
      setRemoveProblem(error instanceof Error ? error.message : "Could not remove this passkey.");
    } finally {
      setRemoving(false);
    }
  }

  if (!items) {
    return failed ? <LoadProblem what="Your passkeys" onRetry={load} /> : <View style={styles.loading}><PageLoading label="Loading your passkeys" /></View>;
  }

  const joined = items.length > 0;
  return (
    <View style={styles.root}>
      <Joined on={joined} />
      <View style={styles.words}>
        <AppText variant="title" weight="bold" style={styles.center}>{joined ? "Your phone opens NoLSAF" : "Sign in without a password"}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>{joined ? "Touch the fingerprint on the sign-in page." : "Your fingerprint, face or phone PIN does it."}</AppText>
      </View>

      {joined ? (
        <View>
          {items.map((item, i) => (
            <View key={item.id} style={[styles.row, i > 0 && styles.line]}>
              <Fingerprint color={colors.primary} size={22} />
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>{item.name || "Passkey"}</AppText>
                <AppText variant="caption" tone="muted">{addedOn(item.createdAt)}</AppText>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.name || "passkey"}`} hitSlop={4} onPress={() => { setRemoveProblem(null); setLeaving(item); }} style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
                <Trash2 color={colors.mutedText} size={19} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <View>
          <Fact Icon={KeyRound} text="No password to type or forget" />
          <Fact Icon={ShieldCheck} text="Your fingerprint never leaves your phone" line />
        </View>
      )}

      {failed ? <LoadProblem slim what="The latest list" onRetry={load} /> : null}
      {note ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone={note.good ? "success" : "warning"} style={styles.center}>{note.text}</AppText> : null}
      <AppButton title={joined ? "Add another" : "Add a passkey"} variant={joined ? "secondary" : "primary"} loading={adding} onPress={() => void add()} />

      {leaving ? (
        <ActionSheet title="Remove this passkey?" busy={removing} onClose={() => setLeaving(null)}>
          <View style={styles.sheet}>
            <AppText variant="bodySmall" tone="muted">{`${leaving.name || "This passkey"} will no longer sign you in. You can add a new one any time.`}</AppText>
            {removeProblem ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone="warning">{removeProblem}</AppText> : null}
            <AppButton title="Remove" loading={removing} onPress={() => void remove()} />
            <AppButton title="Keep it" variant="secondary" disabled={removing} onPress={() => setLeaving(null)} />
          </View>
        </ActionSheet>
      ) : null}
    </View>
  );
}

function Fact({ Icon, text, line }: { Icon: LucideIcon; text: string; line?: boolean }) {
  return (
    <View style={[styles.row, line && styles.line]}>
      <Icon color={colors.primary} size={19} />
      <AppText variant="bodySmall" style={styles.flex}>{text}</AppText>
    </View>
  );
}

const WIRE = 84;
const LIGHT = 26;

/** The phone and NoLSAF: a broken line until there is a passkey, then a light runs from one to the other. */
function Joined({ on }: { on: boolean }) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const go = useRef(new Animated.Value(0)).current;
  const Icon = Platform.OS === "ios" ? ScanFace : Fingerprint;

  useEffect(() => {
    if (!on || still || !focused) return;
    go.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(go, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(900)
    ]));
    loop.start();
    return () => loop.stop();
  }, [focused, go, on, still]);

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.scene}>
      <View style={styles.phone}><Icon color={colors.primary} size={38} strokeWidth={1.6} /></View>
      <View style={styles.wire}>
        {on ? (
          <View style={styles.whole}>
            <Animated.View style={[styles.light, { transform: [{ translateX: go.interpolate({ inputRange: [0, 1], outputRange: [-LIGHT, WIRE] }) }] }]} />
          </View>
        ) : [0, 1, 2, 3, 4].map((i) => <View key={i} style={styles.dash} />)}
      </View>
      <View style={[styles.home, !on && styles.homeOff]}>
        <NolsafLogoMark color={on ? colors.white : colors.primary} width={34} height={38} />
        {on ? <View style={styles.tick}><Check color={colors.white} size={13} strokeWidth={3} /></View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[5] },
  loading: { paddingVertical: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  words: { gap: spacing[1] },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[1] },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.55 },
  sheet: { gap: spacing[3] },
  scene: { height: 116, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  phone: { width: 66, height: 108, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  wire: { width: WIRE, height: 2, flexDirection: "row", justifyContent: "space-evenly" },
  whole: { flex: 1, overflow: "hidden", backgroundColor: colors.brand[200] },
  light: { width: LIGHT, height: 2, borderRadius: 1, backgroundColor: colors.primary },
  dash: { width: 8, height: 2, borderRadius: 1, backgroundColor: colors.brand[300] },
  home: { width: 66, height: 66, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.primary },
  homeOff: { borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  tick: { position: "absolute", right: -8, bottom: -8, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white, backgroundColor: colors.success }
});
