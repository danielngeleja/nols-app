"use client";

/**
 * What every Event Management page shares (docs/SALES_DISTRIBUTION.md, Event
 * stays): the events, how many stays they have, and the popups that act on
 * them. Read once here, so moving between the pages does not load again.
 */
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Plus, RefreshCw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import ComingDialog from "./ComingDialog";
import EventStudio from "./EventStudio";
import FindOwners from "./FindOwners";
import Places from "./Places";
import Timeline from "./Timeline";
import { comingEvents, daysBetween, isOver, type AdminEvent, type Coverage, type Listed, type Starter } from "./model";
import { EVENT_SECTIONS } from "./sections";
import css from "./events-admin.module.css";

type Data = { partnersToTell: number; today: string; earning: boolean; maxSharerRate: number; openCountries: string[]; events: AdminEvent[]; coming?: Listed[]; dropped?: Listed[] };
type Workspace = {
  data: Data; starters: Starter[];
  /** Null while it is counted; "failed" when it could not be. */
  coverage: Coverage | null | "failed";
  repeating: string;
  reload: () => void; openEvent: (key: string) => void; start: (starter: Starter) => void; /** Add to the list of coming events, or change one on it. */ list: (starter?: Starter) => void; repeat: (key: string) => void;
  findOwners: (event: string, place: string) => void; invite: (event: string, place: string | null) => void;
};
const Shared = createContext<Workspace | null>(null);
export function useEvents() {
  const shared = useContext(Shared);
  if (!shared) throw new Error("useEvents is for the Event Management pages");
  return shared;
}

/** An alert leads here with ?event=. The address is cleaned, so the same alert opens it again. */
function OpenFromLink({ onOpen }: { onOpen: (key: string) => void }) {
  const asked = useSearchParams().get("event"), pathname = usePathname(), router = useRouter();
  useEffect(() => { if (asked && /^[a-z0-9]{6,20}$/i.test(asked)) { onOpen(asked); router.replace(pathname, { scroll: false }); } }, [asked, onOpen, pathname, router]);
  return null;
}

export default function EventsWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const section = EVENT_SECTIONS.find((s) => s.href === pathname) ?? EVENT_SECTIONS.slice(1).find((s) => pathname.startsWith(`${s.href}/`)) ?? EVENT_SECTIONS[0], overview = section === EVENT_SECTIONS[0];
  const [data, setData] = useState<Data | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null | "failed">(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{ key: string | null; starter?: Starter } | null>(null);
  const [owners, setOwners] = useState<{ event: string; place: string } | null>(null);
  const [inviting, setInviting] = useState<{ event: string; place: string | null } | null>(null);
  const [listing, setListing] = useState<{ starter?: Starter } | null>(null);
  const [repeating, setRepeating] = useState("");
  const close = useCallback(() => setOpen(null), []), closeOwners = useCallback(() => setOwners(null), []), closeInvite = useCallback(() => setInviting(null), []), closeListing = useCallback(() => setListing(null), []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setData((await apiClient.get<Data>("/api/admin/sales/events")).data);
      // Counting stays takes longer, so the pages do not wait for it. A count already shown stays if a new one fails.
      apiClient.get<Coverage>("/api/admin/sales/events/coverage").then((r) => setCoverage(r.data)).catch(() => setCoverage((now) => now ?? "failed"));
    } catch (cause: any) { setError(cause?.response?.data?.error || "Could not load events."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // A partner's new event appears without a refresh.
  useEffect(() => {
    const news = (event: Event) => { const { template, kind } = (event as CustomEvent<{ template?: string; kind?: string }>).detail ?? {}; if ((template ?? kind) === "sales_event_suggested") void load(); };
    window.addEventListener("nols:admin-notification", news);
    return () => window.removeEventListener("nols:admin-notification", news);
  }, [load]);
  const openLinked = useCallback((key: string) => setOpen({ key }), []);

  const repeat = useCallback(async (key: string) => {
    setRepeating(key); setError("");
    try { const { data: made } = await apiClient.post<{ event: { key: string } }>(`/api/admin/sales/events/${key}/repeat`); setOpen({ key: made.event.key }); void load(); }
    catch (cause: any) { setError(cause?.response?.data?.error || "The next one was not started. Try again."); } finally { setRepeating(""); }
  }, [load]);
  const starters = useMemo(() => (data ? comingEvents(data) : []), [data]);
  const shared = useMemo<Workspace | null>(() => (data ? {
    data, starters, coverage, repeating,
    reload: () => { setCoverage((now) => (now === "failed" ? null : now)); void load(); }, openEvent: (key) => setOpen({ key }), start: (starter) => setOpen({ key: null, starter }), list: (starter) => setListing({ starter }), repeat: (key) => void repeat(key),
    findOwners: (event, place) => setOwners({ event, place }), invite: (event, place) => setInviting({ event, place }),
  } : null), [data, starters, coverage, repeating, load, repeat]);

  const events = data?.events ?? [], counted = coverage === "failed" ? null : coverage;
  const asking = owners ? events.find((e) => e.key === owners.event) : undefined;
  const invited = inviting ? events.find((e) => e.key === inviting.event) : undefined;

  return (
    <div className="w-full min-w-0 space-y-4">
      <Suspense fallback={null}><OpenFromLink onOpen={openLinked} /></Suspense>
      {"ownHeading" in section ? null : <header className="overflow-hidden rounded-lg bg-[#0b2420] text-white">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <h1 className="m-0 text-xl font-bold tracking-tight text-white">{section.title}</h1>
            <p className="m-0 mt-0.5 text-[13px] text-white/65">{section.note}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh" className="grid h-9 w-9 cursor-pointer place-items-center rounded-md border border-solid border-white/15 bg-transparent text-white/85 hover:bg-white/10"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /></button>
            <button type="button" onClick={() => setOpen({ key: null })} disabled={!data} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-white px-3.5 text-xs font-bold text-[#0b2420] [font-family:inherit] hover:bg-emerald-50 disabled:opacity-50"><Plus className="h-3.5 w-3.5" />New event</button>
          </div>
        </div>
        {data && overview ? <Timeline events={events} starters={starters.filter((s) => !isOver(s, data.today))} today={data.today} onOpen={shared!.openEvent} onStart={shared!.start} /> : null}
      </header>}

      {error ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {loading && !data ? <p className="m-0 flex items-center gap-2 p-5 text-sm text-neutral-600"><Loader2 className="h-4 w-4 animate-spin" />Loading</p> : null}
      {shared ? <Shared.Provider value={shared}>{children}</Shared.Provider> : null}

      {asking && owners ? <FindOwners event={asking} place={owners.place} onClose={closeOwners} onInvite={() => { setInviting(owners); setOwners(null); }} onAsked={() => void load()} onWiden={() => { setOwners(null); setOpen({ key: owners.event }); }} /> : null}
      {invited && inviting && counted?.wanted[invited.key] ? <Places event={invited} places={counted.wanted[invited.key]} first={inviting.place} onClose={closeInvite} onChanged={() => void load()} /> : null}
      {listing && data ? <ComingDialog starter={listing.starter} today={data.today} onClose={closeListing} onSaved={() => { setListing(null); void load(); }} /> : null}
      {open && data ? <EventStudio partnersToTell={data.partnersToTell} key={open.key ?? open.starter?.id ?? "new"} eventKey={open.key} starter={open.starter} today={data.today} maxSharerRate={data.maxSharerRate} openCountries={data.openCountries} earning={data.earning} onClose={close} onChanged={() => void load()} /> : null}
    </div>
  );
}

/** How long until it starts, at the front of every row. */
export function DaysLeft({ startsOn, over = false }: { startsOn?: string | null; over?: boolean }) {
  const { data } = useEvents(), left = startsOn ? daysBetween(data.today, startsOn) : null;
  return <p className={css.left}>{left == null ? <small>No date</small> : left > 0 ? <><b>{left.toLocaleString("en-US")}</b><small>{left === 1 ? "day" : "days"}</small></> : <small>{over ? "Over" : "On now"}</small>}</p>;
}

/** While stays are counted, when that failed, and when there is nothing to show. */
export function Quiet({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  const { coverage, reload } = useEvents();
  return (
    <div className={css.quiet} role="status">
      <i aria-hidden>{coverage === null ? <Loader2 className="animate-spin" /> : coverage === "failed" ? <RefreshCw /> : icon}</i>
      <b>{coverage === null ? "Counting" : coverage === "failed" ? "This could not be counted" : title}</b>
      {coverage === "failed" ? <button type="button" onClick={reload}>Try again</button> : coverage ? children : null}
    </div>
  );
}
