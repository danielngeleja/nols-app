"use client";

/** The six numbers from the SMS: one real field under six boxes, so a phone can fill it by itself. */
import { useEffect, useRef, useState } from "react";
import { MessageSquareText } from "lucide-react";
import css from "./visit.module.css";

const WAIT = 45;

export default function PhoneCode({ phone, minutes, sentAt, value, bad, busy, onChange, onAgain }: { phone: string; minutes: number; sentAt: number; value: string; bad: boolean; busy: boolean; onChange: (code: string) => void; onAgain: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [left, setLeft] = useState(WAIT);
  useEffect(() => {
    field.current?.focus();
    const tick = () => setLeft(Math.max(0, Math.ceil(WAIT - (Date.now() - sentAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sentAt]);

  return (
    <div className={css.code}>
      <i aria-hidden><MessageSquareText /></i>
      <p>Sent to <b>{phone}</b><span>It works for {minutes} minutes</span></p>
      <div className={css.boxes} data-gap={bad ? "" : undefined}>
        <input ref={field} aria-label="The 6 numbers from the SMS" aria-invalid={bad || undefined} inputMode="numeric" autoComplete="one-time-code" maxLength={6} readOnly={busy} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        {Array.from({ length: 6 }, (_, i) => <span key={i} aria-hidden data-on={i === Math.min(value.length, 5) ? "" : undefined}>{value[i] ?? ""}</span>)}
      </div>
      <button type="button" disabled={left > 0 || busy} onClick={onAgain}>{left > 0 ? `Send again in ${left} s` : "Send a new code"}</button>
    </div>
  );
}
