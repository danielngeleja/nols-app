"use client";

import { useCallback, useRef, useState } from "react";
import {
  Armchair, ArrowLeft, ArrowRight, Bath, BedDouble, CarFront, Check, DoorOpen, Home, Image as ImageIcon, Laptop, Loader2, PartyPopper, Plus, Star, Sun, Tag, Trash2, Trees, Upload,
  Utensils, UtensilsCrossed, WashingMachine,
} from "lucide-react";
import Image from "next/image";
import Popup from "@/components/ui/Popup";
import { LONG_STAY_REQUIRED_AREAS, PHOTO_AREAS, isPhotoArea, photoAreaLabel, type PhotoArea } from "@/lib/photoAreas";
import { AddPropertySection } from "./AddPropertySection";
import { StepFooter } from "./StepFooter";
import row from "./ServicesStep.module.css";
import css from "./PhotosStep.module.css";

const MIN_PHOTOS = 3;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const FILE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

const AREA_ICONS: Record<PhotoArea, typeof Home> = {
  OUTSIDE: Home, ENTRANCE: DoorOpen, LIVING: Armchair, KITCHEN: UtensilsCrossed, DINING: Utensils, BEDROOM: BedDouble, BATHROOM: Bath, BALCONY: Sun,
  GARDEN: Trees, PARKING: CarFront, LAUNDRY: WashingMachine, WORKSPACE: Laptop, EVENT_SPACE: PartyPopper, OTHER: ImageIcon,
};
/** What people look for first, in that order; the rest sit behind "more". */
const MAIN_AREAS: PhotoArea[] = ["OUTSIDE", "ENTRANCE", "LIVING", "KITCHEN", "BEDROOM", "BATHROOM"];

function Picture({ src, alt, sizes }: { src: string; alt: string; sizes: string }) {
  return /^https?:\/\//i.test(src)
    ? <Image src={src} alt={alt} fill sizes={sizes} />
    // eslint-disable-next-line @next/next/no-img-element
    : <img src={src} alt={alt} />;
}

export function PhotosStep({
  isVisible,
  sectionRef,
  photos,
  photosUploading,
  pickPropertyPhotos,
  photoAreas,
  setPhotoArea,
  monthly = false,
  askRooms,
  setPhotos,
  setPhotosUploading,
  goToPreviousStep,
  goToNextStep,
  currentStep,
}: {
  isVisible: boolean;
  sectionRef?: (el: HTMLElement | null) => void;
  photos: string[];
  photosUploading: boolean[];
  pickPropertyPhotos: (files: File[], area?: PhotoArea | null) => void | Promise<void>;
  /** { [photoUrl]: area } */
  photoAreas: Record<string, PhotoArea>;
  setPhotoArea: (url: string, area: PhotoArea | null) => void;
  /** Long stay: the kitchen, a bedroom and a bathroom are required. */
  monthly?: boolean;
  /** Goes up each time someone tries to leave with photos that have no room; they then open one after another. */
  askRooms: number;
  setPhotos: React.Dispatch<React.SetStateAction<string[]>>;
  setPhotosUploading: React.Dispatch<React.SetStateAction<boolean[]>>;
  goToPreviousStep: () => void;
  goToNextStep: () => void;
  currentStep: number;
}) {
  const handleSectionRef = useCallback((el: HTMLElement | null) => { sectionRef?.(el); }, [sectionRef]);
  const files = useRef<HTMLInputElement>(null);
  // The room the file picker was opened for; its photos arrive already labelled.
  const wanted = useRef<PhotoArea | null>(null);
  const [leftOut, setLeftOut] = useState(0);
  const [dropping, setDropping] = useState(false);
  const depth = useRef(0);
  const [more, setMore] = useState(false);
  // The photo open in the popup, kept by its address: a failed upload can shift the places while it is open
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const setOpenAt = (at: number | null) => setOpenPhoto(at === null ? null : photos[at] ?? null);
  // The room being given to photos by tapping them (null = tapping opens the photo)
  const [marking, setMarkingState] = useState<PhotoArea | null>(null);
  // Only what was marked in this round can be undone by a second tap: a photo that already had the room keeps it.
  const marked = useRef<Set<string>>(new Set());
  const setMarking = (next: PhotoArea | null) => { marked.current = new Set(); setMarkingState(next); };

  const areaOf = (url: string): PhotoArea | null => (isPhotoArea(photoAreas[url]) ? photoAreas[url] : null);
  const counts = new Map<PhotoArea, number>();
  for (const url of photos) { const area = areaOf(url); if (area) counts.set(area, (counts.get(area) ?? 0) + 1); }
  const unlabelled = photos.filter((url) => !areaOf(url)).length;
  // Asking: the photos without a room open one by one until none is left
  const [asked, setAsked] = useState(askRooms);
  const [asking, setAsking] = useState(false);
  if (asked !== askRooms) { setAsked(askRooms); setAsking(true); setOpenPhoto(null); setMarkingState(null); }
  else if (asking && !unlabelled) setAsking(false);
  const openAt = openPhoto !== null && photos.includes(openPhoto) ? photos.indexOf(openPhoto) : asking ? photos.findIndex((url) => !areaOf(url)) : -1;
  const shown = photos[openAt];
  const close = () => { setOpenPhoto(null); setAsking(false); };
  const uploading = photosUploading.filter(Boolean).length;
  const missing = monthly ? LONG_STAY_REQUIRED_AREAS.filter((area) => !counts.has(area)) : [];
  const short = Math.max(0, MIN_PHOTOS - photos.length);
  const todo = short ? `${short} more needed` : missing.length ? `${photoAreaLabel(missing[0])} needed` : unlabelled ? `${unlabelled} without a room` : uploading ? "Uploading" : null;
  const people = monthly ? "Tenants" : "Guests";

  const choose = (area: PhotoArea | null) => { wanted.current = area; files.current?.click(); };
  const take = (list: FileList | null, area: PhotoArea | null) => {
    const all = Array.from(list ?? []);
    const good = all.filter((file) => FILE_TYPES.includes(file.type.toLowerCase()) && file.size <= MAX_FILE_SIZE);
    setLeftOut(all.length - good.length);
    if (good.length) void pickPropertyPhotos(good, area);
  };
  const mark = (url: string) => {
    if (!marking) return;
    if (areaOf(url) !== marking) { marked.current.add(url); setPhotoArea(url, marking); }
    else if (marked.current.delete(url)) setPhotoArea(url, null);
  };
  /** The same change to the two lists that belong together */
  const change = (edit: <T>(list: T[]) => T[]) => { setPhotos(edit); setPhotosUploading(edit); };
  const move = (from: number, to: number) => {
    change((list) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
  };
  const remove = (at: number) => { change((list) => list.filter((_, i) => i !== at)); setOpenAt(null); };

  // Rooms nobody has shown yet, as empty places on the wall. Not while many photos still have no room: they may be those.
  const slots = photos.length < MAIN_AREAS.length
    ? MAIN_AREAS.filter((area) => !counts.has(area)).slice(0, MAIN_AREAS.length - photos.length)
    : [];
  const shownAreas = PHOTO_AREAS.filter(({ key }) => MAIN_AREAS.includes(key) || more || counts.has(key) || marking === key);

  return (
    <AddPropertySection as="section" sectionRef={handleSectionRef} isVisible={isVisible} className="add-property-step-surface">
      {isVisible && (
        <div className="w-full">
          <div className="ap-step-ground">
            <section className={`ap-card ${css.card}`}>
              <header className="ap-card-head">
                <span className="ap-card-head-no">1</span>
                <div className="ap-card-head-copy">
                  <h3 className="ap-card-title">Photos</h3>
                  <p className="ap-card-sub">{people} see the first one everywhere.</p>
                </div>
                {todo ? <span className="ap-card-tag is-todo">{todo}</span> : <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{photos.length} photos</span>}
              </header>

              <div className={css.body}
                onDragEnter={(e) => { e.preventDefault(); depth.current += 1; setDropping(true); }}
                onDragLeave={(e) => { e.preventDefault(); depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDropping(false); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); depth.current = 0; setDropping(false); take(e.dataTransfer.files, null); }}>
                <input ref={files} id="propertyPhotosInput" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Add property photos"
                  onChange={(e) => { take(e.target.files, wanted.current); wanted.current = null; e.target.value = ""; }} />

                <div className={css.main}>
                  {photos.length ? (
                    <div className={css.bar} data-on={marking || undefined}>
                      <div>
                        <p aria-live="polite">{marking ? <>Now tap every <b>{photoAreaLabel(marking).toLowerCase()}</b> photo</> : unlabelled ? <>Which room is it? Choose a room, then tap its photos</> : <><Check aria-hidden />Every photo has its room</>}</p>
                        {marking ? <button type="button" className="ap-btn is-primary" onClick={() => setMarking(null)}>Done</button> : null}
                      </div>
                      <div className={css.areas} role="group" aria-label="Rooms">
                        {shownAreas.map(({ key, label }) => {
                          const Icon = AREA_ICONS[key], count = counts.get(key) ?? 0;
                          return (
                            <button key={key} type="button" className={row.tap} aria-pressed={marking === key} data-needed={missing.includes(key) || undefined} onClick={(e) => { setMarking(marking === key ? null : key); e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" }); }}>
                              <Icon aria-hidden />{label}{count ? <b>{count}</b> : missing.includes(key) ? <small>needed</small> : null}
                            </button>
                          );
                        })}
                        {more || shownAreas.length < PHOTO_AREAS.length ? <button type="button" className={css.more} aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer rooms" : "More rooms"}</button> : null}
                      </div>
                    </div>
                  ) : null}

                  {leftOut ? <p className={css.left} role="alert">{leftOut === 1 ? "1 file was" : `${leftOut} files were`} left out. Use JPG, PNG or WEBP photos up to 10 MB each.</p> : null}

                  <div className={css.wall} data-empty={!photos.length || undefined}>
                    {photos.map((photo, at) => {
                      const area = areaOf(photo), busy = Boolean(photosUploading[at]), on = Boolean(marking) && area === marking;
                      const AreaIcon = area ? AREA_ICONS[area] : Tag;
                      return (
                        <button key={`${photo.slice(-24)}-${at}`} type="button" className={css.photo} data-cover={at === 0 || undefined} data-on={on || undefined}
                          aria-pressed={marking ? on : undefined} disabled={busy}
                          aria-label={marking ? `Photo ${at + 1}, ${on ? "marked as" : "mark as"} ${photoAreaLabel(marking).toLowerCase()}` : `Open photo ${at + 1}${area ? `, ${photoAreaLabel(area).toLowerCase()}` : ""}`}
                          onClick={() => (marking ? mark(photo) : setOpenAt(at))}>
                          <Picture src={photo} alt="" sizes={at === 0 ? "(min-width: 1024px) 480px, 100vw" : "(min-width: 1024px) 240px, 50vw"} />
                          {at === 0 ? <span className={css.cover}><Star aria-hidden />Cover</span> : null}
                          {busy ? <span className={css.busy}><Loader2 className="animate-spin" aria-hidden />Uploading</span> : null}
                          {marking && !busy ? <span className={css.mark} aria-hidden>{on ? <Check /> : <Plus />}</span> : null}
                          <span className={css.room} data-none={!area || undefined}><AreaIcon aria-hidden />{area ? photoAreaLabel(area) : "Which room?"}</span>
                        </button>
                      );
                    })}
                    {slots.map((area, i) => {
                      const Icon = AREA_ICONS[area], first = !photos.length && i === 0;
                      return (
                        <button key={area} type="button" className={css.slot} data-cover={first || undefined} onClick={() => choose(area)}>
                          <Icon aria-hidden /><strong>{photoAreaLabel(area)}</strong><small>{first ? "Your cover: the outside works best" : missing.includes(area) ? "Needed" : "Add photos"}</small>
                        </button>
                      );
                    })}
                    <button type="button" className={css.slot} onClick={() => choose(null)}><Plus aria-hidden /><strong>{photos.length ? "Add more" : "Any photos"}</strong><small>Tap or drop photos</small></button>
                  </div>
                </div>

                <aside className={css.side}>
                  <ol className={css.stops} aria-label="What the photos should show">
                    <li data-done={!short || undefined}><span aria-hidden>{short ? <ImageIcon /> : <Check />}</span><b>{MIN_PHOTOS} photos or more</b><small data-need={short > 0 || undefined}>{photos.length || "Needed"}</small></li>
                    {(monthly ? [...LONG_STAY_REQUIRED_AREAS, ...MAIN_AREAS.filter((area) => !LONG_STAY_REQUIRED_AREAS.includes(area))] : MAIN_AREAS).map((area) => {
                      const Icon = AREA_ICONS[area], count = counts.get(area) ?? 0;
                      return (
                        <li key={area} data-done={count > 0 || undefined}>
                          <span aria-hidden>{count ? <Check /> : <Icon />}</span><b>{photoAreaLabel(area)}</b>
                          {count ? <small>{count}</small> : <>{missing.includes(area) ? <small data-need>Needed</small> : null}<button type="button" aria-label={`Add photos of: ${photoAreaLabel(area)}`} onClick={() => choose(area)}><Plus aria-hidden />Add</button></>}
                        </li>
                      );
                    })}
                  </ol>
                  <button type="button" className={`ap-btn is-primary ${css.add}`} onClick={() => choose(null)}><Upload className="h-4 w-4" aria-hidden />Add photos</button>
                  <p>Take them in daylight, with the phone held sideways and level.</p>
                </aside>

                {dropping ? <div className={css.veil} aria-hidden><Upload />Drop to add</div> : null}
              </div>
            </section>
          </div>
        </div>
      )}

      {shown ? (
        <Popup open onClose={close} title={asking ? "Which room is it?" : `Photo ${openAt + 1} of ${photos.length}`}
          note={asking ? <span className={css.ask}>{unlabelled === 1 ? "The last photo without a room" : `${unlabelled} photos to go before you can continue`}</span> : openAt === 0 ? "This is your cover." : undefined}
          foot={<>
            <button type="button" className={`ap-btn is-danger ${css.drop}`} disabled={Boolean(photosUploading[openAt])} onClick={() => remove(openAt)}><Trash2 className="h-4 w-4" aria-hidden />Remove</button>
            <button type="button" className={asking ? "ap-btn" : "ap-btn is-primary"} onClick={close}>{asking ? "Later" : <><Check className="h-4 w-4" aria-hidden />Done</>}</button>
          </>}>
          <div className={css.one}>
            <div className={css.big}>
              <Picture src={shown} alt={`Photo ${openAt + 1}`} sizes="520px" />
              <button type="button" aria-label="Photo before" disabled={asking || openAt === 0} onClick={() => setOpenAt(openAt - 1)}><ArrowLeft aria-hidden /></button>
              <button type="button" aria-label="Next photo" disabled={asking || openAt === photos.length - 1} onClick={() => setOpenAt(openAt + 1)}><ArrowRight aria-hidden /></button>
            </div>
            {asking ? null : <div className={css.place}>
              <b>Place</b>
              <button type="button" className={row.tap} aria-pressed={openAt === 0} disabled={openAt === 0} onClick={() => move(openAt, 0)}><Star aria-hidden />{openAt === 0 ? "Cover" : "Make cover"}</button>
              <button type="button" className={row.tap} disabled={openAt === 0} onClick={() => move(openAt, openAt - 1)}><ArrowLeft aria-hidden />Earlier</button>
              <button type="button" className={row.tap} disabled={openAt === photos.length - 1} onClick={() => move(openAt, openAt + 1)}>Later<ArrowRight aria-hidden /></button>
            </div>}
            <div>
              {asking ? null : <b>Which room is it?</b>}
              <div className={css.rooms} role="radiogroup" aria-label="Which room is it?">
                {PHOTO_AREAS.map(({ key, label }) => {
                  const Icon = AREA_ICONS[key], on = areaOf(shown) === key;
                  return <button key={key} type="button" role="radio" aria-checked={on} className={row.tap} onClick={() => setPhotoArea(shown, key)}>{on ? <Check aria-hidden /> : <Icon aria-hidden />}{label}</button>;
                })}
              </div>
            </div>
          </div>
        </Popup>
      ) : null}

      {isVisible && <StepFooter onPrev={goToPreviousStep} onNext={goToNextStep} prevDisabled={currentStep <= 0} nextDisabled={currentStep >= 6} />}
    </AddPropertySection>
  );
}
