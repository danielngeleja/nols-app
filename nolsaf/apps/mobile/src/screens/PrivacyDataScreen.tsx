import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  AlertTriangle,
  BedDouble,
  Coffee,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  FileText,
  LockKeyhole,
  Mail,
  Megaphone,
  MessageSquare,
  Phone,
  ShieldCheck,
  Trash2,
  UserRound,
  X
} from "lucide-react-native";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppText, OptionPickerSheet, SafeScreen, ScreenHeader, SheetModal, useSheetBottomInset } from "../components";
import { TravelRoad } from "../components/AccountTop";
import { KARIBU_DIETARY, KARIBU_DRINKS, setKaribuSharing } from "../karibu";
import { ApiError, getErrorMessage } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import {
  DATA_EXPORT_COUNTRIES,
  DATA_EXPORT_REASONS,
  DataExportReason,
  DataFormat,
  DataSummary,
  PreparedCopy,
  canMakePdf,
  discardCopy,
  downloadDataExport,
  exportCounts,
  fetchDataSummary,
  prepareCopy,
  requestDataExport,
  shareCopy,
  verifyDataExport
} from "../privacy";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "PrivacyData">;
type IconType = typeof UserRound;

const EAT = "Africa/Dar_es_Salaam";
const DRINK = Object.fromEntries(KARIBU_DRINKS) as Record<string, string>;
const DIET = Object.fromEntries(KARIBU_DIETARY) as Record<string, string>;

const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: EAT })} EAT`;
};

/** Who else can see each kind of data; the same facts as the web privacy page and the policy. */
const SEEN: { Icon: IconType; what: string; who: string; none?: boolean }[] = [
  { Icon: Phone, what: "Name and phone", who: "The place you stay at" },
  { Icon: BedDouble, what: "Stays and rides", who: "Each sees only its own" },
  { Icon: Coffee, what: "Welcome preferences", who: "Only if you share them" },
  { Icon: Megaphone, what: "Advertisers", who: "See nothing", none: true }
];

const isLocked = (err: unknown) => {
  const e = err as ApiError;
  const payload = e?.payload as { code?: string; details?: { code?: string } } | undefined;
  return e?.status === 423 || payload?.code === "DATA_EXPORT_LOCKED" || payload?.details?.code === "DATA_EXPORT_LOCKED";
};

/** Guest privacy: what the account holds, who sees it, a copy on demand, and the way out. */
export function PrivacyDataScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [summary, setSummary] = useState<DataSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setSummary(await fetchDataSummary(token));
      setLoadError(null);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Your privacy settings could not be loaded."));
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function setShare(on: boolean) {
    if (!token || !summary) return;
    const previous = summary;
    setSummary({ ...summary, welcomePreferences: { ...summary.welcomePreferences, shareWithProperty: on } });
    setSharing(true);
    setStatus(null);
    try {
      await setKaribuSharing(token, on);
      setStatus({ ok: true, text: on ? "Sharing turned on" : "Sharing turned off" });
    } catch {
      setSummary(previous);
      setStatus({ ok: false, text: "That change was not saved. Try again." });
    } finally {
      setSharing(false);
    }
  }

  if (!summary) {
    return (
      <SafeScreen contentStyle={styles.screen}>
        <ScreenHeader title="Privacy and your data" onBack={() => navigation.goBack()} />
        {loadError ? (
          <LoadProblem what="Your data" message={loadError} onRetry={load} />
        ) : (
          <View style={styles.loading}>
            <PageLoading label="Loading your data" />
          </View>
        )}
      </SafeScreen>
    );
  }

  const { counts, profile, welcomePreferences: wp } = summary;
  const profileMissing = [!profile.hasName && "name", !profile.hasEmail && "email", !profile.hasPhone && "phone"].filter(Boolean) as string[];
  const sharedItems = [...wp.drinkLikes.map((d) => DRINK[d] ?? d), ...wp.dietaryTags.map((t) => DIET[t] ?? t)];
  const memberSince = new Date(summary.memberSince).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: EAT });

  const toWelcome = () => navigation.navigate("KaribuStory", { focus: "preferences" });
  const held = { stays: counts.stays, rides: counts.rides, tours: counts.tours ?? 0, groupStays: counts.groupStays ?? 0 };

  return (
    <SafeScreen contentStyle={styles.screen}>
      <View style={styles.content}>
        <ScreenHeader title="Privacy and your data" subtitle={`With NoLSAF since ${memberSince}`} onBack={() => navigation.goBack()} />

        <View style={styles.section}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">What we keep for you</AppText>
          <TravelRoad counts={held} onOpen={(key) => navigation.navigate(({ stays: "MyBookings", rides: "MyRides", tours: "MyTours", groupStays: "MyGroupStays" } as const)[key])} more={[
            { Icon: UserRound, title: "Profile", value: profileMissing.length ? "Add" : "Done", onPress: () => navigation.navigate("ProfileCompletion") },
            { Icon: Coffee, title: "Welcome", value: wp.saved ? "Set" : "Add", onPress: toWelcome }
          ]} />
        </View>

        <View style={styles.section}>
          <View style={styles.titleRow}>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold">You decide</AppText>
            {status ? <AppText accessibilityLiveRegion="polite" variant="label" weight="bold" tone={status.ok ? "success" : "danger"}>{status.text}</AppText> : null}
          </View>
          <View style={styles.panel}>
            <View style={styles.pad}>
              <View style={styles.line}>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">Share my welcome preferences</AppText>
                  <AppText variant="label" tone="muted">{wp.shareWithProperty ? "The place sees them during your stay only" : "The place sees nothing"}</AppText>
                </View>
                <Switch accessibilityLabel="Share my welcome preferences" value={wp.shareWithProperty} disabled={sharing} onValueChange={(v) => void setShare(v)} thumbColor={colors.white} trackColor={{ true: colors.primary, false: "#b6c5c0" }} />
              </View>
              {wp.saved && sharedItems.length > 0 ? (
                <View style={[styles.tags, !wp.shareWithProperty && styles.tagsOff]}>
                  {sharedItems.map((item) => <View key={item} style={styles.tag}><AppText variant="label" weight="medium">{item}</AppText></View>)}
                </View>
              ) : null}
              <Pressable accessibilityRole="button" onPress={toWelcome} style={styles.go}>
                <AppText variant="label" weight="bold" tone="primary">{wp.saved && sharedItems.length > 0 ? "Change them" : "Add your preferences"}</AppText><ChevronRight color={colors.primary} size={16} />
              </Pressable>
            </View>
            <View style={[styles.pad, styles.ruled]}>
              <View style={styles.line}>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">Get a copy of your data</AppText>
                  <AppText variant="label" tone="muted">{summary.lastExportAt ? `Last: ${when(summary.lastExportAt)}` : "Everything above, in one file"}</AppText>
                </View>
                {summary.exportLocked ? <LockKeyhole color={colors.danger} size={20} /> : (
                  <Pressable accessibilityRole="button" accessibilityLabel="Get a copy of my data" hitSlop={6} onPress={() => setRequesting(true)} style={({ pressed }) => [styles.get, pressed && styles.pressed]}>
                    <Download color={colors.white} size={16} /><AppText variant="label" weight="bold" tone="inverse">Get it</AppText>
                  </Pressable>
                )}
              </View>
              {summary.exportLocked ? <AppText variant="label" weight="semiBold" tone="danger">Locked after too many wrong codes. Write to support@nolsaf.com and we unlock it once we know it is you.</AppText> : null}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">Who else sees it</AppText>
          <View style={styles.panel}>
            <View style={styles.seen}>
              <View pointerEvents="none" style={styles.thread} />
              {SEEN.map(({ Icon, what, who, none }) => (
                <View key={what} accessible style={styles.sight}>
                  <View style={[styles.eye, none && styles.eyeNone]}><Icon color={none ? colors.danger : colors.primary} size={17} /></View>
                  <AppText variant="label" weight="semiBold" style={styles.flex}>{what}</AppText>
                  <AppText variant="label" weight={none ? "bold" : "regular"} tone={none ? "danger" : "muted"} style={styles.who}>{who}</AppText>
                </View>
              ))}
            </View>
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate("Policy", { policy: "privacy" })} style={({ pressed }) => [styles.policy, styles.ruled, pressed && styles.pressed]}>
              <ShieldCheck color={colors.primary} size={18} /><AppText variant="label" weight="bold" tone="primary" style={styles.flex}>Your data is never sold</AppText><ChevronRight color={colors.primary} size={17} />
            </Pressable>
          </View>
        </View>

        <Pressable accessibilityRole="button" onPress={() => navigation.navigate("AccountPreferences")} style={({ pressed }) => [styles.panel, styles.leave, pressed && styles.pressed]}>
          <Trash2 color={colors.danger} size={19} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold" tone="danger">Delete my account</AppText>
            <AppText variant="label" tone={counts.upcomingStays > 0 ? "warning" : "muted"}>{counts.upcomingStays > 0 ? `You have ${counts.upcomingStays} upcoming ${counts.upcomingStays === 1 ? "stay. Finish or cancel it" : "stays. Finish or cancel them"} first.` : "Only receipts the law asks for stay"}</AppText>
          </View>
          <ChevronRight color={colors.danger} size={18} />
        </Pressable>
      </View>

      {requesting && token ? (
        <DataRequestSheet
          token={token}
          onClose={() => {
            setRequesting(false);
            void load();
          }}
          onDownloaded={() => setStatus({ ok: true, text: "Your copy is ready to save" })}
        />
      ) : null}
    </SafeScreen>
  );
}

/**
 * Before a copy is released: where the person lives, why (optional), the
 * format, then a code sent to a contact already verified on the account. Each
 * stage after the code is shown, ending on a ready screen with the file.
 */
type SheetStep = "questions" | "code" | "working" | "ready" | "failed";
type WorkStage = "verifying" | "downloading" | "building";

const WORK_STAGES: { key: WorkStage; label: string }[] = [
  { key: "verifying", label: "Checking your code" },
  { key: "downloading", label: "Collecting your records" },
  { key: "building", label: "Preparing your file" }
];

function DataRequestSheet({ token, onClose, onDownloaded }: { token: string; onClose: () => void; onDownloaded: () => void }) {
  const bottomInset = useSheetBottomInset(spacing[5]);
  const pdfAvailable = canMakePdf();
  const [step, setStep] = useState<SheetStep>("questions");
  const [stage, setStage] = useState<WorkStage>("verifying");
  const [country, setCountry] = useState("Tanzania");
  const [reason, setReason] = useState<DataExportReason | null>(null);
  const [otherReason, setOtherReason] = useState("");
  const [format, setFormat] = useState<DataFormat>(pdfAvailable ? "pdf" : "json");
  const [picker, setPicker] = useState<"country" | "reason" | null>(null);
  const [sentTo, setSentTo] = useState<{ via: "email" | "phone"; to: string; minutes: number } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Three wrong codes lock downloads until support unlocks them.
  const [locked, setLocked] = useState(false);
  const [copy, setCopy] = useState<PreparedCopy | null>(null);
  const [counts, setCounts] = useState<{ label: string; count: number }[]>([]);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const working = step === "working";

  function close() {
    if (working) return;
    discardCopy(copy);
    onClose();
  }

  async function sendCode() {
    if (reason === "OTHER" && otherReason.trim().length < 3) {
      setError("Tell us briefly why, or choose another reason.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await requestDataExport(token, {
        country,
        reason,
        otherReason: reason === "OTHER" ? otherReason.trim() : null,
        format
      });
      setSentTo({ via: res.sentVia, to: res.sentTo, minutes: res.expiresInMinutes ?? 10 });
      setCode("");
      setStep("code");
    } catch (err) {
      if (isLocked(err)) setLocked(true);
      setError(getErrorMessage(err, "We could not send your code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(entered: string) {
    if (working || entered.length !== 6) return;
    setError(null);
    setStep("working");
    setStage("verifying");
    let grant: string;
    try {
      grant = (await verifyDataExport(token, entered)).grant;
    } catch (err) {
      // A wrong code goes back to the code box with the server's message (tries left, or locked).
      if (isLocked(err)) setLocked(true);
      setError(getErrorMessage(err, "That code could not be checked. Try again."));
      setCode("");
      setStep("code");
      return;
    }
    try {
      setStage("downloading");
      const data = await downloadDataExport(token, grant);
      setCounts(exportCounts(data));
      setStage("building");
      const prepared = await prepareCopy(data, format);
      setCopy(prepared);
      setStep("ready");
      onDownloaded();
      // Open the save/share sheet straight away; the ready screen stays for a second try.
      void share(prepared);
    } catch (err) {
      if (isLocked(err)) setLocked(true);
      setError(getErrorMessage(err, "Your copy could not be prepared. Try again."));
      setStep("failed");
    }
  }

  async function share(target: PreparedCopy | null = copy) {
    if (!target) return;
    setSharing(true);
    setError(null);
    try {
      await shareCopy(target);
      setShared(true);
    } catch (err) {
      setError(getErrorMessage(err, "Your copy could not be shared. Try again."));
    } finally {
      setSharing(false);
    }
  }

  function startOver() {
    setError(null);
    setCode("");
    setStep("questions");
  }

  const reasonLabel = DATA_EXPORT_REASONS.find(([value]) => value === reason)?.[1];
  const subtitle =
    step === "questions"
      ? "A few questions first. This keeps your data safe."
      : step === "code"
        ? "Confirm it is you."
        : step === "working"
          ? "Please keep the app open."
          : step === "ready"
            ? "Your copy is ready."
            : "Something went wrong.";

  return (
    <SheetModal visible animationType="slide" onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: bottomInset }]}>
          <View style={styles.sheetHead}>
            <View style={styles.darkTile}><LockKeyhole color={colors.brand[200]} size={16} /></View>
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="extraBold">Request your personal data</AppText>
              <AppText variant="caption" tone="soft">{subtitle}</AppText>
            </View>
            {!working ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.closeBtn}>
                <X color={colors.softText} size={18} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {locked ? (
              <View style={styles.lockedBox}>
                <LockKeyhole color={colors.danger} size={15} />
                <AppText variant="caption" weight="semiBold" style={styles.lockedText}>
                  Too many wrong codes were entered, so we locked data downloads on your account to keep your data safe. Contact support@nolsaf.com. Once we confirm it is you, we unlock it and you can try again.
                </AppText>
              </View>
            ) : error && step !== "failed" ? (
              <AppText variant="caption" weight="bold" tone="danger">{error}</AppText>
            ) : null}

            {locked ? null : step === "questions" ? (
              <>
                <FieldButton label="Where do you live?" value={country} onPress={() => setPicker("country")} />
                <FieldButton label="Why do you need it? (optional)" value={reasonLabel || "Choose a reason"} placeholder={!reasonLabel} onPress={() => setPicker("reason")} />
                {reason === "OTHER" ? (
                  <TextInput
                    value={otherReason}
                    onChangeText={setOtherReason}
                    maxLength={200}
                    placeholder="Tell us briefly why"
                    placeholderTextColor={colors.softText}
                    style={styles.input}
                  />
                ) : null}
                <View style={styles.field}>
                  <AppText variant="caption" weight="bold">Format</AppText>
                  <View style={styles.formatRow}>
                    <FormatOption
                      Icon={FileText}
                      title="Readable PDF"
                      text={pdfAvailable ? "To read or print" : "Update the app to use"}
                      on={format === "pdf"}
                      disabled={!pdfAvailable}
                      onPress={() => setFormat("pdf")}
                    />
                    <FormatOption Icon={FileJson} title="JSON file" text="To move your data" on={format === "json"} onPress={() => setFormat("json")} />
                  </View>
                </View>
                <AppText variant="caption" tone="muted" style={styles.noteBox}>
                  We send a code to the email or phone already verified on your account. Your data is released only after you enter it. We record the request and download, and alert your verified email or phone.
                </AppText>
              </>
            ) : step === "code" ? (
              <>
                <View style={styles.sentBox}>
                  {sentTo?.via === "phone" ? <MessageSquare color={colors.primary} size={15} /> : <Mail color={colors.primary} size={15} />}
                  <AppText variant="caption" weight="semiBold" tone="primary" style={styles.flex}>
                    We sent a 6-digit code to {sentTo?.to}. It expires in {sentTo?.minutes ?? 10} minutes.
                  </AppText>
                </View>
                <TextInput
                  value={code}
                  onChangeText={(text) => {
                    const digits = text.replace(/\D/g, "").slice(0, 6);
                    setCode(digits);
                    setError(null);
                    if (digits.length === 6) void confirm(digits);
                  }}
                  autoFocus
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="sms-otp"
                  maxLength={6}
                  placeholder="000000"
                  placeholderTextColor={colors.border}
                  style={styles.codeInput}
                />
                <AppText variant="caption" tone="soft" style={styles.centerText}>
                  It confirms on its own once all six digits are in.
                </AppText>
                <Pressable accessibilityRole="button" onPress={startOver} style={styles.linkRow} hitSlop={6}>
                  <AppText variant="caption" weight="extraBold" tone="primary">Did not get it? Send a new code</AppText>
                </Pressable>
              </>
            ) : step === "working" ? (
              <View style={styles.progressList}>
                {WORK_STAGES.map((s, i) => {
                  const current = WORK_STAGES.findIndex((w) => w.key === stage);
                  const done = i < current;
                  const active = i === current;
                  return (
                    <View key={s.key} style={styles.progressRow}>
                      <View style={[styles.progressDot, done && styles.progressDotDone, active && styles.progressDotActive]}>
                        {done ? <Check color={colors.white} size={13} strokeWidth={3} /> : active ? <ActivityIndicator color={colors.primary} size="small" /> : null}
                      </View>
                      <AppText variant="bodySmall" weight={active ? "extraBold" : "semiBold"} tone={done || active ? "default" : "soft"}>
                        {s.label}
                      </AppText>
                    </View>
                  );
                })}
              </View>
            ) : step === "ready" && copy ? (
              <>
                <View style={styles.readyHero}>
                  <View style={styles.readyIcon}><CheckCircle2 color={colors.success} size={26} /></View>
                  <AppText variant="bodySmall" weight="extraBold">{copy.fileName}</AppText>
                  <AppText variant="caption" tone="soft">
                    {copy.format === "pdf" ? "Readable PDF" : "JSON file"} · {copy.sizeLabel}
                  </AppText>
                </View>
                <View style={styles.countGrid}>
                  {counts.map((c) => (
                    <View key={c.label} style={styles.countCell}>
                      <AppText variant="bodySmall" weight="extraBold">{c.count}</AppText>
                      <AppText variant="caption" tone="soft" numberOfLines={1}>{c.label}</AppText>
                    </View>
                  ))}
                </View>
                {error ? <AppText variant="caption" weight="bold" tone="danger">{error}</AppText> : null}
                <AppText variant="caption" tone="muted" style={styles.noteBox}>
                  {shared
                    ? "Saved or sent. Keep this copy private: it holds your contact details and travel history. We sent a download alert to your verified email or phone."
                    : "Choose where to keep it: Files, Drive, or send it to yourself. Keep it private. We sent a download alert to your verified email or phone."}
                </AppText>
              </>
            ) : step === "failed" ? (
              <View style={styles.readyHero}>
                <View style={[styles.readyIcon, styles.failedIcon]}><AlertTriangle color={colors.danger} size={24} /></View>
                <AppText variant="bodySmall" weight="extraBold">Your copy was not prepared</AppText>
                <AppText variant="caption" tone="soft" style={styles.centerText}>{error || "Try again in a moment."}</AppText>
              </View>
            ) : null}
          </ScrollView>

          {/* Actions stay pinned under the scrolling content, clear of the navigation bar. */}
          {locked ? (
            <AppButton title="Close" variant="secondary" onPress={close} />
          ) : step === "questions" ? (
            <AppButton title="Send code" loading={busy} onPress={sendCode} />
          ) : step === "ready" ? (
            <View style={styles.footerRow}>
              <AppButton title="Done" variant="ghost" onPress={close} style={styles.flex} />
              <AppButton
                title={shared ? "Share again" : "Save or share"}
                loading={sharing}
                onPress={() => void share()}
                icon={<Download color={colors.white} size={16} />}
                style={styles.flex}
              />
            </View>
          ) : step === "failed" ? (
            <View style={styles.footerRow}>
              <AppButton title="Close" variant="ghost" onPress={close} style={styles.flex} />
              <AppButton title="Try again" onPress={startOver} style={styles.flex} />
            </View>
          ) : null}
        </View>
      </View>

      <OptionPickerSheet
        visible={picker === "country"}
        title="Where do you live?"
        options={DATA_EXPORT_COUNTRIES.map((c) => ({ value: c, label: c }))}
        value={country}
        onSelect={(value) => { setCountry(value); setPicker(null); }}
        onClose={() => setPicker(null)}
      />
      <OptionPickerSheet
        visible={picker === "reason"}
        title="Why do you need it?"
        subtitle="Optional"
        options={DATA_EXPORT_REASONS.map(([value, label]) => ({ value, label }))}
        value={reason ?? undefined}
        onSelect={(value) => { setReason(value as DataExportReason); setError(null); setPicker(null); }}
        onClose={() => setPicker(null)}
      />
    </SheetModal>
  );
}

function FormatOption({
  Icon,
  title,
  text,
  on,
  disabled,
  onPress
}: {
  Icon: IconType;
  title: string;
  text: string;
  on: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.formatOption, on && styles.formatOptionOn, disabled && styles.formatOptionDisabled]}
    >
      <Icon color={on ? colors.primary : colors.softText} size={18} />
      <AppText variant="caption" weight="extraBold" tone={on ? "primary" : "default"}>{title}</AppText>
      <AppText variant="caption" tone="soft" numberOfLines={1}>{text}</AppText>
    </Pressable>
  );
}

function FieldButton({ label, value, placeholder, onPress }: { label: string; value: string; placeholder?: boolean; onPress: () => void }) {
  return (
    <View style={styles.field}>
      <AppText variant="caption" weight="bold">{label}</AppText>
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.input}>
        <AppText variant="bodySmall" weight="semiBold" tone={placeholder ? "soft" : "default"} numberOfLines={1} style={styles.flex}>{value}</AppText>
        <ChevronDown color={colors.softText} size={16} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { paddingBottom: spacing[10] },
  content: { gap: spacing[6] },
  loading: { alignItems: "center", gap: spacing[3], padding: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  centerText: { textAlign: "center" },
  pressed: { opacity: 0.85 },
  section: { gap: spacing[3] },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  darkTile: { width: 34, height: 34, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryDeep },
  panel: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  pad: { gap: spacing[2], padding: spacing[4] },
  line: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  tagsOff: { opacity: 0.45 },
  tag: { borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: "#e6f3ee" },
  go: { alignSelf: "flex-start", minHeight: 34, flexDirection: "row", alignItems: "center", gap: 3 },
  get: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 7, borderRadius: radius.full, paddingHorizontal: spacing[4], backgroundColor: colors.primary },
  seen: { paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  thread: { position: "absolute", left: spacing[4] + 16, top: 36, bottom: 36, width: 2, backgroundColor: "#a9cfc3" },
  sight: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  eye: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  eyeNone: { borderColor: "#f0c4c0", backgroundColor: "#fef4f3" },
  who: { maxWidth: "48%", textAlign: "right" },
  policy: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4] },
  leave: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderColor: "#f6d3d0", padding: spacing[4] },
  lockedBox: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], borderRadius: radius.md, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", padding: spacing[3] },
  lockedText: { flex: 1, color: "#991b1b" },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,12,10,0.58)" },
  sheet: { gap: spacing[4], borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, backgroundColor: colors.white, padding: spacing[5], maxHeight: "90%", ...shadows.sheet },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  closeBtn: { width: 36, height: 36, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { gap: spacing[3] },
  linkRow: { alignSelf: "center" },
  footerRow: { flexDirection: "row", gap: spacing[2] },
  formatRow: { flexDirection: "row", gap: spacing[2] },
  formatOption: { flex: 1, minWidth: 0, gap: 2, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: spacing[3] },
  formatOptionOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  formatOptionDisabled: { opacity: 0.5 },
  progressList: { gap: spacing[4], paddingVertical: spacing[4] },
  progressRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  progressDot: { width: 28, height: 28, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  progressDotActive: { borderColor: colors.brand[100], backgroundColor: colors.brand[50] },
  progressDotDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  readyHero: { alignItems: "center", gap: spacing[1], paddingVertical: spacing[2] },
  readyIcon: { width: 52, height: 52, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: "#ecfdf5", marginBottom: spacing[1] },
  failedIcon: { backgroundColor: "#fef2f2" },
  countGrid: { flexDirection: "row", flexWrap: "wrap", borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  countCell: { width: "25%", alignItems: "center", gap: 1, paddingVertical: spacing[2], paddingHorizontal: 2 },
  field: { gap: spacing[1] },
  input: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing[3], color: colors.ink, fontSize: 14 },
  noteBox: { borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing[3] },
  sentBox: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], borderRadius: radius.md, backgroundColor: colors.brand[50], padding: spacing[3] },
  codeInput: { height: 60, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.primary, textAlign: "center", fontSize: 28, letterSpacing: 12, fontWeight: "700", color: colors.ink }
});
