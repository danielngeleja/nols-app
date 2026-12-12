import { apiRequest } from "@nolsaf/native-ui";
import { propertyPayload } from "./propertyContract";
import type { PropertyDraft } from "./types";
export async function saveProperty(token: string, draft: PropertyDraft, id: number | null): Promise<number> {
  const result = await apiRequest<{ id?: number; data?: { id?: number } }>(id ? `/api/owner/properties/${id}` : "/api/owner/properties", { token, method: id ? "PUT" : "POST", body: propertyPayload(draft) });
  const savedId = id ?? result?.id ?? result?.data?.id;
  if (!Number.isSafeInteger(savedId) || Number(savedId) < 1) throw new Error("The server did not return a saved property. Please retry before continuing.");
  return Number(savedId);
}
export async function submitProperty(token: string, id: number, draft: PropertyDraft): Promise<string> {
  let note = "";
  if (draft.eventHireIncluded && draft.rentalMode !== "LONG_STAY" && draft.eventConsent && draft.eventVersion && !draft.eventLocked) {
    try { await apiRequest(`/api/owner/properties/${id}/event-hire/submit`, { token, method: "POST", body: { version: draft.eventVersion, consent: true } }); note = "Event hire was sent for separate review."; }
    catch { note = "Your accommodation can proceed. Event hire was not submitted; reopen its details and check the saved terms, photos and consent."; }
  } else if (draft.eventHireIncluded && draft.rentalMode !== "LONG_STAY" && !draft.eventLocked && draft.eventTerms) {
    try {
      await apiRequest(`/api/owner/properties/${id}/event-hire`, { token, method: "PUT", body: { terms: draft.eventTerms, draft: true } });
      await apiRequest(`/api/owner/properties/${id}/event-hire/extra-photos`, { token, method: "PUT", body: { urls: draft.eventPhotos } });
      note = "Event hire was saved as a draft without consent to submit.";
    } catch { note = "Accommodation was submitted. Event-hire edits could not be saved; retry them separately."; }
  } else if (draft.eventHireIncluded) note = draft.eventLocked ? `Event hire remains ${draft.eventStatus || "under separate review"}.` : "Event hire remains a draft and can be completed separately.";
  await apiRequest(`/api/owner/properties/${id}/submit`, { token, method: "POST" });
  return note;
}
