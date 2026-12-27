import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Check, CheckCircle2, MessageSquare, Phone, UserRound } from "lucide-react-native";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { completeOtpProfile, sendOtp, verifyOtp } from "../auth/authApi";
import { OtpChannel } from "../auth/types";
import { AppButton, AppInput, AppText, AuthScreen, CodeStep, ContactField, PasswordNeeds, passwordNeeds, PhoneNumberField } from "../components";
import { useSecureScreen } from "../lib/secureScreen";
import { DEFAULT_PHONE_COUNTRY_CODE, isPhoneLengthValid } from "../lib/phone";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "Register">;
type Step = "contact" | "otp" | "profile";

const RESEND_COOLDOWN_SEC = 60;
const STEPS = [Phone, MessageSquare, UserRound];
const EMAIL_RE = /^\S+@\S+\.\S{2,}$/;

function maskDestination(channel: OtpChannel, value: string) {
  if (channel === "PHONE") {
    return value.length > 4 ? `••••••${value.slice(-4)}` : value;
  }
  const [local, domain] = value.split("@");
  if (!domain) return value;
  return `${local.slice(0, 2)}•••@${domain}`;
}

export function RegisterScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { completeOtpSignIn } = useAuth();
  const referralCode = route.params?.ref;

  const [step, setStep] = useState<Step>("contact");
  const [channel, setChannel] = useState<OtpChannel>("PHONE");
  const [countryCode, setCountryCode] = useState(DEFAULT_PHONE_COUNTRY_CODE);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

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
  const contactValid = channel === "PHONE" ? isPhoneLengthValid(phone, countryCode) : EMAIL_RE.test(email.trim());

  async function sendCode(resend = false) {
    if (loading || (resend && resendIn > 0)) return;
    if (!contactValid) {
      setError(channel === "PHONE" ? "Enter a valid phone number." : "Enter a valid email address.");
      return;
    }
    if (!agreed) {
      setError("Tick the box to agree to the Terms and Privacy Policy.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await sendOtp(destination, "CUSTOMER");
      startResendCooldown();
      if (!resend) {
        setCode("");
        setStep("otp");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the code. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function verifyCode(value = code) {
    if (loading) return;
    if (value.trim().length !== 6) {
      setError("Enter all 6 digits of the code.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await verifyOtp(destination, value.trim(), "CUSTOMER");
      if (!res.token) {
        throw new Error(res.message || res.error || "Verification failed. Try again.");
      }
      setSessionToken(res.token);
      setError(null);
      setStep("profile");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed. Try again.");
    } finally {
      setLoading(false);
    }
  }

  const needs = passwordNeeds(password);
  const emailValid = EMAIL_RE.test(email.trim());
  const phoneValid = isPhoneLengthValid(phone, countryCode);
  const profileValid = name.trim().length >= 2 && emailValid && phoneValid && needs.length === 0;

  async function finishProfile() {
    if (loading || !sessionToken) return;
    if (!profileValid) {
      setError(
        name.trim().length < 2
          ? "Enter your full name."
          : !emailValid
            ? "Enter a valid email address."
            : !phoneValid
              ? "Enter a valid phone number."
              : "Your password still needs: " + needs.join(", ") + "."
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const completed = await completeOtpProfile(sessionToken, {
        name: name.trim(),
        password,
        email: email.trim().toLowerCase(),
        phone: `${countryCode}${phone.trim()}`,
        ...(referralCode ? { referralCode } : {})
      });
      if (completed.user?.registrationStatus !== "COMPLETE") {
        throw new Error("Your profile is still incomplete. Check your name, email and phone, then try again.");
      }
      await completeOtpSignIn(sessionToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not finish your account. Try again.");
      setLoading(false);
    }
  }

  const at = step === "contact" ? 0 : step === "otp" ? 1 : 2;
  const heading =
    step === "contact"
      ? { title: "Join NoLSAF", subtitle: undefined }
      : step === "otp"
        ? { title: "Enter the code", subtitle: `Sent to ${maskDestination(channel, destinationValue)}` }
        : { title: "Almost done", subtitle: undefined };

  const handleBack = () => {
    setError(null);
    if (step === "contact") navigation.goBack();
    else if (step === "otp") setStep("contact");
    else setStep("otp");
  };

  const errorLine = error ? (
    <AppText variant="bodySmall" tone="danger">
      {error}
    </AppText>
  ) : null;

  return (
    <AuthScreen
      title={heading.title}
      subtitle={heading.subtitle}
      onBack={handleBack}
      steps={{ icons: STEPS, at, label: `Step ${at + 1} of 3` }}
      footer={
        step === "contact" ? (
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate("Login")} style={styles.centerRow}>
            <AppText variant="bodySmall" tone="muted">
              Have an account?{" "}
            </AppText>
            <AppText variant="bodySmall" tone="primary" weight="bold">
              Sign in
            </AppText>
          </Pressable>
        ) : undefined
      }
    >
      {referralCode ? (
        <View style={styles.inviteNote}>
          <CheckCircle2 color={colors.primary} size={15} />
          <AppText variant="caption" weight="semiBold" tone="primary">
            You were invited by a friend
          </AppText>
        </View>
      ) : null}

      {step === "contact" ? (
        <>
          <ContactField
            channel={channel}
            onChannel={(next) => { setChannel(next); setError(null); }}
            countryCode={countryCode}
            onCountryCode={setCountryCode}
            phone={phone}
            onPhone={(value) => { setPhone(value); setError(null); }}
            email={email}
            onEmail={(value) => { setEmail(value); setError(null); }}
            problem={error}
            busy={loading}
            onGo={() => void sendCode(false)}
          />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} onPress={() => { setAgreed(!agreed); setError(null); }} style={styles.agreeRow}>
            <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
              {agreed ? <Check color={colors.white} size={14} /> : null}
            </View>
            <AppText variant="label" tone="muted">
              I agree to the{" "}
              <AppText variant="label" weight="semiBold" tone="primary" accessibilityRole="link" onPress={() => openPage("/terms")}>Terms</AppText> and{" "}
              <AppText variant="label" weight="semiBold" tone="primary" accessibilityRole="link" onPress={() => openPage("/privacy")}>Privacy</AppText>
            </AppText>
          </Pressable>
        </>
      ) : null}

      {step === "otp" ? (
        <>
          <CodeStep
            code={code}
            onCode={(next) => {
              setCode(next);
              if (error) setError(null);
            }}
            onCheck={(next) => void verifyCode(next)}
            problem={error}
            busy={loading}
            waitFor={resendIn}
            onResend={() => void sendCode(true)}
            other={
              <Pressable accessibilityRole="button" hitSlop={8} disabled={loading} onPress={() => { setError(null); setStep("contact"); }} style={styles.link}>
                <AppText variant="bodySmall" tone="primary" weight="semiBold">{channel === "PHONE" ? "Change number" : "Change email"}</AppText>
              </Pressable>
            }
          />
        </>
      ) : null}

      {step === "profile" ? (
        <>
          {/* The contact just verified: shown, never asked again. */}
          <View style={styles.proved}>
            <Check color={colors.primary} size={17} strokeWidth={2.6} />
            <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>{destinationValue}</AppText>
          </View>

          <AppInput label="Full name" value={name} onChangeText={setName} placeholder="Your full name" textContentType="name" autoComplete="name" />
          {channel === "PHONE" ? (
            <AppInput
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              error={email.trim().length >= 5 && !emailValid ? "Check the email address." : undefined}
            />
          ) : (
            <PhoneNumberField
              label="Phone number"
              countryCode={countryCode}
              onCountryCodeChange={setCountryCode}
              value={phone}
              onChangeText={setPhone}
            />
          )}

          <View style={styles.passwordBlock}>
            <AppInput
              label="Password"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              placeholder="8 to 12 characters"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
            />
            <PasswordNeeds password={password} />
          </View>

          {errorLine}
          <AppButton title="Create account" loading={loading} onPress={finishProfile} />
        </>
      ) : null}
    </AuthScreen>
  );
}

function openPage(path: string) {
  void WebBrowser.openBrowserAsync(`${webOrigin()}${path}`).catch(() => undefined);
}

const styles = StyleSheet.create({
  centerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center"
  },
  inviteNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    alignSelf: "center",
    borderRadius: radius.sm,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: 6
  },
  agreeRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2]
  },
  checkbox: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  link: { minHeight: 40, justifyContent: "center" },
  proved: { alignSelf: "center", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: spacing[2] },
  passwordBlock: { gap: spacing[2] }
});
