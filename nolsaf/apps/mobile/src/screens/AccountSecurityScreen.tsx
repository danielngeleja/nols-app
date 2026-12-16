import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  Fingerprint,
  History,
  KeyRound,
  LockKeyhole,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  Smartphone,
  Trash2
} from "lucide-react-native";
import { formatPasskeyError, registerNativePasskey } from "@nolsaf/native-ui";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import {
  AccountSession,
  LoginRecord,
  fetchAccountSessions,
  fetchLoginHistory,
  revokeAccountSession,
  revokeOtherAccountSessions
} from "../accountPreferences";
import {
  Account2faStatus,
  AccountPasskey,
  changeAccountPassword,
  deleteAccountPasskey,
  disableAccountSms2fa,
  fetchAccount2faStatus,
  fetchAccountPasskeys,
  provisionAccountTotp,
  regenerateBackupCodes,
  sendAccountSms2faCode,
  updateAccount2fa
} from "../auth/authApi";
import { AppButton, AppCard, AppInput, AppStack, AppText, BackupCodesPanel, SafeScreen, ScreenHeader } from "../components";
import { getErrorMessage } from "../lib/apiClient";
import { useSecureScreen } from "../lib/secureScreen";
import { useAppLock } from "../lock";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "AccountSecurity">;
type Mode = RootStackParamList["AccountSecurity"]["mode"];

function titleForMode(mode: Mode) {
  if (mode === "password") return "Password";
  if (mode === "passkeys") return "Passkeys";
  if (mode === "applock") return "App Lock";
  if (mode === "sessions") return "Active sessions";
  if (mode === "logins") return "Login history";
  return "2FA / MFA";
}

function fmtDateTime(value?: string | null) {
  if (!value) return "Time not recorded";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "Time not recorded"
    : d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Short device name from a user agent, e.g. "Chrome on Windows" or "NoLSAF app on Android". */
function deviceLabel(userAgent?: string | null) {
  const ua = String(userAgent || "");
  if (!ua) return "Unknown device";
  const os = /android/i.test(ua) ? "Android" : /iphone|ipad|ios/i.test(ua) ? "iOS" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : null;
  const app = /okhttp|expo|nolsaf|cfnetwork|darwin/i.test(ua)
    ? "NoLSAF app"
    : /edg\//i.test(ua) ? "Edge" : /chrome\//i.test(ua) ? "Chrome" : /firefox\//i.test(ua) ? "Firefox" : /safari\//i.test(ua) ? "Safari" : null;
  if (app && os) return `${app} on ${os}`;
  return app || os || "Unknown device";
}

/** The session id this app's token is bound to (the `sid` claim), so its own row is never offered for revoke. */
function currentSessionId(token?: string | null) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part || typeof globalThis.atob !== "function") return null;
    const json = globalThis.atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const sid = JSON.parse(json)?.sid;
    return typeof sid === "string" && sid ? sid : null;
  } catch {
    return null;
  }
}

function fmtDate(value?: string | null) {
  if (!value) return "Date not recorded";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Date not recorded" : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

export function AccountSecurityScreen({ route, navigation }: Props) {
  const mode = route.params.mode;
  useSecureScreen(mode === "2fa");
  return (
    <SafeScreen contentStyle={styles.screen}>
      <AppStack gap={4}>
        <ScreenHeader
          title={titleForMode(mode)}
          subtitle="Protect your NoLSAF account, payments, documents, and trip access."
          onBack={() => navigation.goBack()}
        />
        {mode === "password" ? <PasswordPanel /> : null}
        {mode === "passkeys" ? <PasskeysPanel /> : null}
        {mode === "2fa" ? <TwoFactorPanel /> : null}
        {mode === "applock" ? <AppLockPanel /> : null}
        {mode === "sessions" ? <SessionsPanel /> : null}
        {mode === "logins" ? <LoginHistoryPanel /> : null}
      </AppStack>
    </SafeScreen>
  );
}

function PasswordPanel() {
  const { token, signOut } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (!token) return;
    setError(null);
    setMessage(null);
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await changeAccountPassword(token, { currentPassword, newPassword });
      setMessage(res.message || "Password changed successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (res.data?.forceLogout) {
        Alert.alert("Password changed", "Please sign in again with your new password.");
        await signOut();
      }
    } catch (err) {
      setError(getErrorMessage(err, "Could not change password."));
    } finally {
      setLoading(false);
    }
  }

  const passwordChecks = [
    { label: "8 to 12 characters", ok: newPassword.length >= 8 && newPassword.length <= 12 },
    { label: "Uppercase and lowercase letters", ok: /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) },
    { label: "At least one number", ok: /\d/.test(newPassword) },
    { label: "At least one symbol", ok: /[^A-Za-z0-9]/.test(newPassword) },
    { label: "Confirmation matches", ok: Boolean(confirmPassword) && newPassword === confirmPassword }
  ];
  const canSubmit = currentPassword.length > 0 && passwordChecks.every((item) => item.ok);

  return (
    <>
      <SecurityHero Icon={KeyRound} title="Change password" text="Use a strong password that is different from recent passwords." />
      <AppCard>
        <AppStack gap={4}>
          <PasswordField label="Current password" value={currentPassword} onChangeText={setCurrentPassword} visible={showCurrent} onToggle={() => setShowCurrent((value) => !value)} />
          <PasswordField label="New password" value={newPassword} onChangeText={setNewPassword} visible={showNew} onToggle={() => setShowNew((value) => !value)} placeholder="8 to 12 characters" />
          {newPassword || confirmPassword ? <PasswordChecklist checks={passwordChecks} /> : null}
          <PasswordField label="Confirm new password" value={confirmPassword} onChangeText={setConfirmPassword} visible={showConfirm} onToggle={() => setShowConfirm((value) => !value)} />
          <View style={styles.noteBox}>
            <AlertTriangle color={colors.warning} size={16} />
            <AppText variant="caption" tone="muted" style={styles.flex}>
              NoLSAF limits password changes for account safety. After a successful change, another change may be delayed briefly.
            </AppText>
          </View>
          {error ? <AppText variant="bodySmall" tone="danger">{error}</AppText> : null}
          {message ? <AppText variant="bodySmall" tone="success">{message}</AppText> : null}
          <AppButton title="Update password" loading={loading} disabled={!canSubmit} onPress={submit} />
        </AppStack>
      </AppCard>
    </>
  );
}

function PasswordField({
  label,
  value,
  onChangeText,
  visible,
  onToggle,
  placeholder
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  visible: boolean;
  onToggle: () => void;
  placeholder?: string;
}) {
  return (
    <View style={styles.passwordWrap}>
      <AppText variant="label" weight="semiBold" tone="muted">
        {label}
      </AppText>
      <View style={styles.passwordInputRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          placeholder={placeholder}
          placeholderTextColor={colors.softText}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          style={styles.passwordInput}
        />
        <Pressable accessibilityRole="button" onPress={onToggle} style={styles.eyeButton}>
          {visible ? <EyeOff color={colors.primary} size={20} /> : <Eye color={colors.primary} size={20} />}
        </Pressable>
      </View>
    </View>
  );
}

function PasswordChecklist({ checks }: { checks: Array<{ label: string; ok: boolean }> }) {
  return (
    <View style={styles.ruleList}>
      {checks.map((item) => (
        <View key={item.label} style={styles.ruleRow}>
          <View style={[styles.ruleIcon, item.ok && styles.ruleIconOk]}>
            <CheckCircle2 color={item.ok ? colors.success : colors.softText} size={13} />
          </View>
          <AppText variant="caption" tone={item.ok ? "success" : "muted"} weight={item.ok ? "extraBold" : "regular"}>
            {item.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function PasskeysPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState<AccountPasskey[]>([]);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchAccountPasskeys(token);
      setItems(res.items || []);
    } catch {
      setMessage("Could not load passkeys right now.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    if (!token) return;
    try {
      await deleteAccountPasskey(token, id);
      setItems((current) => current.filter((item) => item.id !== id));
      setMessage("Passkey removed.");
    } catch (err) {
      Alert.alert("Passkeys", err instanceof Error ? err.message : "Could not remove this passkey.");
    }
  }

  async function addPasskey() {
    if (!token || registering) return;
    setRegistering(true);
    setMessage(null);
    try {
      const res = await registerNativePasskey("/api/account/security/passkeys", token);
      if (res.item) setItems((current) => [res.item!, ...current.filter((item) => item.id !== res.item!.id)]);
      setMessage("Passkey added.");
      await load();
    } catch (err) {
      Alert.alert("Passkeys", formatPasskeyError(err, "Could not add a passkey. Use password or OTP and try again."));
    } finally {
      setRegistering(false);
    }
  }

  return (
    <>
      <SecurityHero Icon={Fingerprint} title="Passkeys and biometrics" text="Use your device passkey to sign in without typing a password." />
      <AppCard>
        <AppStack gap={3}>
          <View style={styles.sectionHead}>
            <AppText variant="titleSm" weight="extraBold">Registered passkeys</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {!loading && !items.length ? (
            <View style={styles.emptyBox}>
              <Fingerprint color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="extraBold">No passkey registered</AppText>
              <AppText variant="caption" tone="muted">Add one on this device to enable faster sign-in.</AppText>
            </View>
          ) : null}
          {items.map((item) => (
            <View key={item.id} style={styles.passkeyRow}>
              <View style={styles.roundIcon}><Fingerprint color={colors.primary} size={16} /></View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="extraBold">{item.name || "Passkey"}</AppText>
                <AppText variant="caption" tone="muted">Created {fmtDate(item.createdAt)}</AppText>
              </View>
              <Pressable accessibilityRole="button" onPress={() => remove(item.id)} style={styles.iconButton}>
                <Trash2 color={colors.danger} size={17} />
              </Pressable>
            </View>
          ))}
          {message ? <AppText variant="bodySmall" tone="muted">{message}</AppText> : null}
          <AppButton title="Add passkey" loading={registering} onPress={addPasskey} icon={<Fingerprint color={colors.white} size={16} />} />
        </AppStack>
      </AppCard>
    </>
  );
}

function SessionsPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState<AccountSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const currentId = currentSessionId(token);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchAccountSessions(token));
    } catch (err) {
      setError(getErrorMessage(err, "Could not load your sessions."));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  function confirmRevoke(session: AccountSession) {
    Alert.alert("Sign out this device?", `${deviceLabel(session.userAgent)} will need to sign in again.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          if (!token) return;
          setBusy(session.id);
          try {
            await revokeAccountSession(token, session.id);
            setItems((current) => current.filter((item) => item.id !== session.id));
          } catch (err) {
            Alert.alert("Active sessions", getErrorMessage(err, "Could not sign out that device."));
          } finally {
            setBusy(null);
          }
        }
      }
    ]);
  }

  function confirmRevokeOthers() {
    Alert.alert("Sign out other devices?", "Every device except this one will need to sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out others",
        style: "destructive",
        onPress: async () => {
          if (!token) return;
          setBusy("others");
          try {
            await revokeOtherAccountSessions(token);
            await load();
          } catch (err) {
            Alert.alert("Active sessions", getErrorMessage(err, "Could not sign out other devices."));
          } finally {
            setBusy(null);
          }
        }
      }
    ]);
  }

  const others = items.filter((item) => item.id !== currentId);

  return (
    <>
      <SecurityHero Icon={MonitorSmartphone} title="Signed-in devices" text="Review where your account is open. Sign out any device you don't recognise." />
      <AppCard>
        <AppStack gap={3}>
          <View style={styles.sectionHead}>
            <AppText variant="titleSm" weight="extraBold">Active sessions</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {error ? <AppText variant="bodySmall" tone="danger">{error}</AppText> : null}
          {!loading && !error && !items.length ? (
            <View style={styles.emptyBox}>
              <MonitorSmartphone color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="extraBold">No other sessions</AppText>
              <AppText variant="caption" tone="muted">Only this device is signed in.</AppText>
            </View>
          ) : null}
          {items.map((item) => {
            const isCurrent = item.id === currentId;
            return (
              <View key={item.id} style={styles.passkeyRow}>
                <View style={[styles.roundIcon, isCurrent && styles.roundIconSuccess]}>
                  <Smartphone color={isCurrent ? colors.success : colors.primary} size={16} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>{deviceLabel(item.userAgent)}</AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {isCurrent ? "This device" : `Last active ${fmtDateTime(item.lastSeenAt || item.createdAt)}`}
                    {item.ip ? ` · ${item.ip}` : ""}
                  </AppText>
                </View>
                {isCurrent ? null : busy === item.id ? (
                  <ActivityIndicator color={colors.danger} />
                ) : (
                  <Pressable accessibilityRole="button" accessibilityLabel="Sign out this device" onPress={() => confirmRevoke(item)} style={styles.iconButton}>
                    <LogOut color={colors.danger} size={16} />
                  </Pressable>
                )}
              </View>
            );
          })}
          {others.length > 1 ? (
            <AppButton title="Sign out all other devices" variant="danger" loading={busy === "others"} onPress={confirmRevokeOthers} />
          ) : null}
        </AppStack>
      </AppCard>
    </>
  );
}

function LoginHistoryPanel() {
  const { token } = useAuth();
  const [items, setItems] = useState<LoginRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetchLoginHistory(token)
      .then(setItems)
      .catch((err) => setError(getErrorMessage(err, "Could not load your login history.")))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <>
      <SecurityHero Icon={History} title="Recent sign-ins" text="The last 50 sign-in events on your account. Change your password if one isn't yours." />
      <AppCard>
        <AppStack gap={3}>
          <View style={styles.sectionHead}>
            <AppText variant="titleSm" weight="extraBold">Login history</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {error ? <AppText variant="bodySmall" tone="danger">{error}</AppText> : null}
          {!loading && !error && !items.length ? (
            <View style={styles.emptyBox}>
              <History color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="extraBold">No sign-ins recorded yet</AppText>
            </View>
          ) : null}
          {items.map((item) => {
            const failed = item.success === false;
            const method = /Method: ([^\n]+)/.exec(item.details || "")?.[1];
            const event = /Event: ([^\n]+)/.exec(item.details || "")?.[1];
            const title = event === "logout" ? "Signed out" : failed ? "Failed sign-in" : "Signed in";
            return (
              <View key={item.id} style={styles.passkeyRow}>
                <View style={[styles.roundIcon, failed ? styles.roundIconDanger : styles.roundIconSuccess]}>
                  {failed ? <AlertTriangle color={colors.danger} size={16} /> : <CheckCircle2 color={colors.success} size={16} />}
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="extraBold" tone={failed ? "danger" : "default"}>
                    {title}
                    {method ? ` · ${method}` : ""}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {fmtDateTime(item.at)}
                    {item.platform ? ` · ${item.platform}` : ""}
                    {item.ip ? ` · ${item.ip}` : ""}
                  </AppText>
                </View>
              </View>
            );
          })}
        </AppStack>
      </AppCard>
    </>
  );
}

function TwoFactorPanel() {
  const { token, refreshProfile, replaceSession } = useAuth();
  const [status, setStatus] = useState<Account2faStatus | null>(null);
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenCode, setRegenCode] = useState("");
  const [smsDisableSent, setSmsDisableSent] = useState(false);
  const [smsDisableCode, setSmsDisableCode] = useState("");
  const [smsPhone, setSmsPhone] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setStatus(await fetchAccount2faStatus(token));
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startSetup() {
    if (!token) return;
    setLoading(true);
    setMessage(null);
    try {
      const res = await provisionAccountTotp(token);
      setSecret(res.secret || "");
      setQr(res.qr || null);
      setBackupCodes([]);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not start 2FA setup.");
    } finally {
      setLoading(false);
    }
  }

  async function verifySetup() {
    if (!token) return;
    setLoading(true);
    setMessage(null);
    try {
      const res = await updateAccount2fa(token, { action: "enable", code, secret });
      setBackupCodes(res.backupCodes || []);
      setCode("");
      if (res.token) {
        // The session that turned it on is no longer accepted; switch to the verified one the API returned.
        await replaceSession(res.token);
        setStatus(await fetchAccount2faStatus(res.token));
        setMessage("2FA enabled successfully.");
      } else {
        // Older API: this session stops working now, so do not reload anything
        // that would sign the person out before they save their codes.
        setStatus({ totpEnabled: true });
        setMessage("2FA enabled. Save your backup codes, then sign in again with your authenticator code.");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Invalid authenticator code.");
    } finally {
      setLoading(false);
    }
  }

  async function disable() {
    if (!token) return;
    setLoading(true);
    setMessage(null);
    try {
      await updateAccount2fa(token, { action: "disable", code });
      setMessage("2FA disabled.");
      setCode("");
      setSecret("");
      setQr(null);
      await refreshProfile();
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not disable 2FA.");
    } finally {
      setLoading(false);
    }
  }

  async function sendSmsDisableCode() {
    if (!token) return;
    setLoading(true);
    setMessage(null);
    try {
      const response = await sendAccountSms2faCode(token);
      setSmsPhone(response.data?.phoneMasked || null);
      setSmsDisableCode("");
      setSmsDisableSent(true);
      setMessage("A code was sent to your phone. Enter it to turn off SMS verification.");
    } catch (err) {
      setMessage(getErrorMessage(err, "Could not send the SMS code. Try again."));
    } finally {
      setLoading(false);
    }
  }

  async function disableSms() {
    if (!token || !/^\d{6}$/.test(smsDisableCode)) return;
    setLoading(true);
    setMessage(null);
    try {
      await disableAccountSms2fa(token, smsDisableCode);
      setSmsDisableSent(false);
      setSmsDisableCode("");
      setSmsPhone(null);
      await refreshProfile();
      await load();
      setMessage("SMS verification disabled.");
    } catch (err) {
      setMessage(getErrorMessage(err, "Could not turn off SMS verification. Try again."));
    } finally {
      setLoading(false);
    }
  }

  async function regenerate() {
    if (!token) return;
    setLoading(true);
    setMessage(null);
    try {
      const codes = await regenerateBackupCodes(token, regenCode);
      setBackupCodes(codes);
      setRegenCode("");
      setRegenOpen(false);
      setMessage("New backup codes are ready. The old ones no longer work.");
    } catch (err) {
      setMessage(getErrorMessage(err, "Enter the current 6-digit code from your authenticator app."));
    } finally {
      setLoading(false);
    }
  }

  const enabled = Boolean(status?.totpEnabled || status?.smsEnabled);
  const showingCodes = backupCodes.length > 0;
  return (
    <>
      <SecurityHero Icon={LockKeyhole} title="Two-factor authentication" text="Add an authenticator-code check before sensitive account access." />
      <AppCard>
        <AppStack gap={4}>
          <View style={styles.statusLine}>
            <View style={[styles.roundIcon, enabled && styles.roundIconSuccess]}>
              {enabled ? <CheckCircle2 color={colors.success} size={17} /> : <LockKeyhole color={colors.primary} size={17} />}
            </View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="extraBold">{enabled ? "2FA is active" : "2FA is not enabled"}</AppText>
              <AppText variant="caption" tone="muted">{enabled ? (status?.smsEnabled ? "SMS verification enabled." : "Authenticator app enabled.") : "Set up TOTP using Google Authenticator, 1Password, iCloud Keychain, or another authenticator."}</AppText>
            </View>
          </View>

          {!enabled && !secret ? (
            <AppButton title="Start authenticator setup" loading={loading} onPress={startSetup} icon={<Smartphone color={colors.white} size={16} />} />
          ) : null}

          {!enabled && secret ? (
            <AppStack gap={3}>
              {qr ? <Image source={{ uri: qr }} style={styles.qr} /> : null}
              <View style={styles.secretBox}>
                <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>Secret key</AppText>
                <AppText variant="bodySmall" weight="mono">{secret}</AppText>
              </View>
              <AppInput label="Authenticator code" value={code} onChangeText={setCode} keyboardType="number-pad" placeholder="6-digit code" maxLength={6} />
              <AppButton title="Verify and enable" loading={loading} onPress={verifySetup} />
            </AppStack>
          ) : null}

          {showingCodes ? <BackupCodesPanel codes={backupCodes} onDone={() => setBackupCodes([])} /> : null}

          {enabled && status?.totpEnabled && !showingCodes ? (
            <View style={styles.backupBox}>
              <AppText variant="bodySmall" weight="extraBold">Backup codes</AppText>
              <AppText variant="caption" tone="muted">
                Lost or used up your codes? New ones replace every old code. Confirm with the current code from your authenticator app.
              </AppText>
              {regenOpen ? (
                <AppStack gap={2}>
                  <AppInput
                    label="Current authenticator code"
                    value={regenCode}
                    onChangeText={(value) => setRegenCode(value.replace(/\D/g, "").slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    placeholder="6-digit code"
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                  />
                  <AppButton title="Generate new backup codes" loading={loading} disabled={regenCode.length !== 6} onPress={regenerate} />
                  <AppButton title="Cancel" variant="ghost" disabled={loading} onPress={() => { setRegenOpen(false); setRegenCode(""); }} />
                </AppStack>
              ) : (
                <AppButton title="Generate new backup codes" variant="secondary" onPress={() => { setRegenOpen(true); setMessage(null); }} />
              )}
            </View>
          ) : null}

          {status?.smsEnabled ? (
            <AppStack gap={3}>
              {smsDisableSent ? (
                <>
                  <AppText variant="caption" tone="muted">Enter the 6-digit code sent to {smsPhone || "your phone"}.</AppText>
                  <AppInput
                    label="SMS code"
                    value={smsDisableCode}
                    onChangeText={(value) => setSmsDisableCode(value.replace(/\D/g, "").slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                  />
                  <AppButton title="Confirm and disable SMS verification" variant="danger" loading={loading} disabled={smsDisableCode.length !== 6} onPress={disableSms} />
                  <AppButton title="Cancel" variant="ghost" disabled={loading} onPress={() => { setSmsDisableSent(false); setSmsDisableCode(""); setSmsPhone(null); setMessage(null); }} />
                </>
              ) : (
                <AppButton title="Send code to disable SMS verification" variant="danger" loading={loading} onPress={sendSmsDisableCode} />
              )}
            </AppStack>
          ) : null}

          {status?.totpEnabled && !showingCodes ? (
            <AppStack gap={3}>
              <AppInput label="Authenticator or backup code" value={code} onChangeText={setCode} placeholder="Code required to disable" />
              <AppButton title="Disable 2FA" variant="danger" loading={loading} onPress={disable} />
            </AppStack>
          ) : null}
          {message ? <AppText variant="bodySmall" tone={message.toLowerCase().includes("success") || message.toLowerCase().includes("enabled") ? "success" : "muted"}>{message}</AppText> : null}
        </AppStack>
      </AppCard>
    </>
  );
}

function AppLockPanel() {
  const { enabled, supported, biometric, ready, enable, disable } = useAppLock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      if (enabled) {
        await disable();
        setMessage("App Lock turned off.");
      } else {
        const ok = await enable();
        setMessage(ok ? "App Lock turned on." : "Could not confirm. App Lock was not turned on.");
      }
    } catch {
      setMessage("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const lockLabel = biometric ? "fingerprint or face" : "device passcode";

  return (
    <>
      <SecurityHero
        Icon={ShieldCheck}
        title="App Lock"
        text={`Require your ${lockLabel} to open NoLSAF, so your bookings and payments stay private on a shared or lost phone.`}
      />
      <AppCard>
        <AppStack gap={4}>
          <View style={styles.statusLine}>
            <View style={[styles.roundIcon, enabled && styles.roundIconSuccess]}>
              {enabled ? <CheckCircle2 color={colors.success} size={17} /> : <LockKeyhole color={colors.primary} size={17} />}
            </View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="extraBold">
                {enabled ? "App Lock is on" : "App Lock is off"}
              </AppText>
              <AppText variant="caption" tone="muted">
                {enabled
                  ? `NoLSAF asks for your ${lockLabel} when you open it or return after a short while.`
                  : "Anyone holding your unlocked phone can open your NoLSAF account."}
              </AppText>
            </View>
          </View>

          <View style={styles.noteBox}>
            <ShieldCheck color={colors.warning} size={16} />
            <AppText variant="caption" tone="muted" style={styles.flex}>
              NoLSAF never sees or stores your fingerprint or face. Your phone checks it and only tells the app yes or no. This is separate from your account password.
            </AppText>
          </View>

          {ready && !supported ? (
            <View style={styles.noteBox}>
              <AlertTriangle color={colors.warning} size={16} />
              <AppText variant="caption" tone="muted" style={styles.flex}>
                This device has no fingerprint, face, or passcode set up. Add a screen lock in your phone settings to use App Lock.
              </AppText>
            </View>
          ) : null}

          {message ? (
            <AppText variant="bodySmall" tone={message.toLowerCase().includes("on") ? "success" : "muted"}>
              {message}
            </AppText>
          ) : null}

          <AppButton
            title={enabled ? "Turn off App Lock" : "Turn on App Lock"}
            variant={enabled ? "danger" : "primary"}
            loading={busy}
            disabled={!ready || (!enabled && !supported)}
            onPress={toggle}
            icon={enabled ? undefined : <ShieldCheck color={colors.white} size={16} />}
          />
        </AppStack>
      </AppCard>
    </>
  );
}

function SecurityHero({ Icon, title, text }: { Icon: typeof KeyRound; title: string; text: string }) {
  return (
    <AppCard style={styles.hero}>
      <View style={styles.heroRow}>
        <View style={styles.heroIcon}><Icon color={colors.primary} size={22} /></View>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="extraBold">{title}</AppText>
          <AppText variant="bodySmall" tone="muted">{text}</AppText>
        </View>
        <ChevronRight color={colors.softText} size={18} />
      </View>
    </AppCard>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  hero: { borderColor: colors.brand[100], backgroundColor: "#f7fffc" },
  heroRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  heroIcon: { width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, backgroundColor: colors.brand[50], borderWidth: 1, borderColor: colors.brand[100] },
  passwordWrap: { gap: spacing[2], minWidth: 0 },
  passwordInputRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingLeft: spacing[4],
    paddingRight: spacing[2]
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    fontSize: 16,
    paddingVertical: spacing[3]
  },
  eyeButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50]
  },
  ruleList: {
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#f8fafc",
    padding: spacing[3]
  },
  ruleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    minWidth: 0
  },
  ruleIcon: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  ruleIconOk: {
    borderColor: colors.brand[100],
    backgroundColor: "#e9f7ef"
  },
  noteBox: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], borderRadius: radius.md, backgroundColor: "#fff8e6", borderWidth: 1, borderColor: "#fde68a", padding: spacing[3] },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  emptyBox: { alignItems: "center", gap: spacing[2], borderRadius: radius.md, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: colors.border, padding: spacing[4] },
  passkeyRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: spacing[3] },
  roundIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50] },
  roundIconSuccess: { backgroundColor: "#e9f7ef" },
  roundIconDanger: { backgroundColor: "#fef2f2", borderColor: "#fecaca" },
  iconButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca" },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: "#f8fafc", padding: spacing[3] },
  qr: { width: 190, height: 190, alignSelf: "center", borderRadius: radius.md },
  secretBox: { gap: spacing[1], borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50], padding: spacing[3] },
  backupBox: { gap: spacing[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: "#f7fffc", padding: spacing[3] },
  infoLabel: { textTransform: "uppercase", letterSpacing: 1 }
});
