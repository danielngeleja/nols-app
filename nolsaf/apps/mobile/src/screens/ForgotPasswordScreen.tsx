import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { KeyRound, MessageSquare, Phone } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { resetPassword, sendOtp, verifyOtp } from "../auth/authApi";
import { OtpChannel } from "../auth/types";
import { AppButton, AppInput, AppText, AuthScreen, CodeStep, ContactField, PasswordNeeds, passwordNeeds } from "../components";
import { useSecureScreen } from "../lib/secureScreen";
import { getErrorMessage } from "../lib/apiClient";
import { formatCooldown, getCooldownUntil } from "../lib/otpCooldown";
import { DEFAULT_PHONE_COUNTRY_CODE, isPhoneLengthValid } from "../lib/phone";
import { RootStackParamList } from "../navigation/types";
import { spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "ForgotPassword">;
type Step = "contact" | "otp" | "password" | "done";

const RESEND_COOLDOWN_SEC = 60;
const STEPS = [Phone, MessageSquare, KeyRound];

function maskDestination(channel: OtpChannel, value: string) {
  if (channel === "PHONE") {
    return value.length > 4 ? `••••••${value.slice(-4)}` : value;
  }
  const [local, domain] = value.split("@");
  if (!domain) return value;
  return `${local.slice(0, 2)}****@${domain}`;
}

export function ForgotPasswordScreen({ navigation }: Props) {
  useSecureScreen();
  const [step, setStep] = useState<Step>("contact");
  const [channel, setChannel] = useState<OtpChannel>("PHONE");
  const [countryCode, setCountryCode] = useState(DEFAULT_PHONE_COUNTRY_CODE);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (cooldownTimerRef.current) {
      clearInterval(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    if (!cooldownUntil) {
      setCooldownRemaining(0);
      return;
    }
    const tick = () => {
      const remaining = cooldownUntil - Date.now();
      if (remaining <= 0) {
        setCooldownRemaining(0);
        setCooldownUntil(null);
        setRateLimitMessage(null);
        if (cooldownTimerRef.current) {
          clearInterval(cooldownTimerRef.current);
          cooldownTimerRef.current = null;
        }
        return;
      }
      setCooldownRemaining(remaining);
    };
    tick();
    cooldownTimerRef.current = setInterval(tick, 1000);
    return () => {
      if (cooldownTimerRef.current) {
        clearInterval(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
    };
  }, [cooldownUntil]);

  function startResendCooldown() {
    setResendIn(RESEND_COOLDOWN_SEC);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendIn((current) => {
        if (current <= 1 && timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        return Math.max(0, current - 1);
      });
    }, 1000);
  }

  const destination = channel === "PHONE" ? { phone: `${countryCode}${phone.trim()}` } : { email: email.trim().toLowerCase() };
  const destinationValue = channel === "PHONE" ? `${countryCode}${phone.trim()}` : email.trim().toLowerCase();
  const contactValid = channel === "PHONE" ? isPhoneLengthValid(phone, countryCode) : /^\S+@\S+\.\S{2,}$/.test(email.trim());

  async function sendCode(resend = false) {
    if (loading || (resend && resendIn > 0) || cooldownRemaining > 0) return;
    if (!contactValid) {
      setError(channel === "PHONE" ? "Enter a valid phone number." : "Enter a valid email address.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await sendOtp(destination, "RESET");
      setRateLimitMessage(null);
      setCooldownUntil(null);
      startResendCooldown();
      if (!resend) {
        setCode("");
        setStep("otp");
      }
    } catch (e) {
      const cooldown = getCooldownUntil(e);
      if (cooldown) {
        setRateLimitMessage(e instanceof Error ? e.message : "Too many OTP requests.");
        setCooldownUntil(cooldown);
      } else {
        setError(e instanceof Error ? e.message : "Could not send the code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(value = code) {
    if (loading || value.trim().length !== 6 || cooldownRemaining > 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await verifyOtp(destination, value.trim(), "RESET");
      if (!res.resetToken || !res.user?.id) {
        throw new Error(res.message || res.error || "Verification failed. Please try again.");
      }
      setResetToken(res.resetToken);
      setResetUserId(res.user.id);
      setError(null);
      setStep("password");
    } catch (e) {
      const cooldown = getCooldownUntil(e);
      if (cooldown) {
        setRateLimitMessage(e instanceof Error ? e.message : "Too many verification attempts.");
        setCooldownUntil(cooldown);
      } else {
        setError(e instanceof Error ? e.message : "Verification failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  const needs = passwordNeeds(password);

  async function submitNewPassword() {
    if (loading || !resetToken || !resetUserId) return;
    if (needs.length) {
      setError(`Your password still needs: ${needs.join(", ")}.`);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await resetPassword(resetUserId, resetToken, password);
      if (!res.ok) {
        throw new Error(res.message || res.error || "Could not reset your password. Please try again.");
      }
      setStep("done");
    } catch (e) {
      setError(getErrorMessage(e, "Could not reset your password. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  const at = step === "contact" ? 0 : step === "otp" ? 1 : step === "password" ? 2 : 3;
  const heading =
    step === "contact"
      ? { title: "Forgot your password?", subtitle: "We send a code to be sure it is you." }
      : step === "otp"
        ? { title: "Enter the code", subtitle: `Sent to ${maskDestination(channel, destinationValue)}` }
        : step === "password"
          ? { title: "Choose a new password", subtitle: undefined }
          : { title: "Your password is changed", subtitle: "Sign in with the new one." };
  const paused = cooldownRemaining > 0;
  const problem = rateLimitMessage && paused ? `${rateLimitMessage} Wait ${formatCooldown(cooldownRemaining)}.` : error;

  const handleBack = () => {
    setError(null);
    if (step === "otp") setStep("contact");
    else if (step === "password") setStep("otp");
    else navigation.goBack();
  };

  return (
    <AuthScreen title={heading.title} subtitle={heading.subtitle} onBack={handleBack} steps={{ icons: STEPS, at, label: at > 2 ? "All steps done" : `Step ${at + 1} of 3` }}>
      {step === "contact" ? (
        <ContactField
          channel={channel}
          onChannel={(next) => { setChannel(next); setError(null); }}
          countryCode={countryCode}
          onCountryCode={setCountryCode}
          phone={phone}
          onPhone={(value) => { setPhone(value); setError(null); }}
          email={email}
          onEmail={(value) => { setEmail(value); setError(null); }}
          problem={problem}
          busy={loading}
          disabled={paused}
          onGo={() => void sendCode(false)}
        />
      ) : step === "otp" ? (
        <CodeStep
          code={code}
          onCode={(next) => { setCode(next); setError(null); }}
          onCheck={(next) => void verifyCode(next)}
          problem={problem}
          busy={loading}
          waitFor={resendIn}
          paused={paused}
          onResend={() => void sendCode(true)}
          other={
            <Pressable accessibilityRole="button" hitSlop={8} disabled={loading} onPress={() => { setError(null); setStep("contact"); }} style={styles.link}>
              <AppText variant="bodySmall" tone="primary" weight="semiBold">{channel === "PHONE" ? "Change number" : "Change email"}</AppText>
            </Pressable>
          }
        />
      ) : step === "password" ? (
        <>
          <View style={styles.password}>
            <AppInput
              label="New password"
              secureTextEntry
              value={password}
              onChangeText={(value) => { setPassword(value); setError(null); }}
              placeholder="8 to 12 characters"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
              returnKeyType="go"
              onSubmitEditing={() => void submitNewPassword()}
            />
            <PasswordNeeds password={password} />
          </View>
          {error ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite" style={styles.center}>{error}</AppText> : null}
          <AppButton title="Save password" loading={loading} onPress={() => void submitNewPassword()} />
        </>
      ) : (
        <AppButton title="Sign in" onPress={() => navigation.replace("Login")} />
      )}
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  password: { gap: spacing[2] },
  center: { textAlign: "center" },
  link: { minHeight: 40, justifyContent: "center" }
});
