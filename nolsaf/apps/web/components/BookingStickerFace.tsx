/**
 * The booking sticker itself, drawn once and used for the preview and the
 * print. A guest at the door sees a lit doorway: the code is the way in.
 * Every size is a multiple of --mm, so the same drawing prints at 95 mm for a
 * door or 190 mm for a gate. The face is 95 x 138 mm.
 */
import type { CSSProperties } from "react";
import { BadgeCheck, CalendarDays, Moon, ScanLine, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import css from "./booking-sticker.module.css";

export type Sticker = { title: string; place: string | null; rentalMode: "NIGHTLY" | "LONG_STAY" | "BOTH"; url: string; qrSvg: string };

/** What a guest does, in the big words and then in three stops. */
const CALL: Record<Sticker["rentalMode"], { big: string; stops: Array<[LucideIcon, string]> }> = {
  NIGHTLY: { big: "Scan to book", stops: [[ScanLine, "Scan"], [Moon, "Pick your nights"], [BadgeCheck, "Pay on NoLSAF"]] },
  LONG_STAY: { big: "Scan to rent", stops: [[ScanLine, "Scan"], [CalendarDays, "Pick your months"], [BadgeCheck, "Pay on NoLSAF"]] },
  BOTH: { big: "Scan to stay", stops: [[ScanLine, "Scan"], [CalendarDays, "Nights or months"], [BadgeCheck, "Pay on NoLSAF"]] },
};

export default function BookingStickerFace({ sticker, mm }: { sticker: Sticker; /** One millimetre of the drawing. Left out, it fits the box it sits in. */ mm?: string }) {
  const { big, stops } = CALL[sticker.rentalMode] ?? CALL.NIGHTLY;
  return (
    <div className={css.face} style={mm ? ({ "--mm": mm } as CSSProperties) : undefined} role="img" aria-label={`NoLSAF sticker for ${sticker.title}: ${big.toLowerCase()}`}>
      <div className={css.door}>
        <BrandMark className={css.mark} />
        <b>NoLSAF</b>
        <div className={css.code}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sticker.qrSvg)}`} alt="" />
          <span><BrandMark /></span>
        </div>
        <small>nolsaf.com</small>
      </div>
      <strong>{big}</strong>
      <p data-long={sticker.title.length > 34 ? "" : undefined}>{sticker.title}</p>
      <ol>{stops.map(([Icon, name]) => <li key={name}><i><Icon /></i>{name}</li>)}</ol>
    </div>
  );
}
