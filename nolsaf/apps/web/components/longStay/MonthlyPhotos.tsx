"use client";

/**
 * Photos of the home a tenant signs for. The nightly gallery shows a building
 * of rooms, so the owner says which photos are this home and what each shows:
 * from the listing, or added here.
 */
import { useRef, useState } from "react";
import Image from "next/image";
import { Bath, BedDouble, Camera, Check, CookingPot, Images, Loader2, Plus, Sofa, X, type LucideIcon } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { uploadImageSigned } from "@/lib/cloudinarySignedUpload";
import { PHOTO_AREAS, photoAreaLabel, type PhotoArea } from "@/lib/photoAreas";
import { MOST_MONTHLY_PHOTOS, offered, type ListingPhoto, type MonthlyPhoto } from "@/lib/monthlyPhotos";
import css from "./monthly-photos.module.css";

const PARTS: Array<{ area: PhotoArea; name: string; Icon: LucideIcon; must?: boolean }> = [
  { area: "BEDROOM", name: "Bedroom", Icon: BedDouble, must: true },
  { area: "BATHROOM", name: "Bathroom", Icon: Bath, must: true },
  { area: "KITCHEN", name: "Kitchen", Icon: CookingPot, must: true },
  { area: "LIVING", name: "Living room", Icon: Sofa },
  { area: "OTHER", name: "Other views", Icon: Images },
];
const NAMED = new Set<PhotoArea>(PARTS.filter(({ area }) => area !== "OTHER").map(({ area }) => area));

export default function MonthlyPhotos({ value, listing, onChange }: { value: MonthlyPhoto[]; /** What the listing already shows of this home, then of what the homes share. */ listing: ListingPhoto[]; onChange: (change: (photos: MonthlyPhoto[]) => MonthlyPhoto[]) => void }) {
  const file = useRef<HTMLInputElement>(null), into = useRef<PhotoArea>("BEDROOM");
  const [sending, setSending] = useState<{ area: PhotoArea; left: number } | null>(null), [error, setError] = useState("");
  const left = offered(listing, value), known = left.filter((photo): photo is MonthlyPhoto => photo.area != null), room = MOST_MONTHLY_PHOTOS - value.length;

  const add = async (files: FileList | null) => {
    const area = into.current, list = Array.from(files ?? []).slice(0, room);
    if (!list.length) return;
    setError("");
    for (const [i, one] of list.entries()) {
      setSending({ area, left: list.length - i });
      try { const url = await uploadImageSigned(one, "properties/monthly"); onChange((photos) => [...photos, { url, area }]); } catch (cause: any) { setError(cause?.response?.data?.error || cause?.message || "A photo was not added. Try again."); }
    }
    setSending(null);
  };

  return (
    <>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => { void add(event.target.files); event.target.value = ""; }} />
      {left.length && room > 0 ? (
        <section className={css.from} aria-label="From your listing">
          <header><p><b>From your listing</b>Say what a photo shows and it joins this home.</p>{known.length > 1 ? <button type="button" className={pay.ghost} onClick={() => onChange((photos) => [...photos, ...known].slice(0, MOST_MONTHLY_PHOTOS))}><Camera aria-hidden />Use the {Math.min(known.length, room)} already named</button> : null}</header>
          <div>
            {left.map((photo) => (
              <figure key={photo.url}>
                <Image src={photo.url} alt={photo.area ? photoAreaLabel(photo.area) : "Not named yet"} fill sizes="120px" unoptimized />
                {photo.area ? <button type="button" onClick={() => onChange((photos) => [...photos, { url: photo.url, area: photo.area! }])}><Plus aria-hidden />{photoAreaLabel(photo.area)}</button>
                  : <select aria-label="What this photo shows" value="" onChange={(event) => { const area = event.target.value as PhotoArea; if (area) onChange((photos) => [...photos, { url: photo.url, area }]); }}><option value="">What is it?</option>{PHOTO_AREAS.filter(({ key }) => key !== "EVENT_SPACE").map(({ key, label }) => <option key={key} value={key}>{label}</option>)}</select>}
              </figure>
            ))}
          </div>
        </section>
      ) : null}
      <ol className={css.parts}>
        {PARTS.map(({ area, name, Icon, must }) => {
          const mine = value.filter((photo) => photo.area === area || (area === "OTHER" && !NAMED.has(photo.area)));
          return (
            <li key={area} data-done={mine.length ? "" : undefined} data-must={must && !mine.length ? "" : undefined}>
              <i aria-hidden>{mine.length ? <Check /> : <Icon />}</i>
              <p><b>{name}</b><small>{mine.length ? `${mine.length} photo${mine.length === 1 ? "" : "s"}` : must ? "Needed" : "Optional"}</small></p>
              <div>
                {mine.map((photo) => (
                  <figure key={photo.url}>
                    <Image src={photo.url} alt={photoAreaLabel(photo.area)} fill sizes="92px" unoptimized />
                    <button type="button" aria-label={`Take out this ${name.toLowerCase()} photo`} onClick={() => onChange((photos) => photos.filter(({ url }) => url !== photo.url))}><X aria-hidden /></button>
                  </figure>
                ))}
                <button type="button" className={css.add} disabled={Boolean(sending) || room <= 0} aria-label={`Add ${name.toLowerCase()} photos`} onClick={() => { into.current = area; file.current?.click(); }}>{sending?.area === area ? <><Loader2 className={css.spin} aria-hidden />{sending.left} left</> : <><Plus aria-hidden />Add</>}</button>
              </div>
            </li>
          );
        })}
      </ol>
      {error ? <p role="alert" className={css.bad}>{error}</p> : null}
    </>
  );
}
