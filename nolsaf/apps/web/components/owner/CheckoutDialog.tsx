"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Star, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { initialsOf, place, RATING_WORDS, type OwnerBooking } from "./bookingRow";
import { easyName } from "./lineDays";
import css from "./check-out.module.css";

/** Confirms that one guest has left. The rating is part of the check-out. */
export default function CheckoutDialog({ stay, onClose, onDone }: { stay: OwnerBooking; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const name = easyName(stay.guestName);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.post(`/api/owner/bookings/${encodeURIComponent(stay.bookingReference)}/confirm-checkout`, { rating, feedback: note.trim() || null });
      onDone();
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === "NRMS_CHECKOUT_MANAGED") return router.push("/owner/nrms");
      setError(data?.error ?? "The check-out was not saved. Check your connection and try again.");
      setBusy(false);
    }
  };

  return createPortal(
    <div className={css.cover} onClick={() => { if (!busy) onClose(); }}>
      <form
        ref={box} tabIndex={-1} className={css.box} role="dialog" aria-modal="true" aria-labelledby="checkout-name"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (rating && agreed && !busy) void save(); }}
      >
        <button type="button" className={css.shut} onClick={onClose} disabled={busy} aria-label="Close"><X aria-hidden /></button>
        <header>
          <span className={css.face} aria-hidden>{initialsOf(name)}</span>
          <div><h2 id="checkout-name">Check out {name}</h2><p>{place(stay)}</p></div>
        </header>

        <fieldset disabled={busy}>
          <legend>How was this guest?</legend>
          <div className={css.stars}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} data-on={n <= rating || undefined}>
                <input type="radio" name="guest-rating" checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} of 5, ${RATING_WORDS[n]}`} />
                <Star aria-hidden />
              </label>
            ))}
            <span aria-hidden data-said={rating > 0 || undefined}>{RATING_WORDS[rating] || "Touch a star"}</span>
          </div>
          <textarea data-field-focus value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} aria-label="Note about the guest" placeholder="Add a note, if you want" />
          <label className={css.agree}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>The guest has left, and I agree to the <Link href="/terms" target="_blank">Terms of Service</Link>.</span>
          </label>
        </fieldset>

        {error && <p className={css.wrong} role="alert">{error}</p>}
        <footer>
          <button type="button" className={css.ghost} onClick={onClose} disabled={busy}>Not yet</button>
          <button type="submit" className={css.go} disabled={!rating || !agreed || busy}>{busy && <Loader2 aria-hidden />}{busy ? "Saving" : "Confirm check-out"}</button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}
