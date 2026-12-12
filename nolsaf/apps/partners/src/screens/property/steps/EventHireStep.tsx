import { AppButton, AppInput, AppText, apiRequest, getErrorMessage } from "@nolsaf/native-ui";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../../auth";
import type { PropertyDraft } from "../types";
import { ALLOWED, EVENT_TYPES, SPACE_TYPES, requiredProblems, type EventHireView, type EventTerms } from "../eventHireTypes";
import { Choice, Chips, Continue, Section, StepPage, Toggle, options } from "../propertyForm";
import { PropertyPhotos } from "../PropertyPhotos";

export const emptyEventTerms = (): EventTerms => ({ spaceType: null, eventTypes: [], description: null, capacitySeated: null, capacityStanding: null, earliestStart: null, latestEnd: null, noiseCutoff: null, halfDayPrice: null, fullDayPrice: null, eveningPrice: null, multiDay: { enabled: false, maxDays: null, off2: 0, off3: 0, off5: 0 }, depositMode: "PERCENT", depositPercent: null, deposit: null, cleaningFee: null, currency: "TZS", allowed: {}, provided: { chairs: null, tables: null, parkingSpaces: null, toilets: null, powerBackup: false, water: false }, permitNote: null });
export function EventHireStep({ draft, setDraft, savedId, onNext, saving }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>>; savedId: number | null; onNext: (draft: PropertyDraft) => Promise<void>; saving: boolean }) {
  const { token } = useAuth(); const [view, setView] = useState<EventHireView | null>(null); const [busy, setBusy] = useState(false); const [uploading, setUploading] = useState(false); const [error, setError] = useState("");
  const base = `/api/owner/properties/${savedId}/event-hire`; const t = draft.eventTerms || emptyEventTerms();
  const load = useCallback(async () => {
    if (!savedId || !token) return; setBusy(true); setError("");
    try { const response = await apiRequest<EventHireView>(base, { token }); setView(response); setDraft(d => ({ ...d, eventTerms: d.eventTerms || response.terms, eventPhotos: d.eventTerms ? d.eventPhotos : response.extraPhotos || [], eventConsent: d.eventConsent && d.eventVersion === response.version, eventVersion: response.version, eventLocked: Boolean(response.locked), eventStatus: response.status })); }
    catch (failure) { setError(getErrorMessage(failure, "Could not open event hire. Accommodation can still proceed.")); }
    finally { setBusy(false); }
  }, [base, savedId, token, setDraft]);
  useEffect(() => { void load(); }, [load]);
  const patch = (values: Partial<EventTerms>) => setDraft(d => ({ ...d, eventConsent: false, eventTerms: { ...(d.eventTerms || emptyEventTerms()), ...values } }));
  async function save(): Promise<PropertyDraft | null> {
    if (!token || !savedId || busy || view?.locked) return null; setBusy(true); setError("");
    try {
      let response = await apiRequest<EventHireView>(base, { token, method: "PUT", body: { terms: t, draft: true } });
      response = await apiRequest<EventHireView>(`${base}/extra-photos`, { token, method: "PUT", body: { urls: draft.eventPhotos } });
      setView(response); const saved = { ...draft, eventTerms: response.terms, eventPhotos: response.extraPhotos || [], eventVersion: response.version, eventConsent: false, eventLocked: Boolean(response.locked), eventStatus: response.status }; setDraft(saved); return saved;
    } catch (failure) { setError(getErrorMessage(failure, "Could not save event hire.")); return null; }
    finally { setBusy(false); }
  }
  const numberField = (key: keyof EventTerms, label: string) => <AppInput key={key} label={label} value={String(t[key] ?? "")} keyboardType="decimal-pad" onChangeText={v => patch({ [key]: v === "" ? null : Number(v) })} />;
  const problems = requiredProblems(t); const current = view && JSON.stringify(view.terms) === JSON.stringify(t) && JSON.stringify(view.extraPhotos || []) === JSON.stringify(draft.eventPhotos);
  return <StepPage>
    <AppText variant="bodySmall" tone="muted">Event hire has a separate review and consent. Accommodation can be submitted even if event hire is unfinished.</AppText>
    {error ? <><AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText>{!view ? <AppButton title="Retry event hire" variant="secondary" loading={busy} onPress={() => void load()} /> : null}</> : null}
    {view?.locked ? <Section title={`Event hire: ${view.status}`}><AppText variant="bodySmall" tone="muted">These terms are locked for review. Manage changes through event hire once NoLSAF returns them.</AppText><AppText variant="bodySmall">{view.terms.description || view.terms.spaceType}</AppText></Section> : view ? <>
      <Section title="Space and event types">
        <Choice label="Space type" value={t.spaceType || ""} options={SPACE_TYPES} onChange={spaceType => patch({ spaceType })} />
        <Chips label="Suitable events" options={EVENT_TYPES.map(e => e.label)} values={EVENT_TYPES.filter(e => t.eventTypes.includes(e.key)).map(e => e.label)} onChange={labels => patch({ eventTypes: EVENT_TYPES.filter(e => labels.includes(e.label)).map(e => e.key) })} />
        <AppInput label="Space description" value={t.description || ""} multiline onChangeText={description => patch({ description })} />
        {numberField("capacitySeated", "Seated guests")}{numberField("capacityStanding", "Standing guests")}
      </Section>
      <Section title="Time windows">
        {([ ["earliestStart", "Earliest start (HH:MM)"], ["latestEnd", "Latest end (HH:MM)"], ["noiseCutoff", "Music / noise cutoff (HH:MM)"] ] as const).map(([key, label]) => <AppInput key={key} label={label} value={t[key] || ""} onChangeText={v => patch({ [key]: v || null })} />)}
      </Section>
      <Section title="Prices and deposit">
        {numberField("halfDayPrice", "Half day (TZS)")}{numberField("fullDayPrice", "Full day (TZS)")}{numberField("eveningPrice", "Evening (TZS)")}{numberField("cleaningFee", "Cleaning fee (TZS)")}
        <Choice label="Refundable deposit" value={t.depositMode} options={[{ key: "PERCENT", label: "Percent of price" }, { key: "FIXED", label: "Fixed amount" }]} onChange={v => patch({ depositMode: v as "PERCENT" | "FIXED" })} />
        {t.depositMode === "PERCENT" ? numberField("depositPercent", "Deposit percentage (0 allowed)") : numberField("deposit", "Deposit amount (0 allowed)")}
      </Section>
      <Section title="Multi-day events" collapsed>
        <Toggle label="Allow events over several days" value={t.multiDay.enabled} onChange={enabled => patch({ multiDay: { ...t.multiDay, enabled } })} />
        {t.multiDay.enabled ? <>{([ ["maxDays", "Maximum consecutive days (2–14)"], ["off2", "Discount for 2 days (%)"], ["off3", "Discount for 3–4 days (%)"], ["off5", "Discount for 5+ days (%)"] ] as const).map(([key, label]) => <AppInput key={key} label={label} keyboardType="number-pad" value={String(t.multiDay[key] ?? "")} onChangeText={v => patch({ multiDay: { ...t.multiDay, [key]: v === "" ? (key === "maxDays" ? null : 0) : Number(v) } })} />)}</> : null}
      </Section>
      <Section title="Permissions and provided facilities" collapsed>
        {ALLOWED.map(item => <Toggle key={item.key} label={item.label} hint={item.hint} value={Boolean(t.allowed[item.key])} onChange={v => patch({ allowed: { ...t.allowed, [item.key]: v } })} />)}
        {([ ["chairs", "Chairs"], ["tables", "Tables"], ["parkingSpaces", "Parking spaces"], ["toilets", "Toilets"] ] as const).map(([key, label]) => <AppInput key={key} label={label} value={String(t.provided[key] ?? "")} keyboardType="number-pad" onChangeText={v => patch({ provided: { ...t.provided, [key]: v === "" ? null : Number(v) } })} />)}
        <Toggle label="Backup power" value={t.provided.powerBackup} onChange={powerBackup => patch({ provided: { ...t.provided, powerBackup } })} />
        <Toggle label="Water provided" value={t.provided.water} onChange={water => patch({ provided: { ...t.provided, water } })} />
        <AppInput label="Permits and restrictions" value={t.permitNote || ""} multiline onChangeText={permitNote => patch({ permitNote })} />
      </Section>
      <Section title="Event-space photos" hint="These photos stay separate from the accommodation gallery"><PropertyPhotos folder="event-photos" photos={draft.eventPhotos} onChange={eventPhotos => setDraft(d => ({ ...d, eventPhotos, eventConsent: false }))} onBusy={setUploading} /></Section>
      <AppButton title="Save event draft" variant="secondary" loading={busy} disabled={uploading} onPress={() => void save()} />
      {problems.length ? <AppText variant="caption" tone="muted">{problems.join("\n")}</AppText> : null}
      <Toggle label="Include event hire for separate review" hint={`I own or control this space, events are permitted, and the saved details are correct. I accept the ${view.ownerFeePercent ?? 10}% owner fee and ${view.clientFeePercent ?? 6}% client service fee.`}
        disabled={!current || problems.length > 0 || view.problems.length > 0 || busy || uploading} value={draft.eventConsent} onChange={eventConsent => setDraft(d => ({ ...d, eventConsent, eventVersion: view.version }))} />
    </> : null}
    <Continue saving={saving || busy || uploading} onNext={async () => { if (!view || view.locked || current) { await onNext(draft); return; } const saved = await save(); if (saved) await onNext(saved); }} title="Continue to review" />
  </StepPage>;
}
