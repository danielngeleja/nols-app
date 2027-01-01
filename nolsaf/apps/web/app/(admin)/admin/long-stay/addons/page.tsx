"use client";

/**
 * Monthly add-ons on nightly listings (docs/LONG_STAY_RENTALS.md section 16):
 * the queue only. Each add-on is reviewed on its nightly property in
 * Properties, Previews, where the long-stay review shows it with the terms,
 * money, lease, inspection and the add-on decision. Approving puts it on sale
 * (needs LONG_STAY_OPEN); pausing stops new reservations and never touches
 * running leases or the nightly listing.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, Inbox, Pause } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesCard, { Dot, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";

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

const STATUS: Record<Status, { label: string; tone?: "good" | "held" | "bad" }> = {
  DRAFT: { label: "Draft" }, PENDING: { label: "Waiting", tone: "held" }, APPROVED: { label: "On sale", tone: "good" }, PAUSED: { label: "Paused" }, REJECTED: { label: "Rejected", tone: "bad" },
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
  const looked = useRef(Boolean(target));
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

  const count = (key: Status) => data?.counts?.[key] ?? 0;
  const pending = count("PENDING"), selling = count("APPROVED"), paused = count("PAUSED");
  const rows = data?.items ?? [];
  // Nothing waits: open on everything instead of an empty list.
  useEffect(() => {
    if (!data || looked.current) return;
    looked.current = true;
    if (!pending && Object.values(data.counts ?? {}).some((n) => n > 0)) setView("ALL");
  }, [data, pending]);
  const next = rows.find((r) => r.status === "PENDING" && reviewHref(r));

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Monthly add-ons" says="Nightly listings that also rent a room or the whole place by the month." onRefresh={() => setVersion((v) => v + 1)} loading={loading}>
        <Note text={error} bad onClose={() => setError("")} />
        <SalesLead label="Waiting for a decision" big={!data ? "Counting" : pending ? `${pending} to decide` : "Nothing waits"}
          says={!data ? "One moment." : `${selling} on sale${paused ? `, ${paused} paused` : ""}.`}>
          {next ? <Link href={reviewHref(next) as string} className={pay.go}>Review {pending > 1 ? "the next one" : "it"}<ArrowRight aria-hidden /></Link> : null}
        </SalesLead>
        <MoneyLine<View> label="Where every add-on stands" open={view === "ALL" || !count(view) ? null : view} onOpen={(key) => setView(key ?? "ALL")} stops={[
          { key: "PENDING", label: "Waiting", Icon: Inbox, amount: pending, count: pending, held: true },
          { key: "APPROVED", label: "On sale", Icon: CheckCircle2, amount: selling, count: selling, strong: true },
          { key: "PAUSED", label: "Paused", Icon: Pause, amount: paused, count: paused, tone: "idle" },
        ]} />

        <section className={pay.part} aria-label="Add-ons" aria-busy={loading}>
          <div className={css.bar}>
            <h2>{view === "ALL" ? "Every add-on" : STATUS[view].label}</h2><span>{rows.length}</span>
            {view !== "ALL" ? <button type="button" onClick={() => setView("ALL")}>Show every add-on</button> : null}
          </div>
          {loading && !rows.length ? <Waiting label="Loading add-ons" /> : !rows.length ? (
            <p className={css.empty}><b>{view === "PENDING" ? "No add-ons waiting" : "Nothing here yet"}</b>An add-on shows here once an owner sends it to NoLSAF.</p>
          ) : (
            <div className={css.scroll} data-sheet>
              <table>
                <thead><tr><th>Listing</th><th>Owner</th><th>Let by the month</th><th data-num>Rent a month</th><th data-num>Leases</th><th>Status</th><th>Since</th></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const href = reviewHref(r);
                    return (
                      <tr key={r.ref} data-open-row={href ? "" : undefined} onClick={href ? () => router.push(href) : undefined}>
                        <td data-wide>{href ? <Link href={href} onClick={(e) => e.stopPropagation()}>{r.title || "Listing"}</Link> : <b>{r.title || "Listing"}</b>}<small>{[readable(r.type), r.area].filter(Boolean).join(", ")}</small></td>
                        <td data-name="Owner">{r.owner || "Owner"}</td>
                        <td data-name="Let by the month">{roomLabel(r)}</td>
                        <td data-num data-name="Rent a month"><b>{r.terms ? money(r.terms.monthlyRent, r.terms.currency) : "Not set"}</b></td>
                        <td data-num data-name="Leases">{r.runningLeases}</td>
                        <td data-name="Status"><Dot tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Dot></td>
                        <td data-name="Since">{since(r.updatedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </SalesCard>
    </div>
  );
}
