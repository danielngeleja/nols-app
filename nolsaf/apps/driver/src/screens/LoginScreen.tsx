import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ApiError, AppButton, AppInput, AppText, colors, formatPasskeyError, nativePasskeysSupported, NolsafLogoMark, SafeScreen, spacing } from "@nolsaf/native-ui";
import { Ban, Fingerprint } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { loginPauseFromError, loginPauseRemaining, type LoginPause } from "../auth/loginPause";
import { env } from "../lib/env";
import { RootStackParamList } from "../navigation/types";
import { LoginPauseCard } from "./LoginPauseCard";

type Props = NativeStackScreenProps<RootStackParamList, "Login">;

type BlockedAccount = { status?: "SUSPENDED" | "TERMINATED"; reason?: string; nextSteps?: string; payoutMessage?: string; caseRef?: string };

function blockedAccountFromError(error: unknown): BlockedAccount | null {
  const failure = error as ApiError | undefined;
  const payload = failure?.payload as { code?: string; blockedAccount?: BlockedAccount } | undefined;
  return failure?.status === 403 && payload?.code === "ACCOUNT_SUSPENDED" ? payload.blockedAccount ?? {} : null;
}

export function LoginScreen({ navigation }: Props) {
  const { signIn, signInWithPasskey, error: authError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  // Hidden entirely when the build/platform cannot do passkeys, so nobody
  // ever sees a button that cannot work (web, Expo Go, old builds).
  const passkeyAvailable = useMemo(() => nativePasskeysSupported(), []);
  const [pause, setPause] = useState<LoginPause | null>(null);
  const [clock, setClock] = useState(Date.now());
  const [blockedAccount, setBlockedAccount] = useState<BlockedAccount | null>(null);
  const remaining = loginPauseRemaining(pause, clock);
  const paused = pause != null && (remaining == null || remaining > 0);

  useEffect(() => {
    if (!pause?.until) return;
    const tick = () => {
      const now = Date.now();
      setClock(now);
      if (now >= pause.until!) setPause(null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") tick(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [pause]);

  const combinedError = error || authError;

  async function submit() {
    if (loading || passkeyLoading || paused || blockedAccount) return;
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      const serverPause = loginPauseFromError(e);
      const serverBlock = blockedAccountFromError(e);
      if (serverPause && (serverPause.until == null || serverPause.until > Date.now())) {
        setClock(Date.now()); setPause(serverPause); setPassword(""); setError(null);
      } else if (serverBlock) {
        setBlockedAccount(serverBlock); setPassword(""); setError(null);
      } else {
        setError(e instanceof Error ? e.message : "Login failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function submitPasskey() {
    if (passkeyLoading || loading || paused || blockedAccount) return;
    setPasskeyLoading(true);
    setError(null);
    try {
      await signInWithPasskey();
    } catch (e) {
      const serverPause = loginPauseFromError(e);
      const serverBlock = blockedAccountFromError(e);
      if (serverPause && (serverPause.until == null || serverPause.until > Date.now())) {
        setClock(Date.now()); setPause(serverPause); setPassword(""); setError(null);
      } else if (serverBlock) {
        setBlockedAccount(serverBlock); setPassword(""); setError(null);
      } else {
        setError(formatPasskeyError(e, "Passkey sign-in failed. Use your password, then add a passkey from Security."));
      }
    } finally {
      setPasskeyLoading(false);
    }
  }

  function openForgotPassword() {
    navigation.navigate("ForgotPassword");
  }

  function openDriverRegistration() {
    const baseUrl = env.appUrl.replace(/\/$/, "");
    void Linking.openURL(`${baseUrl}/account/register?role=driver`);
  }

  return (
    <SafeScreen contentStyle={styles.content}>
      <View style={styles.brandRow}>
        <View style={styles.logoMark}>
          <NolsafLogoMark color={colors.white} width={36} height={36} />
        </View>
        <AppText variant="bodySmall" tone="muted" style={styles.brandSubtitle}>Driver Workspace</AppText>
      </View>

      <View style={styles.card}>
        {blockedAccount ? (
          <View style={styles.blockedSection}>
            <View style={styles.blockedIcon}><Ban color={colors.danger} size={22} /></View>
            <AppText variant="titleSm" weight="bold" style={styles.heading}>
              {blockedAccount.status === "TERMINATED" ? "Driver access ended" : blockedAccount.status === "SUSPENDED" ? "Account temporarily suspended" : "Account access unavailable"}
            </AppText>
            <AppText variant="bodySmall" tone="muted" style={styles.heading}>
              {blockedAccount.status === "TERMINATED"
                ? "This driver account can no longer access NoLSAF. Contact support if you believe this is an error."
                : blockedAccount.status === "SUSPENDED"
                  ? "Your driver account is under review. Contact NoLSAF support if you believe this is an error."
                  : "Your driver account is suspended or inactive. Contact NoLSAF support for a review."}
            </AppText>
            {blockedAccount.reason ? <AppText variant="bodySmall" style={styles.blockedDetail}>{blockedAccount.reason}</AppText> : null}
            {blockedAccount.nextSteps ? <AppText variant="bodySmall" tone="muted" style={styles.heading}>{blockedAccount.nextSteps}</AppText> : null}
            {blockedAccount.caseRef ? <AppText variant="caption" tone="muted">Case reference: {blockedAccount.caseRef}</AppText> : null}
            {blockedAccount.status === "TERMINATED" && blockedAccount.payoutMessage ? <AppText variant="caption" tone="muted" style={styles.heading}>{blockedAccount.payoutMessage}</AppText> : null}
            <AppButton title="Contact support" onPress={() => void Linking.openURL("mailto:support@nolsaf.com")} />
            <AppButton title="Back to sign-in" variant="ghost" onPress={() => setBlockedAccount(null)} />
          </View>
        ) : <>
          <AppText variant="title" weight="bold" style={styles.heading}>Sign in</AppText>
          <AppText variant="bodySmall" tone="muted" style={styles.intro}>
            Manage trips, earnings and your driver profile.
          </AppText>
          {paused ? <LoginPauseCard remaining={remaining} total={pause?.totalSeconds ?? 0}
            onReset={() => { setPassword(""); setError(null); openForgotPassword(); }}
            onRetry={() => { setPause(null); setError(null); }} /> : <View style={styles.form}>
          {passkeyAvailable ? (
            <View style={styles.passkeySection}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign in with passkey"
                accessibilityState={{ disabled: loading || passkeyLoading, busy: passkeyLoading }}
                disabled={loading || passkeyLoading}
                onPress={submitPasskey}
                style={({ pressed }) => [styles.passkeyButton, { opacity: loading ? 0.5 : pressed ? 0.8 : 1 }]}
              >
                {passkeyLoading ? <ActivityIndicator color={colors.white} size="small" /> : <Fingerprint color={colors.white} size={24} />}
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
            placeholder="you@example.com"
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            value={email}
            onChangeText={setEmail}
          />
          <AppInput
            label="Password"
            placeholder="Your password"
            secureTextEntry
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
            error={error ?? undefined}
          />
          <Pressable accessibilityRole="button" disabled={loading || passkeyLoading} hitSlop={8} onPress={openForgotPassword} style={styles.forgotLink}>
            <AppText variant="bodySmall" weight="semiBold" tone="primary">Forgot password?</AppText>
          </Pressable>
          {combinedError && combinedError !== error ? (
            <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">
              {combinedError}
            </AppText>
          ) : null}
          <AppButton
            title="Sign in"
            loading={loading}
            disabled={passkeyLoading}
            onPress={submit}
            style={passkeyAvailable ? styles.submitNeutral : undefined}
          />
          <View style={styles.registerRow}>
            <AppText variant="bodySmall" tone="muted">New driver?</AppText>
            <Pressable accessibilityRole="link" onPress={openDriverRegistration} hitSlop={8}>
              <AppText variant="bodySmall" weight="bold" tone="primary">Register on NoLSAF</AppText>
            </Pressable>
          </View>
          </View>}
        </>}
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    justifyContent: "center",
    gap: spacing[5]
  },
  brandRow: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3]
  },
  logoMark: {
    width: 76,
    height: 76,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primaryDeep,
    shadowColor: colors.primaryDeep,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5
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
  heading: {
    textAlign: "center"
  },
  intro: {
    marginTop: spacing[1],
    textAlign: "center",
    lineHeight: 21
  },
  form: {
    marginTop: spacing[2],
    gap: spacing[3]
  },
  blockedSection: {
    marginTop: spacing[2],
    alignItems: "center",
    gap: spacing[3]
  },
  blockedIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDECEC"
  },
  blockedDetail: {
    alignSelf: "stretch",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#EEE5D6",
    backgroundColor: "#FFFCF7",
    padding: spacing[3],
    textAlign: "center"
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
  submitNeutral: {
    backgroundColor: colors.ink,
    borderColor: colors.ink
  },
  forgotLink: {
    alignSelf: "flex-end"
  },
  registerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[1]
  }
});
