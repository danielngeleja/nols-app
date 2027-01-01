"use client";

/** Opens the monthly rent and terms editor on a home that is already listed, and saves only those terms. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import apiClient from "@/lib/apiClient";
import { LongStayTermsDialog, longStayTermsForServer, longStayTermsFromServer, longStayTermsWithOccupancy, type LongStayTermsDraft } from "@/app/(owner)/owner/properties/add/_components/LongStayTermsCard";
import { leaseListingCapacity, leaseUnitCapacity } from "@/lib/listingInventory";
import { quiet } from "./LongStayHomes";
import type { MonthlyHome } from "./homeProgress";
import "@/styles/add-property.css";

type Room = { roomCode: string; maxLeases: number; monthlyRent: number | null };
type Addon = { terms: any; rooms?: Room[] | null; roomCode: string | null; maxLeases: number; turnoverDays: number; monthlyPriority: boolean };
type Loaded = { draft: LongStayTermsDraft; rules: Record<string, unknown>; addon: Addon | null; bedroomCapacity: number | null; occupancyChanged: boolean };

export default function RentTermsEditor({ home, editHref, onMore, onClose, onSaved }: { home: MonthlyHome; editHref: string; onMore: () => void; onClose: () => void; onSaved: () => void }) {
  const isAddon = home.kind === "ADDON";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const addonUrl = `/api/owner/long-stay/addon/${encodeURIComponent(home.key)}`;

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    apiClient.get<{ addon?: Addon | null; longStay?: any; roomsSpec?: Parameters<typeof leaseUnitCapacity>[0][] }>(isAddon ? addonUrl : `/api/owner/properties/${home.id}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const terms = isAddon ? data.addon?.terms : data.longStay;
        const draft = longStayTermsFromServer(terms);
        if (!draft) { setFailed(true); return; }
        // A home already free to move in stays free from today.
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
        if (draft.availableFrom && draft.availableFrom < today) draft.availableFrom = today;
        const addon = data.addon ?? null;
        const only = isAddon && home.units.length === 1 ? home.units[0].monthlyRent : null;
        const bedroomCapacity = Array.isArray(data.roomsSpec) ? leaseListingCapacity(data.roomsSpec) : null;
        const resolvedDraft = isAddon ? draft : longStayTermsWithOccupancy(draft, bedroomCapacity);
        setLoaded({
          draft: only ? { ...resolvedDraft, monthlyRent: only } : resolvedDraft,
          rules: terms?.residencyRules ?? {}, addon, bedroomCapacity,
          occupancyChanged: resolvedDraft.maxOccupants !== draft.maxOccupants
            || (bedroomCapacity != null && resolvedDraft.useBedroomCapacity !== draft.useBedroomCapacity),
        });
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [isAddon, addonUrl, home.id, home.units, version]);

  async function save(next: LongStayTermsDraft, rents: Record<string, number>) {
    if (!loaded || saving) return;
    setSaving(true);
    setError("");
    const body = longStayTermsForServer(next);
    // Smoking, visitors, quiet hours and monthly extras are set elsewhere: keep them.
    const terms = { ...body, residencyRules: { ...loaded.rules, ...body.residencyRules } };
    try {
      if (isAddon) {
        const addon = loaded.addon!;
        const rooms = addon.rooms ?? (addon.roomCode ? [{ roomCode: addon.roomCode, maxLeases: addon.maxLeases, monthlyRent: null }] : null);
        await apiClient.put(addonUrl, {
          terms, turnoverDays: addon.turnoverDays, monthlyPriority: addon.monthlyPriority,
          ...(rooms ? { rooms: rooms.map((room) => {
            const rent = rents[room.roomCode];
            return { ...room, monthlyRent: rent && rent !== next.monthlyRent ? rent : null };
          }) } : { roomCode: null, maxLeases: 1 }),
        });
      } else {
        const own = home.units.filter((unit) => unit.code);
        await apiClient.put(`/api/owner/long-stay/homes/${encodeURIComponent(home.key)}/terms`, {
          terms, ...(own.length ? { rents: own.length === 1 ? { [own[0].code!]: Number(next.monthlyRent) } : rents } : {}),
        });
      }
      onSaved();
    } catch (e: any) {
      setError(e?.response?.data?.error || "The terms could not be saved. Try again.");
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;
  if (!loaded) return createPortal(
    <div className="np-backdrop" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Monthly rent and terms" className="rounded-xl bg-white p-6 text-sm text-slate-800" onMouseDown={(event) => event.stopPropagation()}>
        {failed ? <div role="alert" className="flex flex-wrap items-center gap-3">The terms could not be loaded.<button type="button" className={quiet} onClick={() => setVersion((v) => v + 1)}>Try again</button><button type="button" className={quiet} onClick={onClose}>Close</button></div>
          : <span role="status">Loading your terms</span>}
      </div>
    </div>, document.body);
  const review = isAddon ? home.addonStatus === "APPROVED" : home.listingStatus === "APPROVED";
  return (
    <LongStayTermsDialog open value={loaded.draft} onClose={onClose} onSave={save} subtitle={home.title}
      occupancy={isAddon ? undefined : { capacity: loaded.bedroomCapacity }}
      units={home.units.filter((unit) => unit.code).map((unit) => ({ code: unit.code!, label: unit.label, rent: unit.monthlyRent ?? "" }))}
      live={{
        saving, error, occupancyChanged: loaded.occupancyChanged, saveLabel: review ? "Send for review" : "Save terms",
        note: !review ? "NoLSAF reviews these before tenants reserve." : isAddon ? "New tenants can reserve again once NoLSAF approves. Current leases keep their terms." : "Your listing goes offline until NoLSAF approves. Current leases keep their terms.",
        more: isAddon ? <button type="button" className="np-btn" disabled={saving} onClick={onMore}>Units and house rules</button> : <Link href={editHref} className="np-btn no-underline">Edit full listing</Link>,
      }} />
  );
}
