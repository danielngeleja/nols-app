"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Lock, ShieldCheck, Unlock } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, btn } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { SeverityBadge } from "./SecurityIncidents";
import { STATUS_LABEL, ago, apiError, eat, useOnSecurityRefresh, type IncidentRow } from "./securityApi";

type Locked = { identifier: string; lockedForSeconds: number };
type AtRisk = IncidentRow & { userId: number | null };

const minutes = (s: number) => (s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`);

export default function SecurityAccounts() {
  const [data, setData] = useState<{ locked: Locked[]; atRisk: AtRisk[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unlock, setUnlock] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/accounts");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Accounts at risk could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Loading accounts</Loading>;

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Panel title="Targeted and in a takeover window" hint="Open incidents from rules R2, R3, R4 and R8 about one account." flush>
        {!data.atRisk.length ? (
          <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No account is under attack right now" />
        ) : (
          <ul className="m-0 list-none p-0">
            {data.atRisk.map((i) => (
              <li key={i.ref} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 first:border-t-0">
                <SeverityBadge s={i.severity} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[13px] font-semibold text-neutral-900">{i.ruleTitle}</p>
                  <p className="m-0 truncate font-mono text-[11.5px] text-neutral-500">{i.subjectLabel} · {i.eventCount} events · {ago(i.lastSeenAt)} · {STATUS_LABEL[i.status]}</p>
                </div>
                <Link href={`/admin/security?incident=${encodeURIComponent(i.ref)}`} className={btn}>Open</Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Locked sign-ins" hint="Locked after too many wrong passwords. The lock ends on its own; unlock only when you know it was the owner." flush>
        {!data.locked.length ? (
          <Empty icon={<Lock className="h-5 w-5" />} title="No sign-in is locked" />
        ) : (
          <ul className="m-0 list-none p-0">
            {data.locked.map((l) => (
              <li key={l.identifier} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 first:border-t-0">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-rose-50 text-rose-700"><Lock className="h-4 w-4" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate font-mono text-[12.5px] text-neutral-900">{l.identifier}</p>
                  <p className="m-0 text-[11.5px] text-neutral-500" title={eat(new Date(Date.now() + l.lockedForSeconds * 1000))}>Unlocks by itself in {minutes(l.lockedForSeconds)}</p>
                </div>
                <button type="button" className={btn} onClick={() => setUnlock(l.identifier)}><Unlock className="h-4 w-4" />Unlock</button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ActionDialog
        open={Boolean(unlock)}
        onClose={() => setUnlock(null)}
        title="Unlock this sign-in"
        description={<>Clears the failed sign-in lock for <span className="font-mono">{unlock}</span>. If the attempts came from someone else, they can start guessing again.</>}
        confirmLabel="Unlock"
        run={(reason) => apiClient.post("/api/admin/security/accounts/unlock", { identifier: unlock, reason })}
        onDone={() => void load()}
      />
    </div>
  );
}
