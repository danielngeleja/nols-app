"use client";

// Disbursements dialog shell, the same frame NRMS uses: portal, scroll lock,
// Escape to close, header with eyebrow + title, scrolling body, fixed footer.
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export default function DisbursementModal({
  title,
  subtitle,
  icon,
  footer,
  onClose,
  children,
  wide = false,
  locked = false,
  area = "Disbursements",
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** While a request is in flight the dialog cannot be dismissed. */
  locked?: boolean;
  /** The desk this window belongs to, above its title. */
  area?: string;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const handleEscape = (event: KeyboardEvent) => {
      // The finance code window can stand in front; Escape closes only that one.
      if (event.key === "Escape" && !locked && !document.getElementById("finance-grant-title")) onClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [locked, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto p-3 sm:items-center sm:p-6 [&_*]:box-border">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 border-0 bg-neutral-950/45 backdrop-blur-[2px]"
        onClick={() => { if (!locked) onClose(); }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative flex max-h-[calc(100dvh-1.5rem)] w-full min-w-0 flex-col overflow-hidden rounded-lg border border-solid border-white/70 bg-white shadow-2xl sm:max-h-[calc(100dvh-3rem)] ${wide ? "max-w-2xl" : "max-w-md"}`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {icon && <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-emerald-700 text-white">{icon}</span>}
            <div className="min-w-0">
              <p className="m-0 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">{area}</p>
              <h3 className="mb-0 mt-0.5 text-lg font-bold tracking-tight text-neutral-950">{title}</h3>
              {subtitle && <p className="mb-0 mt-0.5 text-xs text-neutral-500">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={locked}
            aria-label="Close dialog"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6">{children}</div>
        {footer && <div className="shrink-0 border-0 border-t border-solid border-neutral-100 bg-white px-5 py-4 sm:px-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
