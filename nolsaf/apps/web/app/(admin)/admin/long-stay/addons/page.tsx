"use client";

/**
 * Monthly add-ons on nightly listings (docs/LONG_STAY_RENTALS.md section 16):
 * the queue only. Each add-on is reviewed on its nightly property in
 * Properties, Previews, where the long-stay review shows it with the terms,
 * money, lease, inspection and the add-on decision. Approving puts it on sale
 * (needs LONG_STAY_OPEN); pausing stops new reservations and never touches
 * running leases or the nightly listing.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Eye, Inbox, KeyRound, Loader2, Pause } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesAdminHeader from "@/components/admin/sales/SalesAdminHeader";

type Status = "DRAFT" | "PENDING" | "APPROVED" | "PAUSED" | "REJECTED";
type View = "PENDING" | "APPROVED" | "PAUSED" | "ALL";
type Item = {
  ref: string;
  previewRef: string | null;
  title: string | null;
  type: string | null;
  area: string;
  owner: string | null;
  room: { code: string; label: string; rooms: number } | null;
  runningLeases: number;
  updatedAt: string;
  status: Status;
  roomCode: string | null;
  maxLeases: number;
  terms: { monthlyRent: number; currency: string } | null;
};
type Payload = { counts: Record<string, number>; items: Item[] };

const STATUS: Record<Status, { label: string; tone: string }> = {
  DRAFT: { label: "Draft", tone: "bg-slate-100 text-slate-700" },
  PENDING: { label: "Waiting", tone: "bg-amber-50 text-amber-900" },
  APPROVED: { label: "On sale", tone: "bg-emerald-50 text-emerald-800" },
  PAUSED: { label: "Paused", tone: "bg-slate-100 text-slate-700" },
  REJECTED: { label: "Sent back", tone: "bg-red-50 text-red-700" },
};

function money(value: number, currency: string) {
  return `${currency} ${Number(value).toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}
function since(iso: string) {
  const hours = Math.max(0, (Date.now() - new Date(iso).getTime()) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${Math.floor(hours)} h`;
  return `${Math.floor(hours / 24)} d`;
}
function readable(value: string | null) {
  if (!value) return "";
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
function roomLabel(item: Item) {
  if (!item.roomCode) return "The whole place";
  const label = item.room?.label || item.roomCode;
  return item.maxLeases > 1 ? `${label}, up to ${item.maxLeases} at once` : label;
}
const reviewHref = (item: Item) => (item.previewRef ? `/admin/properties/previews?previewId=${encodeURIComponent(item.previewRef)}` : null);

export default function LongStayAddonsPage() {
  const router = useRouter();
  // Older notifications link here with ?ref=: send them on to the property.
  const target = useSearchParams()?.get("ref") ?? null;
  const [view, setView] = useState<View>(target ? "ALL" : "PENDING");
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void apiClient.get<Payload>("/api/admin/long-stay/addons", { params: { status: view }, signal: controller.signal })
      .then(({ data: result }) => { if (!controller.signal.aborted) { setData(result); setError(""); } })
      .catch((e) => { if (!controller.signal.aborted) setError(e?.response?.data?.error || "Could not load monthly add-ons."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, version]);

  useEffect(() => {
    if (!target || !data) return;
    const href = data.items.map((r) => (r.ref === target ? reviewHref(r) : null)).find(Boolean);
    if (href) router.replace(href);
  }, [target, data, router]);

  const pending = data?.counts?.PENDING ?? 0;
  const rows = data?.items ?? [];

  return (
    <div id="ls-addons" className="w-full">
      <style>{`#ls-addons, #ls-addons * { box-sizing: border-box; }`}</style>
      <SalesAdminHeader<View>
        kicker="Long stays"
        title="Monthly add-ons"
        description="Live nightly listings that also rent a room or the whole place by the month. Open one to review it on its property."
        metrics={[
          { label: "Waiting for a decision", value: data ? pending : "-", tone: pending ? "warn" : "default" },
          { label: "On sale", value: data ? data.counts?.APPROVED ?? 0 : "-" },
        ]}
        onRefresh={() => setVersion((v) => v + 1)}
        loading={loading}
        tabs={[
          { key: "PENDING", label: "Waiting", Icon: Inbox, count: pending || undefined },
          { key: "APPROVED", label: "On sale", Icon: CheckCircle2 },
          { key: "PAUSED", label: "Paused", Icon: Pause },
          { key: "ALL", label: "All", Icon: KeyRound },
        ]}
        activeTab={view}
        onTab={(next) => { if (next !== view) setView(next); }}
      />

      <section aria-busy={loading} className="mt-3 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
        {loading && !data ? (
          <p role="status" className="m-0 flex min-h-32 items-center justify-center gap-2 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" aria-hidden />Loading add-ons</p>
        ) : error ? (
          <p role="alert" className="m-0 px-4 py-6 text-sm text-red-700">{error}</p>
        ) : rows.length === 0 ? (
          <p className="m-0 px-4 py-10 text-center text-sm text-slate-500">{view === "PENDING" ? "No add-ons waiting." : "Nothing here yet."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Listing</th>
                  <th className="px-4 py-2.5 font-semibold">Owner</th>
                  <th className="px-4 py-2.5 font-semibold">Let by the month</th>
                  <th className="px-4 py-2.5 font-semibold">Rent</th>
                  <th className="px-4 py-2.5 font-semibold">Leases</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Since</th>
                  <th className="w-14 px-4 py-2.5"><span className="sr-only">Review</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const href = reviewHref(r);
                  return (
                    <tr key={r.ref} className="border-0 border-t border-solid border-slate-100 align-middle hover:bg-slate-50/70">
                      <td className="max-w-[240px] px-4 py-3">
                        <p className="m-0 truncate font-semibold text-slate-900">{r.title || "Listing"}</p>
                        <p className="m-0 truncate text-xs text-slate-500">{[readable(r.type), r.area].filter(Boolean).join(" · ")}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-800">{r.owner || "Owner"}</td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-slate-700">{roomLabel(r)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums text-slate-900">{r.terms ? money(r.terms.monthlyRent, r.terms.currency) : "-"}</td>
                      <td className="px-4 py-3 tabular-nums text-slate-700">{r.runningLeases}</td>
                      <td className="px-4 py-3"><span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span></td>
                      <td className={`whitespace-nowrap px-4 py-3 tabular-nums ${r.status === "PENDING" ? "font-semibold text-amber-800" : "text-slate-500"}`}>{since(r.updatedAt)}</td>
                      <td className="px-4 py-3 text-right">
                        {href ? (
                          <Link href={href} aria-label={`Review the add-on for ${r.title || "this listing"}`} title="Review on the property"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-500 no-underline hover:border-[#02665e]/40 hover:bg-[#02665e]/5 hover:text-[#02665e]">
                            <Eye className="size-4" aria-hidden />
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
