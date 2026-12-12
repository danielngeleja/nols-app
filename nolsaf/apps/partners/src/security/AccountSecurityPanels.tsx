import { AppButton, AppCard, AppInput, AppText, colors, radius, spacing, getErrorMessage, formatPasskeyError, registerNativePasskey } from "@nolsaf/native-ui";
import { AlertTriangle, CheckCircle2, ChevronRight, Eye, EyeOff, Fingerprint, History, KeyRound, LockKeyhole, LogOut, MonitorSmartphone, ShieldCheck, Smartphone, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, TextInput, View, Linking, Platform } from "react-native";
import { useAuth } from "../auth";
import { useAppLock } from "../lock";
import { BackupCodesPanel } from "./BackupCodesPanel";
import { DeleteAccountPanel } from "./DeleteAccountPanel";
import { type AccountSession, type LoginRecord, type Account2faStatus, type AccountPasskey, fetchAccountSessions, fetchLoginHistory, revokeAccountSession, revokeOtherAccountSessions, changeAccountPassword, deleteAccountPasskey, fetchAccount2faStatus, fetchAccountPasskeys, provisionAccountTotp, regenerateBackupCodes, updateAccount2fa, sendAccountSms2fa, updateAccountSms2fa } from "./securityApi";

export type SecurityMode = "password" | "2fa" | "passkeys" | "applock" | "sessions" | "logins" | "delete";
type PanelCallbacks = { onRecoveryPending: (pending: boolean) => void; onWorking: (busy: boolean) => void };
export function SecurityPanel({ mode, onRecoveryPending, onWorking }: { mode: SecurityMode } & PanelCallbacks) {
  if (mode === "password") return <PasswordPanel />;
  if (mode === "2fa") return <TwoFactorPanel onRecoveryPending={onRecoveryPending} onWorking={onWorking} />;
  if (mode === "passkeys") return <PasskeysPanel />;
  if (mode === "applock") return <AppLockPanel />;
  if (mode === "sessions") return <SessionsPanel />;
  if (mode === "logins") return <LoginHistoryPanel />;
  return <DeleteAccountPanel onWorking={onWorking} />;
}
function AppStack({ gap = 3, children }: PropsWithChildren<{ gap?: keyof typeof spacing }>) {
  return <View style={{ gap: spacing[gap], minWidth: 0 }}>{children}</View>;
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
    const encoded = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = globalThis.atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "="));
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
    if (!token || loading) return;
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
    { label: "8 to 128 characters", ok: newPassword.length >= 8 && newPassword.length <= 128 },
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
          <PasswordField label="New password" value={newPassword} onChangeText={setNewPassword} visible={showNew} onToggle={() => setShowNew((value) => !value)} placeholder="8 to 128 characters" />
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
        <Pressable accessibilityRole="button" accessibilityLabel={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} onPress={onToggle} style={styles.eyeButton}>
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
            <AppText variant="titleSm" weight="bold">Registered passkeys</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {!loading && !message && !items.length ? (
            <View style={styles.emptyBox}>
              <Fingerprint color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="bold">No passkey registered</AppText>
              <AppText variant="caption" tone="muted">Add one on this device to enable faster sign-in.</AppText>
            </View>
          ) : null}
          {items.map((item) => (
            <View key={item.id} style={styles.passkeyRow}>
              <View style={styles.roundIcon}><Fingerprint color={colors.primary} size={16} /></View>
              <View style={styles.flex}>
                <AppText variant="bodySmall" weight="bold">{item.name || "Passkey"}</AppText>
                <AppText variant="caption" tone="muted">Created {fmtDate(item.createdAt)}</AppText>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove passkey" onPress={() => Alert.alert("Remove this passkey?", "You will need another sign-in method to access your account.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => void remove(item.id) }])} style={styles.iconButton}>
                <Trash2 color={colors.danger} size={17} />
              </Pressable>
            </View>
          ))}
          {message ? <><AppText variant="bodySmall" tone="muted">{message}</AppText>{message.startsWith("Could not") ? <AppButton title="Reload passkeys" variant="secondary" onPress={() => void load()} /> : null}</> : null}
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
            <AppText variant="titleSm" weight="bold">Active sessions</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {error ? <><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText><AppButton title="Retry" variant="secondary" onPress={() => void load()} /></> : null}
          {!loading && !error && !items.length ? (
            <View style={styles.emptyBox}>
              <MonitorSmartphone color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="bold">No other sessions</AppText>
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
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{deviceLabel(item.userAgent)}</AppText>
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
          {others.length > 0 ? (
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

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true); setError(null);
    try { setItems(await fetchLoginHistory(token)); }
    catch (failure) { setError(getErrorMessage(failure, "Could not load your login history.")); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <SecurityHero Icon={History} title="Recent sign-ins" text="The last 50 sign-in events on your account. Change your password if one isn't yours." />
      <AppCard>
        <AppStack gap={3}>
          <View style={styles.sectionHead}>
            <AppText variant="titleSm" weight="bold">Login history</AppText>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </View>
          {error ? <><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText><AppButton title="Retry" variant="secondary" onPress={() => void load()} /></> : null}
          {!loading && !error && !items.length ? (
            <View style={styles.emptyBox}>
              <History color={colors.primary} size={22} />
              <AppText variant="bodySmall" weight="bold">No sign-ins recorded yet</AppText>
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
                  <AppText variant="bodySmall" weight="bold" tone={failed ? "danger" : "default"}>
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

function TwoFactorPanel({ onRecoveryPending, onWorking }: PanelCallbacks) {
  const { token, user, refreshProfile, adoptSession } = useAuth();
  const [status, setStatus] = useState<Account2faStatus | null>(null);
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [smsFlow, setSmsFlow] = useState<"enable" | "disable" | null>(null);
  const [smsCode, setSmsCode] = useState("");
  const [smsCooldownUntil, setSmsCooldownUntil] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const [smsExpiresAt, setSmsExpiresAt] = useState<number | null>(null);
  const smsWait = Math.max(0, Math.ceil((smsCooldownUntil - clock) / 1000));
  const [smsDestination, setSmsDestination] = useState<string | null>(null);
  const [switchTo, setSwitchTo] = useState<"SMS" | "TOTP" | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenCode, setRegenCode] = useState("");
  const operation = useRef(false);
  const statusRevision = useRef(0);
  const [statusLoading, setStatusLoading] = useState(true);
  useEffect(() => { onRecoveryPending(backupCodes.length > 0); return () => onRecoveryPending(false); }, [backupCodes.length, onRecoveryPending]);
  useEffect(() => { onWorking(loading); return () => onWorking(false); }, [loading, onWorking]);

  const activeToken = useRef(token);
  activeToken.current = token;
  useEffect(() => {
    activeToken.current = token;
    setStatus(null); setSecret(""); setQr(null); setCode(""); setBackupCodes([]);
    setSmsFlow(null); setSmsCode(""); setSwitchTo(null); setRegenOpen(false); setRegenCode(""); setMessage(null);
    return () => { activeToken.current = null; ++statusRevision.current; };
  }, [user?.id]);
  useEffect(() => {
    if (!smsCooldownUntil && !smsExpiresAt) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [smsCooldownUntil, smsExpiresAt]);

  const load = useCallback(async () => {
    if (!token) return;
    const revision = ++statusRevision.current;
    setStatusLoading(true);
    try {
      const nextStatus = await fetchAccount2faStatus(token);
      if (revision === statusRevision.current) setStatus(nextStatus);
    } catch (failure) {
      if (revision === statusRevision.current) setMessage(getErrorMessage(failure, "Could not load two-factor settings. Please try again."));
    } finally {
      if (revision === statusRevision.current) setStatusLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  function cancelSetup() {
    setSecret(""); setQr(null); setCode(""); setSmsCode(""); setSmsFlow(null); setSwitchTo(null); setMessage(null);
  }

  async function sendSms(action: "enable" | "disable") {
    if (!token || operation.current || !status || statusLoading) return;
    operation.current = true; setLoading(true); setMessage(null);
    try {
      const sent = await sendAccountSms2fa(token);
      if (activeToken.current !== token) return;
      const destination = sent.destination;
      setSmsCooldownUntil(sent.cooldownUntil ?? 0); setSmsExpiresAt(sent.expiresAt); setClock(Date.now());
      setSmsDestination(destination); setSmsCode(""); setSmsFlow(action);
      setMessage(destination ? `Code sent to ${destination}.` : "Code sent to your registered phone.");
    } catch (err) {
      if (activeToken.current !== token) return;
      const until = (err as { payload?: { cooldownUntil?: number } })?.payload?.cooldownUntil;
      if (typeof until === "number" && Number.isFinite(until)) { setSmsCooldownUntil(until); setClock(Date.now()); }
      setMessage(getErrorMessage(err, "Could not send the verification code."));
    }
    finally { operation.current = false; setLoading(false); }
  }

  async function verifySms() {
    if (!token || operation.current || !smsFlow || !/^\d{6}$/.test(smsCode)) return;
    operation.current = true; ++statusRevision.current; setLoading(true); setMessage(null);
    const action = smsFlow;
    try {
      const verified = await updateAccountSms2fa(token, action, smsCode);
      if (activeToken.current !== token) return;
      setSmsCode(""); setSmsFlow(null);
      // Always read the persisted method; an unavailable read is an unknown state.
      setStatus(null);
      const refreshedToken = verified.data?.token ?? token;
      if (verified.data?.token && user) await adoptSession(verified.data.token, user);
      const fresh = await fetchAccount2faStatus(refreshedToken);
      if (activeToken.current !== token && activeToken.current !== refreshedToken) return;
      setStatus(fresh);
      if (action === "disable" && switchTo === "TOTP" && !fresh.smsEnabled && !fresh.totpEnabled) {
        setSwitchTo(null);
        const provision = await provisionAccountTotp(token);
        if (activeToken.current !== token) return;
        if (!provision.secret) throw new Error("SMS is off. Start authenticator setup to finish switching.");
        setSecret(provision.secret); setQr(provision.qr || null);
        setMessage("SMS is off. Verify your authenticator to finish switching.");
      } else { setSwitchTo(null); setMessage(action === "enable" ? "SMS verification is enabled." : "SMS verification is off."); }
      try { await refreshProfile(); } catch { /* Persisted status above remains authoritative. */ }
    } catch (err) {
      if (activeToken.current !== token) return;
      if ((err as { status?: number })?.status !== 400) setStatus(null);
      setMessage(getErrorMessage(err, "Could not verify the change. Refresh security status."));
    }
    finally { operation.current = false; setLoading(false); setStatusLoading(false); }
  }

  function beginSwitch() {
    Alert.alert("Switch verification method?", "First verify and turn off your current method, then verify the replacement. Two-factor authentication stays off until the new setup is complete.", [
      { text: "Cancel", style: "cancel" },
      { text: "Continue", onPress: () => {
        setSwitchTo(status?.smsEnabled ? "TOTP" : "SMS"); setCode("");
        if (status?.smsEnabled) void sendSms("disable");
        else setMessage("Enter your authenticator or backup code to turn off the current method before setting up SMS.");
      } }
    ]);
  }

  async function startSetup() {
    if (!token) return;
    if (operation.current || !status || statusLoading) return;
    operation.current = true;
    setLoading(true);
    setMessage(null);
    try {
      const res = await provisionAccountTotp(token);
      if (activeToken.current !== token) return;
      if (!res.secret) throw new Error("Authenticator setup could not be started. Try again.");
      setSecret(res.secret);
      setQr(res.qr || null);
      setBackupCodes([]);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not start 2FA setup.");
    } finally {
      operation.current = false;
      setLoading(false);
    }
  }

  async function verifySetup() {
    if (!token || operation.current || !secret || !/^\d{6}$/.test(code)) return;
    operation.current = true;
    ++statusRevision.current;
    setLoading(true);
    setMessage(null);
    try {
      const res = await updateAccount2fa(token, { action: "enable", code, secret });
      if (activeToken.current !== token) return;
      if (res?.ok !== true) throw new Error("The server did not confirm authenticator setup. Refresh security status.");
      // Enabling has succeeded even if a later session/status refresh is unavailable.
      setStatus({ totpEnabled: true, smsEnabled: false });
      setStatusLoading(false);
      setBackupCodes(res.backupCodes || []);
      setCode(""); setSecret(""); setQr(null);
      if (res.token && user) {
        try {
          await adoptSession(res.token, user);
          setMessage("2FA enabled successfully. Save your backup codes now.");
        } catch {
          setMessage("2FA is enabled. Save your backup codes, then sign in again with your authenticator.");
        }
      } else {
        setMessage("2FA is enabled. Save your backup codes, then sign in again with your authenticator.");
      }
    } catch (err) {
      if (activeToken.current !== token) return;
      if ((err as { status?: number })?.status !== 400) setStatus(null);
      setMessage(err instanceof Error ? err.message : "Invalid authenticator code.");
    } finally {
      operation.current = false;
      setLoading(false);
    }
  }

  async function disable() {
    if (!token || operation.current || !code.trim()) return;
    operation.current = true;
    ++statusRevision.current;
    setLoading(true);
    setMessage(null);
    try {
      const result = await updateAccount2fa(token, { action: "disable", code: code.trim() });
      if (activeToken.current !== token) return;
      if (result?.ok !== true) throw new Error("The server did not confirm that 2FA is off. Refresh security status.");
      setStatus({ totpEnabled: false, smsEnabled: false });
      setStatusLoading(false);
      setMessage(switchTo === "SMS" ? "Authenticator is off. Send and verify an SMS code to finish switching." : "2FA disabled.");
      setSwitchTo(null);
      setCode("");
      setSecret("");
      setQr(null);
      // Continue to the replacement only after confirming the previous method is off.
      if (switchTo === "SMS") {
        setStatus(null);
        const fresh = await fetchAccount2faStatus(token);
        if (activeToken.current !== token) return;
        setStatus(fresh);
        if (fresh.totpEnabled || fresh.smsEnabled) throw new Error("The current method is still active. Refresh before switching.");
        const sent = await sendAccountSms2fa(token);
        if (activeToken.current !== token) return;
        setSmsDestination(sent.destination); setSmsCooldownUntil(sent.cooldownUntil ?? 0); setSmsExpiresAt(sent.expiresAt); setClock(Date.now()); setSmsCode(""); setSmsFlow("enable");
      }
      try { await refreshProfile(); }
      catch { setMessage("2FA is off. Account details could not refresh; try again shortly."); }
    } catch (err) {
      if (activeToken.current !== token) return;
      if ((err as { status?: number })?.status !== 400) setStatus(null);
      setMessage(err instanceof Error ? err.message : "Could not disable 2FA.");
    } finally {
      operation.current = false;
      setLoading(false);
    }
  }

  async function regenerate() {
    if (!token || operation.current || !/^\d{6}$/.test(regenCode)) return;
    operation.current = true;
    setLoading(true);
    setMessage(null);
    try {
      const codes = await regenerateBackupCodes(token, regenCode);
      if (activeToken.current !== token) return;
      if (!codes.length) throw new Error("The server did not return backup codes. Please check your connection and try again.");
      setBackupCodes(codes);
      setRegenCode("");
      setRegenOpen(false);
      setMessage("New backup codes are ready. The old ones no longer work.");
    } catch (err) {
      setMessage(getErrorMessage(err, "Enter the current 6-digit code from your authenticator app."));
    } finally {
      operation.current = false;
      setLoading(false);
    }
  }

  const enabled = Boolean(status?.totpEnabled || status?.smsEnabled);
  const showingCodes = backupCodes.length > 0;
  return (
    <>
      <SecurityHero Icon={LockKeyhole} title="Two-factor authentication" text="Manage verification with an authenticator app or your registered phone." />
      <AppCard>
        <AppStack gap={4}>
          <View style={styles.statusLine}>
            <View style={[styles.roundIcon, enabled && styles.roundIconSuccess]}>
              {enabled ? <CheckCircle2 color={colors.success} size={17} /> : <LockKeyhole color={colors.primary} size={17} />}
            </View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">{status === null ? "Checking two-factor authentication" : enabled ? "2FA is active" : "2FA is not enabled"}</AppText>
              <AppText variant="caption" tone="muted">{enabled ? (status?.smsEnabled ? "SMS verification enabled." : "Authenticator app enabled.") : "Choose an authenticator app or SMS verification."}</AppText>
            </View>
          </View>

          {status === null ? <AppButton title={statusLoading ? "Checking security status..." : "Retry security status"} loading={statusLoading} variant="secondary" onPress={() => void load()} /> : null}
          {!enabled && !secret && !smsFlow && status && !showingCodes ? (
            <AppStack gap={3}>
              <AppButton title="Start authenticator setup" loading={loading} disabled={statusLoading || loading} onPress={startSetup} icon={<Smartphone color={colors.white} size={16} />} />
              <AppButton title={smsWait ? `Send SMS in ${smsWait}s` : "Set up SMS verification"} variant="secondary" disabled={statusLoading || loading || !status.phone || smsWait > 0} onPress={() => void sendSms("enable")} />
              {!status.phone ? <AppText variant="caption" tone="muted">Add your phone number in your profile before setting up SMS.</AppText> : null}
            </AppStack>
          ) : null}

          {status && !enabled && secret ? (
            <AppStack gap={3}>
              {qr ? <Image source={{ uri: qr }} style={styles.qr} /> : null}
              <View style={styles.secretBox}>
                <AppText variant="caption" weight="bold" tone="soft" style={styles.infoLabel}>Secret key</AppText>
                <AppText selectable variant="bodySmall" weight="mono">{secret}</AppText>
              </View>
              <AppInput label="Authenticator code" value={code} onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" placeholder="6-digit code" maxLength={6} />
              <AppButton title="Verify and enable" loading={loading} disabled={code.length !== 6 || loading} onPress={verifySetup} />
              <AppButton title="Cancel setup" variant="ghost" disabled={loading} onPress={cancelSetup} />
            </AppStack>
          ) : null}

          {showingCodes ? <BackupCodesPanel codes={backupCodes} onDone={() => setBackupCodes([])} /> : null}

          {enabled && status?.totpEnabled && !showingCodes ? (
            <View style={styles.backupBox}>
              <AppText variant="bodySmall" weight="bold">Backup codes</AppText>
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

          {status && !secret && !showingCodes && !smsFlow && enabled ? <AppButton title={status.smsEnabled ? "Switch to authenticator" : "Switch to SMS verification"} variant="secondary" disabled={loading || statusLoading || smsWait > 0} onPress={beginSwitch} /> : null}

          {status?.smsEnabled && !smsFlow && !showingCodes ? <AppButton title="Turn off SMS verification" variant="secondary" disabled={loading || statusLoading || smsWait > 0} onPress={() => { setSwitchTo(null); void sendSms("disable"); }} /> : null}

          {smsFlow && status ? <AppStack gap={3}>
            <AppText variant="bodySmall" weight="bold">{smsFlow === "enable" ? "Verify your phone" : switchTo ? "Verify your current method" : "Turn off SMS verification"}</AppText>
            <AppText variant="caption" tone="muted">{smsDestination ? `Enter the code sent to ${smsDestination}.` : "Enter the code sent to your registered phone."}</AppText>
            <AppInput label="SMS verification code" value={smsCode} onChangeText={value => setSmsCode(value.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" autoComplete="one-time-code" placeholder="6-digit code" />
            <AppButton title={smsFlow === "enable" ? "Verify and enable SMS" : switchTo ? "Verify and continue" : "Verify and turn off SMS"} loading={loading} disabled={loading || smsCode.length !== 6 || (smsExpiresAt != null && clock >= smsExpiresAt)} onPress={() => smsFlow === "disable" ? Alert.alert("Turn off SMS verification?", switchTo ? "Complete authenticator setup next to restore two-factor authentication." : "SMS verification will be turned off for your account.", [{ text: "Cancel", style: "cancel" }, { text: "Confirm", style: "destructive", onPress: () => void verifySms() }]) : void verifySms()} />
            {smsExpiresAt != null && clock >= smsExpiresAt ? <AppText variant="caption" tone="muted">This code has expired. Request another SMS.</AppText> : null}
            <AppButton title={smsWait ? `Resend in ${smsWait}s` : "Send another SMS code"} variant="ghost" disabled={loading || smsWait > 0} onPress={() => void sendSms(smsFlow)} />
            <AppButton title="Cancel verification" variant="ghost" disabled={loading} onPress={cancelSetup} />
          </AppStack> : null}

          {status?.totpEnabled && !showingCodes ? (
            <AppStack gap={3}>
              <AppInput label="Authenticator or backup code" value={code} onChangeText={setCode} placeholder="Code required to disable" />
              <AppButton title="Turn off two-factor authentication" variant="danger" loading={loading} disabled={!code.trim() || loading} onPress={() => Alert.alert("Turn off two-factor authentication?", switchTo ? "Turn off the authenticator, then verify SMS to finish switching." : "Your authenticator will no longer be required at sign-in.", [{ text: "Cancel", style: "cancel" }, { text: "Turn off", style: "destructive", onPress: () => void disable() }])} />
            </AppStack>
          ) : null}
          {message ? <AppText variant="bodySmall" tone={message.toLowerCase().includes("success") || message.toLowerCase().includes("enabled") ? "success" : "muted"}>{message}</AppText> : null}
        </AppStack>
      </AppCard>
    </>
  );
}

function AppLockPanel() {
  const { enabled, supported, biometric, ready, enable, disable, lockNow } = useAppLock();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      if (enabled) {
        const ok = await disable();
        setMessage(ok ? "App Lock turned off." : "App Lock is still on. Verification was cancelled or unsuccessful.");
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
              <AppText variant="bodySmall" weight="bold">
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
                This device has no fingerprint, face, or passcode set up. Set a phone PIN, pattern, password or biometrics in your phone settings to use App Lock.
              </AppText>
            </View>
          ) : null}

          {ready && !supported && Platform.OS !== "web" ? <AppButton title="Open device security settings" variant="secondary" onPress={async () => {
            try { if (Platform.OS === "android") await Linking.sendIntent("android.settings.SECURITY_SETTINGS"); else await Linking.openSettings(); }
            catch { setMessage("Open your phone settings and set up a screen lock, then return here."); }
          }} /> : null}
          {enabled ? <AppButton title="Lock now" variant="secondary" disabled={busy} onPress={lockNow} /> : null}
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
          <AppText variant="titleSm" weight="bold">{title}</AppText>
          <AppText variant="bodySmall" tone="muted">{text}</AppText>
        </View>

      </View>
    </AppCard>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  hero: { borderColor: colors.borderBrand, backgroundColor: "#f7fffc" },
  heroRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minWidth: 0 },
  heroIcon: { width: 52, height: 52, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, backgroundColor: colors.brand[50], borderWidth: 1, borderColor: colors.borderBrand },
  passwordWrap: { gap: spacing[2], minWidth: 0 },
  passwordInputRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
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
    borderColor: colors.borderBrand,
    backgroundColor: "#e9f7ef"
  },
  noteBox: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], borderRadius: radius.md, backgroundColor: "#fff8e6", borderWidth: 1, borderColor: "#fff0c5", padding: spacing[3] },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  emptyBox: { alignItems: "center", gap: spacing[2], borderRadius: radius.md, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: colors.border, padding: spacing[4] },
  passkeyRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: spacing[3] },
  roundIcon: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.borderBrand, backgroundColor: colors.brand[50] },
  roundIconSuccess: { backgroundColor: "#e9f7ef" },
  roundIconDanger: { backgroundColor: "#fef2f2", borderColor: "#ffe4e4" },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.full, backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#ffe4e4" },
  statusLine: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: "#f8fafc", padding: spacing[3] },
  qr: { width: 190, height: 190, alignSelf: "center", borderRadius: radius.md },
  secretBox: { gap: spacing[1], borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderBrand, backgroundColor: colors.brand[50], padding: spacing[3] },
  backupBox: { gap: spacing[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderBrand, backgroundColor: "#f7fffc", padding: spacing[3] },
  infoLabel: { textTransform: "uppercase", letterSpacing: 1 }
});
