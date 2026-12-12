import { AppButton, AppText, apiRequest, colors, getErrorMessage, radius, spacing } from "@nolsaf/native-ui";
import { ArrowLeft, Check, ExternalLink, Save, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../auth";
import { env } from "../../lib/env";
import { propertyListingWebUrl } from "./propertyWeb";
import { SavedPropertyDraftPicker } from "./SavedPropertyDraftPicker";
import { freshPropertyDraft, hydrateProperty, propertyReadiness, validateHouseRules, validatePropertyStep } from "./propertyContract";
import { defaultBookingModeForPropertyType } from "./bookingMode";
import { propertyTypeLabel } from "./propertyContract";
import { clearPropertyDraft, loadPropertyDraft, storePropertyDraft, type StoredPropertyDraft } from "./propertyDraftStore";
import { saveHouseRules } from "./saveHouseRules";
import { saveProperty, submitProperty } from "./propertyApi";
import type { PropertyDraft } from "./types";
import { BasicsStep } from "./steps/BasicsStep";
import { ListingSetupStep } from "./steps/ListingSetupStep";
import { RoomsStep } from "./steps/RoomsStep";
import { ServicesStep } from "./steps/ServicesStep";
import { TotalsStep } from "./steps/TotalsStep";
import { PhotosStep } from "./steps/PhotosStep";
import { EventHireStep } from "./steps/EventHireStep";
import { ReviewStep } from "./steps/ReviewStep";

const STEPS = [{ num: 1, label: "Basics" }, { num: 2, label: "Listing setup" }, { num: 3, label: "Rooms / units" }, { num: 4, label: "Services" }, { num: 5, label: "Details & rules" }, { num: 6, label: "Photos" }, { num: 7, label: "Event hire" }, { num: 8, label: "Review" }];
type Props = { visible: boolean; onClose: () => void; propertyId?: number; initialSection?: "rules"; onSuccess?: () => void };
export function PropertyWizardScreen({ visible, onClose, propertyId, initialSection, onSuccess }: Props) {
  const { token, user } = useAuth();
  const [draft, setDraft] = useState<PropertyDraft>(freshPropertyDraft); const [step, setStep] = useState(1); const [savedId, setSavedId] = useState<number | null>(propertyId ?? null);
  const [loading, setLoading] = useState(false); const [loadError, setLoadError] = useState(""); const [saving, setSaving] = useState(false); const [done, setDone] = useState(false); const [saveStatus, setSaveStatus] = useState(""); const [submissionNote, setSubmissionNote] = useState("");
  const [resume, setResume] = useState<StoredPropertyDraft | null>(null); const [serverDrafts, setServerDrafts] = useState<{ id: number; title: string }[]>([]);
  const [loadId, setLoadId] = useState<number | undefined>(propertyId); const [attempt, setAttempt] = useState(0);
  const busy = useRef(false); const idRef = useRef<number | null>(propertyId ?? null); const lastSaved = useRef(""); const lastType = useRef("");
  const lastAttempt = useRef("");
  const rulesBaseline = useRef<PropertyDraft | undefined>(undefined);
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const submitted = useRef(false);
  const webReturn = useRef<{ id: number | null; left: boolean } | null>(null);
  const localSave = useRef<Promise<void>>(Promise.resolve());
  const steps = STEPS.filter(s => s.num !== 7 || (draft.eventHireIncluded && draft.rentalMode !== "LONG_STAY"));
  useEffect(() => { if (visible) setLoadId(propertyId); }, [visible, propertyId]);
  useEffect(() => {
    if (!visible || !token || !user) return;
    let active = true; lastAttempt.current = ""; submitted.current = false; setLoading(true); setLoadError(""); setDone(false); setResume(null); setServerDrafts([]); setSubmissionNote("");
    async function load() {
      try {
        if (loadId) {
          const raw = await apiRequest(`/api/owner/properties/${loadId}`, { token });
          if (!active) return; const restored = hydrateProperty(raw); rulesBaseline.current = restored; setDraft(restored); idRef.current = loadId; setSavedId(loadId); lastSaved.current = JSON.stringify(restored); lastType.current = restored.type; setStep(initialSection === "rules" ? 5 : 1);
        } else {
          const empty = freshPropertyDraft(); if (!active) return; setDraft(empty); setStep(1); idRef.current = null; setSavedId(null); lastSaved.current = JSON.stringify(empty); lastType.current = "";
          const local = await loadPropertyDraft(user!.id); if (!active) return; setResume(local);
          try { const result = await apiRequest<{ items?: { id: number; title: string }[] }>("/api/owner/properties/mine?status=DRAFT&pageSize=20", { token }); if (active) setServerDrafts(result.items || []); } catch { /* Local resume remains available; this does not block a new draft. */ }
        }
      } catch (failure) { if (active) setLoadError(getErrorMessage(failure, "Could not load this property. Your saved listing has not been changed.")); }
      finally { if (active) setLoading(false); }
    }
    void load(); return () => { active = false; };
  }, [visible, loadId, token, user?.id, attempt, initialSection]);

  useEffect(() => {
    if (!draft.type || lastType.current === draft.type) return; lastType.current = draft.type;
    if (draft.roomsSpec.length === 0 && draft.rentalMode !== "LONG_STAY") setDraft(d => ({ ...d, bookingMode: defaultBookingModeForPropertyType(propertyTypeLabel(d.type)) }));
  }, [draft.type, draft.roomsSpec.length, draft.rentalMode]);

  useEffect(() => {
    if (initialSection === "rules" || !visible || loading || loadError || done || !user || resume || (!draft.title && !draft.type && !draft.roomsSpec.length && !draft.photos.length)) return;
    const timeout = setTimeout(() => {
      if (submitted.current) return;
      localSave.current = localSave.current.catch(() => {}).then(() => storePropertyDraft(user.id, draft, step, savedId)).catch(() => setSaveStatus("Could not save the on-device draft. Use Save to keep it on the server."));
    }, 500);
    localTimer.current = timeout;
    return () => clearTimeout(timeout);
  }, [draft, step, savedId, visible, loading, loadError, done, user?.id, resume, initialSection]);

  const persist = useCallback(async (value: PropertyDraft) => {
    if (!token) throw new Error("Sign in again to save this property.");
    const id = initialSection === "rules" && idRef.current ? await saveHouseRules(token, idRef.current, value, rulesBaseline.current) : await saveProperty(token, value, idRef.current); idRef.current = id; setSavedId(id); lastSaved.current = JSON.stringify(value); setSaveStatus("Saved"); return id;
  }, [token, initialSection]);
  useEffect(() => {
    if (initialSection === "rules" || !visible || loading || loadError || done || resume || saving || webReturn.current || !draft.type || draft.title.trim().length < 3 || (JSON.stringify(draft) === lastSaved.current || JSON.stringify(draft) === lastAttempt.current)) return;
    const timeout = setTimeout(async () => {
      if (busy.current) return; busy.current = true; lastAttempt.current = JSON.stringify(draft); setSaving(true); setSaveStatus("Saving...");
      try { await persist(draft); } catch { setSaveStatus("Autosave failed. Your on-device draft is kept; tap Save to retry."); }
      finally { busy.current = false; setSaving(false); }
    }, 3000);
    return () => clearTimeout(timeout);
  }, [draft, visible, loading, loadError, done, resume, saving, persist, initialSection]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      const pending = webReturn.current; if (!pending) return;
      if (state !== "active") { pending.left = true; return; }
      if (pending.left && !busy.current) { webReturn.current = null; if (pending.id) { setLoadId(pending.id); setAttempt(n => n + 1); } }
    });
    return () => subscription.remove();
  }, []);

  const choosingDraft = Boolean(resume || (serverDrafts.length && !draft.title && !savedId));
  const canCarryDraft = !choosingDraft && !loadError && Boolean(savedId || (draft.title.trim().length >= 3 && draft.type));
  async function visitWeb() {
    if (busy.current || loading || done) return;
    busy.current = true; setSaving(true); if (localTimer.current) clearTimeout(localTimer.current);
    try {
      // Validate the destination before saving, so a bad web configuration cannot trigger a write.
      propertyListingWebUrl({ ...env, platform: Platform.OS });
      let id = loadError ? loadId || propertyId || null : idRef.current;
      if (canCarryDraft) {
        id = await persist(draft);
        // Event details have a separate endpoint. Save their draft without granting consent.
        if (draft.eventHireIncluded && draft.eventTerms && !draft.eventLocked && token) {
          await apiRequest(`/api/owner/properties/${id}/event-hire`, { token, method: "PUT", body: { terms: draft.eventTerms, draft: true } });
          await apiRequest(`/api/owner/properties/${id}/event-hire/extra-photos`, { token, method: "PUT", body: { urls: draft.eventPhotos } });
          setDraft(d => ({ ...d, eventConsent: false }));
        }
      }
      if (!choosingDraft && !loadError && user) { await localSave.current; await storePropertyDraft(user.id, draft, step, id); }
      const url = propertyListingWebUrl({ ...env, platform: Platform.OS, propertyId: id, showDrafts: choosingDraft });
      webReturn.current = { id: choosingDraft ? null : id, left: false };
      await Linking.openURL(url);
    } catch (failure) { webReturn.current = null; Alert.alert("Could not open the web listing", getErrorMessage(failure, "Your draft stays in the app. Please try again.")); }
    finally { busy.current = false; setSaving(false); }
  }
  async function save() {
    if (busy.current || loading || loadError) return; busy.current = true; setSaving(true);
    try { if (initialSection === "rules") { const invalid = validateHouseRules(draft); if (invalid) throw new Error(invalid); } await persist(draft); if (initialSection === "rules") { onSuccess?.(); onClose(); } } catch (failure) { setSaveStatus("Save failed"); Alert.alert("Could not save", getErrorMessage(failure)); }
    finally { busy.current = false; setSaving(false); }
  }
  async function next(value: PropertyDraft) {
    if (busy.current) return; const invalid = initialSection === "rules" ? validateHouseRules(value) : validatePropertyStep(step, value); if (invalid) { Alert.alert("Complete this section", invalid); return; }
    busy.current = true; setSaving(true);
    try { await persist(value); if (initialSection === "rules") { onSuccess?.(); onClose(); return; } setStep(current => steps[steps.findIndex(s => s.num === current) + 1]?.num || 8); }
    catch (failure) { Alert.alert("Could not continue", getErrorMessage(failure)); }
    finally { busy.current = false; setSaving(false); }
  }
  function leave() {
    if (busy.current) return;
    if (loading || loadError) { onClose(); return; }
    if (initialSection === "rules") { if (JSON.stringify(draft) === lastSaved.current) { onClose(); return; } Alert.alert("Save house rules?", "Keep your changes or discard them.", [{text:"Keep editing",style:"cancel"},{text:"Discard changes",style:"destructive",onPress:onClose},{text:"Save changes",onPress:()=>void save()}]); return; }
    if (!draft.title && !draft.roomsSpec.length) { onClose(); return; }
    Alert.alert("Save and close?", "Keep the latest changes before leaving this listing.", [{ text: "Stay", style: "cancel" }, { text: "Save and close", onPress: async () => { if (busy.current) return; busy.current = true; setSaving(true); try { await persist(draft); await localSave.current; if (user) await storePropertyDraft(user.id, draft, step, idRef.current); onClose(); } catch (failure) { Alert.alert("Could not close safely", getErrorMessage(failure)); } finally { busy.current = false; setSaving(false); } } }]);
  }
  function back() { if (busy.current) return; if (initialSection === "rules") { leave(); return; } if (done) { onClose(); return; } const index = steps.findIndex(s => s.num === step); if (index > 0) setStep(steps[index - 1].num); else leave(); }
  async function submit() {
    if (busy.current || !token) return;
    const missing = propertyReadiness(draft).find(check => check.error); if (missing) { Alert.alert("Property not ready", missing.error || "Complete all sections."); setStep(missing.step); return; }
    Alert.alert("Submit property for approval?", "NoLSAF will review the complete listing. Event hire, if included with consent, is reviewed separately.", [{ text: "Cancel", style: "cancel" }, { text: "Submit", onPress: async () => {
      if (busy.current) return; busy.current = true; setSaving(true);
      try { const id = await persist(draft); const note = await submitProperty(token, id, draft); setSubmissionNote(note); submitted.current = true; if (localTimer.current) clearTimeout(localTimer.current); await localSave.current; if (user) await clearPropertyDraft(user.id); setDone(true); onSuccess?.(); }
      catch (failure) { Alert.alert("Could not submit", getErrorMessage(failure)); }
      finally { busy.current = false; setSaving(false); }
    } }]);
  }
  const props = { draft, setDraft, onNext: next, saving };
  return <Modal visible={visible} animationType="slide" onRequestClose={back}><SafeAreaView style={styles.root}>
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.header}><Pressable accessibilityRole="button" accessibilityLabel="Previous property step" disabled={saving} onPress={back} style={styles.icon}><ArrowLeft size={21} color={colors.ink} /></Pressable>
        <View style={styles.flex}><AppText variant="bodySmall" weight="bold">{initialSection === "rules" ? "Edit house rules" : propertyId ? "Edit property" : "Add property"}</AppText><AppText variant="caption" tone="muted">{initialSection === "rules" ? "Guest policies and stay expectations" : done ? "Submitted" : `Step ${Math.max(0, steps.findIndex(s => s.num === step)) + 1} of ${steps.length} · ${STEPS.find(s => s.num === step)?.label}`}</AppText></View>
        {!choosingDraft ? <Pressable accessibilityRole="button" accessibilityLabel="Save property draft" onPress={() => void save()} disabled={saving || loading || !!loadError || done || choosingDraft} style={styles.icon}>{saving ? <ActivityIndicator color={colors.primary} /> : <Save size={19} color={colors.primary} />}</Pressable> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Close property wizard" onPress={done ? onClose : leave} disabled={saving} style={styles.icon}><X size={19} color={colors.ink} /></Pressable>
      </View>
      {initialSection !== "rules" && !done && !loading && !choosingDraft ? <View style={styles.webOption}>
        <View style={styles.flex}><AppText variant="caption" weight="semiBold">Prefer listing on the web?</AppText><AppText variant="caption" tone="muted">{choosingDraft ? "Open your listings on the web." : loadError ? "Open this listing on the web." : canCarryDraft ? "Save this draft and use the full web form." : "Start on web. Unfinished app details stay here."} Sign in with the same account.</AppText></View>
        <Pressable accessibilityRole="link" accessibilityLabel="Continue listing on web" disabled={saving} onPress={() => void visitWeb()} style={styles.webLink}><ExternalLink size={16} color={colors.primary} /><AppText variant="caption" tone="primary" weight="semiBold">{canCarryDraft ? "Continue on web" : "Visit web"}</AppText></Pressable>
      </View> : null}
      {initialSection !== "rules" && !done && !choosingDraft ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stepStrip} contentContainerStyle={styles.steps}>{steps.map((item, index) => <View key={item.num} style={[styles.step, item.num === step && styles.selected]}><AppText variant="caption" tone={item.num === step ? "primary" : "muted"}>{index + 1}. {item.label}</AppText></View>)}</ScrollView> : null}
      {saveStatus && !done ? <AppText variant="caption" tone="muted" style={styles.status}>{saveStatus}</AppText> : null}
      {loading ? <View style={styles.center}><ActivityIndicator color={colors.primary} /><AppText variant="bodySmall" tone="muted">Opening property...</AppText></View>
        : loadError ? <View style={styles.center}><AppText variant="bodySmall" tone="danger">{loadError}</AppText><AppButton title="Retry loading" onPress={() => setAttempt(n => n + 1)} /></View>
        : done ? <View style={styles.center}><Check size={36} color={colors.primary} /><AppText variant="titleSm" weight="bold">Submitted for review</AppText><AppText variant="bodySmall" tone="muted">{submissionNote || "Your property is now with NoLSAF for approval."}</AppText><AppButton title="Done" onPress={onClose} /></View>
        : choosingDraft ? <SavedPropertyDraftPicker local={resume} online={serverDrafts} disabled={saving}
          onLocal={() => { if (!resume) return; setDraft(resume.draft); setStep(resume.step === 7 && !resume.draft.eventHireIncluded ? 8 : resume.step); setSavedId(resume.savedId); idRef.current = resume.savedId; lastSaved.current = JSON.stringify(resume.draft); lastType.current = resume.draft.type; setResume(null); setServerDrafts([]); }}
          onOnline={id => { setResume(null); setServerDrafts([]); setLoadId(id); }}
          onNew={() => { setResume(null); setServerDrafts([]); }} onWeb={() => void visitWeb()} />
        : <View style={styles.root}>
          {step === 1 ? <BasicsStep {...props} /> : step === 2 ? <ListingSetupStep {...props} /> : step === 3 ? <RoomsStep {...props} /> : step === 4 ? <ServicesStep {...props} /> : step === 5 ? <TotalsStep {...props} rulesOnly={initialSection === "rules"} /> : step === 6 ? <PhotosStep {...props} /> : step === 7 ? <EventHireStep {...props} savedId={savedId} /> : <ReviewStep draft={draft} savedId={savedId} saving={saving} onJumpTo={setStep} onSubmit={() => void submit()} />}
        </View>}
    </KeyboardAvoidingView>
  </SafeAreaView></Modal>;
}
const styles = StyleSheet.create({ webOption: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[2], backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.border }, webLink: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[1], maxWidth: 135 }, root: { flex: 1, backgroundColor: colors.surface }, flex: { flex: 1, minWidth: 0 }, header: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, paddingHorizontal: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border }, icon: { width: 44, height: 48, alignItems: "center", justifyContent: "center" }, stepStrip: { flexGrow: 0, maxHeight: 48 }, steps: { paddingHorizontal: spacing[3], paddingVertical: spacing[2], gap: spacing[2] }, step: { borderRadius: radius.sm, padding: spacing[2] }, selected: { backgroundColor: colors.brand[50] }, status: { paddingHorizontal: spacing[4], paddingVertical: spacing[1] }, center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[5], gap: spacing[4] }, resume: { padding: spacing[4], gap: spacing[3] } });
