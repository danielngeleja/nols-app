"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Building2, Check, Eye, ImageIcon, LogIn, Mail, Pencil, Plus, ReceiptText, Trash2, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ownerPropertyRefOrId, useOwnerPropertyHref } from "@/lib/ownerPropertyRefs";
import { takeSentListing, type SentListing } from "@/lib/sentListing";
import OwnerPropertyView from "@/components/owner-property/OwnerPropertyView";
import PageProblem from "@/components/ui/PageProblem";
import Popup from "@/components/ui/Popup";
import shared from "@/components/owner/owner-stay.module.css";
import css from "@/components/owner/owner-waiting.module.css";
import { draftParts, listingPlace, listingRate, reasonsOf, sentOn, type WaitingListing } from "@/components/owner/waitingListing";

type Stage = "draft" | "review" | "fix";
type Lists = Record<Stage, WaitingListing[]> & { live: number };

async function readLists(): Promise<Lists> {
  const read = (status: string, pageSize = 100) => apiClient.get<any>("/api/owner/properties/mine", { params: { status, pageSize } });
  const [draft, review, refused, stopped, live] = await Promise.all([read("DRAFT"), read("PENDING"), read("REJECTED"), read("SUSPENDED"), read("APPROVED", 1)]);
  const items = (r: { data?: any }): WaitingListing[] => (Array.isArray(r.data?.items) ? r.data.items : []);
  return { draft: items(draft), review: items(review), fix: [...items(refused), ...items(stopped)], live: Number(live.data?.total ?? 0) };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function AwaitingApproval() {
  // Re-renders the edit links once the opaque references land.
  useOwnerPropertyHref();
  const [lists, setLists] = useState<Lists | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [picked, setPicked] = useState<Stage | null>(null);
  const [sent, setSent] = useState<SentListing | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<WaitingListing | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const next = await readLists();
      if (mine !== asked.current) return;
      setLists(next);
      setProblem(null);
      window.dispatchEvent(new Event("nols:owner-listings-changed"));
    } catch (e) {
      if (mine === asked.current) setProblem(e);
    }
  }, []);

  useEffect(() => {
    const just = takeSentListing();
    if (just) { setSent(just); setPicked("review"); }
    void load();
    // NoLSAF's answer arrives as a notification.
    const again = () => void load();
    window.addEventListener("nols:owner-notification-arrived", again);
    return () => { asked.current += 1; window.removeEventListener("nols:owner-notification-arrived", again); };
  }, [load]);

  if (openId) return <OwnerPropertyView propertyId={openId} onBack={() => setOpenId(null)} onUpdated={() => void load()} />;

  const top = (
    <header className={shared.top}>
      <div>
        <h1>Awaiting approval</h1>
        <p className={shared.soft}>{!lists ? "Your listings on their way to going live." : lists.review.length ? `${plural(lists.review.length, "listing is", "listings are")} waiting for NoLSAF, usually 1 to 2 business days.` : "Nothing is waiting for NoLSAF."}</p>
      </div>
      <Link href="/owner/properties/add" className={shared.go}><Plus aria-hidden />Add property</Link>
    </header>
  );

  if (!lists) {
    return (
      <div className="w-full pb-6">
        <section className={shared.card} aria-label="Awaiting approval" aria-busy={!problem}>
          {top}
          {problem
            ? <div className={shared.trouble}><PageProblem compact what="listing" title="Your listings did not open" cause={problem} back={{ href: "/owner", label: "Home" }} onRetry={load} /></div>
            : <div className={shared.wait} role="status" aria-label="Loading your listings"><i /><i /><i /></div>}
        </section>
      </div>
    );
  }

  // What needs the owner first, then what waits, then what is unfinished.
  const wanted: Stage = picked ?? (lists.fix.length ? "fix" : lists.review.length || !lists.draft.length ? "review" : "draft");
  const stage: Stage = wanted === "fix" && !lists.fix.length ? "review" : wanted;
  const stops: Array<{ key: Stage; n: number; label: string; hint: string }> = [
    { key: "draft", n: lists.draft.length, label: "Draft", hint: "Not sent yet" },
    { key: "review", n: lists.review.length, label: "With NoLSAF", hint: "Being checked" },
    ...(lists.fix.length ? [{ key: "fix" as const, n: lists.fix.length, label: "Needs a change", hint: "Waiting for you" }] : []),
  ];
  const justSent = sent ? lists.review.find((p) => p.id === sent.id) : undefined;
  // The one just sent comes first.
  const rows = justSent && stage === "review" ? [justSent, ...lists.review.filter((p) => p !== justSent)] : lists[stage];

  return (
    <div className="w-full pb-6">
      <section className={shared.card} aria-label="Awaiting approval">
        {top}

        <div className={css.road} role="group" aria-label="Where your listings are">
          {stops.map((s) => (
            <button key={s.key} type="button" data-tone={s.key} data-some={s.n > 0 || undefined} aria-pressed={stage === s.key} onClick={() => setPicked(s.key)}>
              <i>{s.n}</i><b>{s.label}</b><span>{s.hint}</span>
            </button>
          ))}
          <Link href="/owner/properties/approved" data-tone="live" data-some={lists.live > 0 || undefined}>
            <i>{lists.live}</i><b>Live</b><span>Open for booking</span>
          </Link>
        </div>

        {justSent && (
          <div className={css.sent} role="status">
            <Check aria-hidden />
            <p><b>{justSent.title || "Your listing"} is with NoLSAF.</b> We tell you as soon as it is approved or needs a change.{sent?.note ? ` ${sent.note}` : ""}</p>
          </div>
        )}

        {rows.length ? (
          <ul className={css.rows}>
            {rows.map((p) => <Row key={p.id} p={p} stage={stage} fresh={p === justSent} onOpen={() => setOpenId(p.id)} onDelete={() => setDeleting(p)} />)}
          </ul>
        ) : (
          <div className={css.none}>
            {stage === "draft" ? <Pencil aria-hidden /> : <Building2 aria-hidden />}
            <b>{stage === "draft" ? "No drafts" : "No listing is waiting"}</b>
            <p className={shared.soft}>{stage === "draft" ? "A listing you start and do not send stays here." : "Send a property and you can follow it here until it goes live."}</p>
          </div>
        )}

        {stage === "review" && lists.review.length > 0 && (
          <nav className={css.ready} aria-label="While you wait">
            <b>While you wait</b>
            <Ready href="/owner/payouts/account" Icon={Wallet} text="Set up your payout account" />
            <Ready href="/owner/docs" Icon={LogIn} text="See how check-in works" />
            <Ready href="/owner/property-owner-disbursement-policy" Icon={ReceiptText} text="Read when you get paid" />
          </nav>
        )}
      </section>

      <DeleteDraft draft={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); void load(); }} />
    </div>
  );
}

function Ready({ href, Icon, text }: { href: string; Icon: LucideIcon; text: string }) {
  return <Link href={href}><Icon aria-hidden /><span>{text}</span><ArrowRight aria-hidden /></Link>;
}

function Row({ p, stage, fresh, onOpen, onDelete }: { p: WaitingListing; stage: Stage; fresh: boolean; onOpen: () => void; onDelete: () => void }) {
  const name = p.title || "Unnamed listing", photo = p.photos?.[0], rate = listingRate(p), sent = sentOn(p.lastSubmittedAt);
  const monthly = p.rentalMode === "LONG_STAY", suspended = p.status === "SUSPENDED", edit = `/owner/properties/add?id=${ownerPropertyRefOrId(p.id)}`;
  const parts = draftParts(p), done = parts.filter((x) => x.done).length, reasons = reasonsOf(p);
  const steps: Array<{ label: string; state: "done" | "now" | "later" }> = stage === "draft"
    ? parts.map((x) => ({ label: x.label, state: x.done ? "done" : "later" }))
    : [
      { label: sent ? `Sent ${sent}` : "Sent", state: "done" },
      { label: monthly ? "Home visit" : "Being checked", state: "now" },
      { label: "Live", state: "later" },
    ];
  return (
    <li data-fresh={fresh || undefined}>
      <button type="button" className={css.photo} onClick={onOpen} aria-label={`Preview ${name}`}>
        {photo ? <Image src={photo} alt="" fill sizes="(max-width: 720px) 72px, 112px" /> : <ImageIcon aria-hidden />}
      </button>
      <div className={css.about}>
        <h2 title={name}>{name}</h2>
        <p title={listingPlace(p)}>{listingPlace(p) || "Location not set"}</p>
        <p>{rate ? <><b>{rate.amount}</b> {rate.from ? "lowest, " : ""}{rate.per}</> : "No price yet"}</p>
      </div>
      {stage === "fix" ? (
        <div className={css.why}>
          <b>{suspended ? "Suspended, guests cannot see it" : "NoLSAF asks you to change"}</b>
          {suspended ? <p>{p.suspensionReason || "See your inbox for the reason."}</p>
            : reasons.length ? <ul>{reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p>See your inbox for what to change.</p>}
          {suspended && p.suspensionReference && (
            <p className={css.appeal}>Reference {p.suspensionReference} <a href={`mailto:partners@nolsaf.com?subject=${encodeURIComponent(`Property appeal ${p.suspensionReference}`)}`}><Mail aria-hidden />Appeal by email</a></p>
          )}
        </div>
      ) : (
        <ol className={css.steps} data-draft={stage === "draft" || undefined} aria-label={stage === "draft" ? `${done} of ${parts.length} parts ready` : "Progress"}>
          {steps.map((s) => <li key={s.label} data-state={s.state} aria-current={s.state === "now" ? "step" : undefined}><i>{s.state === "done" && <Check aria-hidden />}</i><span>{s.label}</span></li>)}
        </ol>
      )}
      <div className={css.acts}>
        {stage === "review"
          ? <button type="button" className={shared.ghost} onClick={onOpen}><Eye aria-hidden />View</button>
          : <Link href={edit} className={shared.go} aria-label={`${stage === "fix" ? "Fix" : "Continue"} ${name}`}><Pencil aria-hidden />{stage === "fix" ? "Fix it" : "Continue"}</Link>}
        {stage === "draft" && <button type="button" className={css.bin} onClick={onDelete} aria-label={`Delete ${name}`} title="Delete draft"><Trash2 aria-hidden /></button>}
      </div>
    </li>
  );
}

function DeleteDraft({ draft, onClose, onDeleted }: { draft: WaitingListing | null; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { setError(""); onClose(); };
  const remove = async () => {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      await apiClient.delete(`/api/owner/properties/${draft.id}`);
      onDeleted();
    } catch (e: any) {
      setError(e?.response?.data?.error || "The draft was not deleted. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popup open={Boolean(draft)} onClose={close} busy={busy} title="Delete this draft?" note={`${draft?.title || "Unnamed listing"} and its photos are removed. This cannot be undone.`}
      foot={<><button type="button" className={css.keep} disabled={busy} onClick={close}>Keep it</button><button type="button" className={css.remove} disabled={busy} onClick={() => void remove()}>{busy ? "Deleting..." : "Delete draft"}</button></>}>
      {error ? <p className={css.error} role="alert">{error}</p> : null}
    </Popup>
  );
}
