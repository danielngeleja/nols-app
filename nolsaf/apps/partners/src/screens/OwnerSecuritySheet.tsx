import { AppText, colors, radius, spacing } from "@nolsaf/native-ui";
import { ArrowLeft, ChevronRight, Fingerprint, History, KeyRound, LockKeyhole, MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, Trash2, X } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { useAppLock } from "../lock";
import { fetchAccount2faStatus, fetchAccountPasskeys, type Account2faStatus } from "../security/securityApi";
import { SecurityPanel, type SecurityMode } from "../security/AccountSecurityPanels";

type Props = { visible: boolean; onClose: () => void; initialMode?: SecurityMode };
const titles: Record<SecurityMode, string> = {
  password: "Password", "2fa": "Two-factor authentication", passkeys: "Passkeys",
  applock: "App lock", sessions: "Signed-in devices", logins: "Login history", delete: "Delete account"
};

export function OwnerSecuritySheet({ visible, onClose, initialMode }: Props) {
  const { token } = useAuth();
  const lock = useAppLock();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<SecurityMode | null>(null);
  const [status, setStatus] = useState<Account2faStatus | null>(null);
  const [passkeys, setPasskeys] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [working, setWorking] = useState(false);

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    const [mfa, keys] = await Promise.allSettled([fetchAccount2faStatus(token), fetchAccountPasskeys(token)]);
    setStatus(mfa.status === "fulfilled" ? mfa.value : null);
    setPasskeys(keys.status === "fulfilled" ? keys.value.items?.length ?? 0 : null);
    setFailed(mfa.status === "rejected" || keys.status === "rejected");
    setLoading(false);
  }, [token]);
  useEffect(() => { if (visible) void reload(); }, [visible, reload]);
  useEffect(() => { if (visible && initialMode) setMode(initialMode); }, [visible, initialMode]);

  function leave(close: boolean) {
    if (working) return;
    if (recoveryPending) {
      Alert.alert("Save your backup codes", "Save the codes and confirm they are stored safely before leaving this screen.");
      return;
    }
    setMode(null);
    if (close) onClose();
    else void reload();
  }
  const mfaEnabled = status ? Boolean(status.totpEnabled || status.smsEnabled) : null;
  const mfaLabel = loading ? "Checking..." : mfaEnabled === null ? "Check status" : mfaEnabled ? "On" : "Set up";

  return <Modal visible={visible} animationType="slide" onRequestClose={() => leave(!mode)}>
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={mode ? "Back to security" : "Close security"}
          disabled={working} onPress={() => leave(!mode)} style={styles.iconButton}>
          <ArrowLeft size={21} color={colors.ink} />
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold" accessibilityRole="header">{mode ? titles[mode] : "Security"}</AppText>
          <AppText variant="caption" tone="muted">{mode ? "Account protection" : "Your account. Your control."}</AppText>
        </View>
        {mode ? <Pressable accessibilityRole="button" accessibilityLabel="Close security" disabled={working} onPress={() => leave(true)} style={styles.iconButton}>
          <X size={20} color={colors.mutedText} />
        </Pressable> : <Pressable accessibilityRole="button" accessibilityLabel="Refresh security status" disabled={loading} onPress={() => void reload()} style={styles.iconButton}>
          {loading ? <ActivityIndicator color={colors.primary} /> : <RefreshCw size={18} color={colors.primary} />}
        </Pressable>}
      </View>
      <ScrollView key={mode ?? "overview"} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}>
        {mode ? <SecurityPanel mode={mode} onRecoveryPending={setRecoveryPending} onWorking={setWorking} /> : <>
          <View style={styles.intro}>
            <View style={styles.shield}><ShieldCheck size={28} color={colors.primary} strokeWidth={1.5} /></View>
            <AppText variant="headline" weight="bold" style={styles.title}>A safer workspace</AppText>
            <AppText variant="bodySmall" tone="muted" style={styles.introText}>Protect your properties, guest details and payouts with security that works for you.</AppText>
            <View style={styles.statusRow}>
              <AppText variant="caption" tone="primary">2FA {mfaEnabled === null ? "· check status" : mfaEnabled ? "· on" : "· not set up"}</AppText>
              <AppText variant="caption" tone="muted">App lock · {lock.enabled ? "on" : "off"}</AppText>
            </View>
          </View>
          {failed ? <AppText variant="caption" tone="warning" accessibilityRole="alert">Some security settings could not load. Tap refresh to try again.</AppText> : null}
          <Group title="Sign-in protection">
            <SecurityRow Icon={KeyRound} title="Password" detail="Update your sign-in password" onPress={() => setMode("password")} />
            <SecurityRow Icon={ShieldCheck} title="Two-factor authentication" detail="Authenticator and recovery codes" value={mfaLabel} onPress={() => setMode("2fa")} />
            <SecurityRow Icon={Fingerprint} title="Passkeys" detail="Sign in with your fingerprint or face" value={passkeys === null ? undefined : passkeys ? `${passkeys} added` : "Set up"} onPress={() => setMode("passkeys")} />
          </Group>
          <Group title="This device">
            <SecurityRow Icon={Smartphone} title="App lock" detail="Require your phone lock to open Partners" value={lock.enabled ? "On" : "Off"} onPress={() => setMode("applock")} />
          </Group>
          <Group title="Account activity">
            <SecurityRow Icon={MonitorSmartphone} title="Signed-in devices" detail="Review and sign out other sessions" onPress={() => setMode("sessions")} />
            <SecurityRow Icon={History} title="Login history" detail="Check recent sign-ins and activity" onPress={() => setMode("logins")} />
          </Group>
          <View style={styles.privacy}><LockKeyhole size={15} color={colors.softText} /><AppText variant="caption" tone="muted" style={styles.flex}>Security settings apply to your NoLSAF account. App lock protects this device.</AppText></View>
          <SecurityRow Icon={Trash2} title="Delete account" detail="Review before permanently closing your account" danger onPress={() => setMode("delete")} />
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.group}><AppText variant="caption" weight="semiBold" tone="muted" style={styles.groupTitle}>{title}</AppText><View style={styles.rows}>{children}</View></View>;
}
function SecurityRow({ Icon, title, detail, value, danger, onPress }: { Icon: typeof KeyRound; title: string; detail: string; value?: string; danger?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <View style={[styles.rowIcon, danger && styles.dangerIcon]}><Icon size={19} color={danger ? colors.danger : colors.primary} strokeWidth={1.7} /></View>
    <View style={styles.flex}><AppText variant="bodySmall" weight="semiBold" tone={danger ? "danger" : "default"}>{title}</AppText><AppText variant="caption" tone="muted">{detail}</AppText></View>
    {value ? <AppText variant="caption" tone="primary" weight="medium">{value}</AppText> : null}
    <ChevronRight size={16} color={colors.softText} />
  </Pressable>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing[2], backgroundColor: colors.white, padding: spacing[3], borderBottomWidth: 1, borderBottomColor: colors.border },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", padding: spacing[4], gap: spacing[5] },
  intro: { gap: spacing[3], paddingTop: spacing[2], paddingBottom: spacing[2] },
  shield: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  title: { color: colors.primaryDeep, fontSize: 28, letterSpacing: -0.7 },
  introText: { maxWidth: 420, lineHeight: 21 },
  statusRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing[4], paddingTop: spacing[1] },
  group: { gap: spacing[2] },
  groupTitle: { paddingHorizontal: spacing[2] },
  rows: { borderRadius: radius.lg, backgroundColor: colors.white, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], minHeight: 80, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowIcon: { width: 38, height: 38, borderRadius: radius.md, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  dangerIcon: { backgroundColor: "#fff1f2" },
  pressed: { backgroundColor: colors.brand[50] },
  privacy: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], paddingHorizontal: spacing[2] }
});
