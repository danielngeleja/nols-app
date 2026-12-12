import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  AlertTriangle,
  Baby,
  BookOpen,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Heart,
  IdCard,
  MoreHorizontal,
  Paperclip,
  Smile,
  Trash2,
  User,
  UserPlus,
  Users,
  UsersRound,
  X
} from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, AppState, Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AppButton, AppInput, AppText, OptionPickerSheet, SafeScreen, ScreenHeader, StateView } from "../components";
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
const FORM_STEPS = ["Who", "Document", "Contact"] as const;

function relationMeta(value?: string | null) {
  return RELATIONS.find((r) => r.key === value) || { key: "OTHER", label: "Traveller", Icon: User };
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1]?.[0] || "" : "")).toUpperCase();
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What the operator's guest manifest needs before a traveller counts as complete
 * (agent-portal guests page: name, nationality, date of birth, document number, ID scan).
 */
function missingFor(member: Pick<TourGroupMember, "nationality" | "dateOfBirth" | "documentNumber" | "documentUrl">) {
  return [
    !member.nationality && "nationality",
    !member.dateOfBirth && "date of birth",
    !member.documentNumber && "document number",
    !member.documentUrl && "ID scan"
  ].filter(Boolean) as string[];
}

function shortDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/* ------------------------------------------------------------------ trip list */

function TripPicker({ navigation }: { navigation: Props["navigation"] }) {
  const { token } = useAuth();
  const [items, setItems] = useState<CustomerTourBookingSummary[]>([]);
  const [added, setAdded] = useState<Record<number, number>>({});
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
      // How far each group is, so the list shows progress without opening each trip.
      const counts = await Promise.allSettled(eligible.map((item) => fetchTourGroupMembers(token, item.tourReference || item.id)));
      const next: Record<number, number> = {};
      counts.forEach((r, i) => {
        if (r.status === "fulfilled") next[eligible[i].id] = (r.value.members || []).length;
      });
      setAdded(next);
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

  return (
    <View style={styles.pkStack}>
      <View style={styles.pkIntroRow}>
        <AppText variant="caption" tone="muted" style={styles.flex}>
          {items.length ? "Pick a trip to add or check its travellers." : "Add everyone on your tour so the operator can prepare permits, rooms and pickups."}
        </AppText>
        {items.length ? <AppText variant="caption" tone="soft">{plural(items.length, "trip")}</AppText> : null}
      </View>

      {loading ? (
        <View style={styles.loading}><ActivityIndicator color={colors.primary} /></View>
      ) : error ? (
        <StateView title="Couldn't load your tours" message={error} actionLabel="Try again" onAction={() => { setLoading(true); void load(); }} />
      ) : items.length === 0 ? (
        <View style={styles.pkCard}>
          <View style={styles.pkEmptyTop}>
            <View style={styles.pkEmptyIcon}><UsersRound color={colors.primary} size={18} /></View>
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">No paid tours yet</AppText>
              <AppText variant="caption" tone="muted">Your group starts with a booked tour</AppText>
            </View>
          </View>
          <View style={styles.pkSteps}>
            <HowLine n={1} label="Book and pay for a tour" />
            <HowLine n={2} label="Add each traveller's name and ID" />
            <HowLine n={3} label="Your operator gets the guest list" />
          </View>
          <AppButton title="Browse tours" compact onPress={() => navigation.navigate("TourPackages")} />
        </View>
      ) : (
        items.map((item) => {
          const total = Number(item.travelerCount || 0);
          const count = added[item.id];
          const known = typeof count === "number";
          const full = known && total > 0 && count >= total;
          const left = known && total > 0 ? Math.max(0, total - count) : 0;
          const percent = known && total > 0 ? Math.min(100, Math.round((count / total) * 100)) : 0;
          const start = item.startDate ? new Date(item.startDate) : null;
          const startOk = Boolean(start && !Number.isNaN(start.getTime()));
          const days = tripDays(item.startDate, item.endDate);
          const sub = [item.destination, days ? plural(days, "day") : null].filter(Boolean).join(" · ") || "Destination pending";
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => navigation.navigate("TravellerGroups", { tourBookingId: item.id, tourBookingRef: item.tourReference, tourBookingTitle: item.title || undefined })}
              style={({ pressed }) => [styles.pkCard, pressed && styles.pressed]}
            >
              <View style={styles.pkTop}>
                <View style={styles.pkDate}>
                  {startOk && start ? (
                    <>
                      <AppText variant="bodySmall" weight="extraBold" tone="primary">{start.getDate()}</AppText>
                      <AppText variant="caption" weight="bold" tone="primary" style={styles.pkDateMonth}>
                        {start.toLocaleDateString("en-GB", { month: "short" }).toUpperCase()}
                      </AppText>
                    </>
                  ) : (
                    <UsersRound color={colors.primary} size={16} />
                  )}
                </View>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{item.title || "Tour package"}</AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>{sub}</AppText>
                </View>
                <ChevronRight color={colors.softText} size={16} />
              </View>
              {total > 0 ? (
                <View style={styles.pkTrack}><View style={[styles.pkFill, { width: `${percent}%` }]} /></View>
              ) : null}
              <View style={styles.pkFoot}>
                <AppText variant="caption" style={styles.flex}>
                  {known ? (total > 0 ? `${count} of ${total} added` : plural(count, "traveller") + " added") : "Checking group"}
                </AppText>
                {full ? (
                  <View style={[styles.pkPill, styles.pkPillDone]}>
                    <Check color={colors.success} size={11} />
                    <AppText variant="caption" weight="bold" tone="success">Ready</AppText>
                  </View>
                ) : left > 0 ? (
                  <View style={[styles.pkPill, styles.pkPillTodo]}>
                    <AppText variant="caption" weight="bold" style={{ color: colors.warningText }}>{left} to add</AppText>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })
      )}
    </View>
  );
}

/** Days in the trip, counting both ends; null without both dates. */
function tripDays(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.round((b - a) / 86400000) + 1;
}

function HowLine({ n, label }: { n: number; label: string }) {
  return (
    <View style={styles.pkStep}>
      <View style={styles.pkStepDot}><AppText variant="caption" weight="bold" tone="primary" style={styles.pkStepNum}>{n}</AppText></View>
      <AppText variant="caption" style={styles.flex}>{label}</AppText>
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
    return <View style={styles.loading}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (error) {
    return <StateView title="Couldn't load this group" message={error} actionLabel="Try again" onAction={() => { setLoading(true); void load(); }} />;
  }

  const total = typeof travelerCount === "number" && travelerCount > 0 ? travelerCount : 0;
  const ready = members.filter((m) => missingFor(m).length === 0).length;
  const atCapacity = total > 0 && members.length >= total;
  const openSlots = total > 0 ? Math.max(0, total - members.length) : 0;
  const addedPercent = total > 0 ? Math.min(100, Math.round((members.length / total) * 100)) : 0;
  const readyPercent = members.length > 0 ? Math.round((ready / Math.max(total, members.length)) * 100) : 0;
  const editingMember = editing?.id ? members.find((m) => m.id === editing.id) || null : null;

  return (
    <View style={styles.roster}>
      <View style={styles.rosterSummary}>
        <View style={styles.rosterBooking}>
          <View style={styles.rosterIcon}><UsersRound color={colors.primary} size={21} /></View>
          <View style={styles.flex}>
            <AppText variant="titleSm" weight="bold">{bookingTitle || "Tour package"}</AppText>
            {bookingCode ? <AppText variant="caption" tone="muted" selectable>{bookingCode}</AppText> : null}
          </View>
        </View>
        <View style={styles.rosterStats}>
          <View style={styles.rosterStat} accessible accessibilityLabel={`${members.length}${total ? ` of ${total}` : ""} travellers added`}>
            <AppText variant="titleSm" weight="bold" tone="primary">{members.length}{total ? <AppText variant="bodySmall" tone="muted"> / {total}</AppText> : null}</AppText>
            <AppText variant="caption" tone="muted">Travellers added</AppText>
          </View>
          <View style={[styles.rosterStat, styles.rosterStatSecond]} accessible accessibilityLabel={`${ready}${total ? ` of ${total}` : ""} ready for the operator`}>
            <AppText variant="titleSm" weight="bold" tone="primary">{ready}{total ? <AppText variant="bodySmall" tone="muted"> / {total}</AppText> : null}</AppText>
            <AppText variant="caption" tone="muted">Ready for operator</AppText>
          </View>
        </View>
        {total > 0 ? (
          <View style={styles.rosterTrack} importantForAccessibility="no-hide-descendants">
            <View style={[styles.rosterAdded, { width: `${addedPercent}%` }]} />
            <View style={[styles.rosterReady, { width: `${readyPercent}%` }]} />
          </View>
        ) : null}
      </View>

      {bookingDocuments.length ? <View style={styles.section}><AppText variant="titleSm" weight="extraBold">Trip document feedback</AppText>{bookingDocuments.map(doc => <View key={doc.id} style={styles.documentCard}><AppText variant="bodySmall" weight="bold">{doc.label || doc.type}</AppText><AppText variant="caption" tone={doc.reviewStatus === "NEEDS_CORRECTION" ? "warning" : doc.reviewStatus === "ACCEPTED" ? "success" : "primary"}>{doc.correctionStatus === "RESUBMITTED" ? "Replacement received · awaiting review" : doc.reviewStatus === "ACCEPTED" ? "Accepted for processing" : doc.reviewStatus === "NEEDS_CORRECTION" ? "Needs correction" : "Awaiting operator review"}</AppText>{doc.reviewNote ? <AppText variant="caption" tone="muted">{doc.reviewNote}</AppText> : null}<AppText variant="caption" tone="soft">Update this file in your trip’s Required Documents. Document acceptance does not mean a permit has been issued.</AppText></View>)}</View> : null}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <AppText variant="titleSm" weight="bold" accessibilityRole="header">Travellers</AppText>
          {total ? <AppText variant="caption" tone="muted">{atCapacity ? "Group full" : `${plural(openSlots, "place")} left`}</AppText> : null}
        </View>

        {members.length > 0 ? (
          <View style={styles.rosterList}>
            {members.map((member, index) => {
              const missing = missingFor(member);
              const rel = relationMeta(member.relation);
              return (
                <Pressable
                  key={member.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${member.fullName}, ${missing.length ? "details needed" : "ready for operator"}`}
                  onPress={() => setEditing({ id: member.id })}
                  style={({ pressed }) => [styles.memberRow, index > 0 && styles.divider, pressed && styles.rowPressed]}
                >
                  {member.photoUrl ? (
                    <Image source={{ uri: member.photoUrl }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatar}><AppText variant="caption" weight="extraBold" tone="primary">{initialsOf(member.fullName)}</AppText></View>
                )}
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{member.fullName}</AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>{[rel.label, member.nationality].filter(Boolean).join(" · ")}</AppText>
                  {missing.length === 0 ? (
                    <View style={styles.statusLine}>
                      <CheckCircle2 color={colors.success} size={12} />
                      <AppText variant="caption" weight="bold" tone="success">Ready for operator</AppText>
                    </View>
                  ) : (
                    <View style={styles.statusLine}>
                      <AlertTriangle color={colors.warning} size={12} />
                      <AppText variant="caption" weight="semiBold" tone="warning" numberOfLines={2} style={styles.flex}>Missing {missing.join(", ")}</AppText>
                    </View>
                  )}
                  <View style={{ gap: 4, marginTop: 7, paddingTop: 7, borderTopWidth: 1, borderTopColor: colors.border }}>
                    <AppText variant="caption" weight="bold" tone={member.permitStatus === "APPROVED" ? "success" : member.permitStatus === "REJECTED" ? "warning" : "primary"}>Permit processing · {member.permitStatus === "APPROVED" ? "Approved" : member.permitStatus === "PROCESSING" ? "Processing" : member.permitStatus === "REJECTED" ? "Needs correction" : member.permitStatus === "NOT_STARTED" ? "Not started" : "Awaiting operator review"}</AppText>
                    {member.permitNote ? <AppText variant="caption" tone="muted">{member.permitNote}</AppText> : null}
                    {member.permitUpdatedAt ? <AppText variant="caption" tone="soft">Updated {new Date(member.permitUpdatedAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} · EAT</AppText> : null}
                    {member.documentConcerns?.map((concern, concernIndex) => <View key={`${concern.id}-${concernIndex}`} style={{ paddingVertical: 5, gap: 3 }}><AppText variant="caption" weight="bold" tone={concern.status === "RESOLVED" ? "success" : concern.status === "RESUBMITTED" ? "primary" : "warning"}>{concern.status === "RESOLVED" ? "Correction reviewed" : concern.status === "RESUBMITTED" ? "Updated details received · awaiting review" : "Correction requested"}</AppText><AppText variant="caption" tone="muted">{concern.message}</AppText>{concern.resolvedAt || concern.resubmittedAt ? <AppText variant="caption" tone="soft">{new Date(concern.resolvedAt || concern.resubmittedAt!).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam" })} · EAT</AppText> : null}</View>)}
                  </View>
                </View>
                {removingId === member.id ? (
                  <ActivityIndicator color={colors.danger} />
                ) : (
                  <ChevronRight color={colors.softText} size={17} />
                )}
              </Pressable>
            );
          })}
        </View>
        ) : (
          <View style={styles.rosterEmpty}>
            <View style={styles.rosterIcon}><UserPlus color={colors.primary} size={21} /></View>
            <View style={styles.emptyText}>
              <AppText variant="body" weight="bold">Add your first traveller</AppText>
              <AppText variant="bodySmall" tone="muted">Your trip operator uses this list to prepare the guest manifest.</AppText>
            </View>
            <AppButton title="Add traveller" onPress={() => setEditing({ id: null })} icon={<UserPlus color={colors.white} size={17} />} style={styles.emptyAction} />
          </View>
        )}

        {members.length > 0 && !atCapacity ? (
          <AppButton title="Add traveller" variant="secondary" onPress={() => setEditing({ id: null })} icon={<UserPlus color={colors.primary} size={17} />} />
        ) : null}
      </View>

      <View style={styles.rosterHelp}>
        <ClipboardCheck color={colors.primary} size={17} />
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold">What each traveller needs</AppText>
          <AppText variant="caption" tone="muted">Nationality, birth date, document number and an ID scan for this booking. A complete record does not mean a permit is approved. Operator feedback and processing updates appear under each traveller.</AppText>
        </View>
      </View>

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
  const missing = missingFor(form);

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
          <View style={styles.flex}>
            <AppText variant="titleSm" weight="extraBold" numberOfLines={1}>{member ? member.fullName : "Add a traveller"}</AppText>
            <AppText variant="caption" tone="soft">Step {step + 1} of {FORM_STEPS.length} · {FORM_STEPS[step]}</AppText>
          </View>
          {member && onRemove ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Remove traveller" onPress={onRemove} disabled={removing} style={[styles.iconBtn, styles.iconBtnDanger]}>
              {removing ? <ActivityIndicator color={colors.danger} size="small" /> : <Trash2 color={colors.danger} size={16} />}
            </Pressable>
          ) : null}
        </View>

        <View style={styles.stepper}>
          {FORM_STEPS.map((label, i) => (
            <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: i === step }} onPress={() => (i <= step || form.fullName.trim() ? setStep(i) : next())} style={styles.stepItem}>
              <View style={[styles.stepBar, i <= step && styles.stepBarOn]} />
              <AppText variant="caption" weight={i === step ? "extraBold" : "semiBold"} tone={i <= step ? "primary" : "soft"}>{label}</AppText>
            </Pressable>
          ))}
        </View>

        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {step === 0 ? (
            <>
              <View style={styles.photoRow}>
                <Pressable accessibilityRole="button" accessibilityLabel="Add a photo" onPress={() => void pickPhoto()} style={styles.photoWrap}>
                  {form.photoUrl ? (
                    <Image source={{ uri: form.photoUrl }} style={styles.photo} />
                  ) : (
                    <View style={styles.photo}>
                      {uploading === "photo" ? <ActivityIndicator color={colors.primary} /> : <Camera color={colors.primary} size={22} />}
                    </View>
                  )}
                </Pressable>
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="extraBold">Photo</AppText>
                  <AppText variant="caption" tone="soft">Optional. Helps the guide recognise them.</AppText>
                  {form.photoUrl ? (
                    <Pressable accessibilityRole="button" onPress={() => set({ photoUrl: "" })} hitSlop={6}>
                      <AppText variant="caption" weight="extraBold" tone="danger">Remove photo</AppText>
                    </Pressable>
                  ) : null}
                </View>
              </View>
              <AppInput
                label="Full name"
                required
                placeholder="As it appears on their ID"
                value={form.fullName}
                onChangeText={(t) => { set({ fullName: t }); setNameError(null); }}
                error={nameError || undefined}
              />
              <FieldLabel label="Relation to you" />
              <View style={styles.chipWrap}>
                {RELATIONS.map((r) => (
                  <Chip key={r.key} label={r.label} Icon={r.Icon} active={form.relation === r.key} onPress={() => set({ relation: r.key })} />
                ))}
              </View>
            </>
          ) : step === 1 ? (
            <>
              <FieldLabel label="Document type" />
              <View style={styles.chipWrap}>
                {DOCUMENT_TYPES.map((d) => (
                  <Chip key={d.key} label={d.label} Icon={d.Icon} active={form.documentType === d.key} onPress={() => set({ documentType: form.documentType === d.key ? "" : d.key })} />
                ))}
              </View>
              <AppInput label="Document number" placeholder="Passport or ID number" autoCapitalize="characters" value={form.documentNumber} onChangeText={(t) => set({ documentNumber: t })} />
              <AppInput label="Nationality" placeholder="e.g. Tanzanian" autoCapitalize="words" value={form.nationality} onChangeText={(t) => set({ nationality: t.replace(/\d+/g, "") })} />
              <DateParts label="Date of birth" value={form.dateOfBirth} years={[thisYear - 100, thisYear]} onChange={(v) => set({ dateOfBirth: v })} />
              <DateParts label="Document expiry (optional)" value={form.documentExpiry} years={[thisYear, thisYear + 15]} onChange={(v) => set({ documentExpiry: v })} />
              <FieldLabel label="ID scan" />
              <Pressable accessibilityRole="button" onPress={() => void pickDocument()} style={[styles.upload, form.documentUrl && styles.uploadDone]}>
                {uploading === "document" ? (
                  <ActivityIndicator color={colors.primary} />
                ) : form.documentUrl ? (
                  <CheckCircle2 color={colors.success} size={18} />
                ) : (
                  <Paperclip color={colors.primary} size={18} />
                )}
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>{form.documentUrl ? form.documentFileName || "Document uploaded" : "Upload passport or ID"}</AppText>
                  <AppText variant="caption" tone="soft">{form.documentUrl ? "Tap to replace" : "Photo or PDF"}</AppText>
                </View>
                {form.documentUrl ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Remove document" onPress={() => set({ documentUrl: "", documentFileName: "" })} hitSlop={8}>
                    <X color={colors.danger} size={16} />
                  </Pressable>
                ) : null}
              </Pressable>
            </>
          ) : (
            <>
              <AppInput label="Phone number" placeholder="Optional" keyboardType="phone-pad" value={form.phone} onChangeText={(t) => set({ phone: t })} />
              <AppInput label="Email" placeholder="Optional" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={(t) => set({ email: t })} />
              <AppInput
                label="Notes"
                placeholder="Optional, e.g. dietary needs"
                value={form.notes}
                onChangeText={(t) => set({ notes: t })}
                multiline
                numberOfLines={3}
                style={styles.notes}
              />
              <View style={[styles.readyBox, missing.length === 0 && styles.readyBoxDone]}>
                {missing.length === 0 ? <CheckCircle2 color={colors.success} size={18} /> : <AlertTriangle color={colors.warning} size={18} />}
                <View style={styles.flex}>
                  <AppText variant="bodySmall" weight="extraBold" tone={missing.length === 0 ? "success" : "warning"}>
                    {missing.length === 0 ? "Ready for the operator" : "You can save now and finish later"}
                  </AppText>
                  {missing.length ? <AppText variant="caption" tone="muted">Still missing: {missing.join(", ")}.</AppText> : null}
                </View>
              </View>
            </>
          )}
        </ScrollView>

        <View style={styles.sheetFoot}>
          {step > 0 ? (
            <AppButton title="Back" variant="ghost" onPress={() => setStep((s) => s - 1)} icon={<ChevronLeft color={colors.primary} size={16} />} style={styles.flex} />
          ) : null}
          {step < FORM_STEPS.length - 1 ? (
            <>
              {member ? <AppButton title="Save" variant="secondary" loading={saving} onPress={() => void save()} style={styles.flex} /> : null}
              <AppButton title="Next" onPress={next} style={styles.flex} />
            </>
          ) : (
            <AppButton title={member ? "Save changes" : "Save traveller"} loading={saving} onPress={() => void save()} icon={<Check color={colors.white} size={16} />} style={styles.flex} />
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function FieldLabel({ label }: { label: string }) {
  return <AppText variant="label" weight="semiBold" tone="muted">{label}</AppText>;
}

function Chip({ label, active, Icon, onPress }: { label: string; active: boolean; Icon?: IconType; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.chip, active && styles.chipOn]}>
      {Icon ? <Icon color={active ? colors.primary : colors.softText} size={14} /> : null}
      <AppText variant="caption" weight={active ? "extraBold" : "semiBold"} tone={active ? "primary" : "muted"}>{label}</AppText>
    </Pressable>
  );
}

/** Day, month and year pickers for a YYYY-MM-DD value; no native date input. */
function DateParts({ label, value, years, onChange }: { label: string; value: string; years: [number, number]; onChange: (value: string) => void }) {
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
    <View style={styles.dateBlock}>
      <View style={styles.dateHead}>
        <FieldLabel label={label} />
        {started ? (
          <Pressable accessibilityRole="button" onPress={() => emit(0, 0, 0)} hitSlop={6}>
            <AppText variant="caption" weight="bold" tone="soft">Clear</AppText>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.dateRow}>
        <SelectBox text={d ? String(d) : "Day"} placeholder={!d} onPress={() => setPicker("day")} style={styles.dateDay} />
        <SelectBox text={m ? MONTHS[m - 1] : "Month"} placeholder={!m} onPress={() => setPicker("month")} style={styles.flex} />
        <SelectBox text={y ? String(y) : "Year"} placeholder={!y} onPress={() => setPicker("year")} style={styles.dateYear} />
      </View>
      {started && !complete ? <AppText variant="caption" tone="warning">Pick the day, month and year.</AppText> : null}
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
    </View>
  );
}

function SelectBox({ text, placeholder, onPress, style }: { text: string; placeholder: boolean; onPress: () => void; style?: object }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.select, style]}>
      <AppText variant="bodySmall" weight="semiBold" tone={placeholder ? "soft" : "default"} numberOfLines={1} style={styles.flex}>{text}</AppText>
      <ChevronDown color={colors.softText} size={15} />
    </Pressable>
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
        <ScreenHeader title={tourBookingId || tourBookingRef ? "Travel group" : "Traveller groups"} onBack={() => navigation.goBack()} />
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
  screen: { paddingBottom: spacing[10] },
  content: { gap: spacing[5] },
  roster: { gap: spacing[5] },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.85 },
  loading: { alignItems: "center", paddingVertical: spacing[8] },
  rosterSummary: { gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: spacing[4] },
  rosterBooking: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  rosterIcon: { width: 42, height: 42, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  rosterStats: { flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3] },
  rosterStat: { flex: 1, minWidth: 0, gap: spacing[1], paddingRight: spacing[2] },
  rosterStatSecond: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: spacing[3], paddingRight: 0 },
  rosterTrack: { height: 4, borderRadius: radius.sm, backgroundColor: colors.border, overflow: "hidden" },
  rosterAdded: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.brand[300] },
  rosterReady: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: colors.primary },
  howRow: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  howStep: { alignItems: "center", gap: 4, flexShrink: 1 },
  howDot: { width: 26, height: 26, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  howLine: { flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.2)", marginBottom: 18 },
  documentCard: { padding: 14, gap: 7, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  section: { gap: spacing[3] },
  sectionTitle: { paddingHorizontal: 2 },
  sectionHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: spacing[2] },
  rosterList: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" },
  rosterEmpty: { gap: spacing[3], alignItems: "flex-start", borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card, padding: spacing[4] },
  emptyText: { gap: spacing[1], alignSelf: "stretch" },
  emptyAction: { alignSelf: "stretch" },
  tripCard: { gap: spacing[3], padding: spacing[4] },
  tripTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tileIcon: { width: 38, height: 38, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  tripProgress: { gap: spacing[2] },
  track: { height: 6, borderRadius: radius.full, backgroundColor: colors.brand[50], overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.full, backgroundColor: colors.primary },
  fillDone: { backgroundColor: colors.success },
  memberRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: 64, paddingVertical: spacing[3], paddingHorizontal: spacing[4] },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowPressed: { backgroundColor: colors.surface },
  avatar: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  statusLine: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  rosterHelp: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[3] },
  sheetRoot: { flex: 1, backgroundColor: colors.surface },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[2] },
  iconBtn: { width: 38, height: 38, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  iconBtnDanger: { borderColor: "#fecaca", backgroundColor: "#fef2f2" },
  stepper: { flexDirection: "row", gap: spacing[2], paddingHorizontal: spacing[4], paddingBottom: spacing[3] },
  stepItem: { flex: 1, gap: 6 },
  stepBar: { height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  stepBarOn: { backgroundColor: colors.primary },
  sheetBody: { gap: spacing[4], padding: spacing[4], paddingBottom: spacing[8] },
  sheetFoot: { flexDirection: "row", gap: spacing[2], borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white, padding: spacing[4] },
  photoRow: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  photoWrap: { borderRadius: radius.full },
  photo: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50], borderWidth: 1, borderColor: colors.brand[100] },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2], marginTop: -spacing[2] },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 36, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing[3] },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  dateBlock: { gap: spacing[2] },
  dateHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dateRow: { flexDirection: "row", gap: spacing[2] },
  dateDay: { width: 76 },
  dateYear: { width: 92 },
  select: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[1], borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing[3] },
  upload: { flexDirection: "row", alignItems: "center", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: colors.brand[100], backgroundColor: colors.white, padding: spacing[4], marginTop: -spacing[2] },
  uploadDone: { borderStyle: "solid", borderColor: "#a7f3d0", backgroundColor: "#ecfdf5" },
  notes: { minHeight: 80, textAlignVertical: "top" },
  readyBox: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], borderRadius: radius.md, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fffbeb", padding: spacing[3] },
  readyBoxDone: { borderColor: "#a7f3d0", backgroundColor: "#ecfdf5" },
  pkStack: { gap: spacing[3] },
  pkIntroRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], marginTop: -spacing[1] },
  pkCard: { gap: spacing[2], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: spacing[3] },
  pkEmptyTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  pkEmptyIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  pkSteps: { gap: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2], marginBottom: spacing[1] },
  pkStep: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  pkStepDot: { width: 18, height: 18, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  pkStepNum: { fontSize: 10, lineHeight: 12 },
  pkTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  pkDate: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  pkDateMonth: { fontSize: 9, lineHeight: 11, marginTop: -2 },
  pkTrack: { height: 4, borderRadius: radius.full, backgroundColor: colors.brand[100], overflow: "hidden" },
  pkFill: { height: "100%", borderRadius: radius.full, backgroundColor: colors.primary },
  pkFoot: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  pkPill: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 1 },
  pkPillDone: { backgroundColor: "#e9f7ef" },
  pkPillTodo: { backgroundColor: colors.warningSurface }
});
