"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { Check, HandHeart, Hotel, HousePlus, Send, X } from "lucide-react";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { ago, eatDay, inWords, proper, tsh, type Host, type Programme, type State } from "./model";
import base from "./programmes.module.css";
import css from "./owners.module.css";

const SAYS: Record<State, string> = { JOINED: "Joined", INTERESTED: "Wants to host", INVITED: "No answer yet", DECLINED: "Said no", REMOVED: "Taken out", GONE: "Left NoLSAF" };
const ORDER: State[] = ["JOINED", "INTERESTED", "INVITED", "DECLINED", "REMOVED", "GONE"], PAGE = 40;
/** How many of the three steps (asked, yes, joined) are behind this place. */
const DONE: Record<State, number> = { JOINED: 3, INTERESTED: 2, INVITED: 1, DECLINED: 1, REMOVED: 2, GONE: 1 };

/** Asked, said yes, joined: one short line that stops where the place stands. */
function Way({ host }: { host: Host }) {
  const done = DONE[host.state], ended = ["DECLINED", "REMOVED", "GONE"].includes(host.state), when = host.state === "INVITED" ? (host.askedAt ? `Asked ${ago(eatDay(host.askedAt))}` : null) : host.answeredAt && ["INTERESTED", "DECLINED"].includes(host.state) ? `Answered ${ago(eatDay(host.answeredAt))}` : null;
  return (
    <div className={css.way} data-state={host.state}>
      <span aria-hidden>{[Send, HandHeart, Check].map((Icon, i) => <i key={i} data-in={i < done || undefined} data-end={(ended && i === done) || undefined}>{ended && i === done ? <X /> : <Icon />}</i>)}</span>
      <p><b>{SAYS[host.state]}</b>{host.state === "JOINED" ? <small>{host.paidTo} until {inWords(host.until)}</small> : when ? <small>{when}</small> : null}{host.oldDates ? <small data-warm>Agreed to the old dates</small> : null}</p>
    </div>
  );
}

export default function Owners({ data, onInvite, onTakeOut }: { data: Programme; onInvite: () => void; onTakeOut: (host: Host) => void }) {
  const [state, setState] = useState<State | "ALL">("ALL"), [upTo, setUpTo] = useState(PAGE), { owners } = data;
  const count = (key: State) => owners.filter((o) => o.state === key).length, inviting = data.programme.status === "INVITING" || data.joining;
  const shown = owners.filter((o) => state === "ALL" || o.state === state).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (b.rooms ?? 0) - (a.rooms ?? 0));
  const most = Math.max(1, ...owners.map((o) => o.rooms ?? 0)), partners = owners.some((o) => o.partner), acts = shown.some((o) => o.state === "JOINED"), pick = (key: State | "ALL") => { setState(key); setUpTo(PAGE); };
  if (!owners.length) return <div className={base.none}><i aria-hidden><HandHeart size={20} /></i><b>No owner has answered yet</b><span>{inviting ? "Invite the owners near the event." : "Open the programme to owners first."}</span>{inviting ? <button type="button" className={pay.ghost} onClick={onInvite}><HousePlus aria-hidden />Invite owners</button> : null}</div>;
  return (
    <>
      <div className={base.states} role="group" aria-label="Answers">
        <button type="button" aria-pressed={state === "ALL"} onClick={() => pick("ALL")}>All<small>{owners.length}</small></button>
        {ORDER.filter(count).map((key) => <button key={key} type="button" aria-pressed={state === key} onClick={() => pick(key)}>{SAYS[key]}<small>{count(key)}</small></button>)}
      </div>
      <table className={css.table}>
        <thead><tr><th>Place</th><th>Answer</th><th>Rooms</th><th>Gives a night</th>{partners ? <th>Partner</th> : null}{acts ? <th><span className="sr-only">Take out</span></th> : null}</tr></thead>
        <tbody>{shown.slice(0, upTo).map((o) => {
          const yes = o.state === "INTERESTED" || o.state === "JOINED", area = o.area ?? o.city;
          return (
            <tr key={o.ref} data-quiet={!yes || undefined}>
              <td><div className={css.place}><i aria-hidden>{o.photo ? <Image src={o.photo} alt="" fill sizes="64px" unoptimized /> : <Hotel />}</i><p><b>{o.title}</b><small>{[area ? proper(area) : null, o.owner].filter(Boolean).join(", ")}</small></p></div></td>
              <td><Way host={o} /></td>
              {yes ? (
                <>
                  <td><div className={css.rooms} style={{ "--share": `${((o.rooms ?? 0) / most) * 100}%` } as CSSProperties}><b>{o.rooms ?? 0}</b><i aria-hidden /></div></td>
                  <td><p className={css.gives}>{o.percent == null ? <span data-warm>Not decided</span> : <><b>{o.percent}%</b>{o.price ? <small>{tsh((o.price * o.percent) / 100)} of {tsh(o.price)}</small> : null}</>}</p></td>
                </>
              ) : <td colSpan={2}><p className={css.wait}>{o.price && o.state !== "GONE" ? `${tsh(o.price)} is its price` : null}</p></td>}
              {partners ? <td className={css.partner}>{o.partner}</td> : null}
              {acts ? <td className={css.act}>{o.state === "JOINED" ? <button type="button" onClick={() => onTakeOut(o)}>Take out</button> : null}</td> : null}
            </tr>
          );
        })}</tbody>
      </table>
      {shown.length > upTo ? <div className={css.more}><button type="button" className={pay.ghost} onClick={() => setUpTo((now) => now + PAGE)}>Show {Math.min(PAGE, shown.length - upTo)} more</button></div> : null}
    </>
  );
}
