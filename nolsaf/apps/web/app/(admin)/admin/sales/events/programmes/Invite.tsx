"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, MapPin } from "lucide-react";
import SalesDialog, { dialogPrimary } from "@/components/sales/SalesDialog";
import apiClient from "@/lib/apiClient";
import type { Programme, State } from "./model";
import look from "../needs.module.css";
import css from "./programmes.module.css";

type Near = { ref: string; owner: number; title: string; area: string | null; km: number; state: State | null };
const SAID: Partial<Record<State, string>> = { INVITED: "asked already", INTERESTED: "wants to host", DECLINED: "said no" };
const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";

/** Ask the owners around one city whether they would host. Each place is asked once. */
export default function Invite({ data, onClose, onDone }: { data: Programme; onClose: () => void; onDone: () => void }) {
  const [city, setCity] = useState(data.cities[0]?.slug ?? "");
  const [found, setFound] = useState<{ city: string; radiusKm: number; owners: Near[] } | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(0);
  const url = `/api/admin/sales/programmes/${data.programme.key}/places/${encodeURIComponent(city)}`, region = data.cities.find((c) => c.slug === city)?.region ?? "this city";

  useEffect(() => {
    let gone = false;
    setError(""); setFound(null);
    apiClient.get<{ radiusKm: number; owners: Near[] }>(`${url}/owners`).then(({ data: near }) => { if (!gone) { setFound({ city, ...near }); setChosen(new Set(near.owners.filter((o) => !o.state).map((o) => o.ref))); } })
      .catch((cause) => { if (!gone) setError(message(cause)); });
    return () => { gone = true; };
  }, [url, city]);

  const asking = useMemo(() => found?.owners.filter((o) => chosen.has(o.ref) && !o.state) ?? [], [found, chosen]);
  const people = new Set(asking.map((o) => o.owner)).size, say = (count: number) => `${count} ${count === 1 ? "owner" : "owners"}`;
  const toggle = (ref: string) => setChosen((now) => { const next = new Set(now); if (!next.delete(ref)) next.add(ref); return next; });
  const send = async () => {
    setBusy(true); setError("");
    try { setDone((await apiClient.post<{ owners: number }>(`${url}/invite`, { stays: asking.map((o) => o.ref) })).data.owners); onDone(); }
    catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  };
  return (
    <SalesDialog title="Invite owners" note={data.programme.title} onClose={onClose}
      footer={done ? <button type="button" onClick={onClose} className={dialogPrimary}>Done</button>
        : <><span aria-live="polite" className="mr-auto text-[13px] text-neutral-700">{people ? say(people) : "Choose who to ask"}</span><button type="button" disabled={busy || !people} onClick={() => void send()} className={dialogPrimary}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Invite</button></>}>
      {data.cities.length > 1 && !done ? <div className={css.pick} role="group" aria-label="City">{data.cities.map((c) => <button key={c.slug} type="button" style={{ marginLeft: 0 }} aria-pressed={c.slug === city} onClick={() => setCity(c.slug)}>{c.region}</button>)}</div> : null}
      {error ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{error}</p> : null}
      {done ? <div className={look.sent} role="status"><i aria-hidden><Check /></i><b>{say(done)} asked</b><p>The answers appear here as they come.</p></div>
        : !found ? (error ? null : <p className="m-0 flex items-center gap-2 text-sm text-neutral-600"><Loader2 className="h-4 w-4 animate-spin" />Looking around {region}</p>)
        : found.owners.length ? (
          <ul className={look.owners}>{found.owners.map((o) => (
            <li key={o.ref}><label data-off={Boolean(o.state) || undefined}>
              <input type="checkbox" checked={Boolean(o.state) || chosen.has(o.ref)} disabled={Boolean(o.state)} onChange={() => toggle(o.ref)} />
              <span><b>{o.title}</b><small>{[o.area, o.state ? SAID[o.state] : ""].filter(Boolean).join(", ")}</small></span><em data-inside>{o.km} km</em>
            </label></li>
          ))}</ul>
        ) : <p className={look.empty}><MapPin aria-hidden />No approved stay within {found.radiusKm} km of {region} yet. Sales partners can bring new owners.</p>}
    </SalesDialog>
  );
}
