"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { RecordDialog, btn, btnPrimary, field } from "@/components/events/admin/ui";
import { apiError, refreshSecurity, useSecurity } from "./securityApi";

/**
 * Every Security Centre action goes through this dialog: it asks for the
 * reason the server requires, explains when a fresh passkey sign-in is
 * needed, and shows the server's answer. Nothing is optimistic.
 */
export default function ActionDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  danger,
  children,
  ready = true,
  minReason = 5,
  run,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  children?: ReactNode;
  /** False while something in `children` is still missing. */
  ready?: boolean;
  minReason?: number;
  /** Sends the request with the typed reason. Throw to show an error. */
  run: (reason: string) => Promise<unknown>;
  onDone?: () => void;
}) {
  const { access } = useSecurity();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const canAct = Boolean(access?.canAct);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await run(reason.trim());
      refreshSecurity();
      onDone?.();
      onClose();
    } catch (err) {
      setError(apiError(err, "That action did not go through."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <RecordDialog
      open={open}
      onClose={onClose}
      busy={busy}
      kicker="Security action"
      title={title}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={btn} onClick={onClose} disabled={busy}>Cancel</button>
          <button
            type="button"
            className={danger ? `${btnPrimary} !border-rose-700 !bg-rose-700 hover:!bg-rose-800` : btnPrimary}
            onClick={submit}
            disabled={busy || !canAct || !ready || reason.trim().length < minReason}
          >
            {busy ? "Working" : confirmLabel}
          </button>
        </div>
      }
    >
      {/* The dialog is portaled out of the workspace, so its border-box scope does not reach here. */}
      <div id="security-action-dialog" className="min-w-0">
      <style>{`#security-action-dialog, #security-action-dialog * { box-sizing: border-box; }`}</style>
      {description && <div className="mb-3 text-[13px] leading-6 text-neutral-700">{description}</div>}
      {children}
      {!canAct && (
        <p className="m-0 mb-3 flex items-start gap-2 rounded-md border border-solid border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] leading-5 text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Security actions need a passkey sign-in from the last 5 minutes. Sign out, sign in again with your passkey, then come back.
        </p>
      )}
      <label className="block text-[12px] font-semibold text-neutral-700" htmlFor="security-reason">Reason (recorded in the audit log)</label>
      <textarea
        id="security-reason"
        className={`${field} mt-1 min-h-20 resize-y`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        placeholder="What you saw and why this is the right step"
      />
      {error && <p role="alert" className="m-0 mt-3 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p>}
      </div>
    </RecordDialog>
  );
}
