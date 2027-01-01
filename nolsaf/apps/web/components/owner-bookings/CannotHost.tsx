"use client";

// "I cannot host them": the owner says it first, and the guest chooses another place at once.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";
import Popup from "@/components/ui/Popup";
import css from "@/components/account/account.module.css";

const WHY = [["OVERBOOKED", "The room is already taken"], ["REPAIRS", "The room is being repaired"], ["EMERGENCY", "There is an emergency here"], ["OTHER", "Another reason"]] as const;

export default function CannotHost({ open, onClose, reference, guest }: { open: boolean; onClose: () => void; reference: string; guest: string }) {
  const router = useRouter();
  const [why, setWhy] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    try {
      await apiClient.post(`/api/owner/bookings/cannot-host/${encodeURIComponent(reference)}`, { why, note: note.trim() });
      router.push(`/owner/move/${encodeURIComponent(reference)}`);
    } catch (cause) { setError((cause as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "This was not saved. Try again."); setBusy(false); }
  };
  return (
    <Popup open={open} onClose={onClose} busy={busy} title={`You cannot host ${guest}?`} note="They choose another place, and you are not paid for this stay. You cannot take this back."
      foot={<><button type="button" className={css.quiet} disabled={busy} onClick={onClose}>Keep the guest</button><button type="button" className={css.stop} disabled={busy || !why || (why === "OTHER" && note.trim().length < 5)} onClick={() => void send()}>{busy ? <Loader2 aria-hidden data-spin /> : null}I cannot host them</button></>}>
      <div className={css.picks} role="radiogroup" aria-label="Why">
        {WHY.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={why === key} onClick={() => setWhy(key)}>{label}</button>)}
      </div>
      <label className={css.field}>{why === "OTHER" ? "What happened?" : "Anything to add?"}<textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className={css.hint}>NoLSAF reads the reason. Without a good one, you may have to cover the extra cost of the new place.</p>
      {error ? <p className={css.error} role="alert">{error}</p> : null}
    </Popup>
  );
}
