import { AppText } from "@nolsaf/native-ui";
import { useState } from "react";
import type { PropertyDraft } from "../types";
import { PropertyPhotos } from "../PropertyPhotos";
import { Continue, Section, StepPage } from "../propertyForm";
import { LONG_STAY_REQUIRED_AREAS, photoAreaLabel } from "../photoAreas";
export function PhotosStep({ draft, setDraft, onNext, saving }: { draft: PropertyDraft; setDraft: React.Dispatch<React.SetStateAction<PropertyDraft>>; onNext: (draft: PropertyDraft) => Promise<void>; saving: boolean }) {
  const [uploading, setUploading] = useState(false);
  return <StepPage>
    <Section title="Property photos" hint="At least three clear photos; choose a cover and label the area shown">
      <AppText variant="bodySmall" tone="muted">{draft.photos.length} photos uploaded</AppText>
      {draft.rentalMode === "LONG_STAY" ? <AppText variant="caption" tone="muted">Required for monthly homes: {LONG_STAY_REQUIRED_AREAS.map(photoAreaLabel).join(", ")}.</AppText> : null}
      <PropertyPhotos photos={draft.photos} areas={draft.photoAreas} onChange={photos => setDraft(d => ({ ...d, photos }))} onAreasChange={photoAreas => setDraft(d => ({ ...d, photoAreas }))} onBusy={setUploading} />
    </Section>
    <Continue saving={saving || uploading} onNext={() => void onNext(draft)} title={draft.eventHireIncluded ? "Continue to event hire" : "Review property"} />
  </StepPage>;
}
