import { Check, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, type LucideIcon } from "lucide-react-native";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { Alert, Animated, Easing, Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { AppButton, AppText } from "../components";
import { PasswordNeeds, passwordNeeds } from "../components/PasswordNeeds";
import { getErrorMessage } from "../lib/apiClient";
import { useSecureScreen } from "../lib/secureScreen";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { changeAccountPassword } from "./authApi";
import { useAuth } from "./AuthProvider";

/** Changing the password: three fields on one line that turns green as each one is right. */
export function PasswordPanel() {
  useSecureScreen();
  const { token, signOut } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const nextField = useRef<TextInput>(null);
  const againField = useRef<TextInput>(null);

  const same = Boolean(next) && current === next;
  const strong = Boolean(next) && !passwordNeeds(next).length && !same;
  const match = strong && again === next;
  // Said only once enough has been typed to know.
  const differs = Boolean(again) && !next.startsWith(again);
  const type = (set: (value: string) => void) => (value: string) => { set(value); setProblem(null); };

  async function save() {
    if (!token || busy || !current || !match) return;
    setBusy(true);
    setProblem(null);
    try {
      const answer = await changeAccountPassword(token, { currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
      setAgain("");
      setDone(true);
      if (answer.data?.forceLogout) {
        Alert.alert("Password changed", "Please sign in again with your new password.");
        await signOut();
      }
    } catch (error) {
      setProblem(getErrorMessage(error, "Could not change your password. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.done}>
        <View style={styles.seal}><ShieldCheck color={colors.white} size={34} /></View>
        <AppText variant="title" weight="bold" style={styles.center}>Password changed</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>Use the new one next time you sign in.</AppText>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <View>
        <Step Icon={KeyRound} name="Current password" ok={Boolean(current)} value={current} onChangeText={type(setCurrent)}
          autoComplete="current-password" textContentType="password" onSubmitEditing={() => nextField.current?.focus()} />
        <Step inputRef={nextField} Icon={LockKeyhole} name="New password" ok={strong} value={next} onChangeText={type(setNext)}
          autoComplete="new-password" textContentType="newPassword" onSubmitEditing={() => againField.current?.focus()}>
          {same ? <AppText variant="caption" tone="warning">Choose one that is different from the current one</AppText> : <PasswordNeeds password={next} />}
        </Step>
        <Step last inputRef={againField} Icon={ShieldCheck} name="Confirm new password" ok={match} value={again} onChangeText={type(setAgain)}
          autoComplete="new-password" textContentType="newPassword" returnKeyType="done" onSubmitEditing={() => void save()}>
          {differs ? <AppText accessibilityLiveRegion="polite" variant="caption" tone="warning">Not the same as the new password</AppText> : match ? <AppText variant="caption" weight="semiBold" tone="primary">They match</AppText> : null}
        </Step>
      </View>
      {problem ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone="danger" style={styles.center}>{problem}</AppText> : null}
      <View style={styles.end}>
        <AppButton title="Change password" loading={busy} disabled={!current || !match} onPress={() => void save()} />
        <AppText variant="caption" tone="muted" style={styles.center}>After a change, you can change it again in 30 minutes.</AppText>
      </View>
    </View>
  );
}

type StepProps = TextInputProps & { Icon: LucideIcon; name: string; ok: boolean; last?: boolean; inputRef?: Ref<TextInput>; children?: ReactNode };

/** One field and its mark. When it is right the mark ticks and its line fills down to the next one. */
function Step({ Icon, name, ok, last, inputRef, children, ...props }: StepProps) {
  const still = useReducedMotion();
  const fill = useRef(new Animated.Value(ok ? 1 : 0)).current;
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const [tall, setTall] = useState(0);
  const lit = ok || focused;

  useEffect(() => {
    const move = Animated.timing(fill, { toValue: ok ? 1 : 0, duration: still ? 0 : 320, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [fill, ok, still]);

  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View style={[styles.mark, lit && styles.markLit, ok && styles.markOk]}>
          {ok ? <Check color={colors.white} size={18} strokeWidth={2.8} /> : <Icon color={colors.primary} size={18} />}
        </View>
        {last ? null : (
          <View onLayout={(event) => setTall(event.nativeEvent.layout.height)} style={styles.line}>
            <Animated.View style={[styles.lineOn, { transform: [{ translateY: fill.interpolate({ inputRange: [0, 1], outputRange: [-(tall || 200), 0] }) }] }]} />
          </View>
        )}
      </View>
      <View style={[styles.body, !last && styles.gap]}>
        <AppText variant="label" weight="semiBold" tone={lit ? "primary" : "muted"}>{name}</AppText>
        <View style={[styles.field, lit && styles.fieldLit]}>
          {/* No custom font here: on Android it would show the password in plain text. */}
          <TextInput
            ref={inputRef} accessibilityLabel={name} autoCapitalize="none" autoCorrect={false} returnKeyType="next" submitBehavior="submit"
            {...props}
            secureTextEntry={!shown} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={styles.input}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} onPress={() => setShown(!shown)} style={styles.eye}>
            {shown ? <EyeOff color={colors.mutedText} size={20} /> : <Eye color={colors.mutedText} size={20} />}
          </Pressable>
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[5], paddingTop: spacing[2] },
  center: { textAlign: "center" },
  end: { gap: spacing[3] },
  step: { flexDirection: "row", gap: spacing[3] },
  rail: { width: 38, alignItems: "center" },
  mark: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  markLit: { borderColor: colors.primary },
  markOk: { backgroundColor: colors.primary },
  line: { flex: 1, width: 2, overflow: "hidden", backgroundColor: colors.brand[200] },
  lineOn: { flex: 1, backgroundColor: colors.primary },
  body: { flex: 1, minWidth: 0, gap: 6, paddingTop: 8 },
  gap: { paddingBottom: spacing[5] },
  field: { minHeight: 52, flexDirection: "row", alignItems: "center", paddingLeft: spacing[3], borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  fieldLit: { borderColor: colors.primary },
  input: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 0, color: colors.ink, fontSize: 16 },
  eye: { width: 46, height: 48, alignItems: "center", justifyContent: "center" },
  done: { alignItems: "center", gap: spacing[2], paddingTop: spacing[8] },
  seal: { width: 72, height: 72, borderRadius: 36, marginBottom: spacing[2], alignItems: "center", justifyContent: "center", backgroundColor: colors.success }
});
