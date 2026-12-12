import { AppButton, AppInput, AppText, colors, getErrorMessage, radius, spacing } from "@nolsaf/native-ui";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { ArrowLeft, Briefcase, Camera, Check, ChevronRight, FileText, Mail, Phone, ShieldCheck, Upload, User, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth, type AccountDocument } from "../auth";
import { allowedOwnerDocuments, existingLicenceDate, maxOwnerDocumentBytes, ownerDocumentStatus, ownerLicenceExpiry, saveOwnerDocument, updateOwnerProfile, uploadOwnerProfileFile, type ContactField } from "../ownerProfile";
import { OwnerContactEditor } from "./OwnerContactEditor";

const documents = [
  { key: "TIN_CERTIFICATE", title: "TIN certificate", description: "Tax registration from TRA", icon: FileText },
  { key: "BUSINESS_LICENCE", title: "Business licence", description: "Current business licence", icon: Briefcase },
] as const;
type DocumentType = typeof documents[number]["key"];
type Draft = Partial<Record<"fullName" | "tin" | "address", string>>;

export function OwnerProfileSheet({ visible, onClose, onOpenPayouts }: {
  visible: boolean; onClose: () => void; onOpenPayouts: () => void;
}) {
  const { token, user, refreshProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<Draft>({});
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [photoFailed, setPhotoFailed] = useState(false);
  const [contact, setContact] = useState<{ field: ContactField; verify: boolean } | null>(null);
  const [contactMessage, setContactMessage] = useState("");
  const [cooldown, setCooldown] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [editingDoc, setEditingDoc] = useState<DocumentType | null>(null);
  const [docError, setDocError] = useState("");
  const [saved, setSaved] = useState<Partial<Record<DocumentType, AccountDocument>>>({});
  const [busy, setBusy] = useState<"photo" | "profile" | DocumentType | null>(null);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState("");
  const operation = useRef(false);
  const reading = useRef<Promise<void> | null>(null);

  const reload = useCallback(async (afterWrite = false) => {
    if (!token) return;
    if (reading.current) {
      await reading.current.catch(() => undefined);
      if (!afterWrite) return;
    }
    setLoading(true);
    setReadError("");
    const request = refreshProfile();
    reading.current = request;
    try {
      await request;
      setSaved({});
    } catch {
      setReadError("Could not refresh your profile. Pull down to try again.");
    } finally {
      reading.current = null;
      setLoading(false);
    }
  }, [refreshProfile, token]);

  useEffect(() => {
    if (!visible) return;
    setDraft({});
    setContact(null);
    setContactMessage("");
    setCooldown(false);
    setEditingDoc(null);
    setExpiry("");
    setDocError("");
    setProfileError("");
    setProfileMessage("");
    setPhotoError("");
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    void reload();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && !operation.current) void reload();
    });
    return () => sub.remove();
  }, [visible, reload]);
  useEffect(() => setPhotoFailed(false), [user?.avatarUrl]);

  const fullName = draft.fullName ?? user?.fullName ?? user?.name ?? "";
  const unavailable = !Array.isArray(user?.documents) || user.documentsUnavailable === true;
  const latestDocument = (type: DocumentType) => saved[type] ?? user?.documents?.find((doc) =>
    doc.type.toUpperCase() === type || type === "BUSINESS_LICENCE" && doc.type.toUpperCase() === "BUSINESS_LICENSE");

  async function run(kind: NonNullable<typeof busy>, action: (session: string) => Promise<void>) {
    if (!token || operation.current || reading.current) return;
    operation.current = true;
    setBusy(kind);
    try { await action(token); }
    finally { operation.current = false; setBusy(null); }
  }

  function pickPhoto() {
    setPhotoError("");
    void run("photo", async (session) => {
      try {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
        if (result.canceled) return;
        const photo = result.assets[0];
        const avatarUrl = await uploadOwnerProfileFile(session, "avatars", {
          uri: photo.uri, name: photo.fileName || photo.uri.split("/").pop() || "profile.jpg",
          type: photo.mimeType || "image/jpeg", file: photo.file,
        });
        await updateOwnerProfile(session, { avatarUrl });
        await reload(true);
      } catch (failure) {
        setPhotoError(getErrorMessage(failure, "Could not update your profile photo."));
      }
    });
  }

  function saveProfile() {
    setProfileMessage("");
    setProfileError("");
    if (!fullName.trim()) { setProfileError("Enter your full name."); return; }
    const fields = Object.fromEntries(Object.entries(draft).map(([field, value]) => [field, value.trim()]));
    if (!Object.keys(fields).length) return;
    void run("profile", async (session) => {
      try {
        await updateOwnerProfile(session, fields);
        await reload(true);
        setDraft({});
        setProfileMessage("Profile saved.");
      } catch (failure) {
        setProfileError(getErrorMessage(failure, "Could not save your profile."));
      }
    });
  }

  function pickDocument(type: DocumentType) {
    setDocError("");
    const date = type === "BUSINESS_LICENCE" ? ownerLicenceExpiry(expiry) : null;
    if (type === "BUSINESS_LICENCE" && !date) {
      setDocError("Enter a valid expiry date today or later using DD/MM/YYYY.");
      return;
    }
    void run(type, async (session) => {
      try {
        const picked = await DocumentPicker.getDocumentAsync({ type: allowedOwnerDocuments, copyToCacheDirectory: true });
        if (picked.canceled) return;
        const asset = picked.assets[0];
        if (asset.size !== undefined && asset.size > maxOwnerDocumentBytes) throw new Error("Choose a file of 15 MB or smaller.");
        const mime = asset.mimeType || asset.file?.type || "";
        if (!allowedOwnerDocuments.includes(mime)) throw new Error("Choose a PDF, JPG, PNG or WebP file.");
        const file = { uri: asset.uri, name: asset.name, type: mime, size: asset.size, file: asset.file };
        const url = await uploadOwnerProfileFile(session, "owner-documents", file);
        const result = await saveOwnerDocument(session, type, url, file, date ?? undefined);
        if (result.data?.doc) setSaved((current) => ({ ...current, [type]: result.data.doc }));
        setEditingDoc(null);
        await reload(true);
      } catch (failure) {
        setDocError(getErrorMessage(failure, "Could not upload this document."));
      }
    });
  }

  const initials = fullName.trim().split(/\s+/).slice(0, 2).map((part) => part.slice(0, 1).toUpperCase()).join("") || "O";
  const closeEditor = () => contact ? setContact(null) : onClose();
  return <Modal visible={visible} animationType="slide" onRequestClose={closeEditor}>
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        {contact ? <Pressable accessibilityRole="button" accessibilityLabel="Back to profile" style={styles.iconButton} onPress={closeEditor}><ArrowLeft size={20} color={colors.ink} /></Pressable> : null}
        <View style={styles.flex}>
          <AppText variant="caption" tone="primary" style={styles.eyebrow}>YOUR ACCOUNT</AppText>
          <AppText variant="title" weight="bold" accessibilityRole="header" style={styles.pageTitle}>{contact ? "Contact security" : "Personal profile"}</AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close profile" onPress={onClose} style={styles.iconButton}><X size={20} color={colors.ink} /></Pressable>
      </View>
      <ScrollView key={contact?.field ?? "profile"} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[5] }]}
        refreshControl={!contact ? <RefreshControl refreshing={loading} onRefresh={() => { if (!operation.current) void reload(); }} tintColor={colors.primary} /> : undefined}>
        {contact && token ? <OwnerContactEditor token={token} field={contact.field} current={user?.[contact.field] ?? ""} verify={contact.verify}
          onDone={async (until) => {
            setContactMessage(contact.field === "email" ? "Email address verified." : "Phone number verified.");
            setCooldown(Boolean(until));
            setContact(null);
            await reload(true);
          }} /> : <>
          {readError ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{readError}</AppText> : null}
          <View style={styles.identity}>
            <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={pickPhoto} disabled={!!busy || loading} style={styles.avatarButton}>
              <View style={styles.avatar}>
                {user?.avatarUrl && !photoFailed ? <Image source={{ uri: user.avatarUrl }} onError={() => setPhotoFailed(true)} style={styles.avatarImage} accessibilityLabel="Profile photo" />
                  : <AppText variant="title" weight="bold" tone="primary">{initials}</AppText>}
              </View>
              <View style={styles.cameraBadge}><Camera size={14} color={colors.white} /></View>
            </Pressable>
            <AppText variant="titleSm" weight="bold" style={styles.profileName}>{user?.fullName || user?.name || "Owner profile"}</AppText>
            <View style={styles.roleBadge}><AppText variant="caption" tone="primary" weight="semiBold">Property owner</AppText></View>
            <Pressable accessibilityRole="button" onPress={pickPhoto} disabled={!!busy || loading} style={styles.photoAction}>
              <AppText variant="caption" weight="semiBold" tone="primary">{busy === "photo" ? "Updating photo…" : "Edit photo"}</AppText>
            </Pressable>
          </View>
          {photoError ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{photoError}</AppText> : null}

          <View style={styles.card}>
            <Section title="Contact & verification" icon={<ShieldCheck size={18} color={colors.primary} />} />
            <AppText variant="caption" tone="muted">Used for sign-in, booking updates and account recovery.</AppText>
            {(["email", "phone"] as const).map((field) => {
              const value = user?.[field];
              const verified = Boolean(field === "email" ? user?.emailVerifiedAt : user?.phoneVerifiedAt);
              const Icon = field === "email" ? Mail : Phone;
              const label = field === "email" ? "Email address" : "Phone number";
              return <View key={field} style={styles.contactRow}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${label}${value ? `, ${value}` : ", missing"}`}
                  accessibilityHint={`Manage your ${label.toLowerCase()}`} accessibilityState={{ disabled: !!busy || loading }}
                  onPress={() => setContact({ field, verify: false })} disabled={!!busy || loading}
                  style={({ pressed }) => [styles.contactAction, pressed && { opacity: 0.65 }]}>
                  <View style={styles.contactIcon}><Icon size={17} color={colors.primary} /></View>
                  <View style={styles.flex}>
                    <AppText variant="caption" tone="muted">{label}</AppText>
                    {value ? <AppText variant="bodySmall" weight="semiBold">{value}</AppText> : null}
                    {!verified ? <AppText variant="caption" tone="warning">{value ? "Verification needed" : "Not added"}</AppText> : null}
                  </View>
                  {verified ? <View style={styles.verifiedBadge} accessibilityLabel="Verified"><Check size={12} color={colors.primary} /><AppText variant="caption" tone="primary" style={{ fontSize: 10 }}>Verified</AppText></View> : null}
                  <ChevronRight size={15} color={colors.mutedText} />
                </Pressable>
                {value && !verified ? <Pressable accessibilityRole="button" accessibilityLabel={`Verify ${label.toLowerCase()}`}
                  onPress={() => setContact({ field, verify: true })} disabled={!!busy || loading} style={styles.verify}>
                  <AppText variant="caption" weight="bold" tone="primary">Verify</AppText>
                </Pressable> : null}
              </View>;
            })}
            {contactMessage ? <AppText variant="bodySmall" accessibilityLiveRegion="polite" tone="primary">{contactMessage}</AppText> : null}
            {cooldown ? <AppText variant="caption" tone="warning">A security hold applies to payout destination changes.</AppText> : null}
          </View>

          <View style={styles.card}>
            <Section title="Personal & tax details" icon={<User size={18} color={colors.primary} />} />
            <AppText variant="caption" tone="muted">Keep your legal name and billing information up to date.</AppText>
            <AppInput label="Full name" required value={fullName} maxLength={160} autoComplete="name"
              editable={!busy} onChangeText={(value) => setDraft((prev) => ({ ...prev, fullName: value }))} />
            <AppInput label="Tax identification number" value={draft.tin ?? user?.tin ?? ""} maxLength={50}
              editable={!busy} onChangeText={(value) => setDraft((prev) => ({ ...prev, tin: value }))} />
            <AppInput label="Address" value={draft.address ?? user?.address ?? ""} maxLength={500}
              editable={!busy} onChangeText={(value) => setDraft((prev) => ({ ...prev, address: value }))} />
            {profileError ? <AppText variant="caption" tone="danger" accessibilityRole="alert">{profileError}</AppText> : null}
            {profileMessage ? <AppText variant="caption" tone="primary" accessibilityLiveRegion="polite">{profileMessage}</AppText> : null}
            {Object.keys(draft).length ? <AppButton title="Save changes" loading={busy === "profile"} disabled={(!!busy && busy !== "profile") || loading} onPress={saveProfile} /> : null}
          </View>

          <View style={styles.documentsHeading}><Section title="Business documents" icon={<Briefcase size={18} color={colors.primary} />} /></View>
          <AppText variant="caption" tone="muted">PDF, JPG, PNG or WebP · Up to 15 MB each</AppText>
          {unavailable ? <View style={styles.card}>
            <AppText variant="bodySmall" tone="muted">{loading ? "Loading documents…" : "The saved document list could not be loaded."}</AppText>
            {!loading ? <AppButton variant="secondary" title="Reload documents" onPress={() => void reload()} /> : null}
          </View> : documents.map(({ key, title, description, icon: Icon }) => {
            const doc = latestDocument(key);
            const licence = key === "BUSINESS_LICENCE";
            const state = ownerDocumentStatus(doc, licence);
            const editing = editingDoc === key;
            return <View key={key} style={styles.card}>
              <View style={styles.section}>
                <View style={styles.documentIcon}><Icon size={18} color={colors.primary} /></View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold">{title}</AppText>
                  <AppText variant="caption" tone="muted">{description}</AppText>
                </View>
                <View style={[styles.badge, state.tone === "primary" ? styles.approved : state.tone === "danger" ? styles.rejected : styles.waiting]}>
                  {state.tone === "primary" ? <Check size={13} color={colors.primary} /> : null}
                  <AppText variant="caption" weight="bold" tone={state.tone}>{state.label}</AppText>
                </View>
              </View>
              {doc?.metadata?.fileName ? <AppText variant="caption" tone="muted" numberOfLines={1}>{doc.metadata.fileName}</AppText> : null}
              {licence && existingLicenceDate(doc) ? <AppText variant="caption" tone="muted">Expires {existingLicenceDate(doc)}</AppText> : null}
              {state.label === "Needs replacement" && doc?.reason ? <AppText variant="caption" tone="danger">{doc.reason}</AppText> : null}
              {editing && licence ? <AppInput label="Licence expiry date" required placeholder="DD/MM/YYYY" value={expiry} keyboardType="number-pad" editable={!busy}
                onChangeText={(raw) => setExpiry(raw.replace(/\D/g, "").slice(0, 8).replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2"))} /> : null}
              {editing && docError ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{docError}</AppText> : null}
              <Pressable accessibilityRole="button" style={styles.documentAction} disabled={!!busy || loading}
                onPress={() => {
                  setDocError("");
                  if (editingDoc !== key) {
                    setEditingDoc(key);
                    setExpiry("");
                    if (licence) return;
                  }
                  pickDocument(key);
                }}>
                <Upload size={15} color={colors.primary} />
                <AppText variant="bodySmall" weight="semiBold" tone="primary">{busy === key ? "Uploading…" : editing && licence ? "Choose licence file" : doc?.url ? "Replace document" : "Upload document"}</AppText>
              </Pressable>
            </View>;
          })}
          <Pressable accessibilityRole="button" disabled={!!busy} onPress={onOpenPayouts} style={styles.payoutLink}>
            <AppText variant="bodySmall" weight="semiBold" tone="primary">Payout settings</AppText><ChevronRight size={16} color={colors.primary} />
          </Pressable>
        </>}
      </ScrollView>
    </View>
  </Modal>;
}

function Section({ title, icon }: { title: string; icon: React.ReactNode }) {
  return <View style={styles.section}>{icon}<AppText variant="bodySmall" weight="bold" accessibilityRole="header">{title}</AppText></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[4], paddingHorizontal: spacing[5], backgroundColor: colors.white },
  eyebrow: { fontSize: 10, letterSpacing: 1.3, marginBottom: 3 },
  pageTitle: { fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  iconButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  content: { width: "100%", maxWidth: 600, alignSelf: "center", padding: spacing[4], gap: spacing[4] },
  flex: { flex: 1, minWidth: 0 },
  identity: { alignItems: "center", paddingTop: spacing[2], paddingBottom: spacing[2], gap: spacing[2] },
  avatarButton: { width: 80, height: 80, marginBottom: spacing[1] },
  avatar: { width: 76, height: 76, borderRadius: 26, overflow: "hidden", backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  cameraBadge: { position: "absolute", bottom: 0, right: 0, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.primary, borderWidth: 3, borderColor: colors.surface, alignItems: "center", justifyContent: "center" },
  avatarImage: { width: "100%", height: "100%" },
  profileName: { fontSize: 20, lineHeight: 26, textAlign: "center", letterSpacing: -0.3 },
  roleBadge: { borderRadius: 20, paddingVertical: 3, paddingHorizontal: 10, backgroundColor: colors.brand[50] },
  photoAction: { minHeight: 36, justifyContent: "center", paddingHorizontal: spacing[3] },
  card: { backgroundColor: colors.white, borderRadius: 20, padding: spacing[4], gap: spacing[3] },
  section: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing[2] },
  contactAction: { flex: 1, minWidth: 0, minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  contactRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2] },
  contactIcon: { width: 30, height: 34, alignItems: "center", justifyContent: "center" },
  verifiedBadge: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.brand[50] },
  verify: { borderRadius: radius.sm, backgroundColor: colors.brand[50], minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing[2] },
  documentsHeading: { paddingHorizontal: spacing[1], paddingTop: spacing[1] },
  documentIcon: { backgroundColor: colors.brand[50], borderRadius: 10, padding: spacing[2] },
  documentAction: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2] },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing[2], paddingVertical: 5, borderRadius: 12, maxWidth: "40%" },
  approved: { backgroundColor: colors.brand[50] },
  waiting: { backgroundColor: colors.accent.amberSoft },
  rejected: { backgroundColor: "#fff1f2" },
  payoutLink: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, paddingHorizontal: spacing[3] }
});
