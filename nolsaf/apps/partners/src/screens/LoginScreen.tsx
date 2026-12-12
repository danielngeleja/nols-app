import {
  AppButton,
  AppInput,
  AppText,
  SafeScreen,
  colors,
  formatPasskeyError,
  getErrorMessage,
  nativePasskeysSupported,
  spacing,
  type ApiError
} from "@nolsaf/native-ui";
import { Fingerprint } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, AppState, Image, Pressable, StyleSheet, View } from "react-native";

import { LoginPauseCard } from "./LoginPauseCard";
import { loginPauseFromError, loginPauseRemaining, type LoginPause } from "../auth/loginPause";
import { useAuth } from "../auth";
import { ForgotPasswordScreen } from "./ForgotPasswordScreen";
import { RegisterOwnerScreen } from "./RegisterOwnerScreen";

// The single Partners login. One login for both Owner and Operator; the role on
// the account decides which dashboard renders (see RoleGateScreen). No
// registration here, partners already hold accounts.
export function LoginScreen() {
  const { signIn, signInWithPasskey, confirmAuthenticatorSignIn, error: sessionError } = useAuth();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pause, setPause] = useState<LoginPause | null>(null);
  const [clock, setClock] = useState(Date.now());
  const remaining = loginPauseRemaining(pause, clock);
  const paused = pause != null && (remaining == null || remaining > 0);
  useEffect(() => {
    if (!pause?.until) return;
    const tick = () => { const now = Date.now(); setClock(now); if (now >= pause.until!) setPause(null); };
    tick();
    const interval = setInterval(tick, 1000);
    const subscription = AppState.addEventListener("change", state => { if (state === "active") tick(); });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [pause]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [passkeySubmitting, setPasskeySubmitting] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mfaMethod, setMfaMethod] = useState<"TOTP" | "SMS">("TOTP");
  const [phoneMasked, setPhoneMasked] = useState<string | undefined>();
  const [authCode, setAuthCode] = useState("");
  const [backup, setBackup] = useState(false);
  // Hidden entirely when the build/platform cannot do passkeys, so nobody
  // ever sees a button that cannot work (web, Expo Go, old builds).
  const passkeyAvailable = useMemo(() => nativePasskeysSupported(), []);

  const onSubmit = async () => {
    if (submitting || passkeySubmitting || paused) return;
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const challenge = await signIn(email.trim(), password);
      if (challenge) {
        setPassword("");
        setChallengeId(challenge.challengeId); setMfaMethod(challenge.method); setPhoneMasked(challenge.phoneMasked); setBackup(false); setAuthCode("");
      }
    } catch (err) {
      const serverPause = loginPauseFromError(err);
      if (serverPause && (serverPause.until == null || serverPause.until > Date.now())) {
        setClock(Date.now()); setPause(serverPause); setError(null); setPassword("");
      } else setError(getErrorMessage(err, "We could not sign you in. Check your details and try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const onPasskeySubmit = async () => {
    if (submitting || passkeySubmitting) return;
    setPasskeySubmitting(true);
    setError(null);
    try {
      const challenge = await signInWithPasskey();
      if (challenge) { setPassword(""); setChallengeId(challenge.challengeId); setMfaMethod(challenge.method); setPhoneMasked(challenge.phoneMasked); setBackup(false); setAuthCode(""); }
    } catch (err) {
      setError(formatPasskeyError(err, "Passkey sign-in failed. Use password, then add a passkey from Security."));
    } finally {
      setPasskeySubmitting(false);
    }
  };

  if (mode === "forgot") return <ForgotPasswordScreen initialEmail={email} onBack={() => { setMode("login"); setPassword(""); setError(null); }} />;

  if (mode === "register") {
    return <RegisterOwnerScreen onBackToSignIn={() => setMode("login")} />;
  }

  if (challengeId) {
    const resetVerification = () => {
      setChallengeId(null);
      setAuthCode("");
      setBackup(false);
      setError(null);
    };
    return <SafeScreen contentStyle={styles.content}>
      <View style={styles.card}>
        <AppText variant="title" weight="bold">Verify your sign-in</AppText>
        <AppText variant="bodySmall" tone="muted">{mfaMethod === "SMS" ? (phoneMasked ? `Enter the SMS code sent to ${phoneMasked}.` : "Enter the SMS code sent to your registered phone.") : backup ? "Enter one of your saved recovery codes." : "Enter the six-digit code from your authenticator app."}</AppText>
        <View style={styles.form}>
          <AppInput label={mfaMethod === "SMS" ? "SMS code *" : backup ? "Recovery code *" : "Authenticator code *"} value={authCode} editable={!submitting}
            keyboardType={backup ? "default" : "number-pad"} autoCapitalize="none" error={error ?? undefined}
            maxLength={backup ? 40 : 6} onChangeText={(value) => setAuthCode(backup ? value : value.replace(/\D/g, ""))} />
          <AppButton title="Verify sign-in" loading={submitting} disabled={backup ? !authCode.trim() : authCode.length !== 6}
            onPress={async () => {
              if (submitting) return;
              setSubmitting(true);
              setError(null);
              try {
                await confirmAuthenticatorSignIn(challengeId, authCode.trim(), backup);
              } catch (failure) {
                const code = ((failure as ApiError)?.payload as { code?: string } | undefined)?.code;
                if (code === "MFA_EXPIRED" || code === "MFA_ACCOUNT_CHANGED") resetVerification();
                setError(getErrorMessage(failure, "Could not verify this sign-in."));
                setAuthCode("");
              } finally {
                setSubmitting(false);
              }
            }} />
          {mfaMethod === "TOTP" ? <AppButton title={backup ? "Use authenticator code" : "Use recovery code"} variant="secondary" disabled={submitting}
            onPress={() => { setBackup(!backup); setAuthCode(""); setError(null); }} /> : null}
          <AppButton title="Back to sign-in" variant="ghost" disabled={submitting} onPress={resetVerification} />
        </View>
      </View>
    </SafeScreen>;
  }

  return (
    <SafeScreen contentStyle={styles.content}>
      <View style={styles.brandRow}>
        <View style={styles.logoFrame}>
          <Image source={require("../../assets/partners-logo.png")} accessibilityLabel="NoLSAF Partners" style={styles.partnerLogo} resizeMode="contain" />
        </View>
        <AppText variant="bodySmall" tone="muted" style={styles.brandSubtitle}>
          Partner Workspace
        </AppText>
      </View>

      <View style={styles.card}>
        <AppText variant="title" weight="bold" style={{ textAlign: "center" }}>Sign in</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.intro}>
          Access your bookings, listings and earnings.
        </AppText>
        {sessionError ? <AppText variant="bodySmall" tone="warning" accessibilityRole="alert" style={{ textAlign: "center", lineHeight: 21 }}>{sessionError}</AppText> : null}
        {paused ? <LoginPauseCard remaining={remaining} total={pause?.totalSeconds ?? 0}
          onReset={() => { setPassword(""); setError(null); setMode("forgot"); }}
          onRetry={() => { setPause(null); setError(null); }} /> : <View style={styles.form}>
          {passkeyAvailable ? (
            <View style={styles.passkeySection}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign in with passkey"
                accessibilityState={{ disabled: submitting || passkeySubmitting, busy: passkeySubmitting }}
                disabled={submitting || passkeySubmitting}
                onPress={onPasskeySubmit}
                style={({ pressed }) => [styles.passkeyButton, { opacity: submitting ? 0.5 : pressed ? 0.8 : 1 }]}
              >
                {passkeySubmitting ? <ActivityIndicator color={colors.white} size="small" /> : <Fingerprint color={colors.white} size={24} />}
              </Pressable>
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <AppText variant="caption" tone="muted" style={styles.dividerLabel}>or</AppText>
                <View style={styles.dividerLine} />
              </View>
            </View>
          ) : null}
          <AppInput
            label="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
          />
          <AppInput
            label="Password"
            secureTextEntry
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            placeholder="Your password"
            value={password}
            onChangeText={setPassword}
            error={error ?? undefined}
          />
          <Pressable accessibilityRole="button" disabled={submitting || passkeySubmitting} hitSlop={8} style={{ alignSelf: "flex-end" }} onPress={() => { setPassword(""); setError(null); setMode("forgot"); }}>
            <AppText variant="bodySmall" weight="semiBold" tone="primary">Forgot password?</AppText>
          </Pressable>
          <AppButton
            title="Sign in"
            loading={submitting}
            disabled={passkeySubmitting}
            onPress={onSubmit}
            style={passkeyAvailable ? styles.submitNeutral : undefined}
          />
          <View style={styles.registerRow}>
            <AppText variant="bodySmall" tone="muted">Own a property?</AppText>
            <Pressable accessibilityRole="button" onPress={() => setMode("register")} hitSlop={8}>
              <AppText variant="bodySmall" weight="bold" tone="primary">Register as owner</AppText>
            </Pressable>
          </View>
        </View>}
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing[5],
    justifyContent: "center"
  },
  brandRow: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3]
  },
  logoFrame: {
    width: 76,
    height: 80,
    overflow: "hidden"
  },
  // Display the supplied artwork without its large outer whitespace.
  partnerLogo: {
    position: "absolute",
    width: 144,
    height: 144,
    left: -35,
    top: -29
  },
  brandSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center"
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[5],
    gap: spacing[2]
  },
  intro: {
    marginTop: spacing[1]
  },
  form: {
    marginTop: spacing[2],
    gap: spacing[3]
  },
  passkeySection: {
    gap: spacing[2],
    paddingTop: spacing[1]
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border
  },
  dividerLabel: {
    lineHeight: 16
  },
  passkeyButton: {
    alignSelf: "center",
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },
  // When the passkey button holds the brand color, the form submit steps back
  // to neutral ink so the screen keeps a single accent action.
  submitNeutral: {
    backgroundColor: colors.ink,
    borderColor: colors.ink
  },
  registerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[1]
  }
});
