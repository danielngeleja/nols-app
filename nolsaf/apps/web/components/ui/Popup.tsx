"use client";

// One question or one job in the middle of the screen. The browser's own dialog keeps the focus inside.

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import css from "./popup.module.css";

export default function Popup({ open, onClose, title, note, busy, wide, aside, foot, children }: { open: boolean; onClose: () => void; title: string; note?: ReactNode; busy?: boolean; /** Room for a table. */ wide?: boolean; /** Stands beside the job, and above it on a phone. */ aside?: ReactNode; foot?: ReactNode; children?: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), name = useId();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog ref={box} className={css.box} data-wide={wide || undefined} data-aside={aside ? "" : undefined} aria-labelledby={name} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} onClick={(e) => { if (e.target === box.current && !busy) onClose(); }}>
      {open && aside ? <div className={css.aside}>{aside}</div> : null}
      {open ? (
        <div className={css.inside}>
          <header><div><h2 id={name}>{title}</h2>{note ? <p>{note}</p> : null}</div><button type="button" aria-label="Close" disabled={busy} onClick={onClose}><X aria-hidden /></button></header>
          {children ? <div className={css.body}>{children}</div> : null}
          {foot ? <footer>{foot}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
