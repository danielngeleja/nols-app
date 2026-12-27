import * as Clipboard from "expo-clipboard";
import { ChevronRight, Copy, FileKey, Hash, Home, KeyRound, QrCode, ShieldOff, Smartphone, WifiOff, type LucideIcon } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";

import { AppButton, AppInput, AppText, AuthSteps, BackupCodesPanel, LoadProblem, PageLoading } from "../components";
import { ActionSheet } from "../components/ActionSheet";
import { CodeBoxes } from "../components/CodeBoxes";
import { getErrorMessage } from "../lib/apiClient";
import { backupCodeInput } from "../lib/backupCode";
import { useSecureScreen } from "../lib/secureScreen";
import { colors, radius, spacing } from "../theme";
import { Account2faStatus, disableAccountSms2fa, fetchAccount2faStatus, provisionAccountTotp, regenerateBackupCodes, sendAccountSms2faCode, updateAccount2fa } from "./authApi";
import { useAuth } from "./AuthProvider";

const PICTURE = [KeyRound, Smartphone, Home];
const PICTURE_NAMES = ["Password", "Code", "You are in"];
const SETUP = [Smartphone, Hash, FileKey];
const SETUP_NAMES = ["Add", "Code", "Save"];
const digits = (value: string) => value.replace(/\D/g, "").slice(0, 6);

type Key = { secret: string; qr: string | null; link: string | null };

/** Two-step sign-in: a code from the person's own phone after the password. */
export function TwoStepPanel() {
  useSecureScreen();
  const { token, refreshProfile, replaceSession } = useAuth();
  const [status, setStatus] = useState<Account2faStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState<Key | null>(null);
  const [step, setStep] = useState(0);
  const [showQr, setShowQr] = useState(false);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(null);
  const [sheet, setSheet] = useState<"codes" | "off" | "sms" | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try {
      setStatus(await fetchAccount2faStatus(token));
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function start() {
    if (!token || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const made = await provisionAccountTotp(token);
      if (!made.secret) throw new Error("Could not start. Please try again.");
      setKey({ secret: made.secret, qr: made.qr || null, link: made.otpauth || null });
      setStep(0);
      setShowQr(false);
      setCode("");
    } catch (error) {
      setNote({ text: getErrorMessage(error, "Could not start. Please try again."), good: false });
    } finally {
      setBusy(false);
    }
  }

  async function check(value: string) {
    if (!token || !key || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const answer = await updateAccount2fa(token, { action: "enable", code: value, secret: key.secret });
      // It is on from here: show the codes first, whatever happens next.
      setCodes(answer.backupCodes || []);
      setStatus({ totpEnabled: true });
      setKey(null);
      setCode("");
      if (answer.token) {
        // The session that turned it on is no longer accepted; switch to the one the server sent.
        await replaceSession(answer.token).catch(() => setNote({ text: "It is on. Save your codes, then open NoLSAF again.", good: true }));
      } else {
        setNote({ text: "It is on. Save your codes, then sign in again.", good: true });
      }
    } catch (error) {
      setNote({ text: getErrorMessage(error, "That code did not work. Use the newest one."), good: false });
    } finally {
      setBusy(false);
    }
  }

  async function openApp() {
    try {
      if (!key?.link) throw new Error();
      await Linking.openURL(key.link);
      setNote(null);
      setStep(1);
    } catch {
      setNote({ text: "No authenticator app found. Install one, such as Google Authenticator, or copy the key.", good: false });
    }
  }

  async function copyKey() {
    if (!key) return;
    try {
      await Clipboard.setStringAsync(key.secret);
      setNote({ text: "Key copied. Add it in your authenticator app.", good: true });
      setStep(1);
    } catch {
      setNote({ text: "Could not copy the key.", good: false });
    }
  }

  if (!status) {
    return failed ? <LoadProblem what="Two-step verification" onRetry={load} /> : <View style={styles.loading}><PageLoading label="Loading two-step verification" /></View>;
  }

  const said = note ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone={note.good ? "success" : "warning"} style={styles.center}>{note.text}</AppText> : null;

  if (codes.length) {
    return (
      <View style={styles.root}>
        <AuthSteps icons={SETUP} names={SETUP_NAMES} at={2} label="Last step, save your backup codes" />
        {said}
        <BackupCodesPanel codes={codes} onDone={() => { setCodes([]); setNote(null); }} />
      </View>
    );
  }

  if (key) {
    return (
      <View style={styles.root}>
        <AuthSteps icons={SETUP} names={SETUP_NAMES} at={step} label={`Step ${step + 1} of 3`} onBackTo={(to) => { setStep(to); setNote(null); }} />
        {step === 0 ? (
          <>
            <Words title="Add NoLSAF to your authenticator" text="The app on your phone then makes a new code every 30 seconds." />
            {showQr && key.qr ? (
              <>
                <Image accessibilityLabel="Code to scan with the other phone" source={{ uri: key.qr }} style={styles.qr} />
                <AppButton title="I have scanned it" onPress={() => { setStep(1); setNote(null); }} />
              </>
            ) : (
              <AppButton title="Open my authenticator app" onPress={() => void openApp()} />
            )}
            <View>
              <Row Icon={Copy} text="Copy the key instead" onPress={() => void copyKey()} />
              {key.qr ? <Row Icon={showQr ? Smartphone : QrCode} text={showQr ? "It is on this phone" : "It is on another phone"} onPress={() => setShowQr(!showQr)} line /> : null}
            </View>
            {said}
          </>
        ) : (
          <>
            <Words title="Enter the 6 digits" text="From NoLSAF in your authenticator app." />
            <CodeBoxes value={code} onChange={(value) => { setCode(digits(value)); setNote(null); }} onComplete={(value) => void check(value)} error={Boolean(note && !note.good)} editable={!busy} />
            {said}
            {busy || (note && !note.good && code.length === 6) ? <AppButton title="Try again" loading={busy} onPress={() => void check(code)} /> : null}
          </>
        )}
      </View>
    );
  }

  const on = Boolean(status.totpEnabled || status.smsEnabled);
  return (
    <View style={styles.root}>
      <AuthSteps icons={PICTURE} names={PICTURE_NAMES} at={on ? 3 : 0} label="Your password, then a code from your phone, then you are in" />
      <Words
        title={on ? "Two steps protect you" : "Add a second step"}
        text={on ? (status.totpEnabled ? "Your password, then a code from your authenticator." : "Your password, then a code by SMS.") : "Even with your password, nobody gets in without your phone."}
      />
      {on ? (
        status.totpEnabled ? (
          <View>
            <Row Icon={FileKey} text="Get new backup codes" onPress={() => { setNote(null); setSheet("codes"); }} />
            <Row Icon={ShieldOff} text="Turn it off" onPress={() => { setNote(null); setSheet("off"); }} line />
          </View>
        ) : status.smsEnabled ? (
          <View>
            <Row Icon={ShieldOff} text="Turn it off" onPress={() => { setNote(null); setSheet("sms"); }} />
          </View>
        ) : null
      ) : (
        <View>
          <Row Icon={Smartphone} text="Uses a free app, such as Google Authenticator" />
          <Row Icon={WifiOff} text="The codes work without internet" line />
        </View>
      )}
      {said}
      {on ? null : <AppButton title="Turn it on" loading={busy} onPress={() => void start()} />}

      {sheet === "sms" && token ? (
        <SmsOffSheet
          onClose={() => setSheet(null)}
          sendCode={async () => (await sendAccountSms2faCode(token)).data?.phoneMasked || null}
          turnOff={async (value) => {
            await disableAccountSms2fa(token, value);
            setStatus({ totpEnabled: false, smsEnabled: false });
            setNote({ text: "Two-step verification is off.", good: true });
            void refreshProfile().catch(() => undefined);
            setSheet(null);
          }}
        />
      ) : null}

      {(sheet === "codes" || sheet === "off") && token ? (
        <CodeSheet
          kind={sheet}
          onClose={() => setSheet(null)}
          send={async (value) => {
            if (sheet === "codes") {
              const fresh = await regenerateBackupCodes(token, value);
              if (!fresh.length) throw new Error("Could not make new codes. Please try again.");
              setCodes(fresh);
              setNote({ text: "New codes are ready. The old ones no longer work.", good: true });
            } else {
              await updateAccount2fa(token, { action: "disable", code: value });
              setStatus({ totpEnabled: false, smsEnabled: false });
              setNote({ text: "Two-step verification is off.", good: true });
              void refreshProfile().catch(() => undefined);
            }
            setSheet(null);
          }}
        />
      ) : null}
    </View>
  );
}

/** Asks for the code of the moment before anything about the second step changes. */
function CodeSheet({ kind, send, onClose }: { kind: "codes" | "off"; send: (code: string) => Promise<void>; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const off = kind === "off";
  const full = backup ? code.length === 9 : code.length === 6;

  async function go(value: string) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await send(value);
    } catch (error) {
      setProblem(getErrorMessage(error, "That code did not work. Use the newest one."));
      setBusy(false);
    }
  }

  return (
    <ActionSheet title={off ? "Turn off two-step verification?" : "Get new backup codes"} busy={busy} onClose={onClose}>
      <View style={styles.sheet}>
        <AppText variant="bodySmall" tone="muted">
          {off ? "Your password alone will open your account." : "New codes replace all your old ones."} {backup ? "Enter one of your backup codes." : "Enter the code in your authenticator app."}
        </AppText>
        {backup ? (
          <AppInput label="Backup code" value={code} onChangeText={(value) => { setCode(backupCodeInput(value)); setProblem(null); }} autoCapitalize="characters" autoCorrect={false} placeholder="XXXX-XXXX" maxLength={9} />
        ) : (
          // Turning it off waits for the button; new codes come by themselves.
          <CodeBoxes value={code} onChange={(value) => { setCode(digits(value)); setProblem(null); }} onComplete={off ? undefined : (value) => void go(value)} error={Boolean(problem)} editable={!busy} />
        )}
        {problem ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone="warning">{problem}</AppText> : null}
        <AppButton title={off ? "Turn off" : "Get new codes"} loading={busy} disabled={!full} onPress={() => void go(code)} />
        {off ? <AppButton title={backup ? "Use the authenticator app" : "Use a backup code"} variant="ghost" disabled={busy} onPress={() => { setBackup(!backup); setCode(""); setProblem(null); }} /> : null}
      </View>
    </ActionSheet>
  );
}

/** SMS verification is turned off with a code sent to the phone on the account, never with the password alone. */
function SmsOffSheet({ sendCode, turnOff, onClose }: { sendCode: () => Promise<string | null>; turnOff: (code: string) => Promise<void>; onClose: () => void }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setCode("");
    try {
      setPhone(await sendCode());
      setSent(true);
    } catch (error) {
      setProblem(getErrorMessage(error, "Could not send the code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function go() {
    if (busy || code.length !== 6) return;
    setBusy(true);
    setProblem(null);
    try {
      await turnOff(code);
    } catch (error) {
      setProblem(getErrorMessage(error, "That code did not work. Use the newest one."));
      setBusy(false);
    }
  }

  return (
    <ActionSheet title="Turn off two-step verification?" busy={busy} onClose={onClose}>
      <View style={styles.sheet}>
        <AppText variant="bodySmall" tone="muted">
          Your password alone will open your account. {sent ? `Enter the code sent to ${phone || "your phone"}.` : "We send a code to your phone first."}
        </AppText>
        {sent ? <CodeBoxes value={code} onChange={(value) => { setCode(digits(value)); setProblem(null); }} error={Boolean(problem)} editable={!busy} /> : null}
        {problem ? <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold" tone="warning">{problem}</AppText> : null}
        {sent ? (
          <>
            <AppButton title="Turn off" loading={busy} disabled={code.length !== 6} onPress={() => void go()} />
            <AppButton title="Send a new code" variant="ghost" disabled={busy} onPress={() => void send()} />
          </>
        ) : (
          <AppButton title="Send the code" loading={busy} onPress={() => void send()} />
        )}
      </View>
    </ActionSheet>
  );
}

function Words({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.words}>
      <AppText variant="title" weight="bold" style={styles.center}>{title}</AppText>
      <AppText variant="bodySmall" tone="muted" style={styles.center}>{text}</AppText>
    </View>
  );
}

function Row({ Icon, text, onPress, line }: { Icon: LucideIcon; text: string; onPress?: () => void; line?: boolean }) {
  return (
    <Pressable accessible accessibilityRole={onPress ? "button" : "text"} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.row, line && styles.line, pressed && styles.pressed]}>
      <Icon color={colors.primary} size={19} />
      <AppText variant="bodySmall" weight={onPress ? "semiBold" : "regular"} style={styles.flex}>{text}</AppText>
      {onPress ? <ChevronRight color={colors.mutedText} size={18} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing[5], paddingTop: spacing[2] },
  loading: { paddingVertical: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  words: { gap: spacing[1] },
  row: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  pressed: { opacity: 0.55 },
  qr: { width: 190, height: 190, alignSelf: "center", borderRadius: radius.sm },
  sheet: { gap: spacing[4] }
});
