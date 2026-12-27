import * as DocumentPicker from "expo-document-picker";
import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BookOpen, Camera, Check, FileBadge, IdCard, LockKeyhole, UserRound } from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Image, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppInput, AppText, SafeScreen, ScreenHeader } from "../components";
import { CountryField } from "../components/CountryField";
import { DateParts } from "../components/DateParts";
import { countryName } from "../lib/countries";
import { MAX_PHOTO_BYTES, PickedPhoto, photoMime, removePickerCopy } from "../lib/pickedPhoto";
import { useSecureScreen } from "../lib/secureScreen";
import { RootStackParamList } from "../navigation/types";
import { readStayIdentity, StayIdentity } from "../properties/longStayApi";
import { CARD_COUNTRIES, cleanName, cleanNumber, IdentityDraft, identityProblems } from "../properties/identityCheck";
import { formatStayDay } from "../properties/longStayDates";
import { IdentityPhoto, StayDocumentType, submitStayIdentity, uploadStayIdentityPhoto } from "../properties/longStayIdentityApi";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayIdentity">;
type Slot = "front" | "back" | "selfie";
type Draft = Partial<Record<Slot, PickedPhoto>>;
const documentTypes: { value: StayDocumentType; label: string; Icon: typeof IdCard }[] = [
  { value: "NATIONAL_ID", label: "National ID", Icon: IdCard },
  { value: "PASSPORT", label: "Passport", Icon: BookOpen },
  { value: "RES_PERMIT", label: "Residence permit", Icon: FileBadge }
];
export function LongStayIdentityScreen({ navigation }: Props) {
  useSecureScreen();
  const { token } = useAuth();
  const [identity, setIdentity] = useState<StayIdentity | null>(null);
  const [idType, setIdType] = useState<StayDocumentType>("NATIONAL_ID");
  const [country, setCountry] = useState("TZ");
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
  /** Mistakes are shown only after a first try to send. */
  const [tried, setTried] = useState(false);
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
  const eligible = Boolean(identity?.phoneVerified && !identity.barred);
  const canReplace = identity?.status === "PENDING" || (identity?.status === "APPROVED" && identity.expiring);
  const showForm = eligible && (identity?.status === "NONE" || identity?.status === "REJECTED" || (canReplace && editing));

  const details: IdentityDraft = { idType, country, nationality, number, name, born, expires };
  const problems = identityProblems(details);
  const detailsDone = !Object.keys(problems).length;
  const photosDone = Boolean(files.front && files.selfie && (!needsBack || files.back));
  const shown = tried ? problems : {};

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
      const mime = photoMime(asset);
      const photo: PickedPhoto = { asset, mime: mime ?? "image/jpeg" };
      const tooLarge = asset.size != null && asset.size > MAX_PHOTO_BYTES;
      if (!mounted.current || locked.current || !mime || tooLarge) {
        removePickerCopy(photo);
        if (mounted.current && !locked.current) setError(tooLarge ? "This photo is larger than 2 MB. Choose a smaller one, or a screenshot of it." : "Choose a JPG or PNG photo.");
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
    setTried(true);
    if (!detailsDone || !photosDone) {
      setError(detailsDone ? "Add the photos that are missing." : "Look at the parts marked in red.");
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
      const result = await submitStayIdentity(auth, { idType, idCountry: idType === "RES_PERMIT" ? null : country, nationality: needsNationality ? nationality : null, idNumber: cleanNumber(number), holderName: cleanName(name), dateOfBirth: born, expiresOn: expires, front, back, selfie });
      if (!mounted.current) return;
      setIdentity(result);
      setEditing(false);
      clearPhotos();
      setNumber("");
      setName("");
      setBorn("");
      setExpires("");
      setTried(false);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : "Could not submit your ID.");
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function chooseType(value: StayDocumentType) {
    if (idType === value || locked.current || choosingPhoto.current) return;
    setIdType(value);
    setNumber("");
    setCountry(value === "NATIONAL_ID" ? "TZ" : "");
    setNationality("");
    setError("");
    setTried(false);
    clearPhotos();
  }

  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title="Your ID" subtitle="Once, for every long stay" onBack={() => navigation.goBack()} />
      {loading && !identity ? <PageLoading label="Loading your ID" /> : null}
      {!loading && !identity ? <LoadProblem what="Your ID" message={error} onRetry={() => void load()} /> : null}
      {identity ? <Standing identity={identity} /> : null}
      {identity && !identity.phoneVerified && !identity.barred ? <AppButton title="Verify my phone first" onPress={() => navigation.push("ProfileCompletion", { verifyPhone: true })} /> : null}
      {identity?.barred ? <AppButton title="Talk to NoLSAF" onPress={() => navigation.navigate("AccountResources", { mode: "support" })} /> : null}
      {eligible && canReplace && !editing ? (
        <AppButton title={identity?.status === "PENDING" ? "Send another one" : "Send my newer ID"} variant="secondary" disabled={loading} onPress={() => setEditing(true)} />
      ) : null}

      {showForm ? (
        <View>
          <Step n={1} title="Which ID do you have?" done={!problems.country && !problems.nationality}>
            <View accessibilityRole="radiogroup" accessibilityLabel="Which ID do you have" style={styles.kinds}>
              {documentTypes.map(({ value, label, Icon }) => {
                const on = idType === value;
                return (
                  <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} onPress={() => chooseType(value)} style={[styles.kind, on && styles.on]}>
                    <Icon size={24} color={on ? colors.white : colors.primary} />
                    <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "inverse" : "default"} style={styles.center}>{label}</AppText>
                  </Pressable>
                );
              })}
            </View>
            {idType === "NATIONAL_ID" ? (
              <View accessibilityRole="radiogroup" accessibilityLabel="Country of the card" style={styles.places}>
                {CARD_COUNTRIES.map((code) => {
                  const on = country === code;
                  return (
                    <Pressable key={code} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} hitSlop={4} onPress={() => setCountry(code)} style={[styles.place, on && styles.placeOn]}>
                      <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"}>{countryName(code)}</AppText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {idType === "PASSPORT" ? <CountryField label="Country that gave the passport" value={country} error={shown.country} disabled={busy} onChange={(code) => { setCountry(code); if (!nationality) setNationality(code); }} /> : null}
            {needsNationality ? <CountryField label="Your nationality" value={nationality} error={shown.nationality} disabled={busy} onChange={setNationality} /> : null}
          </Step>

          <Step n={2} title="As it is printed" done={detailsDone}>
            <AppInput label="Number" accessibilityLabel="Document number" secureTextEntry autoCapitalize="characters" autoCorrect={false} maxLength={40} value={number} error={shown.number} onChangeText={setNumber} editable={!busy} style={styles.input}
              hint={idType === "NATIONAL_ID" && country === "TZ" ? <AppText variant="label" tone={cleanNumber(number).length === 20 ? "success" : "muted"}>{`${cleanNumber(number).length} of 20`}</AppText> : undefined} />
            <AppInput label="Full name" accessibilityLabel="Full name as printed" autoCapitalize="words" autoCorrect={false} maxLength={120} value={name} error={shown.name} onChangeText={setName} editable={!busy} style={styles.input} />
            <DateParts key={`born-${identity?.status}`} label="Date of birth" value={born} error={shown.born} disabled={busy} onChange={setBorn} />
            <DateParts key={`last-${identity?.status}`} label="Last day it is valid" value={expires} error={shown.expires} disabled={busy} onChange={setExpires} />
          </Step>

          <Step n={3} title="Clear photos" done={photosDone} last>
            <AppText variant="label" tone="muted">All four corners in the picture, every word easy to read. JPG or PNG, up to 2 MB each.</AppText>
            <View style={styles.photos}>
              <PhotoFrame label={idType === "PASSPORT" ? "Photo page" : "Front"} photo={files.front} missing={tried && !files.front} disabled={busy} onPress={() => void pick("front")} />
              {needsBack ? <PhotoFrame label="Back" photo={files.back} missing={tried && !files.back} disabled={busy} onPress={() => void pick("back")} /> : null}
              <PhotoFrame face label="You, holding it" photo={files.selfie} missing={tried && !files.selfie} disabled={busy} onPress={() => void pick("selfie")} />
            </View>
          </Step>

          <View style={styles.send}>
            {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
            <AppButton title="Send my ID" disabled={loading} loading={busy} onPress={() => void submit()} />
            {editing ? <AppButton title="Not now" variant="secondary" disabled={busy} onPress={() => { setEditing(false); setError(""); }} /> : null}
            <View style={styles.private}>
              <LockKeyhole size={16} color={colors.primary} />
              <AppText variant="label" tone="muted" style={styles.grow}>Kept private and read only by NoLSAF. The landlord never sees these photos.</AppText>
            </View>
          </View>
        </View>
      ) : null}
      {identity && !showForm && error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
      {identity?.status === "PENDING" && !editing ? <AppButton title="Check again" variant="ghost" loading={loading} onPress={() => void load()} /> : null}
    </SafeScreen>
  );
}

/** The ID as a card: its colour and words say where it stands. */
function Standing({ identity }: { identity: StayIdentity }) {
  const { status } = identity;
  const wrong = identity.barred || status === "REJECTED";
  const ink = wrong ? colors.warning : status === "APPROVED" ? colors.success : colors.primary;
  const words = identity.barred ? { title: "Long stays are closed for your account", text: "Talk to NoLSAF and we will look at it with you." }
    : status === "APPROVED" ? { title: identity.expiring ? "Approved, but it ends soon" : "Your ID is approved", text: "You can sign a lease and pay." }
      : status === "PENDING" ? { title: "We are checking your ID", text: "You can ask for a home while you wait. You need the approval to sign." }
        : status === "REJECTED" ? { title: "Please send it again", text: identity.rejectReason || "We could not accept this ID." }
          : { title: "No ID yet", text: "You need it before you sign a lease. It takes about two minutes." };
  return (
    <View accessible accessibilityLiveRegion="polite" style={[styles.standing, { borderColor: ink }]}>
      <View style={[styles.face, { borderColor: ink }]}><UserRound size={26} color={ink} /></View>
      <View style={styles.grow}>
        <AppText variant="body" weight="bold" tone={wrong ? "warning" : status === "APPROVED" ? "success" : "primary"}>{words.title}</AppText>
        <AppText variant="label" tone="muted">{words.text}</AppText>
        {identity.idExpiresOn ? <AppText variant="label" tone="muted">Valid until {formatStayDay(identity.idExpiresOn)}</AppText> : null}
      </View>
      {status === "APPROVED" && !wrong ? <View style={styles.stamp}><Check size={16} color={colors.white} strokeWidth={3} /></View> : null}
    </View>
  );
}

/** One of three steps on a line. The circle turns green when its part is ready. */
function Step({ n, title, done, last, children }: { n: number; title: string; done: boolean; last?: boolean; children: ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View style={[styles.dot, done && styles.dotDone]}>{done ? <Check size={15} color={colors.white} strokeWidth={3} /> : <AppText variant="label" weight="bold" tone="primary">{n}</AppText>}</View>
        {last ? null : <View style={[styles.line, done && styles.lineDone]} />}
      </View>
      <View style={styles.body}>
        <AppText accessibilityRole="header" accessibilityLabel={`${title}. ${done ? "Ready" : "Not ready yet"}`} variant="body" weight="bold">{title}</AppText>
        {children}
      </View>
    </View>
  );
}

function PhotoFrame({ label, photo, face, missing, disabled, onPress }: { label: string; photo?: PickedPhoto; face?: boolean; missing: boolean; disabled: boolean; onPress: () => void }) {
  const Icon = face ? UserRound : Camera;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${photo ? "Photo added. Touch to change it" : "Add a photo"}`} disabled={disabled} onPress={onPress} style={styles.photo}>
      <View style={[styles.frame, photo && styles.frameOn, missing && styles.frameMissing]}>
        {photo ? <Image source={{ uri: photo.asset.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : <Icon size={24} color={missing ? colors.danger : colors.primary} />}
        {photo ? <View style={styles.tick}><Check size={13} color={colors.white} strokeWidth={3} /></View> : null}
      </View>
      <AppText variant="label" tone={missing ? "danger" : "muted"} style={styles.center}>{label}</AppText>
    </Pressable>
  );
}

const DOT = 28;
const styles = StyleSheet.create({
  page: { gap: spacing[4] },
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  standing: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3], borderWidth: 1.5, borderRadius: radius.sm, backgroundColor: colors.card },
  face: { width: 44, height: 52, borderWidth: 1.5, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  stamp: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.success },
  step: { flexDirection: "row", gap: spacing[3] },
  rail: { width: DOT, alignItems: "center" },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 1.5, borderColor: colors.brand[300], alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  dotDone: { backgroundColor: colors.success, borderColor: colors.success },
  line: { flex: 1, width: 2, backgroundColor: colors.brand[100] },
  lineDone: { backgroundColor: colors.success },
  body: { flex: 1, minWidth: 0, gap: spacing[3], paddingTop: 2, paddingBottom: spacing[5] },
  kinds: { flexDirection: "row", gap: spacing[2] },
  kind: { flex: 1, minWidth: 0, minHeight: 78, alignItems: "center", justifyContent: "center", gap: spacing[1], padding: spacing[1], borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.card },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  places: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing[4], rowGap: spacing[1] },
  place: { minHeight: 34, justifyContent: "center", borderBottomWidth: 2, borderColor: "transparent" },
  placeOn: { borderColor: colors.primary },
  input: { minHeight: 46, borderRadius: radius.sm, fontSize: 15, paddingHorizontal: spacing[3] },
  photos: { flexDirection: "row", gap: spacing[2] },
  photo: { flex: 1, minWidth: 0, gap: spacing[1] },
  frame: { height: 76, alignItems: "center", justifyContent: "center", overflow: "hidden", borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.brand[300], borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  frameOn: { borderStyle: "solid", borderColor: colors.success },
  frameMissing: { borderColor: colors.danger },
  tick: { position: "absolute", right: 4, bottom: 4, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.success },
  send: { gap: spacing[3] },
  private: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2] }
});
