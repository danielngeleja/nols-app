"use client";

/**
 * What an operator offers, in one card: the experiences stand on the same
 * connected line as the card above, choosing one runs the line to it and shows
 * its services. Below it, what they are known for and what can be added are one
 * travel ticket: the main part and its stub, meeting at the tear line. The
 * operator wrote both, so they carry no stars and no buttons.
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Baby, Briefcase, Camera, CarFront, Gem, GraduationCap, Heart, Landmark, Languages, Luggage, Mountain, Palmtree, PawPrint, ShieldCheck, Smartphone, Tag, Users, Utensils, Wallet, Wind, type LucideIcon } from "lucide-react";

const CSS = `
.oo, .oo * { box-sizing: border-box; }
.oo-tabs { scrollbar-width: none; }
.oo-tabs::-webkit-scrollbar { display: none; }
.oo-run { transform-origin: left; transition: transform .4s cubic-bezier(.4,0,.2,1); }
.oo-node { transition: transform .3s cubic-bezier(.3,1.5,.5,1), background-color .25s ease, color .25s ease, border-color .25s ease; }
.oo-tab[aria-selected="true"] .oo-node { transform: scale(1.12); }
.oo-tab:hover .oo-node { border-color: var(--hue); }
@keyframes oo-up { from { opacity: 0; transform: translateY(7px); } to { opacity: 1; transform: none; } }
.oo-panel[data-on="true"] li { animation: oo-up .35s ease calc(var(--k) * .04s) both; }
/* The two parts of the ticket: --cut is the half circle punched where they meet. */
.oo-part { --cut: 9px; mask-composite: intersect; transition: transform .45s cubic-bezier(.22,.8,.24,1); }
.oo-main { mask-image: radial-gradient(circle var(--cut) at 0 100%, #0000 97%, #000), radial-gradient(circle var(--cut) at 100% 100%, #0000 97%, #000); }
.oo-stub { mask-image: radial-gradient(circle var(--cut) at 0 0, #0000 97%, #000), radial-gradient(circle var(--cut) at 100% 0, #0000 97%, #000); }
.oo-tear { left: 16px; right: 16px; top: -1px; border-top: 2px dashed #9ccabb; }
@keyframes oo-join { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: none; } }
.oo-ticket[data-motion="wait"] .oo-stub, .oo-ticket[data-motion="wait"] .oo-item { opacity: 0; }
.oo-ticket[data-motion="play"] .oo-stub { animation: oo-join .6s cubic-bezier(.22,.8,.24,1) .25s backwards; }
.oo-ticket[data-motion="play"] .oo-item { animation: oo-up .35s ease calc(.15s + var(--k) * .05s) backwards; }
@media (min-width: 768px) {
  .oo-ticket[data-pair="true"] { grid-template-columns: minmax(0,1fr) minmax(0,1fr); }
  .oo-main { mask-image: radial-gradient(circle var(--cut) at 100% 0, #0000 97%, #000), radial-gradient(circle var(--cut) at 100% 100%, #0000 97%, #000); }
  .oo-stub { mask-image: radial-gradient(circle var(--cut) at 0 0, #0000 97%, #000), radial-gradient(circle var(--cut) at 0 100%, #0000 97%, #000); transform-origin: left bottom; }
  .oo-tear { left: -1px; right: auto; top: 16px; bottom: 16px; border-top: 0; border-left: 2px dashed #9ccabb; }
  @keyframes oo-join { from { opacity: 0; transform: translateX(28px) rotate(1.2deg); } to { opacity: 1; transform: none; } }
}
@media (hover: hover) and (min-width: 768px) { .oo-stub:hover { transform: translateX(5px) rotate(.5deg); } }
@media (prefers-reduced-motion: reduce) { .oo * { animation: none !important; transition: none !important; } .oo-stub:hover { transform: none; } }
`;

export type OfferGroup = { name: string; Icon: LucideIcon; hex: string; items: Array<{ name: string; Icon: LucideIcon }> };

export default function OperatorOffer({ groups, knownFor, extras }: { groups: OfferGroup[]; knownFor: string[]; extras: string[] }) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);
  const at = Math.min(picked, Math.max(0, groups.length - 1));
  const services = groups.reduce((sum, group) => sum + group.items.length, 0);
  const many = groups.length > 1;

  const pick = (n: number, focus = false) => {
    setPicked(n);
    const box = row.current, tab = box?.querySelectorAll<HTMLElement>("[role=tab]")[n];
    if (!box || !tab) return;
    // Only the row moves on a small screen, never the page.
    box.scrollTo({ left: tab.offsetLeft - 16, behavior: "smooth" });
    if (focus) tab.focus({ preventScroll: true });
  };
  const onKey = (event: KeyboardEvent) => {
    const to = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? groups.length - 1 : null;
    if (to == null) return;
    event.preventDefault();
    pick((to + groups.length) % groups.length, true);
  };

  return (
    <section aria-labelledby={`${id}-title`} className="oo min-w-0 rounded-2xl border border-solid border-slate-200 bg-white px-4 py-5 sm:px-6">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`${id}-title`} className="m-0 text-[19px] font-bold leading-tight tracking-tight text-slate-950">What they offer</h2>
        {services ? <span className="text-[13px] tabular-nums text-slate-600">{services} service{services === 1 ? "" : "s"}</span> : null}
      </div>

      {many ? (
        <div ref={row} role="tablist" aria-label="Experiences" onKeyDown={onKey} className="oo-tabs relative -mx-4 mt-3 flex overflow-x-auto px-4 pt-2 sm:-mx-6 sm:px-6">
          {groups.map((group, n) => {
            const on = n === at;
            return (
              <button key={group.name} type="button" role="tab" id={`${id}-tab-${n}`} aria-controls={`${id}-panel-${n}`} aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => pick(n)} style={{ "--hue": group.hex } as CSSProperties}
                className="oo-tab relative min-w-[122px] flex-1 cursor-pointer border-0 bg-transparent p-0 pb-1 text-left [font-family:inherit] focus-visible:outline-none focus-visible:[&_.oo-node]:outline focus-visible:[&_.oo-node]:outline-2 focus-visible:[&_.oo-node]:outline-offset-2 focus-visible:[&_.oo-node]:outline-[#02665e]">
                {n === groups.length - 1 ? null : <span aria-hidden className="absolute left-0 right-0 top-[17px] h-0.5 bg-[#d5e8e0]"><span className={`oo-run absolute inset-0 bg-[#02665e] ${n < at ? "" : "scale-x-0"}`} /></span>}
                <span aria-hidden className="oo-node relative grid h-9 w-9 place-items-center rounded-full border-2 border-solid" style={on ? { backgroundColor: group.hex, borderColor: group.hex, color: "#fff" } : { backgroundColor: "#fff", borderColor: "#cfe0d9", color: group.hex }}><group.Icon className="h-[17px] w-[17px]" /></span>
                <span className={`mt-2 block pr-3 text-[14px] leading-tight ${on ? "font-bold text-slate-950" : "font-medium text-slate-600"}`}>{group.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {groups.length ? (
        // Every list takes the same place, so the card keeps its height when the choice changes.
        <div className="mt-4 grid">
          {groups.map((group, n) => {
            const on = n === at;
            return (
              <div key={group.name} id={`${id}-panel-${n}`} role={many ? "tabpanel" : undefined} aria-labelledby={many ? `${id}-tab-${n}` : undefined} data-on={on} className={`oo-panel col-start-1 row-start-1 min-w-0 ${on ? "" : "invisible"}`}>
                {many ? null : <p className="m-0 mb-2.5 flex items-center gap-2 text-[14px] font-bold text-slate-950"><group.Icon className="h-[17px] w-[17px]" style={{ color: group.hex }} aria-hidden />{group.name}</p>}
                {group.items.length ? (
                  <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-2.5 p-0 sm:grid-cols-2 xl:grid-cols-3">
                    {group.items.map(({ name, Icon }, k) => (
                      <li key={name} style={{ "--k": Math.min(k, 10) } as CSSProperties} className="flex min-w-0 items-center gap-2.5 text-[14.5px] font-medium leading-snug text-slate-900"><Icon className="h-[18px] w-[18px] flex-none" style={{ color: group.hex }} aria-hidden />{name}</li>
                    ))}
                  </ul>
                ) : <p className="m-0 text-[14px] text-slate-600">No services named yet.</p>}
              </div>
            );
          })}
        </div>
      ) : null}

      {knownFor.length || extras.length ? <div className="mt-5"><Ticket knownFor={knownFor} extras={extras} /></div> : null}
    </section>
  );
}

/** Icons for the operator's own labels; anything unusual gets a plain tag. Order matters. */
const LABEL_ICONS: Array<[RegExp, LucideIcon]> = [
  [/honeymoon|romantic|wedding|couple/, Heart],
  [/child|baby|famil|kid/, Baby],
  [/budget|afford/, Wallet],
  [/chef|picnic|food|dining|meal|cook/, Utensils],
  [/luxury|premium|vip/, Gem],
  [/balloon/, Wind],
  [/photo|film|camera/, Camera],
  [/translat|interpret|language/, Languages],
  [/luggage|baggage/, Luggage],
  [/sim card|internet|wifi/, Smartphone],
  [/insurance/, ShieldCheck],
  [/student|school|education/, GraduationCap],
  [/business|corporate|conference/, Briefcase],
  [/trek|climb|hik|mountain/, Mountain],
  [/zanzibar|beach|island|marine/, Palmtree],
  [/vehicle|transfer|car hire|driver/, CarFront],
  [/cultur|heritage|histor/, Landmark],
  [/safari|wildlife/, PawPrint],
  [/group/, Users],
];
const labelIcon = (label: string) => LABEL_ICONS.find(([words]) => words.test(label.toLowerCase()))?.[1] ?? Tag;

function Ticket({ knownFor, extras }: { knownFor: string[]; extras: string[] }) {
  const root = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState<"still" | "wait" | "play">("still");
  const pair = knownFor.length > 0 && extras.length > 0;
  useEffect(() => {
    const box = root.current;
    if (!box || typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { setMotion("wait"); return; }
      watch.disconnect();
      setMotion("play");
    }, { threshold: 0.3 });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={root} data-pair={pair} data-motion={motion} className="oo-ticket grid grid-cols-1">
      {knownFor.length ? <TicketPart title="Known for" note="In their own words" items={knownFor} className={pair ? "oo-part oo-main rounded-t-2xl md:rounded-l-2xl md:rounded-tr-none" : "rounded-2xl"} /> : null}
      {extras.length ? <TicketPart title="Extras" note="Priced separately, ask when you book" items={extras} className={pair ? "oo-part oo-stub rounded-b-2xl md:rounded-r-2xl md:rounded-bl-none" : "rounded-2xl"} tear={pair} /> : null}
    </div>
  );
}

function TicketPart({ title, note, items, className, tear = false }: { title: string; note: string; items: string[]; className: string; tear?: boolean }) {
  return (
    <div className={`relative min-w-0 bg-[#e8f3ee] px-5 py-4 ${className}`}>
      {tear ? <span aria-hidden className="oo-tear absolute" /> : null}
      <h3 className="m-0 text-[15px] font-bold leading-tight text-[#053b35]">{title}</h3>
      <p className="m-0 mt-0.5 text-[12.5px] text-[#3d6159]">{note}</p>
      <ul className="m-0 mt-3 grid list-none grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-x-3 gap-y-2.5 p-0">
        {items.map((item, k) => {
          const Icon = labelIcon(item);
          return <li key={item} style={{ "--k": Math.min(k, 12) } as CSSProperties} className="oo-item flex min-w-0 items-center gap-2 text-[13.5px] font-medium leading-snug text-slate-900"><Icon className="h-[17px] w-[17px] flex-none text-[#02665e]" aria-hidden /><span className="min-w-0 break-words">{item}</span></li>;
        })}
      </ul>
    </div>
  );
}
