import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  LockKeyhole
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppStack, AppText, SafeScreen, ScreenHeader } from "../components";
import { ContactChange } from "../components/ContactChange";
import { ProfileTop } from "../components/ProfileTop";
import { useSecureScreen } from "../lib/secureScreen";
import { apiUploadFile, getErrorMessage } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "ProfileCompletion">;

function memberSince(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: "Traveller"
};

function roleLabel(role?: string | null) {
  const key = String(role || "CUSTOMER").toUpperCase();
  return ROLE_LABELS[key] || key;
}

const GENDER_OPTIONS = ["Male", "Female", "Other"] as const;

export function ProfileCompletionScreen({ navigation, route }: Props) {
  useSecureScreen();
  const { token, user, updateProfile, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || user?.name || "");
  const [address, setAddress] = useState(user?.address || "");
  const [tin, setTin] = useState(user?.tin || "");
  const [nationality, setNationality] = useState(user?.nationality || "");
  const [gender, setGender] = useState(user?.gender || "");
  const [loading, setLoading] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [showTin, setShowTin] = useState(false);

  const displayName = user?.fullName || user?.name || user?.email || "NoLSAF customer";
  const since = memberSince(user?.createdAt);

  // The next step on the top card goes to the place where it is done.
  const page = useRef<ScrollView>(null);
  const contactAt = useRef(0);
  const detailsAt = useRef(0);
  const nameField = useRef<TextInput>(null);
  const addressField = useRef<TextInput>(null);
  const nationalityField = useRef<TextInput>(null);
  const toContact = () => page.current?.scrollTo({ y: contactAt.current, animated: true });
  const toDetails = (field: RefObject<TextInput | null>) => () => {
    page.current?.scrollTo({ y: detailsAt.current, animated: true });
    field.current?.focus();
  };

  // Same checklist as the web account page, read from what is saved, so both agree on "complete".
  const checks = [
    { done: Boolean(user?.fullName || user?.name), label: "Add your name", go: toDetails(nameField) },
    { done: Boolean(user?.emailVerifiedAt), label: user?.email ? "Verify your email" : "Add an email", go: toContact },
    { done: Boolean(user?.phone), label: "Link a phone number", go: toContact },
    { done: Boolean(user?.avatarUrl), label: "Add a profile photo", go: () => void uploadTravellerPhoto() },
    { done: Boolean(String(user?.address || "").trim()), label: "Add your address", go: toDetails(addressField) },
    { done: Boolean(String(user?.nationality || "").trim()), label: "Add your nationality", go: toDetails(nationalityField) }
  ];
  const nextStep = checks.find((c) => !c.done);

  const dirty =
    fullName.trim() !== (user?.fullName || user?.name || "").trim() ||
    address.trim() !== (user?.address || "").trim() ||
    nationality.trim() !== (user?.nationality || "").trim() ||
    tin.trim() !== (user?.tin || "").trim() ||
    gender !== (user?.gender || "");

  async function uploadTravellerPhoto() {
    if (!token) {
      Alert.alert("Profile photo", "Please sign in to update your profile photo.");
      return;
    }
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["image/jpeg", "image/png"],
        multiple: false,
        copyToCacheDirectory: true
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      setUploadingPhoto(true);
      const uploaded = await apiUploadFile<{ secure_url?: string; url?: string }>("/api/uploads/cloudinary/upload", {
        token,
        file: {
          uri: asset.uri,
          name: asset.name || `traveller-${user?.id || "profile"}.jpg`,
          type: asset.mimeType || "image/jpeg",
          file: (asset as any).file || null
        },
        fields: { folder: "avatars" }
      });
      const avatarUrl = uploaded.secure_url || uploaded.url;
      if (!avatarUrl) throw new Error("Upload completed without a photo URL.");
      await updateProfile({ avatarUrl });
    } catch (err) {
      Alert.alert("Profile photo", err instanceof Error ? err.message : "Could not update your profile photo.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function submit() {
    setLoading(true);
    setSaveStatus(null);
    try {
      await updateProfile({
        fullName: fullName.trim() || undefined,
        name: fullName.trim() || undefined,
        address: address.trim() || undefined,
        tin: tin.trim() || undefined,
        nationality: nationality.trim() || undefined,
        gender: gender || undefined
      });
      setSaveStatus({ type: "success", message: "Saved" });
    } catch (e) {
      setSaveStatus({ type: "error", message: getErrorMessage(e, "Failed to update profile. Please try again.") });
    } finally {
      setLoading(false);
    }
  }

  if (route.params?.verifyPhone) {
    return (
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={4}>
          <ScreenHeader title="Verify phone" onBack={() => navigation.goBack()} />
          <AppText variant="bodySmall" tone="muted">Confirm the phone number on your account to continue with your Longstay ID.</AppText>
          <View style={styles.group}>
            <ContactChange field="phone" value={user?.phone} verified={Boolean(user?.phoneVerifiedAt)} token={token} onChanged={async () => { await refreshProfile(); navigation.goBack(); }} />
          </View>
          {user?.phoneVerifiedAt ? <AppButton title="Back to Longstay ID" onPress={() => navigation.goBack()} /> : null}
        </AppStack>
      </SafeScreen>
    );
  }

  return (
    <SafeScreen scrollRef={page} contentStyle={styles.screen}>
      <View style={styles.content}>
        <ScreenHeader title="My Profile" onBack={() => navigation.goBack()} />

        <ProfileTop
          name={displayName}
          about={`${roleLabel(user?.role)}${since ? ` · Since ${since}` : ""}`}
          photo={user?.avatarUrl}
          uploading={uploadingPhoto}
          onPhoto={() => void uploadTravellerPhoto()}
          done={checks.map((check) => check.done)}
          next={nextStep?.label}
          onNext={() => nextStep?.go()}
        />

        <View onLayout={(event) => { contactAt.current = event.nativeEvent.layout.y; }}>
        <Section title="Contact" hint="Your receipts and sign-in codes go here">
          <View style={styles.group}>
            <ContactChange field="email" value={user?.email} verified={Boolean(user?.emailVerifiedAt)} token={token} onChanged={refreshProfile} place="first" />
            <ContactChange field="phone" value={user?.phone} verified={Boolean(user?.phoneVerifiedAt)} token={token} onChanged={refreshProfile} place="last" />
          </View>
        </Section>
        </View>

        <View onLayout={(event) => { detailsAt.current = event.nativeEvent.layout.y; }}>
        <Section title="Personal details" hint="For your invoices and tour papers">
          <View style={styles.group}>
            <Field inputRef={nameField} label="Full name" value={fullName} onChangeText={setFullName} placeholder="As on your ID or passport" textContentType="name" />
            <Field inputRef={addressField} label="Address" value={address} onChangeText={setAddress} placeholder="City and country" />
            <Field inputRef={nationalityField} label="Nationality" value={nationality} onChangeText={(text) => setNationality(text.replace(/\d+/g, ""))} placeholder="Such as Tanzanian" autoCapitalize="words" />
            <View style={styles.field}>
              <View style={styles.flex}>
                <AppText variant="caption" weight="semiBold" tone="muted">Gender</AppText>
                <View style={styles.genders}>
                  {GENDER_OPTIONS.map((option) => {
                    const active = gender === option;
                    return (
                      <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: active }} hitSlop={6} onPress={() => setGender(active ? "" : option)} style={styles.gender}>
                        <View style={[styles.ring, active && styles.ringOn]}>{active ? <View style={styles.ringDot} /> : null}</View>
                        <AppText variant="bodySmall" weight={active ? "semiBold" : "regular"} tone={active ? "primary" : "default"}>{option}</AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
            <Field label="TIN, if you have one" value={tin} onChangeText={setTin} placeholder="For your invoices" autoCapitalize="characters" secureTextEntry={Platform.OS !== "web" && !showTin}
              eye={Platform.OS !== "web" && tin ? (
                <Pressable accessibilityRole="button" accessibilityLabel={showTin ? "Hide tax ID" : "Show tax ID"} onPress={() => setShowTin((current) => !current)} hitSlop={10}>
                  {showTin ? <EyeOff color={colors.mutedText} size={20} /> : <Eye color={colors.mutedText} size={20} />}
                </Pressable>
              ) : null} />
            {dirty || loading ? <View style={styles.save}><AppButton title="Save changes" loading={loading} onPress={submit} /></View> : null}
            {saveStatus && !(dirty && saveStatus.type === "success") ? (
              <View accessibilityLiveRegion="polite" style={[styles.said, saveStatus.type === "error" && styles.saidError]}>
                {saveStatus.type === "success" ? <CheckCircle2 color={colors.success} size={17} /> : <AlertTriangle color={colors.danger} size={17} />}
                <AppText variant="label" weight="semiBold" tone={saveStatus.type === "success" ? "success" : "danger"} style={styles.flex}>{saveStatus.message}</AppText>
              </View>
            ) : null}
          </View>
        </Section>
        </View>

        <Pressable accessibilityRole="button" onPress={() => navigation.navigate("AccountSecurity", { mode: "2fa" })} style={({ pressed }) => [styles.group, styles.guard, pressed && styles.rowPressed]}>
          <LockKeyhole color={user?.twoFactorEnabled ? colors.primary : colors.warningText} size={20} />
          <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>Two-step verification</AppText>
          <AppText variant="label" weight="bold" tone={user?.twoFactorEnabled ? "success" : "warning"}>{user?.twoFactorEnabled ? "On" : "Turn on"}</AppText>
          <ChevronRight color={colors.softText} size={17} />
        </Pressable>
      </View>
    </SafeScreen>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <AppText accessibilityRole="header" variant="titleSm" weight="bold">
          {title}
        </AppText>
        {hint ? (
          <AppText variant="label" tone="muted">
            {hint}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** One line of the form: its name above, what was written under it. The whole line can be touched. */
function Field({ label, inputRef, eye, ...props }: TextInputProps & { label: string; inputRef?: RefObject<TextInput | null>; eye?: ReactNode }) {
  const own = useRef<TextInput>(null), field = inputRef ?? own;
  const [on, setOn] = useState(false);
  return (
    <Pressable accessible={false} onPress={() => field.current?.focus()} style={[styles.field, on && styles.fieldOn]}>
      <View style={styles.flex}>
        <AppText variant="caption" weight="semiBold" tone={on ? "primary" : "muted"}>{label}</AppText>
        {/* Android shows hidden words in plain text when they have their own font. */}
        <TextInput ref={field} accessibilityLabel={label} placeholderTextColor={colors.softText} {...props} onFocus={() => setOn(true)} onBlur={() => setOn(false)}
          style={[styles.input, !props.secureTextEntry && { fontFamily: fonts.medium }]} />
      </View>
      {eye}
    </Pressable>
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
  sectionHeader: {
    gap: 2,
    paddingHorizontal: 2
  },
  group: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#c6ddd5",
    backgroundColor: colors.white,
    overflow: "hidden"
  },
  guard: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4] },
  field: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: 9, paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: "#dfebe7" },
  fieldOn: { borderBottomColor: colors.primary, backgroundColor: "#f3faf7" },
  input: { minHeight: 28, padding: 0, color: colors.ink, fontSize: 16 },
  genders: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing[6], rowGap: spacing[2], paddingVertical: 5 },
  gender: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 8 },
  ring: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#9ab7ac", alignItems: "center", justifyContent: "center" },
  ringOn: { borderColor: colors.primary },
  ringDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  save: { padding: spacing[4] },
  said: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[3], backgroundColor: "#eef8f5" },
  saidError: { backgroundColor: "#fdecea" },
  rowPressed: {
    backgroundColor: colors.surface
  }
});
