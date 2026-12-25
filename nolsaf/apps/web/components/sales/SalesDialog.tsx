"use client";

import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * A centred popup for the sales workspaces. Rendered on the body, so it sets its own box sizing.
 * `hero` stands in for the plain title bar and carries the title itself; the content then runs edge to edge.
 */
export default function SalesDialog({ title, note, wide = false, hero, onClose, children, footer }: { title: string; note?: ReactNode; wide?: boolean; hero?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = before; window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={hero ? undefined : id} aria-label={hero ? title : undefined} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-[10001] box-border grid place-items-center bg-neutral-950/45 p-3 [&_*]:box-border">
      <div className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-lg bg-white shadow-2xl ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        {hero ? <div className="relative shrink-0">{hero}<button type="button" onClick={onClose} aria-label="Close" className="absolute right-2.5 top-2.5 grid h-8 w-8 cursor-pointer place-items-center rounded-md border-0 bg-white/80 text-neutral-700 hover:bg-white"><X className="h-4 w-4" /></button></div> : <header className="flex items-start justify-between gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3 sm:px-5">
          <div className="min-w-0"><h2 id={id} className="m-0 text-base font-bold text-neutral-900">{title}</h2>{note ? <p className="m-0 mt-0.5 text-xs text-neutral-500">{note}</p> : null}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
        </header>}
        <div className={`min-h-0 flex-1 overflow-y-auto ${hero ? "" : "px-4 py-4 sm:px-5"}`}>{children}</div>
        {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-0 border-t border-solid border-neutral-200 px-4 py-3 sm:px-5">{footer}</footer> : null}
      </div>
    </div>, document.body);
}

export const dialogField = "mt-1.5 block w-full rounded-md border border-solid border-neutral-300 bg-white px-3 text-sm text-neutral-900 outline-none [font-family:inherit] focus:border-[#02665e]";
export const dialogLabel = "block text-xs font-semibold text-neutral-700";
export const dialogPrimary = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-xs font-semibold text-white [font-family:inherit] hover:bg-[#01534c] disabled:cursor-default disabled:opacity-50";
export const dialogSecondary = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-neutral-300 bg-white px-3.5 text-xs font-semibold text-neutral-700 [font-family:inherit] hover:bg-neutral-50 disabled:cursor-default disabled:opacity-50";
