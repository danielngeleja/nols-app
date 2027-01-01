import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Bell, ChevronRight, Gift, Shield, Tag, Trash2 } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, View } from "react-native";

import { useAuth } from "../auth";
import { deleteMyAccount, fetchNotificationPreferences, updateNotificationPreferences } from "../accountPreferences";
import { NotificationPreferences } from "../accountPreferences/types";
import { LoadProblem, PageLoading, AppButton, AppInput, AppStack, AppText, ConfirmSheet, CurrencySelector, SafeScreen, ScreenHeader, SheetModal, useSheetBottomInset } from "../components";
import { PreferenceStop } from "../components/PreferenceRail";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "AccountPreferences">;
type IconType = typeof Bell;

const TOGGLES: { key: keyof NotificationPreferences; Icon: IconType; title: string; description: string }[] = [
  { key: "bookings", Icon: Bell, title: "Booking updates", description: "Your stays, rides and tours" },
  { key: "promotions", Icon: Tag, title: "Offers", description: "Deals and what is new" },
  { key: "referrals", Icon: Gift, title: "Friends", description: "When one joins with your link" }
];

const DELETE_WARNINGS = [
  "Your profile, saved places and sign-in are removed at once.",
  "You cannot delete it during a trip.",
  "Only the receipts the law asks for stay with us."
];

export function AccountPreferencesScreen({ navigation }: Props) {
  // Bottom sheets clear the phone navigation bar (edge-to-edge Android).
  const bottomInset = useSheetBottomInset(spacing[4]);
  const { token, user, signOut } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<keyof NotificationPreferences | null>(null);
  const [deleteStep, setDeleteStep] = useState<"confirm" | "verify" | null>(null);
  const [deleteNameInput, setDeleteNameInput] = useState("");
  const [deleting, setDeleting] = useState(false);

  const fullName = (user?.fullName || user?.name || "").trim();

  const load = useCallback(async () => {
    if (!token) return setLoading(false);
    setLoading(true);
    // What could not be read is never shown as switched on.
    setPrefs(await fetchNotificationPreferences(token).catch(() => null));
    setLoading(false);
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function toggle(key: keyof NotificationPreferences, value: boolean) {
    if (!token || !prefs) return;
    const previous = prefs;
    setPrefs({ ...prefs, [key]: value });
    setSavingKey(key);
    try {
      const updated = await updateNotificationPreferences(token, { [key]: value });
      setPrefs(updated);
    } catch {
      setPrefs(previous);
      Alert.alert("Notification preferences", "Could not save this change. Please try again.");
    } finally {
      setSavingKey(null);
    }
  }

  function closeDeleteFlow() {
    setDeleteStep(null);
    setDeleteNameInput("");
  }

  async function confirmDeleteAccount() {
    if (!token) return;
    setDeleting(true);
    try {
      await deleteMyAccount(token);
      await signOut();
    } catch {
      setDeleting(false);
      Alert.alert("Delete account", "Could not delete your account right now. Please try again later.");
      return;
    }
    setDeleting(false);
    closeDeleteFlow();
  }

  return (
    <SafeScreen contentStyle={styles.screen}>
      <View style={styles.content}>
        <ScreenHeader title="Account preferences" onBack={() => navigation.goBack()} />

        <View style={styles.section}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">Tell me about</AppText>
          <View style={[styles.card, styles.pad]}>
            {loading ? <PageLoading inline label="Loading your settings" /> : !prefs ? <LoadProblem what="Your settings" onRetry={load} /> : TOGGLES.map(({ key, Icon, title, description }, i) => (
              <PreferenceStop key={key} Icon={Icon} title={title} text={description} on={prefs[key]} last={i === TOGGLES.length - 1}
                end={savingKey === key ? <ActivityIndicator color={colors.primary} /> : <Switch accessibilityLabel={title} value={prefs[key]} disabled={savingKey !== null} onValueChange={(value) => void toggle(key, value)} thumbColor={colors.white} trackColor={{ true: colors.primary, false: "#b6c5c0" }} />} />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">Money</AppText>
          <View style={[styles.card, styles.row]}>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">Show prices in</AppText>
              <AppText variant="label" tone="muted">You always pay in TZS</AppText>
            </View>
            <CurrencySelector inline />
          </View>
        </View>

        <Pressable accessibilityRole="button" onPress={() => setDeleteStep("confirm")} style={({ pressed }) => [styles.card, styles.row, styles.danger, pressed && styles.pressed]}>
          <Trash2 color={colors.danger} size={19} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold" tone="danger">Delete my account</AppText>
            <AppText variant="label" tone="muted">It cannot be brought back</AppText>
          </View>
          <ChevronRight color={colors.danger} size={18} />
        </Pressable>
      </View>

      <ConfirmSheet
        visible={deleteStep === "confirm"}
        title="Delete your account?"
        message={`This cannot be undone.\n\n${DELETE_WARNINGS.map((w) => `• ${w}`).join("\n")}`}
        confirmLabel="Yes, continue"
        cancelLabel="No, keep my account"
        destructive
        onCancel={closeDeleteFlow}
        onConfirm={() => setDeleteStep("verify")}
      />

      <SheetModal visible={deleteStep === "verify"} animationType="fade" onRequestClose={closeDeleteFlow}>
        <View style={[styles.overlay, { paddingBottom: bottomInset }]}>
          <View style={styles.sheet}>
            <AppStack gap={4}>
              <View style={styles.verifyIcon}>
                <Shield color={colors.danger} size={20} />
              </View>
              <AppStack gap={1}>
                <AppText variant="title" weight="bold" style={styles.center}>
                  Final confirmation
                </AppText>
                <AppText variant="bodySmall" tone="muted" style={styles.center}>
                  {fullName ? "Type your full name as it is written here." : "Add your name in My profile first, then come back."}
                </AppText>
              </AppStack>
              {fullName ? <AppText variant="bodySmall" weight="extraBold" style={[styles.center, styles.nameBadge]}>{fullName}</AppText> : null}
              <AppInput
                label="Full name"
                value={deleteNameInput}
                onChangeText={setDeleteNameInput}
                placeholder="Your full name"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <AppStack gap={2}>
                <AppButton
                  title={deleting ? "Deleting..." : "Permanently delete my account"}
                  variant="danger"
                  loading={deleting}
                  disabled={!fullName || deleteNameInput.trim() !== fullName}
                  onPress={confirmDeleteAccount}
                />
                <AppButton title="Back" variant="ghost" onPress={() => setDeleteStep("confirm")} />
              </AppStack>
              <AppText variant="caption" tone="muted" style={styles.center}>
                This cannot be undone.
              </AppText>
            </AppStack>
          </View>
        </View>
      </SheetModal>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  screen: {
    paddingBottom: spacing[10]
  },
  content: {
    gap: spacing[6]
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  section: {
    gap: spacing[3]
  },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pad: { padding: spacing[4] },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  danger: { borderColor: "#f6d3d0" },
  pressed: { opacity: 0.65 },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(2,6,23,0.42)",
    padding: spacing[4]
  },
  sheet: {
    borderRadius: radius.xl,
    backgroundColor: colors.white,
    padding: spacing[5],
    ...shadows.sheet
  },
  verifyIcon: {
    alignSelf: "center",
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca"
  },
  center: {
    textAlign: "center"
  },
  nameBadge: {
    fontFamily: "monospace",
    backgroundColor: "#f1f5f9",
    borderRadius: radius.md,
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3]
  }
});
