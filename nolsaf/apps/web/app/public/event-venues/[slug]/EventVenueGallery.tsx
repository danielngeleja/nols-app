"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import PhotoTour from "@/components/PhotoTour";
import { PropertyPhotoGrid } from "@/components/PropertyPhotoGrid";
import { SPACE_TYPES, tsh } from "@/components/events/eventHireTypes";
import type { PublicEventHire } from "@/lib/publicEventVenue";

/** The venue's photos, opening in the same photo tour as stays and tour operators. */
export default function EventVenueGallery({ photos, title, offer }: {
  photos: string[];
  title: string;
  offer: Pick<PublicEventHire, "spaceType" | "capacitySeated" | "capacityStanding" | "fromPrice" | "packages">;
}) {
  const [tour, setTour] = useState<{ at: number; chosen: boolean } | null>(null);
  if (!photos.length) return null;

  const facts = [
    offer.capacitySeated ? `${offer.capacitySeated.toLocaleString("en-US")} seated` : "",
    offer.capacityStanding ? `${offer.capacityStanding.toLocaleString("en-US")} standing` : "",
    offer.fromPrice != null ? `From ${tsh(offer.fromPrice)}` : "",
  ].filter(Boolean);
  const seeOptions = () => {
    setTour(null);
    requestAnimationFrame(() => document.getElementById("venue-packages")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    }));
  };

  return (
    <section className="overflow-hidden rounded-2xl" aria-label="Event venue photos">
      <PropertyPhotoGrid photos={photos} total={photos.length} title={title} onOpenPhoto={at => setTour({ at, chosen: true })} onShowAll={() => setTour({ at: 0, chosen: false })} />
      {tour ? createPortal(
        <PhotoTour
          name={title}
          chapters={[{ key: "venue", label: SPACE_TYPES.find(space => space.key === offer.spaceType)?.label ?? "Event venue", facts, photos }]}
          start={tour.at}
          autoPlay={!tour.chosen}
          onClose={() => setTour(null)}
          action={offer.packages.length ? { label: "See hire options", onClick: seeOptions } : undefined}
        />,
        document.body,
      ) : null}
    </section>
  );
}
