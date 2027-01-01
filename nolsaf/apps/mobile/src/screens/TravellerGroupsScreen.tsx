import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  Baby,
  BookOpen,
  Briefcase,
  Cake,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardCheck,
  FileText,
  Flag,
  Hash,
  Heart,
  IdCard,
  Mail,
  MoreHorizontal,
  PenLine,
  Phone,
  Smile,
  Trash2,
  User,
  TicketsPlane,
  UserPlus,
  Users,
  UsersRound,
  X
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppText, OptionPickerSheet, SafeScreen, ScreenHeader } from "../components";
import { DateBox, FormCard, FormInput, FormRow, FormSteps, NeedsLine, PaperSlot, Tiles, TravellerCard } from "../components/TravellerForm";
import { StepLine } from "../components/StepLine";
import { GroupPeople, GroupTop, TripLineList } from "../components/TravelGroup";
import { RootStackParamList } from "../navigation/types";
import {
  CustomerTourBookingSummary,
  TourGroupMember,
  addTourGroupMember,
  deleteTourGroupMember,
  fetchCustomerTourBookings,
  fetchTourGroupMembers,
  updateTourGroupMember,
  uploadTourGroupMemberFile
} from "../tours";
import { splitTrips } from "../tours/travelGroup";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TravellerGroups">;
type IconType = typeof Heart;

const DOCUMENT_TYPES: { key: string; label: string; Icon: IconType }[] = [
  { key: "PASSPORT", label: "Passport", Icon: BookOpen },
  { key: "NATIONAL_ID", label: "National ID", Icon: IdCard },
  { key: "BIRTH_CERTIFICATE", label: "Birth certificate", Icon: FileText },
  { key: "OTHER", label: "Other", Icon: MoreHorizontal }
];

const RELATIONS: { key: string; label: string; Icon: IconType }[] = [
  { key: "SPOUSE", label: "Spouse", Icon: Heart },
  { key: "CHILD", label: "Child", Icon: Baby },
  { key: "PARENT", label: "Parent", Icon: User },
  { key: "SIBLING", label: "Sibling", Icon: Users },
  { key: "RELATIVE", label: "Relative", Icon: UsersRound },
  { key: "FRIEND", label: "Friend", Icon: Smile },
  { key: "COLLEAGUE", label: "Colleague", Icon: Briefcase },
  { key: "OTHER", label: "Other", Icon: MoreHorizontal }
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FORM_STEPS = [{ Icon: User, name: "Who" }, { Icon: IdCard, name: "Document" }, { Icon: Phone, name: "Contact" }];

function relationMeta(value?: string | null) {
  return RELATIONS.find((r) => r.key === value) || { key: "OTHER", label: "Traveller", Icon: User };
}

/* ------------------------------------------------------------------ trip list */

function TripPicker({ navigation }: { navigation: Props["navigation"] }) {
  const { token } = useAuth();
  const [items, setItems] = useState<CustomerTourBookingSummary[]>([]);
  const [added, setAdded] = useState<Record<number, TourGroupMember[]>>({});
  const [showOver, setShowOver] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to manage your traveller groups.");
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const res = await fetchCustomerTourBookings(token, { page: 1, pageSize: 30 });
      const eligible = (res.items || []).filter((item) => {
        const bucket = String(item.dashboardBucket || "").toUpperCase();
        return bucket === "PAID_PACKAGES" || bucket === "ACTIVE_TIMELINE" || bucket === "COMPLETED";
      });
      setItems(eligible);
      // Who is in each group, so the list shows what is left without opening each trip.
      const counts = await Promise.allSettled(eligible.map((item) => fetchTourGroupMembers(token, item.tourReference || item.id)));
      const next: Record<number, TourGroupMember[]> = {};
      counts.forEach((r, i) => {
        if (r.status === "fulfilled") next[eligible[i].id] = r.value.members || [];
      });
      setAdded((now) => ({ ...now, ...next }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load your tour packages.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
      const sub = AppState.addEventListener("change", state => { if (state === "active") void load(); });
      const timer = setInterval(() => { if (AppState.currentState === "active") void load(); }, 60000);
      return () => { sub.remove(); clearInterval(timer); };
    }, [load])
  );

  const { ahead, over } = splitTrips(items);
  const open = (item: CustomerTourBookingSummary) => navigation.navigate("TravellerGroups", { tourBookingId: item.id, tourBookingRef: item.tourReference, tourBookingTitle: item.title || undefined });

  if (loading) return <View style={styles.loading}><PageLoading label="Loading your groups" /></View>;
  // A failed refresh keeps the trips already on the page.
  if (error && !items.length) return <LoadProblem what="Your tours" message={error} onRetry={() => { setLoading(true); void load(); }} />;
  if (!items.length) {
    return (
      <View style={styles.start}>
        <AppText accessibilityRole="header" variant="titleSm" weight="bold">Your group starts with a tour</AppText>
        <StepLine steps={[{ Icon: TicketsPlane, title: "Book and pay for a tour" }, { Icon: UserPlus, title: "Add everyone who comes", text: "A name and an ID each" }, { Icon: ClipboardCheck, title: "Your operator prepares the permits" }]} />
        <AppButton title="Find a tour" onPress={() => navigation.navigate("TourPackages")} />
      </View>
    );
  }
  const past = showOver || !ahead.length;
  return (
    <View style={styles.section}>
      {ahead.length ? <TripLineList trips={ahead} members={added} onOpen={open} /> : (
        <AppText variant="bodySmall" tone="muted">No trip is coming up. When you book a tour, you add its travellers here.</AppText>
      )}
      {over.length ? (
        <>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: past }} disabled={!ahead.length} onPress={() => setShowOver(!showOver)} style={styles.fold}>
            <AppText variant="titleSm" weight="bold" style={styles.flex}>Past trips</AppText>
            <AppText variant="label" weight="bold" tone="muted">{over.length}</AppText>
            {ahead.length ? <ChevronDown color={colors.primary} size={19} style={past ? styles.turned : undefined} /> : null}
          </Pressable>
          {past ? <TripLineList trips={over} members={added} over onOpen={open} /> : null}
        </>
      ) : null}
    </View>
  );
}

/* ----------------------------------------------------------------- roster */

type FormState = {
  fullName: string;
  relation: string;
  photoUrl: string;
  documentType: string;
  documentNumber: string;
  documentExpiry: string;
  nationality: string;
  dateOfBirth: string;
  documentUrl: string;
  documentFileName: string;
  phone: string;
  email: string;
  notes: string;
};

const EMPTY_FORM: FormState = {
  fullName: "", relation: "OTHER", photoUrl: "", documentType: "", documentNumber: "", documentExpiry: "", nationality: "",
  dateOfBirth: "", documentUrl: "", documentFileName: "", phone: "", email: "", notes: ""
};

function formFrom(member: TourGroupMember): FormState {
  return {
    fullName: member.fullName || "",
    relation: member.relation || "OTHER",
    photoUrl: member.photoUrl || "",
    documentType: member.documentType || "",
    documentNumber: member.documentNumber || "",
    documentExpiry: member.documentExpiry || "",
    nationality: member.nationality || "",
    dateOfBirth: member.dateOfBirth || "",
    documentUrl: member.documentUrl || "",
    documentFileName: member.documentFileName || "",
    phone: member.phone || "",
    email: member.email || "",
    notes: member.notes || ""
  };
}

function GroupRoster({ tourBookingId, tourBookingRef, tourBookingTitle }: { tourBookingId?: number; tourBookingRef?: string | null; tourBookingTitle?: string }) {
  // API paths use the opaque tr_ reference when the list provided one.
  const tourKey = tourBookingRef || tourBookingId!;
  const { token } = useAuth();
  const [members, setMembers] = useState<TourGroupMember[]>([]);
  const [bookingDocuments, setBookingDocuments] = useState<NonNullable<import("../tours/types").TourGroupMembersResponse["bookingDocuments"]>>([]);
  const [bookingTitle, setBookingTitle] = useState(tourBookingTitle || "");
  const [bookingCode, setBookingCode] = useState<string | null>(null);
  const [travelerCount, setTravelerCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to manage your traveller group.");
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const res = await fetchTourGroupMembers(token, tourKey);
      setMembers(res.members || []);
      setBookingDocuments(res.bookingDocuments || []);
      if (res.title) setBookingTitle(res.title);
      setBookingCode(res.bookingCode || null);
      setTravelerCount(res.travelerCount ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load your traveller group.");
    } finally {
      setLoading(false);
    }
  }, [token, tourKey]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const confirmRemove = (member: TourGroupMember) => {
    Alert.alert("Remove traveller", `Remove ${member.fullName} from this group?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void handleRemove(member.id) }
    ]);
  };

  const handleRemove = async (memberId: string) => {
    if (!token) return;
    setRemovingId(memberId);
    try {
      const res = await deleteTourGroupMember(token, tourKey, memberId);
      setMembers(res.members || []);
      if (editing?.id === memberId) setEditing(null);
    } catch (err) {
      Alert.alert("Couldn't remove traveller", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setRemovingId(null);
    }
  };

  if (loading) {
    return <View style={styles.loading}><PageLoading label="Loading your group" /></View>;
  }
  if (error && !members.length) {
    return <LoadProblem what="This group" message={error} onRetry={() => { setLoading(true); void load(); }} />;
  }

  const total = typeof travelerCount === "number" && travelerCount > 0 ? travelerCount : 0;
  const editingMember = editing?.id ? members.find((m) => m.id === editing.id) || null : null;

  return (
    <View style={styles.section}>
      <GroupTop title={bookingTitle || "Tour"} code={bookingCode} members={members} total={total} />
      <GroupPeople members={members} relation={(key) => relationMeta(key).label} left={total ? Math.max(0, total - members.length) : null} removing={removingId} onEdit={(id) => setEditing({ id })} onAdd={() => setEditing({ id: null })} />

      {bookingDocuments.length ? (
        <View style={styles.papers}>
          <AppText accessibilityRole="header" variant="bodySmall" weight="bold">Trip papers</AppText>
          {bookingDocuments.map((doc) => {
            const sent = doc.correctionStatus === "RESUBMITTED", good = !sent && doc.reviewStatus === "ACCEPTED", fix = !sent && doc.reviewStatus === "NEEDS_CORRECTION";
            return (
              <View key={doc.id} style={styles.paper}>
                <FileText color={fix ? colors.warningText : colors.primary} size={18} />
                <View style={styles.flex}>
                  <AppText variant="label" weight="semiBold">{doc.label || doc.type}</AppText>
                  {doc.reviewNote ? <AppText variant="label" tone="muted">{doc.reviewNote}</AppText> : null}
                  {fix ? <AppText variant="label" tone="muted">Send a new file from your trip page.</AppText> : null}
                </View>
                <AppText variant="label" weight="bold" tone={good ? "primary" : fix ? "warning" : "muted"}>{good ? "Accepted" : fix ? "To correct" : "Being checked"}</AppText>
              </View>
            );
          })}
        </View>
      ) : null}

      {editing && token ? (
        <MemberSheet
          token={token}
          tourKey={tourKey}
          member={editingMember}
          removing={Boolean(editingMember && removingId === editingMember.id)}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setMembers(next);
            setEditing(null);
          }}
          onRemove={editingMember ? () => confirmRemove(editingMember) : undefined}
        />
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------- the form */

function MemberSheet({
  token,
  tourKey,
  member,
  removing,
  onClose,
  onSaved,
  onRemove
}: {
  token: string;
  tourKey: number | string;
  member: TourGroupMember | null;
  removing: boolean;
  onClose: () => void;
  onSaved: (members: TourGroupMember[]) => void;
  onRemove?: () => void;
}) {
  const [form, setForm] = useState<FormState>(member ? formFrom(member) : EMPTY_FORM);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"" | "photo" | "document">("");
  const [nameError, setNameError] = useState<string | null>(null);
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  async function pickPhoto() {
    setUploading("photo");
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "image/png"], copyToCacheDirectory: true, multiple: false });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset?.uri) throw new Error("Could not read the selected photo.");
      const mimeType = asset.mimeType || "";
      if (!["image/jpeg", "image/jpg", "image/png"].includes(mimeType)) throw new Error("Photos must be a JPG or PNG image.");
      const uploaded = await uploadTourGroupMemberFile(token, { uri: asset.uri, name: asset.name || "photo.jpg", type: mimeType, file: (asset as any).file || null });
      const url = uploaded.secure_url || uploaded.url;
      if (!url) throw new Error("Upload completed without a photo URL.");
      set({ photoUrl: url });
    } catch (err) {
      Alert.alert("Upload failed", err instanceof Error ? err.message : "Could not upload this photo.");
    } finally {
      setUploading("");
    }
  }

  async function pickDocument() {
    setUploading("document");
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ["image/*", "application/pdf"], copyToCacheDirectory: true, multiple: false });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      if (!asset?.uri) throw new Error("Could not read the selected document.");
      const uploaded = await uploadTourGroupMemberFile(token, { uri: asset.uri, name: asset.name || "document", type: asset.mimeType || "application/octet-stream", file: (asset as any).file || null });
      const url = uploaded.secure_url || uploaded.url;
      if (!url) throw new Error("Upload completed without a document URL.");
      set({ documentUrl: url, documentFileName: asset.name || "Document" });
    } catch (err) {
      Alert.alert("Upload failed", err instanceof Error ? err.message : "Could not upload this document.");
    } finally {
      setUploading("");
    }
  }

  function next() {
    if (step === 0 && !form.fullName.trim()) {
      setNameError("Enter the traveller's full name.");
      return;
    }
    setStep((s) => Math.min(s + 1, FORM_STEPS.length - 1));
  }

  async function save() {
    const name = form.fullName.trim();
    if (!name) {
      setStep(0);
      setNameError("Enter the traveller's full name.");
      return;
    }
    setSaving(true);
    try {
      const input = {
        fullName: name,
        relation: form.relation,
        documentType: form.documentType || undefined,
        documentNumber: form.documentNumber.trim() || undefined,
        documentExpiry: form.documentExpiry || undefined,
        nationality: form.nationality.trim() || undefined,
        dateOfBirth: form.dateOfBirth || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        notes: form.notes.trim() || undefined,
        photoUrl: form.photoUrl || undefined,
        documentUrl: form.documentUrl || undefined,
        documentFileName: form.documentFileName || undefined
      };
      const res = member ? await updateTourGroupMember(token, tourKey, member.id, input) : await addTourGroupMember(token, tourKey, input);
      onSaved(res.members || []);
    } catch (err) {
      Alert.alert(member ? "Couldn't save changes" : "Couldn't add traveller", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const thisYear = new Date().getFullYear();

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheetRoot}>
        <View style={styles.sheetHead}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.iconBtn}>
            <X color={colors.ink} size={18} />
          </Pressable>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold" numberOfLines={1} style={styles.flex}>{member ? "Edit traveller" : "Add a traveller"}</AppText>
          {member && onRemove ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Remove traveller" onPress={onRemove} disabled={removing} style={[styles.iconBtn, styles.iconBtnDanger]}>
              {removing ? <ActivityIndicator color={colors.danger} size="small" /> : <Trash2 color={colors.danger} size={16} />}
            </Pressable>
          ) : null}
        </View>

        <FormSteps steps={FORM_STEPS} at={step} onStep={(i) => (i <= step || form.fullName.trim() ? setStep(i) : next())} />

        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          <TravellerCard person={form} relation={form.relation === "OTHER" ? "Traveller" : relationMeta(form.relation).label} busy={uploading === "photo"} onPhoto={() => void pickPhoto()} />
          {step === 0 ? (
            <>
              <FormCard>
                <FormRow Icon={User} name="Full name" done={Boolean(form.fullName.trim())} error={nameError}>
                  <FormInput accessibilityLabel="Full name, required" placeholder="As on their ID" value={form.fullName} bad={Boolean(nameError)} onChangeText={(t) => { set({ fullName: t }); setNameError(null); }} />
                </FormRow>
                {form.photoUrl ? (
                  <FormRow Icon={Camera} name="Photo" done>
                    <Pressable accessibilityRole="button" onPress={() => set({ photoUrl: "" })} style={styles.takeOff}><AppText variant="label" weight="bold" tone="danger">Remove photo</AppText></Pressable>
                  </FormRow>
                ) : null}
              </FormCard>
              <AppText variant="bodySmall" weight="bold">They are your</AppText>
              <Tiles label="Relation to you" across={4} options={RELATIONS} value={form.relation} onChoose={(relation) => set({ relation })} />
            </>
          ) : step === 1 ? (
            <>
              <Tiles label="Document type" across={4} options={DOCUMENT_TYPES} value={form.documentType} onChoose={(key) => set({ documentType: form.documentType === key ? "" : key })} />
              <FormCard>
                <FormRow Icon={Hash} name="Number" done={Boolean(form.documentNumber)}>
                  <FormInput accessibilityLabel="Document number" placeholder="On the document" autoCapitalize="characters" value={form.documentNumber} onChangeText={(t) => set({ documentNumber: t })} />
                </FormRow>
                <FormRow Icon={Flag} name="Nationality" done={Boolean(form.nationality)}>
                  <FormInput accessibilityLabel="Nationality" placeholder="Tanzanian" autoCapitalize="words" value={form.nationality} onChangeText={(t) => set({ nationality: t.replace(/\d+/g, "") })} />
                </FormRow>
                <DateParts Icon={Cake} name="Born" label="Date of birth" value={form.dateOfBirth} years={[thisYear - 100, thisYear]} onChange={(v) => set({ dateOfBirth: v })} />
                <DateParts Icon={CalendarClock} name="Expires" label="Document expiry, optional" value={form.documentExpiry} years={[thisYear, thisYear + 15]} onChange={(v) => set({ documentExpiry: v })} />
                <PaperSlot url={form.documentUrl} name={form.documentFileName} busy={uploading === "document"} onPick={() => void pickDocument()} onRemove={() => set({ documentUrl: "", documentFileName: "" })} />
              </FormCard>
            </>
          ) : (
            <>
              <FormCard>
                <FormRow Icon={Phone} name="Phone" done={Boolean(form.phone)}><FormInput accessibilityLabel="Phone number, optional" placeholder="Optional" keyboardType="phone-pad" value={form.phone} onChangeText={(t) => set({ phone: t })} /></FormRow>
                <FormRow Icon={Mail} name="Email" done={Boolean(form.email)}><FormInput accessibilityLabel="Email, optional" placeholder="Optional" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={(t) => set({ email: t })} /></FormRow>
                <FormRow Icon={PenLine} name="Notes" done={Boolean(form.notes)} tall><FormInput accessibilityLabel="Notes, optional" placeholder="Food, health, mobility" value={form.notes} onChangeText={(t) => set({ notes: t })} multiline style={styles.notes} /></FormRow>
              </FormCard>
              <NeedsLine person={form} onOpen={() => setStep(1)} />
            </>
          )}
        </ScrollView>

        <View style={styles.sheetFoot}>
          {step > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => setStep((s) => s - 1)} style={styles.backBtn}><ChevronLeft color={colors.primary} size={22} /></Pressable>
          ) : null}
          {step < FORM_STEPS.length - 1 ? (
            <>
              {member ? <AppButton title="Save" variant="secondary" loading={saving} onPress={() => void save()} style={styles.flex} /> : null}
              <AppButton title="Next" onPress={next} style={styles.wide} />
            </>
          ) : (
            <AppButton title={member ? "Save changes" : "Save traveller"} loading={saving} onPress={() => void save()} icon={<Check color={colors.white} size={16} />} style={styles.flex} />
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

/** Day, month and year pickers for a YYYY-MM-DD value; no native date input. */
function DateParts({ Icon, name, label, value, years, onChange }: { Icon: IconType; name: string; label: string; value: string; years: [number, number]; onChange: (value: string) => void }) {
  const [picker, setPicker] = useState<"day" | "month" | "year" | null>(null);
  // Parts are held here while incomplete; only a full date (or "") ever reaches the form.
  const initial = value ? value.split("-").map(Number) : [0, 0, 0];
  const [parts, setParts] = useState<[number, number, number]>([initial[0] || 0, initial[1] || 0, initial[2] || 0]);
  const [y, m, d] = parts;
  const daysIn = m ? new Date(y || 2024, m, 0).getDate() : 31;
  const emit = (ny: number, nm: number, nd: number) => {
    const day = ny && nm && nd ? Math.min(nd, new Date(ny, nm, 0).getDate()) : nd;
    setParts([ny, nm, day]);
    onChange(ny && nm && day ? `${ny}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}` : "");
  };
  const started = Boolean(y || m || d);
  const complete = Boolean(y && m && d);
  const yearOptions = Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[1] - i);

  return (
    <>
      <FormRow Icon={Icon} name={name} done={complete}>
        <DateBox onPart={setPicker} parts={[
          { key: "day", text: d ? String(d) : "Day", set: Boolean(d), label: `${label}: day${d ? ` ${d}` : ""}` },
          { key: "month", text: m ? MONTHS[m - 1].slice(0, 3) : "Month", set: Boolean(m), label: `${label}: month${m ? ` ${MONTHS[m - 1]}` : ""}` },
          { key: "year", text: y ? String(y) : "Year", set: Boolean(y), label: `${label}: year${y ? ` ${y}` : ""}` }
        ]} />
        {started ? (
          <View style={styles.dateHint}>
            <AppText variant="caption" tone="warning" style={styles.flex}>{complete ? "" : "Choose all three."}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label}`} onPress={() => emit(0, 0, 0)} hitSlop={8}><AppText variant="caption" weight="bold" tone="muted">Clear</AppText></Pressable>
          </View>
        ) : null}
      </FormRow>
      <OptionPickerSheet
        visible={picker === "day"}
        title={`${label}: day`}
        options={Array.from({ length: daysIn }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
        value={d ? String(d) : undefined}
        onSelect={(v) => { emit(y, m, Number(v)); setPicker(null); }}
        onClose={() => setPicker(null)}
      />
      <OptionPickerSheet
        visible={picker === "month"}
        title={`${label}: month`}
        options={MONTHS.map((name, i) => ({ value: String(i + 1), label: name }))}
        value={m ? String(m) : undefined}
        onSelect={(v) => { emit(y, Number(v), d); setPicker(null); }}
        onClose={() => setPicker(null)}
      />
      <OptionPickerSheet
        visible={picker === "year"}
        title={`${label}: year`}
        options={yearOptions.map((yr) => ({ value: String(yr), label: String(yr) }))}
        value={y ? String(y) : undefined}
        onSelect={(v) => { emit(Number(v), m, d); setPicker(null); }}
        onClose={() => setPicker(null)}
      />
    </>
  );
}

/* ----------------------------------------------------------------- screen */

export function TravellerGroupsScreen({ navigation, route }: Props) {
  const tourBookingId = route.params?.tourBookingId;
  const tourBookingTitle = route.params?.tourBookingTitle;
  const tourBookingRef = route.params?.tourBookingRef;

  return (
    <SafeScreen contentStyle={styles.screen}>
      <View style={styles.content}>
        <ScreenHeader title={tourBookingId || tourBookingRef ? "Travel group" : "Travel groups"} onBack={() => navigation.goBack()} />
        {tourBookingId || tourBookingRef ? (
          <GroupRoster tourBookingId={tourBookingId} tourBookingRef={tourBookingRef} tourBookingTitle={tourBookingTitle} />
        ) : (
          <TripPicker navigation={navigation} />
        )}
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  start: { gap: spacing[4], borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white, padding: spacing[4] },
  fold: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2 },
  turned: { transform: [{ rotate: "180deg" }] },
  papers: { gap: 2, borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white, paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  paper: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  screen: { paddingBottom: spacing[10] },
  content: { gap: spacing[5] },
  flex: { flex: 1, minWidth: 0 },
  loading: { alignItems: "center", paddingVertical: spacing[8] },
  section: { gap: spacing[3] },
  sheetRoot: { flex: 1, backgroundColor: colors.surface },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[2] },
  iconBtn: { width: 38, height: 38, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  iconBtnDanger: { borderColor: "#fecaca", backgroundColor: "#fef2f2" },
  sheetBody: { gap: spacing[4], padding: spacing[4], paddingBottom: spacing[8] },
  sheetFoot: { flexDirection: "row", gap: spacing[2], borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white, padding: spacing[4] },
  takeOff: { minHeight: 40, justifyContent: "center" },
  backBtn: { width: 52, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  wide: { flex: 1.6 },
  dateHint: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  notes: { minHeight: 84, textAlignVertical: "top" }
});
