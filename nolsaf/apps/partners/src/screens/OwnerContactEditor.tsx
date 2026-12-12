import { AppButton, AppInput, AppText, colors, getErrorMessage, radius, spacing, type ApiError } from "@nolsaf/native-ui";
import { ShieldCheck } from "lucide-react-native";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { authorizeOwnerContact, confirmOwnerContact, normalizeOwnerContact, requestOwnerContact, type ContactChallenge, type ContactField } from "../ownerProfile";

export function OwnerContactEditor({ token, field, current, verify, onDone }: {
  token: string; field: ContactField; current: string; verify: boolean;
  onDone: (cooldownUntil?: string | null) => Promise<void>;
}) {
  const name = field === "email" ? "email address" : "phone number";
  const [value, setValue] = useState(current);
  const [challenge, setChallenge] = useState<ContactChallenge | null>(null);
  const [methods, setMethods] = useState<{ password?: boolean; totp?: boolean } | null>(null);
  const [password, setPassword] = useState("");
  const [authCode, setAuthCode] = useState("");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const writing = useRef(false);
  const normalized = normalizeOwnerContact(field, value);
  const credentialsReady = !methods || (methods.totp ? authCode.length === 6 : methods.password && password.length > 0);
  const authorizing = challenge?.stage === "AUTHORIZE_EXISTING";

  async function submit() {
    if (writing.current || (challenge ? otp.length !== 6 : !normalized || !credentialsReady)) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      if (!challenge && normalized) {
        setChallenge(await requestOwnerContact(token, field, normalized, {
          ...(methods?.password ? { currentPassword: password } : {}),
          ...(methods?.totp ? { totpCode: authCode } : {}),
        }));
      } else if (authorizing) {
        setChallenge(await authorizeOwnerContact(token, field, otp));
      } else if (challenge) {
        const result = await confirmOwnerContact(token, field, otp);
        await onDone(result?.securityCooldownUntil);
      }
      setOtp("");
    } catch (failure) {
      const payload = (failure as ApiError)?.payload as { code?: string; methods?: { password?: boolean; totp?: boolean }; attemptsRemaining?: number } | undefined;
      if (payload?.code === "CONTACT_CHANGE_STEP_UP_REQUIRED") setMethods(payload.methods ?? {});
      if (payload?.code === "CONTACT_CHANGE_LOCKED" || payload?.code === "CONTACT_CHANGE_EXPIRED" || (authorizing && (failure as ApiError)?.status === 502)) {
        setChallenge(null);
      }
      setError(getErrorMessage(failure, "Could not verify this contact.") +
        (typeof payload?.attemptsRemaining === "number" ? ` ${payload.attemptsRemaining} attempts left.` : ""));
      setOtp("");
    } finally {
      setPassword("");
      setAuthCode("");
      setBusy(false);
      writing.current = false;
    }
  }

  return <View style={styles.card}>
    <View style={styles.intro}>
      <ShieldCheck size={20} color={colors.primary} />
      <AppText variant="bodySmall" weight="bold" style={styles.flex}>{authorizing ? "Approve this change" : challenge ? `Verify your ${name}` : verify ? `Verify ${name}` : `Update ${name}`}</AppText>
    </View>
    {challenge ? <>
      <AppText variant="bodySmall" tone="muted">{authorizing ? "Enter the code sent to your trusted contact." : "Enter the code sent to this contact to verify it."}</AppText>
      <AppText variant="bodySmall" weight="bold" tone="primary">{challenge.sentTo}</AppText>
      <AppInput label="6-digit code" required value={otp} onChangeText={(input) => setOtp(input.replace(/\D/g, ""))}
        editable={!busy} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} />
    </> : <>
      <AppInput label={field === "email" ? "Email address" : "Phone number"} required value={value} onChangeText={setValue}
        editable={!busy && !verify && !methods} keyboardType={field === "email" ? "email-address" : "phone-pad"}
        autoCapitalize="none" autoCorrect={false} maxLength={190} />
      {methods?.totp ? <AppInput label="Authenticator code" required value={authCode} onChangeText={(input) => setAuthCode(input.replace(/\D/g, ""))}
        keyboardType="number-pad" maxLength={6} editable={!busy} /> : null}
      {methods?.password ? <AppInput label="Current password" required value={password} onChangeText={setPassword}
        secureTextEntry textContentType="password" autoComplete="current-password" maxLength={200} editable={!busy} /> : null}
    </>}
    {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    <AppButton title={authorizing ? "Approve and send next code" : challenge ? "Verify contact" : "Send verification code"}
      loading={busy} disabled={challenge ? otp.length !== 6 : !normalized || !credentialsReady} onPress={() => void submit()} />
    {(challenge || methods) ? <AppButton title="Start again" variant="ghost" disabled={busy} onPress={() => {
      setChallenge(null); setMethods(null); setOtp(""); setError("");
    }} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing[4], gap: spacing[3] },
  intro: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  flex: { flex: 1 },
});
