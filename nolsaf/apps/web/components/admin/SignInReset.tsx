"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BellRing, Fingerprint, IdCard, Landmark, Loader2, LogOut, MailCheck, PhoneCall, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { btn, btnPrimary, field } from "@/components/events/admin/ui";

export type IdentityCheck = "EMAIL_REPLY" | "PHONE_CALLBACK" | "ID_CHECK";
export const IDENTITY_CHECK_LABEL: Record<IdentityCheck, string> = {
  EMAIL_REPLY: "Replied from their registered email",
  PHONE_CALLBACK: "We called their registered phone",
  ID_CHECK: "Checked their ID document",
};
const CHECK_ICON = { EMAIL_REPLY: MailCheck, PHONE_CALLBACK: PhoneCall, ID_CHECK: IdCard };
export const MIN_RESET_REASON = 10;

/** A call alone never counts: a stolen SIM card answers it too. */
export const checksAreEnough = (checks: IdentityCheck[]) => checks.includes("EMAIL_REPLY") || checks.includes("ID_CHECK");

/** How the account holder was checked. Shared by the Users pages and the Security Centre. */
export function IdentityChecks({ value, onChange }: { value: IdentityCheck[]; onChange: (next: IdentityCheck[]) => void }) {
  return (
    <fieldset className="m-0 mb-3 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[12px] font-semibold text-neutral-700">How did you check it is really them?</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {(Object.keys(IDENTITY_CHECK_LABEL) as IdentityCheck[]).map((check) => {
          const Icon = CHECK_ICON[check];
          const on = value.includes(check);
          return (
            <button
              key={check}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((c) => c !== check) : [...value, check])}
              className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-solid px-3 py-2.5 text-left text-[12px] font-semibold leading-4 transition-colors motion-reduce:transition-none ${on ? "border-[#02665e] bg-[#02665e]/[0.07] text-[#02665e]" : "border-neutral-400 bg-white text-neutral-700 hover:border-[#02665e]"}`}
              style={{ font: "inherit", fontSize: 12, fontWeight: 600 }}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {IDENTITY_CHECK_LABEL[check]}
            </button>
          );
        })}
      </div>
      {value.length > 0 && !checksAreEnough(value) && (
        <p className="m-0 mt-1.5 text-[12px] text-amber-800">A call alone is not enough: a stolen SIM card answers it too.</p>
      )}
    </fieldset>
  );
}

const EFFECTS = [
  { icon: Fingerprint, text: "Passkeys and app removed" },
  { icon: LogOut, text: "Signed out everywhere" },
  { icon: BellRing, text: "Holder told by SMS and email" },
  { icon: Landmark, text: "Withdrawals paused" },
];

type ResetResult = { payoutsPausedHours: number; noticeFailed: boolean };

/** One line for the page after a reset went through. */
export const resetOutcome = (r: ResetResult) =>
  `${r.payoutsPausedHours ? `Withdrawals are paused for ${r.payoutsPausedHours} hours. ` : ""}${r.noticeFailed ? "Some notices could not be delivered, so contact the holder yourself." : "The holder was told."}`;

/** Centred popup. Sits below the finance code popup, which opens on top when a code is needed. */
export default function SignInResetDialog({ user, onClose, onDone }: {
  user: { id: number; name: string } | null;
  onClose: () => void;
  onDone: (result: ResetResult) => void;
}) {
  const [checks, setChecks] = useState<IdentityCheck[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = user?.id;

  useEffect(() => {
    setChecks([]);
    setReason("");
    setError(null);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    // Captured first, so Escape closes this popup and not the account behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [id, busy, onClose]);

  if (!user || typeof document === "undefined") return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiClient.post<ResetResult>(`/api/admin/users/${user.id}/reset-sign-in`, { checks, reason: reason.trim() });
      onDone(r.data);
    } catch (err: any) {
      const body = err?.response?.data;
      setError(body?.require2fa ? "Enter your finance code, then press Reset sign-in again." : typeof body?.error === "string" ? body.error : "The reset did not go through. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div id="sign-in-reset" className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-neutral-950/45 p-3" onClick={() => !busy && onClose()}>
      <style>{`#sign-in-reset, #sign-in-reset * { box-sizing: border-box; }`}</style>
      <div role="dialog" aria-modal="true" aria-labelledby="sign-in-reset-title" className="w-full max-w-xl rounded-lg bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-0 border-b border-solid border-neutral-200 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="sign-in-reset-title" className="m-0 text-[15px] font-bold text-neutral-900">Reset two-step sign-in</h2>
            <p className="m-0 truncate text-[12px] text-neutral-500">{user.name}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="grid h-8 w-8 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-4 py-3.5">
          <ul className="m-0 mb-3.5 grid list-none grid-cols-2 gap-x-3 gap-y-1.5 p-0">
            {EFFECTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex min-w-0 items-center gap-1.5 text-[12px] text-neutral-700"><Icon className="h-3.5 w-3.5 shrink-0 text-[#02665e]" aria-hidden />{text}</li>
            ))}
          </ul>
          <IdentityChecks value={checks} onChange={setChecks} />
          <label className="block text-[12px] font-semibold text-neutral-700" htmlFor="sign-in-reset-reason">What did they ask for?</label>
          <textarea id="sign-in-reset-reason" className={`${field} mt-1 min-h-20 resize-y !border-neutral-400`} style={{ fontFamily: "inherit" }} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="For example: lost phone, replied from their email today" />
          {error && <p role="alert" className="m-0 mt-2.5 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] text-rose-800">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-0 border-t border-solid border-neutral-200 px-4 py-3">
          <button type="button" className={btn} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className={btnPrimary} onClick={() => void submit()} disabled={busy || !checksAreEnough(checks) || reason.trim().length < MIN_RESET_REASON}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}Reset sign-in
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
