"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, HousePlus, Loader2, MapPin } from "lucide-react";
import SalesDialog, { dialogPrimary, dialogSecondary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import type { AdminEvent } from "./model";
import css from "./needs.module.css";

type Owner = { ref: string; owner: number; title: string; area: string | null; km: number; inside: boolean; free: number | null; asked: boolean };
type Found = { radiusKm: number; maxKm: number; venue: string | null; owners: Owner[]; lead: { region: string; asked: boolean } | null };
const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";

/** Ask owners around one city to open their rooms for the event, and its regional lead to bring new ones. */
export default function FindOwners({ event, place, onClose, onAsked, onWiden, onInvite }: { onInvite: () => void; event: AdminEvent; place: string; onClose: () => void; onAsked: () => void; onWiden: () => void }) {
  const city = event.places.find((p) => p.slug === place);
  const [found, setFound] = useState<Found | null>(null);
  const [km, setKm] = useState(30);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [lead, setLead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ owners: number; lead: boolean } | null>(null);
  const url = `/api/admin/sales/events/${event.key}/places/${encodeURIComponent(place)}`;

  useEffect(() => {
    let gone = false;
    apiClient.get<Found>(`${url}/owners`).then(({ data }) => {
      if (gone) return;
      const reach = Math.min(data.maxKm, data.radiusKm + 15);
      setFound(data); setKm(reach); setLead(Boolean(data.lead && !data.lead.asked));
      setChosen(new Set(data.owners.filter((o) => !o.asked && o.km <= reach).map((o) => o.ref)));
    }).catch((cause) => { if (!gone) setError(message(cause)); });
    return () => { gone = true; };
  }, [url]);

  const near = useMemo(() => found?.owners.filter((o) => o.km <= km) ?? [], [found, km]);
  const asking = near.filter((o) => chosen.has(o.ref) && !o.asked);
  const owners = new Set(asking.map((o) => o.owner)).size;
  const toggle = (ref: string) => setChosen((now) => { const next = new Set(now); if (!next.delete(ref)) next.add(ref); return next; });
  const send = async () => {
    setBusy(true); setError("");
    try { setDone((await apiClient.post<{ owners: number; lead: boolean }>(`${url}/ask`, { stays: asking.map((o) => o.ref), lead })).data); onAsked(); }
    catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  };
  const outside = asking.some((o) => !o.inside);
  const people = (n: number) => `${n} ${n === 1 ? "owner" : "owners"}`;

  return (
    <SalesDialog title={`Stays for ${city?.region ?? "this city"}`} note={event.name} onClose={onClose}
      footer={done ? <>{outside ? <button type="button" onClick={onWiden} className={dialogSecondary}>Widen the distance</button> : null}<button type="button" onClick={onClose} className={dialogPrimary}>Done</button></>
        : <><span aria-live="polite" className="mr-auto text-[13px] text-neutral-700">{owners ? people(owners) : lead ? "Regional lead only" : "Choose who to ask"}</span><button type="button" disabled={busy || !found || (!owners && !lead)} onClick={() => void send()} className={dialogPrimary}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Ask them</button></>}>
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      {done ? (
        <div className={css.sent} role="status"><i aria-hidden><Check /></i><b>{[done.owners ? `${people(done.owners)} asked` : "", done.lead ? "the regional lead told" : ""].filter(Boolean).join(", ")}</b>
          <p>{outside && found ? `Stays past ${found.radiusKm} km show on the page only after you widen its distance.` : "Their rooms show on the page as soon as they open them."}</p></div>
      ) : !found ? (error ? null : <p className="m-0 flex items-center gap-2 text-sm text-neutral-600"><Loader2 className="h-4 w-4 animate-spin" />Looking around {city?.region}</p>) : (
        <>
          {found.owners.length ? (
            <>
              <label className={css.reach}><span>Look up to</span><input type="range" min={Math.max(1, Math.ceil(Math.min(found.radiusKm, found.owners[0].km)))} max={found.maxKm} value={km} onChange={(e) => setKm(Number(e.target.value))} /><b>{km} km</b></label>
              <ul className={css.owners}>
                {near.map((o) => (
                  <li key={o.ref}><label data-off={o.asked || undefined}>
                    <input type="checkbox" checked={o.asked || chosen.has(o.ref)} disabled={o.asked} onChange={() => toggle(o.ref)} />
                    <span><b>{o.title}</b><small>{[o.area, o.asked ? "already asked" : o.free == null ? "" : o.free ? `${o.free} ${o.free === 1 ? "room" : "rooms"} free` : "no room free"].filter(Boolean).join(", ")}</small></span>
                    <em data-inside={o.inside || undefined}>{o.km} km</em>
                  </label></li>
                ))}
              </ul>
              {near.length ? null : <p className={css.empty}>None this close. Look further.</p>}
            </>
          ) : <p className={css.empty}><MapPin aria-hidden />No approved stay within {found.maxKm} km yet. New owners are needed here.</p>}
          <button type="button" className={css.invite} onClick={onInvite}><HousePlus aria-hidden /><span><b>Invite new owners</b><small>A page to share, with the places still needed</small></span><ArrowRight aria-hidden /></button>
          {found.lead ? <label className={css.lead} data-off={found.lead.asked || undefined}><input type="checkbox" checked={lead || found.lead.asked} disabled={found.lead.asked} onChange={(e) => setLead(e.target.checked)} /><span><b>Tell the {found.lead.region} sales lead</b><small>{found.lead.asked ? "Already told" : "To bring new owners close to the venue"}</small></span></label>
            : <p className={css.noLead}>This area has no regional sales lead yet.</p>}
        </>
      )}
    </SalesDialog>
  );
}
