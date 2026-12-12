import { AppButton, AppInput, AppText, SafeScreen, colors, getErrorMessage, spacing, type ApiError } from "@nolsaf/native-ui";
import { ArrowLeft, Check, CheckCircle2, KeyRound, Mail, ShieldCheck } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { finishPasswordRecovery, sendRecoveryCode, verifyRecoveryCode } from "../auth/passwordRecovery";

export function ForgotPasswordScreen({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [step, setStep] = useState<"email" | "code" | "password" | "done">("email");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [grant, setGrant] = useState<{ token: string; userId: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!retryAt) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [retryAt]);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const validPassword = password.length >= 8 && password.length <= 12 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await action(); }
    catch (failure) {
      setError(getErrorMessage(failure, "Could not complete password recovery. Please try again."));
      const payload = (failure as ApiError)?.payload as { cooldownUntil?: number; retryAfterMs?: number } | undefined;
      const until = payload?.cooldownUntil || (payload?.retryAfterMs ? Date.now() + payload.retryAfterMs : 0);
      if (until) { setRetryAt(until); setNow(Date.now()); }
    } finally { setBusy(false); }
  }
  const send = () => perform(async () => { await sendRecoveryCode(email); setCode(""); setStep("code"); setRetryAt(Date.now() + 60000); setNow(Date.now()); });
  const stage = step === "email" ? 0 : step === "code" ? 1 : 2;
  const Icon = step === "done" ? CheckCircle2 : step === "password" ? KeyRound : step === "code" ? ShieldCheck : Mail;
  return <SafeScreen contentStyle={styles.content}>
    <View style={styles.navigation}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back to sign in" disabled={busy} onPress={onBack} style={styles.backButton}>
        <ArrowLeft size={20} color={colors.ink} />
      </Pressable>
      <AppText variant="caption" tone="muted" weight="semiBold">ACCOUNT RECOVERY</AppText>
      <View style={styles.navBalance} />
    </View>
    <View style={styles.sheet}>
      <View style={styles.hero}>
        <View style={styles.iconHalo}><Icon size={27} color={colors.primary} strokeWidth={1.6} /></View>
        <AppText variant="title" weight="bold" style={styles.title}>{step === "done" ? "You’re ready to sign in" : step === "password" ? "A fresh start" : step === "code" ? "Check your inbox" : "Let’s get you back in"}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.subtitle}>{step === "email" ? "We’ll send a code to your account email." : step === "code" ? "Enter the six-digit code we sent to" : step === "password" ? "Create a new password for your account." : "Your password has been updated."}</AppText>
        {step === "code" ? <AppText variant="bodySmall" weight="semiBold" style={styles.email}>{email.trim()}</AppText> : null}
      </View>
      <View style={styles.progress} accessibilityLabel={step === "done" ? "Recovery complete" : `Step ${stage + 1} of 3`}>
        {["Email", "Verify", "New password"].map((label, index) => <View key={label} style={styles.progressStep}>
          <View style={[styles.progressLine, (index <= stage || step === "done") && styles.progressActive]} />
          <AppText variant="caption" tone={index === stage ? "primary" : "muted"} weight={index === stage ? "semiBold" : "regular"}>{label}</AppText>
        </View>)}
      </View>
      <View style={styles.fields}>
        {step === "email" ? <>
          <AppInput label="Account email" value={email} onChangeText={setEmail} editable={!busy} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="you@example.com" />
          <AppButton title={remaining ? `Try again in ${remaining}s` : "Send verification code"} loading={busy} disabled={remaining > 0 || !/^\S+@\S+\.\S{2,}$/.test(email.trim())} onPress={send} />
        </> : null}
        {step === "code" ? <>
          <AppInput label="Verification code" value={code} onChangeText={value => setCode(value.replace(/\D/g, "").slice(0, 6))} editable={!busy} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} placeholder="000000" style={styles.codeInput} />
          <AppButton title="Verify code" loading={busy} disabled={code.length !== 6} onPress={() => perform(async () => { setGrant(await verifyRecoveryCode(email, code)); setCode(""); setRetryAt(0); setStep("password"); })} />
          <View style={styles.resendRow}>
            <AppText variant="caption" tone="muted">Didn’t receive it?</AppText>
            <Pressable accessibilityRole="button" disabled={busy || remaining > 0} onPress={send} style={styles.textAction}>
              <AppText variant="caption" weight="semiBold" tone={remaining ? "muted" : "primary"}>{remaining ? `Resend in ${remaining}s` : "Resend code"}</AppText>
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" disabled={busy} style={styles.changeEmail} onPress={() => { setStep("email"); setCode(""); setError(null); }}>
            <AppText variant="bodySmall" weight="semiBold" tone="primary">Use a different email</AppText>
          </Pressable>
        </> : null}
        {step === "password" ? <>
          <AppInput label="New password" value={password} onChangeText={setPassword} editable={!busy} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          <View style={styles.passwordHint}><Check size={15} color={validPassword ? colors.primary : colors.softText} /><AppText variant="caption" tone="muted" style={styles.hintText}>8–12 characters, uppercase and lowercase letters, a number and a symbol.</AppText></View>
          <AppInput label="Confirm password" value={confirmation} onChangeText={setConfirmation} editable={!busy} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          <AppButton title="Update password" loading={busy} disabled={!validPassword || password !== confirmation || !grant} onPress={() => perform(async () => { if (!grant) return; await finishPasswordRecovery(grant.userId, grant.token, password); setGrant(null); setPassword(""); setConfirmation(""); setStep("done"); })} />
        </> : null}
        {step === "done" ? <AppButton title="Continue to sign in" onPress={onBack} /> : null}
        {error ? <View style={styles.error}><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText></View> : null}
      </View>
    </View>
  </SafeScreen>;
}
const styles = StyleSheet.create({
  content: { gap: spacing[5], paddingTop: spacing[2] },
  navigation: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  navBalance: { width: 44 },
  sheet: { backgroundColor: colors.white, borderRadius: 24, paddingHorizontal: spacing[4], paddingVertical: spacing[5], gap: spacing[5], width: "100%", maxWidth: 440, alignSelf: "center" },
  hero: { alignItems: "center", gap: spacing[2] },
  iconHalo: { width: 64, height: 64, borderRadius: 22, backgroundColor: "#eaf5f3", alignItems: "center", justifyContent: "center", marginBottom: spacing[2] },
  title: { textAlign: "center", fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  subtitle: { textAlign: "center", lineHeight: 21 },
  email: { textAlign: "center", flexShrink: 1 },
  progress: { flexDirection: "row", gap: spacing[2] },
  progressStep: { flex: 1, gap: 6 },
  progressLine: { height: 3, borderRadius: 2, backgroundColor: colors.border },
  progressActive: { backgroundColor: colors.primary },
  fields: { gap: spacing[3] },
  codeInput: { textAlign: "center", fontSize: 25, letterSpacing: 9, minHeight: 60, paddingHorizontal: spacing[2] },
  resendRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 6 },
  textAction: { minHeight: 44, justifyContent: "center" },
  changeEmail: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  passwordHint: { flexDirection: "row", gap: spacing[2], alignItems: "flex-start" },
  hintText: { flex: 1 },
  error: { borderRadius: 12, backgroundColor: "#fff1f0", padding: spacing[3] }
});
