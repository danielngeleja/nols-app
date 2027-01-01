"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Check, CreditCard, UserRound, X } from "lucide-react";
import { accountHref } from "@/lib/bookingDetails";
import { noteAct } from "@/lib/visitSteps";
import css from "./account-step.module.css";

type Words = { first: string; last: string; icon: ReactNode; title: string; text: string };

/** The account a booking needs, asked for once, with the way back already set. `words` is for a request that is not paid here. */
export default function AccountStep({ next, name = "", words, onClose }: { next: string; name?: string; words?: Words; onClose?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => noteAct("TROUBLE", "ASKED_SIGN_IN"), []);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; before?.focus?.({ preventScroll: true }); };
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return onClose?.();
    if (e.key !== "Tab") return;
    const stops = box.current?.querySelectorAll<HTMLElement>("a, button");
    if (!stops?.length) return;
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement === edge || (e.shiftKey && document.activeElement === box.current)) { e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0]).focus(); }
  };
  return createPortal(
    <div className={css.back} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={box} className={css.pop} role="dialog" aria-modal="true" aria-labelledby="account-step" tabIndex={-1} onKeyDown={onKey}>
        {onClose ? <button type="button" className={css.shut} aria-label="Close" onClick={onClose}><X aria-hidden /></button> : null}
        <ol className={css.road}>
          <li data-done><i><Check aria-hidden /></i>{words?.first ?? "Details"}</li>
          <li aria-current="step"><i><UserRound aria-hidden /></i>Account</li>
          <li><i>{words?.icon ?? <CreditCard aria-hidden />}</i>{words?.last ?? "Payment"}</li>
        </ol>
        <h2 id="account-step">{words?.title ?? "Your details are saved"}</h2>
        <p>{words?.text ?? `Sign in or create an account, and you come right back to ${name || "your booking"} to pay.`}</p>
        <Link href={accountHref("register", next)} className={css.new}>Create account</Link>
        <Link href={accountHref("login", next)} className={css.have}>I have an account</Link>
      </div>
    </div>,
    document.body,
  );
}
