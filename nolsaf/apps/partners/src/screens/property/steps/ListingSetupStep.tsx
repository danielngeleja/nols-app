import { AppButton, AppText, apiRequest, getErrorMessage } from "@nolsaf/native-ui";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../../auth";
import type { PropertyDraft } from "../types";
import { bookingModesForPropertyType } from "../bookingMode";
import { propertyTypeLabel } from "../propertyContract";
import { Choice, Continue, Section, StepPage, Toggle } from "../propertyForm";

type Eligibility = { granted: boolean; paused: boolean; refusal: string | null; propertyTypes: string[]; bookingsOpen: boolean };
export function ListingSetupStep({ draft, setDraft, onNext, saving }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>>; onNext: (draft: PropertyDraft) => Promise<void>; saving: boolean }) {
  const { token } = useAuth(); const [eligibility, setEligibility] = useState<Eligibility | null>(null); const [error, setError] = useState("");
  const load = useCallback(async () => { if (!token) return; setError(""); try { setEligibility(await apiRequest<Eligibility>("/api/owner/long-stay/eligibility", { token })); } catch (failure) { setError(getErrorMessage(failure, "Could not check monthly-rental eligibility.")); } }, [token]);
  useEffect(() => { void load(); }, [load]);
  const monthly = draft.rentalMode === "LONG_STAY";
  const eligible = Boolean(eligibility?.granted && !eligibility.paused && eligibility.propertyTypes.includes(draft.type));
  const styles = { ROOM: "By room", ENTIRE_UNIT: "Entire place", UNITS: "Separate self-contained units" };
  return <StepPage>
    <Section title="What are you offering?" hint="The same listing choices as the web flow">
      <Choice label="Rental period" value={draft.rentalMode} disabled={draft.roomsSpec.length > 0} options={[{ key: "NIGHTLY", label: "Nightly stays" }, ...(eligible || monthly ? [{ key: "LONG_STAY", label: "Monthly rental / long stay" }] : [])]}
        onChange={mode => setDraft(d => ({ ...d, rentalMode: mode as PropertyDraft["rentalMode"], ...(mode === "LONG_STAY" ? { bookingMode: "ENTIRE_UNIT", eventHireIncluded: false, eventConsent: false } : {}) }))} />
      {error ? <><AppText variant="caption" tone="warning">{error}</AppText><AppButton title="Retry eligibility" variant="secondary" onPress={() => void load()} /></> : null}
      {!eligible && eligibility ? <AppText variant="caption" tone="muted">{eligibility.refusal || "Monthly rentals are not available for this property type."}</AppText> : null}
      {monthly && eligibility && !eligibility.bookingsOpen ? <AppText variant="caption" tone="warning">Monthly bookings are currently paused. The API will check whether this listing can be saved or submitted.</AppText> : null}
      {draft.roomsSpec.length > 0 ? <AppText variant="caption" tone="muted">Remove saved room or unit groups before changing the rental period or booking style.</AppText> : null}
    </Section>
    <Section title="How guests book">
      <Choice label="Booking style" value={draft.bookingMode} disabled={monthly || draft.roomsSpec.length > 0}
        options={bookingModesForPropertyType(propertyTypeLabel(draft.type)).map(mode => ({ key: mode, label: styles[mode] }))}
        onChange={mode => setDraft(d => ({ ...d, bookingMode: mode as PropertyDraft["bookingMode"] }))} />
      <AppText variant="bodySmall" tone="muted">{monthly ? "One tenant rents the entire home by the month." : draft.bookingMode === "UNITS" ? "Each booking reserves one self-contained unit; other units stay available." : draft.bookingMode === "ENTIRE_UNIT" ? "A booking reserves the whole place, including every bedroom." : "Guests reserve one room from a room group."}</AppText>
    </Section>
    <Section title="Event hire" hint="Optional, with its own details, consent and review" collapsed>
      <Toggle label="Include event hire" disabled={monthly} value={draft.eventHireIncluded} onChange={eventHireIncluded => setDraft(d => ({ ...d, eventHireIncluded, eventConsent: false }))} />
      <AppText variant="caption" tone="muted">{monthly ? "A monthly home cannot also be listed for event hire." : "Accommodation can proceed independently if your event details still need work."}</AppText>
    </Section>
    <Continue saving={saving} onNext={() => void onNext(draft)} title={monthly ? "Continue to home layout" : "Continue to rooms and units"} />
  </StepPage>;
}
