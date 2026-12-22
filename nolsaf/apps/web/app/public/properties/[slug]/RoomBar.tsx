"use client";

/**
 * The kinds of room in one open row across the card, cheapest first: name and price,
 * with a small photo when a real one exists. A soft marker follows the pointer, and
 * choosing one goes to that room, where the rest of its details are. A whole home
 * shows its bedrooms and beds instead, which are not booked one by one.
 */
import { useId, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { PriceDisplay } from "@/components/PriceDisplay";
import { cloudinaryPreviewUrl } from "@/components/PropertyPhotoGrid";

/** A kind of room or unit with how many there are, or one bedroom of a whole home. */
export type StayPart = {
  label: string;
  count: number | null;
  /** "room" or "unit", for the count. */
  noun?: string;
  detail: string;
  price?: number | null;
  photos?: string[];
};

const LINE = "m-0 flex list-none flex-wrap gap-px overflow-hidden border-0 border-t border-solid border-slate-200 bg-slate-200 p-0";
const CELL = "relative min-w-0 flex-[1_1_40%] bg-white sm:flex-[1_1_22%]";
const INSIDE = "relative flex min-h-14 w-full items-center gap-2.5 px-4 py-2 text-left leading-tight sm:px-6";
const WORDS = "flex min-w-0 flex-col gap-0.5";

export default function RoomBar({ parts }: { parts: StayPart[] }) {
  const still = useReducedMotion(), id = useId();
  const [over, setOver] = useState<number | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  if (!parts[0]?.count) return (
    <ul aria-label="Bedrooms" className={LINE}>
      {parts.map((part, k) => (
        <li key={k} className={CELL}><span className={INSIDE}><span className={WORDS}><b className="text-[13.5px] font-semibold">{part.label}</b>{part.detail ? <span className="text-[13px] text-slate-600">{part.detail}</span> : null}</span></span></li>
      ))}
    </ul>
  );
  const rooms = parts.map((part, index) => ({ ...part, index, photo: part.photos?.find((url) => /^https?:/i.test(url) && !failed.includes(url)) }))
    .sort((a, b) => (a.price || Infinity) - (b.price || Infinity) || a.index - b.index);
  const see = (index: number) => (document.getElementById(`room-kind-${index}`) ?? document.getElementById("roomsSection"))
    ?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  return (
    <ul aria-label="Rooms here" onPointerLeave={() => setOver(null)} className={LINE}>
      {rooms.map((room) => (
        <li key={room.index} className={CELL}>
          {over === room.index ? <motion.span layoutId={`${id}-marker`} aria-hidden className="absolute inset-0 bg-[#e4f1ed]" transition={still ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 40 }} /> : null}
          <button type="button" onClick={() => see(room.index)} onPointerEnter={(event) => { if (event.pointerType === "mouse") setOver(room.index); }}
            aria-label={`${room.label}, ${room.count} ${room.noun}${room.count === 1 ? "" : "s"}${room.detail ? `, ${room.detail}` : ""}. See this ${room.noun}`}
            className={`${INSIDE} cursor-pointer border-0 bg-transparent text-slate-950 [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e]`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {room.photo ? <img src={cloudinaryPreviewUrl(room.photo, "120px", "object-cover")} alt="" loading="lazy" onError={() => setFailed((list) => [...list, room.photo!])} className="!h-9 w-9 flex-none rounded-md object-cover" /> : null}
            <span className={WORDS}>
              <b className="truncate text-[13.5px] font-semibold">{room.label}</b>
              {room.price ? <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-600"><PriceDisplay amountTzs={room.price} showNote={false} /></span> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
