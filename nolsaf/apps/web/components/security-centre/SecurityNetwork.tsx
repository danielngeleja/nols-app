"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Ban, MessageSquareOff, Plus, ShieldCheck } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, btn, field } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { apiError, eat, useOnSecurityRefresh } from "./securityApi";

type Entry = { target: string; until: number; reason: string; by: string; incidentRef?: string | null };
type Net = { blocks: Entry[]; smsPauses: Entry[]; maxMinutes: number };

const DURATIONS = [
  { minutes: 60, label: "1 hour" },
  { minutes: 360, label: "6 hours" },
  { minutes: 1440, label: "24 hours" },
  { minutes: 10080, label: "7 days" },
];
const by = (v: string) => (v.startsWith("rule:") ? `rule ${v.slice(5)}` : v.startsWith("admin:") ? "an admin" : v);
const smsLabel = (t: string) => (t.startsWith("prefix:") ? `Numbers starting +${t.slice(7)}` : t.startsWith("ip:") ? `Requests from ${t.slice(3)}` : t);

function EntryRow({ icon, title, e, onRemove, removeLabel }: { icon: React.ReactNode; title: string; e: Entry; onRemove: () => void; removeLabel: string }) {
  return (
    <li className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 first:border-t-0">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${e.by.startsWith("rule:") ? "bg-rose-50 text-rose-700" : "bg-neutral-100 text-neutral-600"}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate font-mono text-[12.5px] font-semibold text-neutral-900">{title}</p>
        <p className="m-0 truncate text-[11.5px] text-neutral-500" title={e.reason}>Until {eat(new Date(e.until))} · by {by(e.by)} · {e.reason}</p>
      </div>
      {e.incidentRef && <Link href={`/admin/security?incident=${encodeURIComponent(e.incidentRef)}`} className={btn}>Incident</Link>}
      <button type="button" className={btn} onClick={onRemove}>{removeLabel}</button>
    </li>
  );
}

export default function SecurityNetwork() {
  const [data, setData] = useState<Net | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"block" | "pause" | { kind: "unblock" | "resume"; target: string } | null>(null);
  const [target, setTarget] = useState("");
  const [minutes, setMinutes] = useState(60);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/network");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Network controls could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  const open = (kind: "block" | "pause") => {
    setTarget("");
    setMinutes(60);
    setDialog(kind);
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Loading network controls</Loading>;

  const removing = typeof dialog === "object" && dialog ? dialog : null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel
          title="Blocked addresses"
          hint="Every request from these is refused before sign-in. Blocks end on their own."
          action={<button type="button" className={btn} onClick={() => open("block")}><Plus className="h-4 w-4" />Block</button>}
          flush
        >
          {!data.blocks.length ? (
            <Empty icon={<ShieldCheck className="h-5 w-5" />} title="Nothing is blocked" />
          ) : (
            <ul className="m-0 list-none p-0">
              {data.blocks.map((e) => (
                <EntryRow key={e.target} icon={<Ban className="h-4 w-4" aria-hidden />} title={e.target} e={e} removeLabel="Unblock" onRemove={() => setDialog({ kind: "unblock", target: e.target })} />
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Text-message codes paused"
          hint="Sign-in codes by SMS stop for these; email codes keep working. Stops SMS pumping (R10)."
          action={<button type="button" className={btn} onClick={() => open("pause")}><Plus className="h-4 w-4" />Pause</button>}
          flush
        >
          {!data.smsPauses.length ? (
            <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No SMS codes are paused" />
          ) : (
            <ul className="m-0 list-none p-0">
              {data.smsPauses.map((e) => (
                <EntryRow key={e.target} icon={<MessageSquareOff className="h-4 w-4" aria-hidden />} title={smsLabel(e.target)} e={e} removeLabel="Resume" onRemove={() => setDialog({ kind: "resume", target: e.target })} />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <p className="m-0 text-[12px] text-neutral-500">
        Permanent admin access rules live on the <Link href="/admin/management/ip-allowlist" className="font-semibold text-[#02665e]">IP allowlist</Link> page.
      </p>

      <ActionDialog
        open={dialog === "block" || dialog === "pause"}
        onClose={() => setDialog(null)}
        danger
        title={dialog === "pause" ? "Pause text-message codes" : "Block an address"}
        description={dialog === "pause" ? "Give a country prefix such as 234, or one IP address." : "Give one IP address, or a range no wider than /16. Your own connection cannot be blocked."}
        confirmLabel={dialog === "pause" ? "Pause SMS codes" : "Block"}
        run={(reason) =>
          apiClient.post(dialog === "pause" ? "/api/admin/security/network/sms-pause" : "/api/admin/security/network/block", { target: target.trim(), minutes, reason })
        }
        onDone={() => void load()}
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label className="block text-[12px] font-semibold text-neutral-700">
            {dialog === "pause" ? "Prefix or IP" : "IP or range"}
            <input className={`${field} mt-1 font-mono`} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={dialog === "pause" ? "234" : "203.0.113.7"} autoComplete="off" spellCheck={false} />
          </label>
          <label className="block text-[12px] font-semibold text-neutral-700">
            For
            <select className={`${field} mt-1`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {DURATIONS.filter((d) => d.minutes <= data.maxMinutes).map((d) => <option key={d.minutes} value={d.minutes}>{d.label}</option>)}
            </select>
          </label>
        </div>
      </ActionDialog>

      <ActionDialog
        open={Boolean(removing)}
        onClose={() => setDialog(null)}
        title={removing?.kind === "resume" ? `Resume SMS codes: ${smsLabel(removing.target)}` : `Unblock ${removing?.target ?? ""}`}
        confirmLabel={removing?.kind === "resume" ? "Resume" : "Unblock"}
        run={(reason) => apiClient.post(removing?.kind === "resume" ? "/api/admin/security/network/sms-resume" : "/api/admin/security/network/unblock", { target: removing!.target, reason })}
        onDone={() => void load()}
      />
    </div>
  );
}
