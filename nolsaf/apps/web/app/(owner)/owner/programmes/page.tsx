"use client";

/**
 * Host an event: an owner says, place by place, whether they would like to host
 * guests of a sponsored event (docs/SPONSORED_EVENTS_STRATEGY.md). The answer
 * binds nobody. Once a sponsor has signed, the same place reads the real terms
 * and joins, in Join.tsx.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { BedDouble, CalendarClock, Check, FileText, HandHeart, Hotel, Loader2, MapPin, PartyPopper, Pencil, X } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { dayWords, howFar, keeps, roomWords, shillings, type HostPlace, type OwnerProgramme } from "@/lib/programmes";
import Agreed from "./Agreed";
import Asks from "./Asks";
import Benefits from "./Benefits";
import { Percents, Receive, Rooms } from "./Give";
import Join from "./Join";
import Joined from "./Joined";
import css from "./programmes.module.css";

const changed = () => window.dispatchEvent(new Event("nols:programmes-changed"));
const Named = ({ place, children }: { place: HostPlace; children: ReactNode }) => <section className={css.place} aria-label={place.title}><div className={css.name}><i aria-hidden>{place.photo ? <Image src={place.photo} alt="" fill sizes="96px" unoptimized /> : <Hotel />}</i><div><h2>{place.title}</h2><p><MapPin aria-hidden />{howFar(place)}</p></div></div><div className={css.body}>{children}</div></section>;

/** A place whose terms are ready: read them, join, or say no. */
function ReadyPlace({ programme, place, onSaved }: { programme: OwnerProgramme; place: HostPlace; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), no = place.answer?.state === "DECLINED";
  const url = `/api/owner/programmes/${programme.key}/places/${place.ref}`, done = async () => { await onSaved(); setOpen(false); changed(); };
  const decline = async () => {
    setBusy(true); setError("");
    try { await apiClient.put(url, { answer: "DECLINED" }); await done(); } catch (cause: any) { setError(cause?.response?.data?.error || "Your answer was not saved. Try again."); } finally { setBusy(false); }
  };
  return (
    <Named place={place}>
      {open ? <Join programme={programme} place={place} onClose={() => setOpen(false)} onDone={done} />
        : place.stage === "JOINED" && place.joined ? <Joined programme={programme} place={place} joined={place.joined} onChange={programme.joinBy ? () => setOpen(true) : undefined} onLeft={done} />
        : place.stage === "REMOVED" ? <div className={css.said} data-no><i aria-hidden><X /></i><p><b>NoLSAF took this place out of the event.</b> The reason is in your notifications. This place is paid to your usual account.</p></div>
        : no ? <div className={css.said} data-no><i aria-hidden><X /></i><p><b>Not this time</b></p><button type="button" className={pay.ghost} onClick={() => setOpen(true)}>Join after all</button></div>
        : (
          <div className={css.act}>
            <button type="button" className={pay.go} onClick={() => setOpen(true)}><FileText aria-hidden />Read the terms and join</button>
            <button type="button" className={pay.ghost} disabled={busy} onClick={() => void decline()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}Not this time</button>
            {error ? <p role="alert" className={css.bad}>{error}</p> : null}
          </div>
        )}
    </Named>
  );
}

function Place({ programme, place, onSaved }: { programme: OwnerProgramme; place: HostPlace; onSaved: () => Promise<void> }) {
  const { answer } = place, most = place.rooms ?? 500, least = Math.min(place.asked, most);
  const [open, setOpen] = useState(!answer);
  const [rooms, setRooms] = useState(Math.max(least, Math.min(most, answer?.rooms ?? least)));
  const [percent, setPercent] = useState<number | null>(answer?.percent != null && programme.levels.includes(answer.percent) ? answer.percent : null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [review, setReview] = useState(false);
  const send = async (say: "INTERESTED" | "DECLINED") => {
    setBusy(say); setError("");
    try {
      await apiClient.put(`/api/owner/programmes/${programme.key}/places/${place.ref}`, say === "INTERESTED" ? { answer: say, rooms, percent } : { answer: say });
      await onSaved(); setReview(false); setOpen(false); changed();
    } catch (cause: any) { setError(cause?.response?.data?.error || "Your answer was not saved. Try again."); } finally { setBusy(""); }
  };
  return (
    <Named place={place}>
      {!open && answer ? (
        answer.state === "DECLINED" ? (
          <div className={css.said} data-no role="status"><i aria-hidden><X /></i><p><b>Not this time</b><small>You can still change your mind.</small></p><button type="button" className={pay.ghost} onClick={() => setOpen(true)}><Pencil aria-hidden />Change</button></div>
        ) : (
          <Agreed points={[
            { mark: <Check />, title: "You want to host", note: "Not final yet" },
            { mark: <BedDouble />, title: roomWords(answer.rooms ?? 0), note: place.rooms ? `kept, of ${place.rooms}` : "kept for guests" },
            answer.percent == null ? { mark: "%", title: "Percent not chosen", note: "Press Change to choose it", open: true } : { mark: `${answer.percent}%`, title: place.price ? `${shillings(keeps(place.price, answer.percent))} a night` : "What you give", note: place.price ? "is what you receive" : "from event stays" },
            { mark: <FileText />, title: "Terms come next", note: "You read them, then decide", next: true },
          ]}><button type="button" className={pay.ghost} onClick={() => setOpen(true)}><Pencil aria-hidden />Change</button></Agreed>
        )
      ) : (
        <div className={css.ask}>
          <div><span>Rooms you could keep</span><Rooms value={rooms} least={least} most={most} all={place.rooms} onChange={setRooms} /></div>
          <div><span>What you could give from event stays</span><Percents later levels={programme.levels} value={percent} price={place.price} onChange={setPercent} /></div>
          <div className={css.end}>
            <Receive price={place.price} percent={percent} />
            <div className={css.act}>
              <button type="button" className={pay.go} disabled={Boolean(busy)} onClick={() => { setError(""); setReview(true); }}><HandHeart aria-hidden />I want to host</button>
              {answer ? <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => setOpen(false)}>Cancel</button> : null}
              {answer?.state === "DECLINED" ? null : <button type="button" className={answer ? css.quiet : pay.ghost} disabled={Boolean(busy)} onClick={() => void send("DECLINED")}>{busy === "DECLINED" ? <Loader2 className={pay.spin} aria-hidden /> : null}Not this time</button>}
            </div>
            {error && !review ? <p role="alert" className={css.bad}>{error}</p> : null}
          </div>
          <Benefits open={review} programme={programme} place={place} rooms={rooms} percent={percent} busy={Boolean(busy)} error={error} onClose={() => setReview(false)} onYes={() => void send("INTERESTED")} />
        </div>
      )}
    </Named>
  );
}

export default function HostAnEventPage() {
  const [programmes, setProgrammes] = useState<OwnerProgramme[] | null>(null), [problem, setProblem] = useState<unknown>(null);
  const load = useCallback(async () => {
    try { setProgrammes((await apiClient.get<{ programmes: OwnerProgramme[] }>("/api/owner/programmes")).data.programmes); setProblem(null); } catch (cause) { setProblem(cause || new Error("failed")); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (problem && !programmes) return <PageProblem what="events you can host" cause={problem} onRetry={load} />;
  return (
    <div className="w-full pb-6"><div className={css.stack}>
      {!programmes ? <div className={pay.card}><div className={pay.wait} role="status" aria-label="Loading"><i /><i /><i /></div></div>
        : !programmes.length ? <div className={pay.card}><div className={css.none}><i aria-hidden><PartyPopper size={21} /></i><b>No event near your places now</b><span>We tell you here when one needs hosts.</span></div></div>
        : programmes.map((programme) => { const terms = programme.places.some((p) => p.stage !== "ASK"), all = programme.places.every((p) => p.stage === "JOINED"), count = programme.places.length, told = programme.places.filter((p) => p.answer).length; return (
          <article key={programme.key} className={pay.card}>
            <header className={css.head}><div><h1>Host {programme.title}</h1><p>{[...new Set(programme.places.map((p) => p.region))].join(", ")}, {programme.dates}{programme.sponsors.length ? `, with ${programme.sponsors.map((s) => s.name).join(" and ")}` : ""}</p></div>{terms ? null : <p className={css.told} data-all={told === count || undefined}><b>{told} of {count}</b>{count === 1 ? "place" : "places"} answered</p>}</header>
            <ol className={css.way} aria-label="What happens after your answer">
              <li data-done={terms || undefined} data-now={!terms || undefined}><i aria-hidden>{terms ? <Check /> : <HandHeart />}</i><b>You say yes</b>It does not bind you</li>
              <li data-done={all || undefined} data-now={(terms && !all) || undefined}><i aria-hidden>{all ? <Check /> : <FileText />}</i><b>{terms ? "You accept the terms" : "We send the terms"}</b>{all ? "All your places are in" : terms ? "Or refuse them" : "You accept or refuse"}</li>
              <li data-now={all || undefined}><i aria-hidden><PartyPopper /></i><b>Guests come</b>Stay and entry together</li>
            </ol>
            {programme.joinBy && !all ? <p className={css.until}><CalendarClock aria-hidden />You can join until <b>{dayWords(programme.joinBy)}</b></p> : null}
            {programme.places.map((place) => place.stage === "ASK" ? <Place key={place.ref} programme={programme} place={place} onSaved={load} /> : <ReadyPlace key={place.ref} programme={programme} place={place} onSaved={load} />)}
            {terms ? null : <section className={css.terms}><h2>What we ask from you</h2><Asks programme={programme} />{programme.levels.length > 1 ? <p>Places that give the highest percent are shown first, if guests rate them well.</p> : null}</section>}
          </article>
        ); })}
    </div></div>
  );
}
