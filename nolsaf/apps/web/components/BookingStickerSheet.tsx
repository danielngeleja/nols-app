"use client";

/**
 * The booking sticker of one property, shared by the owner portal and the
 * Sales Partner portal. The API builds the QR as SVG
 * (lib/propertyBookingSticker.ts), pointing at the public property page with
 * ?src=qr&qr=sticker so the channel report counts walk-in bookings.
 *
 * Most owners print on A4, so the page asks what they want on the paper: one
 * big sticker, four small ones, or one on A6. Printing hides everything on the
 * page except the stickers, whichever portal shell it sits in.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowLeft, Check, CircleAlert, Copy, DoorOpen, ExternalLink, MapPin, Printer, Scissors, Smartphone } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Waiting } from "@/components/admin/sales/SalesCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import BookingStickerFace, { type Sticker } from "./BookingStickerFace";
import css from "./booking-sticker.module.css";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; sticker: Sticker };

type Paper = "one" | "four" | "small";
const PAPERS: Array<{ key: Paper; name: string; says: string; count: number; size: string; mm: string }> = [
  { key: "one", name: "One big", says: "A4, for the gate", count: 1, size: "210mm 297mm", mm: "2mm" },
  { key: "four", name: "Four small", says: "A4, for doors", count: 4, size: "210mm 297mm", mm: "1mm" },
  { key: "small", name: "One small", says: "A6 paper", count: 1, size: "105mm 148mm", mm: "1mm" },
];
const WAY = [[Printer, "Print", "at actual size"], [Scissors, "Cut", "along the edge"], [DoorOpen, "Stick", "by the entrance"], [Smartphone, "Test", "with your phone"]] as const;

export default function BookingStickerSheet({
  endpoint,
  backHref,
  backLabel,
}: {
  /** API path returning { sticker }. Null while the caller is still resolving the property. */
  endpoint: string | null;
  backHref: string;
  backLabel: string;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [paper, setPaper] = useState<Paper>("four");
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const picks = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!endpoint) return;
    let cancelled = false;
    setState({ status: "loading" });
    apiClient
      .get<{ sticker?: Sticker }>(endpoint)
      .then((res) => {
        if (cancelled) return;
        const sticker = res.data?.sticker;
        setState(sticker ? { status: "ready", sticker } : { status: "error", message: "Could not prepare the sticker." });
      })
      .catch((cause: any) => {
        if (cancelled) return;
        setState({ status: "error", message: cause?.response?.data?.error || "Could not prepare the sticker. Please try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [endpoint, attempt]);

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };
  /** The arrow keys move between the papers, as in any set of choices. */
  const step = (by: number) => {
    const next = PAPERS[(PAPERS.findIndex(({ key }) => key === paper) + by + PAPERS.length) % PAPERS.length]!;
    setPaper(next.key);
    picks.current?.querySelector<HTMLButtonElement>(`[data-key="${next.key}"]`)?.focus();
  };

  const chosen = PAPERS.find(({ key }) => key === paper)!;
  const copies = Array.from({ length: chosen.count }, (_, i) => i);

  return (
    <div className="w-full min-w-0">
      <Link href={backHref} className={css.back}><ArrowLeft aria-hidden />{backLabel}</Link>

      {state.status === "loading" ? <div className={`${pay.card} ${css.wait}`} aria-busy="true"><Waiting label="Preparing the sticker" /></div>
        : state.status === "error" ? (
          <div className={`${pay.card} ${css.wait}`} role="alert"><div><CircleAlert aria-hidden /><p>{state.message}</p><button type="button" className={pay.go} onClick={() => setAttempt((n) => n + 1)}>Try again</button></div></div>
        ) : (
          <>
            {/* The paper size follows the choice; everything else on the page stays off the paper. */}
            <style>{`@media print { @page { size: ${chosen.size}; margin: 0; } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } body > :not([data-booking-sticker]) { display: none !important; } }`}</style>

            <section className={`${pay.card} ${css.sheet}`} aria-label="Booking sticker">
              <div className={css.table}>
                <div className={css.paper} data-paper={paper} aria-label={`${chosen.name}, ${chosen.says}`}>
                  {copies.map((i) => <div key={i} aria-hidden={i > 0 || undefined}><BookingStickerFace sticker={state.sticker} /></div>)}
                </div>
              </div>

              <div className={css.say}>
                <p>Booking sticker</p>
                <h1>{state.sticker.title}</h1>
                {state.sticker.place ? <p className={css.place}><MapPin aria-hidden />{state.sticker.place}</p> : null}

                <h2 id="sticker-paper">What goes on the paper?</h2>
                <div ref={picks} className={css.picks} role="radiogroup" aria-labelledby="sticker-paper" onKeyDown={(event) => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]; if (by) { event.preventDefault(); step(by); } }}>
                  {PAPERS.map(({ key, name, says, count }) => (
                    <button key={key} type="button" role="radio" data-key={key} aria-checked={paper === key} tabIndex={paper === key ? 0 : -1} onClick={() => setPaper(key)}>
                      <span className={css.mini} data-paper={key} aria-hidden>{Array.from({ length: count }, (_, i) => <i key={i} />)}</span><b>{name}</b>{says}
                    </button>
                  ))}
                </div>

                <div className={css.act}>
                  <button type="button" className={pay.go} onClick={() => window.print()}><Printer aria-hidden />Print {chosen.count > 1 ? "stickers" : "sticker"}</button>
                  <button type="button" className={pay.ghost} onClick={() => void copyLink(state.sticker.url)}>{copied === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}{copied === "copied" ? "Link copied" : "Copy link"}</button>
                  <a className={pay.ghost} href={state.sticker.url.replace(/[?&]src=qr&qr=sticker$/, "")} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden />See the page</a>
                </div>
                {copied === "failed" ? <p role="status" className={css.link}>{state.sticker.url}</p> : null}

                <ol className={css.way} aria-label="From paper to door">{WAY.map(([Icon, name, says]) => <li key={name}><i aria-hidden><Icon /></i><b>{name}</b>{says}</li>)}</ol>
              </div>
            </section>

            {createPortal(<div className={css.print} data-paper={paper} data-booking-sticker="">{copies.map((i) => <BookingStickerFace key={i} sticker={state.sticker} mm={chosen.mm} />)}</div>, document.body)}
          </>
        )}
    </div>
  );
}
