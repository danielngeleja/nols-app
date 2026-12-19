"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Centered popup for Security Centre records (incidents). Sits below the
 * action dialogs (z-90) so an action opened from it appears on top; while one
 * is open (`locked`), Escape and the backdrop leave this popup alone.
 */
export default function CenterModal({
  open,
  onClose,
  kicker,
  title,
  status,
  footer,
  locked,
  children,
}: {
  open: boolean;
  onClose: () => void;
  kicker?: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  footer?: ReactNode;
  locked?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, locked, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div id="security-center-modal" className="fixed inset-0 z-[80] grid place-items-center p-3 sm:p-6">
      <style>{`#security-center-modal, #security-center-modal * { box-sizing: border-box; }`}</style>
      <button type="button" aria-label="Close" className="absolute inset-0 border-0 bg-neutral-950/45 backdrop-blur-[1px]" onClick={() => { if (!locked) onClose(); }} />
      <section role="dialog" aria-modal="true" className="relative flex max-h-[calc(100dvh_-_1.5rem)] w-full max-w-[46rem] flex-col overflow-hidden rounded-xl border border-solid border-neutral-200 bg-white shadow-2xl sm:max-h-[calc(100dvh_-_3rem)]">
        <header className="flex shrink-0 items-start gap-3 bg-[#0b2420] px-4 py-4 text-white sm:px-5">
          <div className="min-w-0 flex-1">
            {kicker && <p className="m-0 font-mono text-[11px] font-semibold text-emerald-300/80">{kicker}</p>}
            <h2 className="m-0 mt-0.5 text-[18px] font-semibold text-white [overflow-wrap:anywhere]">{title}</h2>
            {status && <div className="mt-2 flex flex-wrap items-center gap-1.5">{status}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-white/10 text-white/75 hover:bg-white/20 hover:text-white">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer && <footer className="shrink-0 border-0 border-t border-solid border-neutral-200 bg-neutral-50 px-4 py-3 sm:px-5">{footer}</footer>}
      </section>
    </div>,
    document.body,
  );
}
