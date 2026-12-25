"use client";

import { useRouter } from "next/navigation";
import { btn } from "@/components/events/admin/ui";
import { eat } from "./securityApi";

export type Timeline = {
  matchedBy: "account" | "ip";
  ips: string[];
  accounts: Array<{ id: number; label: string; role: string; suspended: boolean }>;
  entries: Array<{ at: string; title: string; ip: string | null; sameIp: boolean; failed: boolean; accountId: number }>;
};

/** What the accounts around an incident did, oldest first, with matching addresses marked. */
export default function IncidentTimeline({ timeline }: { timeline: Timeline }) {
  const router = useRouter();
  const { accounts, entries, ips } = timeline;
  const byIp = timeline.matchedBy === "ip";
  const several = accounts.length > 1;
  const open = (id: number) => {
    // The lookup travels in storage, never in the address bar.
    try { sessionStorage.setItem("security:lookup", String(id)); } catch { /* storage blocked */ }
    router.push("/admin/security/sessions");
  };

  return (
    <section className="mt-4 rounded-md border border-solid border-neutral-200 text-[12.5px]">
      <header className="border-0 border-b border-solid border-neutral-100 px-3 py-2.5">
        <h3 className="m-0 text-[13px] font-semibold text-neutral-900">{byIp ? "Accounts seen on the same IP" : "What this account did"}</h3>
        {byIp && <p className="m-0 mt-0.5 text-[11.5px] text-neutral-500">A shared IP is a clue, not proof. Many people can use one mobile network address.</p>}
        {ips.length > 0 && (
          <p className="m-0 mt-1.5 flex flex-wrap gap-1.5">
            {ips.map((ip) => <span key={ip} className="break-all rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-800">{ip}</span>)}
          </p>
        )}
      </header>
      {!accounts.length ? (
        <p className="m-0 px-3 py-3 text-neutral-500">{byIp ? "No account used these addresses around that time." : "This account no longer exists."}</p>
      ) : (
        <>
          <ul className="m-0 list-none p-0">
            {accounts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 border-0 border-b border-solid border-neutral-100 px-3 py-2">
                <p className="m-0 min-w-0 flex-1 truncate font-semibold text-neutral-900">{a.label} <span className="font-normal text-neutral-500">{a.role}{a.suspended ? " · suspended" : ""}</span></p>
                <button type="button" className={btn} onClick={() => open(a.id)}>Open account</button>
              </li>
            ))}
          </ul>
          <ol className="m-0 max-h-80 list-none overflow-y-auto p-0">
            {entries.map((e, i) => (
              <li key={i} className={`flex items-start gap-3 border-0 border-t border-solid border-neutral-100 px-3 py-2 first:border-t-0 ${e.sameIp ? "bg-amber-50" : ""}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${e.failed ? "bg-rose-500" : e.sameIp ? "bg-amber-500" : "bg-neutral-300"}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="m-0 font-semibold text-neutral-900">{e.title}</p>
                  <p className="m-0 break-words text-[11.5px] text-neutral-500">
                    {several ? `${accounts.find((a) => a.id === e.accountId)?.label ?? ""} · ` : ""}
                    {e.ip ? <span className="font-mono">{e.ip}</span> : "No IP recorded"}{e.sameIp ? " · same IP as the incident" : ""}
                  </p>
                </div>
                <time dateTime={e.at} className="shrink-0 text-[11.5px] text-neutral-500">{eat(e.at)}</time>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
