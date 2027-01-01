"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { Bath, BedDouble, Camera, Check, Plus, Sofa, Upload, X } from "lucide-react";
import { MIN_UNIT_AREA_PHOTOS, roomPhotoPending, unitPhotoCoverage, type PhotoArea, type UnitPhotoArea } from "@/lib/photoAreas";

const ROOM_SHOTS = [
  { label: "The bed", Icon: BedDouble },
  { label: "The room", Icon: Sofa },
  { label: "The bathroom", Icon: Bath },
] as const;

const HOME_SHOTS = [
  { area: "BEDROOM", label: "Bedroom", detail: "Show the full room and a second angle." },
  { area: "LIVING", label: "Living area", detail: "Show the main space and its layout." },
  { area: "BATHROOM", label: "Bathroom", detail: "Show the layout and the fixtures." },
] as const;

type GalleryArea = UnitPhotoArea | "OTHER" | "UNASSIGNED";

export function RoomPhotoSlots({
  images, saved, uploading, onUpload, onRemove, inputId = "roomPhotoSlotsInput",
  monthly = false, areas = {}, onAreaChange,
}: {
  images: string[];
  saved?: boolean[];
  uploading?: boolean[];
  onUpload: (files: FileList | null, area?: PhotoArea) => void;
  onRemove: (index: number) => void;
  inputId?: string;
  monthly?: boolean;
  areas?: Record<string, PhotoArea>;
  onAreaChange?: (src: string, area: PhotoArea) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadArea = useRef<PhotoArea | undefined>(undefined);
  const [selectedArea, setSelectedArea] = useState<GalleryArea>("BEDROOM");
  const count = images.length;
  const min = ROOM_SHOTS.length;

  const addPhotos = (area: PhotoArea) => {
    uploadArea.current = area;
    fileInput.current?.click();
  };
  const renderPhoto = (src: string, index: number, area = "Room") => {
    const pending = monthly ? roomPhotoPending(src, uploading?.[index]) : uploading?.[index];
    const label = `${area} photo ${index + 1}`;
    return (
      <div key={`${src}-${index}`} className="ap-photo">
        {/^(http:|https:)\/\//i.test(src) ? (
          <Image src={src} alt={label} fill sizes="(min-width: 1024px) 240px, 33vw" className="object-cover" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={label} className="absolute inset-0 h-full w-full object-cover" />
        )}
        {pending && <span className="ap-photo-busy">Uploading</span>}
        <span className="ap-photo-tag">
          {saved?.[index] && !pending && <Check className="h-3 w-3" aria-hidden />}
          {monthly || index >= min ? `Photo ${index + 1}` : ROOM_SHOTS[index].label}
        </span>
        <button type="button" onClick={() => onRemove(index)} className="ap-photo-remove" aria-label={`Remove photo ${index + 1}`}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
    );
  };

  const renderMonthlyPhotos = () => {
    const { counts } = unitPhotoCoverage(images, areas, uploading);
    const photos = images.map((src, index) => ({ src, index, area: areas[src] }));
    const unassigned = photos.filter(photo => !photo.area);
    const activeArea = selectedArea === "UNASSIGNED" && !unassigned.length ? "BEDROOM" : selectedArea;
    const activeShot = HOME_SHOTS.find(shot => shot.area === activeArea);
    const label = activeShot?.label ?? (activeArea === "OTHER" ? "Other views" : "Unassigned");
    const pictures = photos.filter(photo => {
      if (activeArea === "UNASSIGNED") return !photo.area;
      if (activeArea === "OTHER") return photo.area && !HOME_SHOTS.some(shot => shot.area === photo.area);
      return photo.area === activeArea;
    });
    const pending = pictures.filter(({ src, index }) => roomPhotoPending(src, uploading?.[index])).length;
    const uploaded = activeShot ? counts[activeShot.area] : pictures.length - pending;
    return (
      <section className="ap-home-photo-workspace" aria-label="Photos by area">
        <div className="ap-home-photo-tabs" role="group" aria-label="Photo area">
          {HOME_SHOTS.map(({ area, label: areaLabel }) => {
            const count = counts[area];
            const ready = count >= MIN_UNIT_AREA_PHOTOS;
            return (
              <button key={area} type="button" aria-pressed={activeArea === area} onClick={() => setSelectedArea(area)}
                aria-label={`${areaLabel}, ${count} photos uploaded, minimum ${MIN_UNIT_AREA_PHOTOS}`}>
                {areaLabel}
                <span className="ap-home-photo-tab-count" data-ready={ready || undefined} aria-hidden>
                  {ready && <Check />}{ready ? count : `${count}/${MIN_UNIT_AREA_PHOTOS}`}
                </span>
              </button>
            );
          })}
          <button type="button" aria-pressed={activeArea === "OTHER"} onClick={() => setSelectedArea("OTHER")}>Other views</button>
          {unassigned.length > 0 && (
            <button type="button" aria-pressed={activeArea === "UNASSIGNED"} onClick={() => setSelectedArea("UNASSIGNED")}>
              Unassigned <span className="ap-home-photo-tab-count">{unassigned.length}</span>
            </button>
          )}
        </div>
        <div className="ap-home-photo-toolbar" data-empty={!pictures.length || undefined}>
          <span className="ap-home-photo-icon" aria-hidden><Camera /></span>
          <div className="ap-home-photo-intro">
            <div className="ap-home-photo-heading">
              <h4>{activeShot ? `${label} photos` : label}</h4>
              <span role="status" className={activeShot && !pending ? "sr-only" : undefined}>
                {activeArea === "UNASSIGNED" ? `${unassigned.length} to assign`
                  : pending ? `${pending} uploading`
                  : `${uploaded} uploaded`}
              </span>
            </div>
            <p>{activeShot?.detail ?? (activeArea === "OTHER" ? "Optional photos of the exterior, kitchen or other spaces." : "Assign these existing photos to an area.")}</p>
          </div>
          {activeArea !== "UNASSIGNED" && (
            <button type="button" className="ap-home-photo-add" aria-label={`Add photos to ${label.toLowerCase()}`} onClick={() => addPhotos(activeArea)}>
              <Upload aria-hidden /> Add photos
            </button>
          )}
        </div>
        {pictures.length > 0 && (
          <div className="ap-home-photo-gallery">
            {pictures.map(({ src, index }) => activeArea !== "UNASSIGNED" ? renderPhoto(src, index, label) : (
              <div key={`${src}-${index}`}>
                {renderPhoto(src, index)}
                <select className="ap-home-photo-area" aria-label={`Area for photo ${index + 1}`} value="" onChange={event => {
                  const area = event.target.value;
                  if (area === "BEDROOM" || area === "LIVING" || area === "BATHROOM" || area === "OTHER") {
                    onAreaChange?.(src, area);
                    if (unassigned.length === 1) setSelectedArea(area);
                  }
                }}>
                  <option value="" disabled>Choose area</option>
                  {HOME_SHOTS.map(({ area, label: areaLabel }) => <option key={area} value={area}>{areaLabel}</option>)}
                  <option value="OTHER">Other views</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="min-w-0">
      {!monthly && <div className="ap-label-row">
        <span className="ap-label">Room photos <span className="text-[#9d4031]">*</span></span>
        <span className="ap-photo-count">
          <span className="ap-photo-meter" aria-hidden>{ROOM_SHOTS.map((shot, index) => <span key={shot.label} className={index < count ? "is-done" : ""} />)}</span>
          {Math.min(count, min)} of {min}
        </span>
      </div>}

      <input
        id={inputId}
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        className={monthly ? "hidden" : "sr-only"}
        aria-label={monthly ? "Upload home photos" : "Upload room photos"}
        onChange={event => {
          onUpload(event.target.files, uploadArea.current);
          event.target.value = "";
        }}
      />

      {monthly ? renderMonthlyPhotos() : <div className="ap-photos">
        {images.map((src, index) => renderPhoto(src, index))}
        {ROOM_SHOTS.slice(count).map(({ label, Icon }, index) => (
          <label key={label} htmlFor={inputId} className={`ap-photo is-empty${index === 0 ? " is-next" : ""}`}>
            <span className="ap-photo-ico"><Icon className="h-4 w-4" /></span>
            <span className="text-[12.5px] font-semibold text-[#063f3a]">{label}</span>
            <span className="text-[11px] text-[#566b65]">{index === 0 ? "Tap to add" : "Required"}</span>
          </label>
        ))}
        {count >= min && <label htmlFor={inputId} className="ap-photo is-empty">
          <span className="ap-photo-ico"><Plus className="h-4 w-4" /></span>
          <span className="text-[12.5px] font-semibold text-[#063f3a]">Add more</span>
          <span className="text-[11px] text-[#566b65]">Optional</span>
        </label>}
      </div>}
    </div>
  );
}
