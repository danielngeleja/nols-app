"use client";

/** One assisted listing: who, what was proved, and the decision with its reason. */
import { useState } from "react";
import { Loader2, MapPin, MessageSquareText, Radio } from "lucide-react";
import Link from "next/link";
import SalesDialog, { dialogPrimary, dialogSecondary } from "@/components/sales/SalesDialog";
import { STATUS_TEXT, eat, where, type Action, type Row } from "./model";
import css from "./assisted.module.css";

const SAID: Record<"QUERY" | "OTHER", string[]> = { QUERY: ["Owner agreed to continue", "Owner did not ask for this", "Owner will list alone"], OTHER: ["Owner asked to stop", "Listed twice", "Not a real property"] };

export default function ListingDialog({ row, busy, error, onClose, onAct }: { row: Row; busy: Action | null; error: string; onClose: () => void; onAct: (kind: Action, why: string) => void }) {
  const [why, setWhy] = useState("");
  const query = row.status === "PAUSED_OBJECTION", ended = row.status === "CANCELLED", off = Boolean(busy) || why.trim().length < 5;
  const spin = (kind: Action) => (busy === kind ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null);
  return (
    <SalesDialog title={row.property?.title || "Untitled"} note={`${where(row)}. ${STATUS_TEXT[row.status]}`} onClose={onClose} footer={ended ? undefined : query ? <>
      <button type="button" className={`${dialogSecondary} mr-auto`} disabled={off} onClick={() => onAct("CANCEL", why.trim())}>{spin("CANCEL")}Cancel listing</button>
      <button type="button" className={dialogPrimary} disabled={off} onClick={() => onAct("RESUME", why.trim())}>{spin("RESUME")}Owner agreed, resume</button>
    </> : <>
      <button type="button" className={`${dialogSecondary} mr-auto`} disabled={off} onClick={() => onAct("WITHDRAW", why.trim())}>{spin("WITHDRAW")}Withdraw listing</button>
      {row.status === "SUBMITTED" ? <Link href="/admin/properties" className={`${dialogPrimary} no-underline`}>Review in Properties</Link> : null}
    </>}>
      <div className={css.box}>
        <dl><div><dt>Owner</dt><dd>{row.ownerName || "Owner"}<small>{row.ownerPhone}</small><small>{row.ownerAccount === "CREATED" ? "New account" : "Existing owner"}, {row.ownerEngaged ? "has signed in" : "not signed in yet"}</small></dd></div><div><dt>Partner</dt><dd>{row.partner.name || row.partner.code}<small>{row.partner.code}</small></dd></div></dl>
        <ol className={css.proof}>
          <li data-done={row.visit ? "" : undefined} data-warn={row.visit ? undefined : ""}><i aria-hidden><MapPin /></i><b>{row.visit ? "Visited" : "No visit"}</b><small>{row.visit ? `${eat(row.visit.capturedAt)}${row.visit.distanceMeters != null ? `, ${row.visit.distanceMeters} m away` : ""}` : "Check photos and owner closely"}</small></li>
          <li data-done={row.noticeSentAt ? "" : undefined}><i aria-hidden><MessageSquareText /></i><b>Owner told</b><small>{eat(row.noticeSentAt) || "SMS not sent"}</small></li>
          <li data-done={row.liveNoticeSentAt ? "" : undefined}><i aria-hidden><Radio /></i><b>Told it is live</b><small>{eat(row.liveNoticeSentAt) || "Not yet"}</small></li>
        </ol>
        {query ? <p className={css.said}><b>{row.objectionNote ? `“${row.objectionNote}”` : "The owner has a question"}</b>Asked {eat(row.objectedAt)}{row.statusBeforeObjection ? `, while it was ${(STATUS_TEXT[row.statusBeforeObjection as Row["status"]] ?? row.statusBeforeObjection).toLowerCase()}` : ""}</p> : null}
        {ended ? <p className={css.said}><b>{row.cancelReason || "No reason written"}</b>Cancelled</p> : (
          <fieldset><legend>{query ? "What did the owner say?" : "Withdraw it? Say why"}</legend><div>{SAID[query ? "QUERY" : "OTHER"].map((text) => <button key={text} type="button" aria-pressed={why === text} onClick={() => setWhy(why === text ? "" : text)}>{text}</button>)}</div><input value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="Or write it here" aria-label="Reason" /></fieldset>
        )}
        {error ? <p role="alert" className={css.wrong}>{error}</p> : null}
      </div>
    </SalesDialog>
  );
}
