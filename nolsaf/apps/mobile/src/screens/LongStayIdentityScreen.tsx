import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BookOpen, Camera, Check, ChevronDown, FileBadge, Globe, IdCard, ShieldCheck } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppCard, AppInput, AppStack, AppText, SafeScreen, ScreenHeader } from "../components";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { readStayIdentity, StayIdentity } from "../properties/longStayApi";
import { darDay, formatStayDay, isStayDay } from "../properties/longStayDates";
import { IdentityPhoto, StayDocumentType, submitStayIdentity, uploadStayIdentityPhoto } from "../properties/longStayIdentityApi";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayIdentity">;
type Slot = "front" | "back" | "selfie";
type PickedPhoto = { asset: DocumentPicker.DocumentPickerAsset; mime: "image/jpeg" | "image/png" };
type Draft = Partial<Record<Slot, PickedPhoto>>;
const documentTypes: { value: StayDocumentType; label: string; Icon: typeof IdCard }[] = [
  { value: "NATIONAL_ID", label: "National ID", Icon: IdCard },
  { value: "PASSPORT", label: "Passport", Icon: BookOpen },
  { value: "RES_PERMIT", label: "Tanzania residence permit", Icon: FileBadge }
];
const cards = [
  { code: "TZ", label: "Tanzania" },
  { code: "KE", label: "Kenya" },
  { code: "UG", label: "Uganda" },
  { code: "RW", label: "Rwanda" },
  { code: "BI", label: "Burundi" }
];
const cardNumbers: Record<string, RegExp> = {
  TZ: /^\d{20}$/,
  KE: /^\d{7,9}$/,
  UG: /^C[MF][A-Z0-9]{12}$/,
  RW: /^\d{16}$/,
  BI: /^[A-Z0-9]{6,20}$/
};
const statusText = {
  NONE: "ID needed",
  PENDING: "ID under review",
  APPROVED: "ID approved",
  REJECTED: "ID needs attention"
};

function removePickerCopy(photo: PickedPhoto | undefined) {
  if (!photo || Platform.OS === "web") return;
  try {
    const prefix = `${Paths.cache.uri.replace(/\/$/, "")}/DocumentPicker/`;
    if (!photo.asset.uri.startsWith(prefix)) return;
    const relativeName = decodeURIComponent(photo.asset.uri.slice(prefix.length));
    if (!relativeName || relativeName === "." || relativeName === ".." || /[/\\]/.test(relativeName)) return;
    const file = new File(photo.asset.uri);
    if (file.exists) file.delete();
  } catch {
    // This only cleans up a temporary cache copy. It does not affect submission.
  }
}

export function LongStayIdentityScreen({ navigation }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const [identity, setIdentity] = useState<StayIdentity | null>(null);
  const [idType, setIdType] = useState<StayDocumentType>("NATIONAL_ID");
  const [country, setCountry] = useState("TZ");
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [nationality, setNationality] = useState("");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [born, setBorn] = useState("");
  const [expires, setExpires] = useState("");
  const [files, setFiles] = useState<Draft>({});
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const draft = useRef<Draft>({});
  const uploaded = useRef<Partial<Record<Slot, IdentityPhoto>>>({});
  const mounted = useRef(true);
  const locked = useRef(false);
  const choosingPhoto = useRef(false);
  const loadVersion = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const photo of Object.values(draft.current)) removePickerCopy(photo);
      draft.current = {};
      uploaded.current = {};
    };
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    try {
      const result = await readStayIdentity(token);
      if (version === loadVersion.current) setIdentity(result);
    } catch (failure) {
      if (version === loadVersion.current) setError(failure instanceof Error ? failure.message : "Could not load your ID status.");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => {
    void load();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && !locked.current && !choosingPhoto.current) void load();
    });
    return () => {
      subscription.remove();
      loadVersion.current++;
    };
  }, [load]));

  const needsBack = idType !== "PASSPORT";
  const needsNationality = idType !== "NATIONAL_ID";
  const needsCountry = idType !== "RES_PERMIT";
  const issuingCountryName = cards.find(({ code }) => country === code)?.label ?? "Choose country";
  const eligible = Boolean(identity?.phoneVerified && !identity.barred);
  const canReplace = identity?.status === "PENDING" || (identity?.status === "APPROVED" && identity.expiring);
  const showForm = eligible && (identity?.status === "NONE" || identity?.status === "REJECTED" || (canReplace && editing));

  function clearPhotos() {
    for (const photo of Object.values(draft.current)) removePickerCopy(photo);
    draft.current = {};
    uploaded.current = {};
    setFiles({});
  }

  async function pick(slot: Slot) {
    if (locked.current || choosingPhoto.current) return;
    choosingPhoto.current = true;
    setError("");
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "image/png"], copyToCacheDirectory: true, multiple: false });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const mime = asset.mimeType || (/\.png$/i.test(asset.name) ? "image/png" : /\.jpe?g$/i.test(asset.name) ? "image/jpeg" : null);
      const photo = { asset, mime: mime === "image/png" ? "image/png" : "image/jpeg" } as const;
      if (!mounted.current || locked.current || (mime !== "image/jpeg" && mime !== "image/png") || (asset.size != null && asset.size > 2 * 1024 * 1024)) {
        removePickerCopy(photo);
        if (mounted.current && !locked.current) setError("Choose a JPG or PNG photo up to 2 MB.");
        return;
      }
      removePickerCopy(draft.current[slot]);
      delete uploaded.current[slot];
      draft.current = { ...draft.current, [slot]: photo };
      setFiles(draft.current);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : "Could not open your photos.");
    } finally {
      choosingPhoto.current = false;
    }
  }

  async function submit() {
    if (!token || !showForm || locked.current || choosingPhoto.current || loading) return;
    const auth = token;
    const idCountry = needsCountry ? country.trim().toUpperCase() : null;
    const citizenship = needsNationality ? nationality.trim().toUpperCase() : null;
    const idNumber = number.trim().toUpperCase().replace(/[\s-]/g, "");
    const holderName = name.trim().replace(/\s+/g, " ");
    if ((needsCountry && !idCountry) || (needsNationality && !citizenship) || !idNumber || !holderName || !born.trim() || !expires.trim()) {
      setError("Fill in every required document detail.");
      return;
    }
    if ((needsCountry && !/^[A-Z]{2}$/.test(idCountry ?? "")) || (needsNationality && !/^[A-Z]{2}$/.test(citizenship ?? ""))) {
      setError("Enter the two-letter country codes for your document.");
      return;
    }
    const validNumber = idType === "NATIONAL_ID" ? cardNumbers[idCountry ?? ""]?.test(idNumber)
      : /\d/.test(idNumber) && (idType === "PASSPORT" ? /^[A-Z0-9]{6,9}$/ : /^[A-Z0-9]{6,20}$/).test(idNumber);
    if (!validNumber || !/^[\p{L}][\p{L}\p{M} .,'-]{1,119}$/u.test(holderName)) {
      setError("Enter your document number and name as printed on the ID.");
      return;
    }
    if (idType === "RES_PERMIT" && citizenship === "TZ") {
      setError("Tanzanian citizens can use a NIDA card or passport.");
      return;
    }
    const today = darDay();
    const year = Number(today.slice(0, 4)) - Number(born.slice(0, 4));
    const age = year - (today.slice(5) < born.slice(5) ? 1 : 0);
    if (!isStayDay(born) || age < 18 || age > 120 || !isStayDay(expires) || expires < darDay(new Date(), 30)) {
      setError("Check your date of birth and choose an ID valid for at least 30 more days. Tenants must be at least 18.");
      return;
    }
    if (!files.front || (needsBack && !files.back) || !files.selfie) {
      setError("Attach each required photo before submitting.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      async function upload(slot: Slot) {
        const photo = files[slot];
        if (!photo || !mounted.current) throw new Error("Select this photo again.");
        const previous = uploaded.current[slot];
        if (previous) return previous;
        const result = await uploadStayIdentityPhoto(auth, { uri: photo.asset.uri, name: photo.asset.name, file: photo.asset.file, type: photo.mime });
        if (mounted.current) uploaded.current[slot] = result;
        return result;
      }
      const front = await upload("front");
      const back = needsBack ? await upload("back") : null;
      const selfie = await upload("selfie");
      if (!mounted.current) return;
      const result = await submitStayIdentity(auth, { idType, idCountry, nationality: citizenship, idNumber, holderName, dateOfBirth: born, expiresOn: expires, front, back, selfie });
      if (!mounted.current) return;
      setIdentity(result);
      setEditing(false);
      clearPhotos();
      setNumber("");
      setName("");
      setBorn("");
      setExpires("");
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : "Could not submit your ID.");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <SafeScreen>
      <AppStack gap={4}>
        <ScreenHeader title="Long-stay ID" onBack={() => navigation.goBack()} />
        {loading && !identity ? <ActivityIndicator accessibilityLabel="Loading ID status" color={colors.primary} /> : null}
        {identity ? (
          <AppCard tone={identity.status === "APPROVED" ? "success" : "default"}>
            <AppStack gap={2}>
              <View style={styles.status}>
                <ShieldCheck size={20} color={colors.primary} />
                <AppText variant="titleSm" weight="bold">{statusText[identity.status]}</AppText>
              </View>
              {identity.idExpiresOn ? <AppText variant="caption" tone="muted">Document expires {formatStayDay(identity.idExpiresOn)}</AppText> : null}
              {identity.rejectReason ? <AppText variant="bodySmall" tone="danger">{identity.rejectReason}</AppText> : null}
              {identity.barred ? <AppText variant="bodySmall" tone="danger">Contact NoLSAF support about your Longstay account.</AppText> : null}
              {!identity.phoneVerified && !identity.barred ? (
                <AppButton title="Verify phone" variant="secondary" onPress={() => navigation.push("ProfileCompletion", { verifyPhone: true })} />
              ) : null}
              {eligible && canReplace && !editing ? (
                <AppButton title={identity.status === "PENDING" ? "Replace submitted ID" : "Submit a newer ID"}
                  variant="secondary" disabled={loading} onPress={() => setEditing(true)} />
              ) : null}
            </AppStack>
          </AppCard>
        ) : null}
        {showForm ? (
          <AppCard>
            <AppStack gap={3}>
              <AppText variant="titleSm" weight="bold">Document details</AppText>
              <RequiredLabel>Document type</RequiredLabel>
              <View accessibilityRole="radiogroup" accessibilityLabel="Document type" style={styles.selectionGroup}>
                {documentTypes.map(({ value, label, Icon }, index) => {
                  const selected = idType === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled: busy }}
                      disabled={busy}
                      style={({ pressed }) => [styles.selectionRow, index > 0 && styles.selectionDivider, selected && styles.selectionActive, pressed && styles.pressed]}
                      onPress={() => {
                        if (selected || locked.current || choosingPhoto.current) return;
                        setIdType(value);
                        setNumber("");
                        setCountry(value === "NATIONAL_ID" ? "TZ" : "");
                        setCountryPickerOpen(false);
                        setError("");
                        clearPhotos();
                      }}
                    >
                      <View style={styles.selectionIcon}><Icon size={18} color={colors.primary} /></View>
                      <AppText variant="bodySmall" weight={selected ? "bold" : "semiBold"} style={styles.grow}>{label}</AppText>
                      <View style={[styles.radio, selected && styles.radioSelected]}>
                        {selected ? <View style={styles.radioDot} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {idType === "NATIONAL_ID" ? (
                <>
                  <RequiredLabel>Issuing country</RequiredLabel>
                  <View style={styles.selectionGroup}>
                    <Pressable accessibilityRole="button" accessibilityState={{ expanded: countryPickerOpen, disabled: busy }}
                      disabled={busy} onPress={() => setCountryPickerOpen((open) => !open)}
                      accessibilityLabel={`Issuing country, required. ${issuingCountryName}`}
                      style={({ pressed }) => [styles.selectionRow, pressed && styles.pressed]}>
                      <View style={styles.selectionIcon}><Globe size={18} color={colors.primary} /></View>
                      <AppText variant="bodySmall" weight="semiBold" style={styles.grow}>{issuingCountryName}</AppText>
                      <ChevronDown size={17} color={colors.primary} style={countryPickerOpen ? styles.chevronOpen : undefined} />
                    </Pressable>
                    {countryPickerOpen ? cards.map(({ code, label }) => (
                      <Pressable key={code} accessibilityRole="radio" accessibilityState={{ checked: country === code, disabled: busy }} disabled={busy}
                        style={({ pressed }) => [styles.countryRow, styles.selectionDivider, country === code && styles.selectionActive, pressed && styles.pressed]}
                        onPress={() => { setCountry(code); setCountryPickerOpen(false); }}>
                        <AppText variant="bodySmall" style={styles.grow}>{label}</AppText>
                        {country === code ? <Check size={17} color={colors.primary} /> : null}
                      </Pressable>
                    )) : null}
                  </View>
                </>
              ) : needsCountry ? (
                <AppInput required label="Issuing country code" accessibilityLabel="Issuing country code, required" placeholder="Example: TZ" autoCapitalize="characters" maxLength={2} value={country} onChangeText={setCountry} editable={!busy} />
              ) : null}
              {needsNationality ? <AppInput required label="Nationality country code" accessibilityLabel="Nationality country code, required" placeholder="Example: KE" autoCapitalize="characters" maxLength={2} value={nationality} onChangeText={setNationality} editable={!busy} /> : null}
              <AppInput required label="Document number" accessibilityLabel="Document number, required" secureTextEntry autoCapitalize="characters" maxLength={40} value={number} onChangeText={setNumber} editable={!busy} />
              <AppInput required label="Full name as printed on ID" accessibilityLabel="Full name as printed on ID, required" maxLength={120} value={name} onChangeText={setName} editable={!busy} />
              <AppInput required label="Date of birth" accessibilityLabel="Date of birth, required" placeholder="YYYY-MM-DD" maxLength={10} value={born} onChangeText={setBorn} editable={!busy} />
              <AppInput required label="Expiry date" accessibilityLabel="Expiry date, required" placeholder="YYYY-MM-DD" maxLength={10} value={expires} onChangeText={setExpires} editable={!busy} />
            </AppStack>
          </AppCard>
        ) : null}
        {showForm ? (
          <AppCard>
            <AppStack gap={3}>
              <AppText variant="titleSm" weight="bold">Document photos</AppText>
              <AppText variant="caption" tone="muted">Photos are uploaded to NoLSAF’s private document storage when you submit. Use JPG or PNG files up to 2 MB each.</AppText>
              <PhotoButton label={idType === "PASSPORT" ? "Passport photo page" : "Front of ID"} picked={Boolean(files.front)} disabled={busy} onPress={() => void pick("front")} />
              {needsBack ? <PhotoButton label="Back of ID" picked={Boolean(files.back)} disabled={busy} onPress={() => void pick("back")} /> : null}
              <PhotoButton label="Selfie holding your ID" picked={Boolean(files.selfie)} disabled={busy} onPress={() => void pick("selfie")} />
              <AppButton title="Submit ID for review" disabled={loading} loading={busy} onPress={() => void submit()} />
            </AppStack>
          </AppCard>
        ) : null}
        {error ? <AppText tone="danger" accessibilityRole="alert">{error}</AppText> : null}
        <AppButton title="Refresh ID status" variant="secondary" disabled={busy || loading} onPress={() => void load()} />
      </AppStack>
    </SafeScreen>
  );
}

function RequiredLabel({ children }: { children: string }) {
  return (
    <AppText variant="label" weight="semiBold" tone="muted">
      {children}<AppText variant="label" weight="bold" tone="danger">{" *"}</AppText>
    </AppText>
  );
}

function PhotoButton({ label, picked, disabled, onPress }: { label: string; picked: boolean; disabled: boolean; onPress: () => void }) {
  const Icon = picked ? Check : Camera;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, required. ${picked ? "Photo added. Replace photo" : "Add photo"}`}
      disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.selectionRow, styles.photoRow, pressed && styles.pressed]}>
      <View style={styles.selectionIcon}><Icon size={18} color={colors.primary} /></View>
      <View style={styles.grow}><RequiredLabel>{label}</RequiredLabel></View>
      <AppText variant="caption" weight="semiBold" tone="primary">{picked ? "Replace" : "Add photo"}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  grow: { flex: 1, minWidth: 0 },
  selectionGroup: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: "hidden" },
  photoRow: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  selectionRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: 54, paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  selectionIcon: { width: 32, height: 32, borderRadius: radius.sm, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  selectionDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  selectionActive: { backgroundColor: colors.brand[50] },
  radio: { width: 18, height: 18, borderWidth: 1, borderColor: colors.softText, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: radius.full, backgroundColor: colors.primary },
  chevronOpen: { transform: [{ rotate: "180deg" }] },
  countryRow: { flexDirection: "row", alignItems: "center", minHeight: 46, gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  pressed: { opacity: 0.7 }
});
