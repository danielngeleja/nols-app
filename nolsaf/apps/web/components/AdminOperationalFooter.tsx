"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, Headphones, RefreshCw, ScrollText } from "lucide-react";
import styles from "./admin-footer.module.css";

type HealthState = "checking" | "healthy" | "unavailable";
type ImpactSummary = {
  activeClients: number;
  impactedClients: number;
  healthyClients: number;
  attentionRequired: boolean;
};

const VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "0.1.0";

function getEnvironmentLabel() {
  const configured = process.env.NEXT_PUBLIC_APP_ENV?.trim();
  if (configured) return configured;
  if (typeof window === "undefined") return "Production";

  const hostname = window.location.hostname.toLowerCase();
  if (hostname === "localhost" || hostname === "127.0.0.1") return "Local";
  if (hostname.includes("staging") || hostname.includes("preview")) return "Staging";
  return "Production";
}

const quickLinks = [
  { href: "/admin/support", label: "Support", Icon: Headphones },
  { href: "/admin/management/audit-log", label: "Audit log", Icon: ScrollText },
] as const;

export default function AdminOperationalFooter() {
  const [health, setHealth] = useState<HealthState>("checking");
  const [environment, setEnvironment] = useState("Production");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [impact, setImpact] = useState<ImpactSummary | null>(null);
  const [impactUnavailable, setImpactUnavailable] = useState(false);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setHealth("unavailable");
      setLatencyMs(null);
      setLastCheckedAt(new Date());
      return;
    }

    const startedAt = performance.now();
    try {
      // Readiness verifies both the API process and database connectivity.
      const response = await fetch("/api/ready", {
        cache: "no-store",
        credentials: "include",
        signal,
      });
      if (!response.ok) throw new Error(`Readiness check failed: ${response.status}`);
      const payload = await response.json().catch(() => null);
      const ready = payload?.status === "ready" && payload?.checks?.database === "ok";
      setHealth(ready ? "healthy" : "unavailable");
      setLatencyMs(Math.max(1, Math.round(performance.now() - startedAt)));
      setLastCheckedAt(new Date());
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") {
        setHealth("unavailable");
        setLatencyMs(null);
        setLastCheckedAt(new Date());
      }
    }
  }, []);

  const checkImpact = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/observability/impact-summary", {
        cache: "no-store",
        credentials: "include",
        signal,
      });
      if (!response.ok) throw new Error(`Impact check failed: ${response.status}`);
      const payload = await response.json();
      setImpact({
        activeClients: Number(payload?.activeClients ?? 0),
        impactedClients: Number(payload?.impactedClients ?? 0),
        healthyClients: Number(payload?.healthyClients ?? 0),
        attentionRequired: Boolean(payload?.attentionRequired),
      });
      setImpactUnavailable(false);
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") setImpactUnavailable(true);
    }
  }, []);

  useEffect(() => {
    setEnvironment(getEnvironmentLabel());
    const controller = new AbortController();
    void checkHealth(controller.signal);
    void checkImpact(controller.signal);

    const healthInterval = window.setInterval(() => void checkHealth(), 60_000);
    const impactInterval = window.setInterval(() => void checkImpact(), 30_000);
    const onOnline = () => {
      setHealth("checking");
      void checkHealth();
      void checkImpact();
    };
    const onOffline = () => setHealth("unavailable");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      controller.abort();
      window.clearInterval(healthInterval);
      window.clearInterval(impactInterval);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [checkHealth, checkImpact]);

  const statusLabel = health === "healthy"
    ? "System ready"
    : health === "checking"
      ? "Checking systems"
      : "Connection issue";

  const checkedTime = lastCheckedAt?.toLocaleTimeString("en-GB", { timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", minute: "2-digit" });
  const statusTitle = health === "healthy"
    ? `API and database ready${latencyMs != null ? ` · ${latencyMs} ms` : ""}${checkedTime ? ` · checked ${checkedTime} EAT` : ""}`
    : health === "checking"
      ? "Checking API and database readiness"
      : `API or database is unavailable${checkedTime ? ` · checked ${checkedTime} EAT` : ""}`;

  const impactLabel = impactUnavailable
    ? "Impact unavailable"
    : !impact
      ? "Checking impact"
      : impact.attentionRequired
        ? `${impact.impactedClients} impacted`
        : "No impact";
  const impactDetail = impact && !impactUnavailable
    ? `${impact.activeClients} active now`
    : null;
  const impactTitle = impactUnavailable
    ? "Could not load client impact data"
    : !impact
      ? "Checking authenticated client impact"
      : impact.attentionRequired
        ? `${impact.impactedClients} authenticated client${impact.impactedClients === 1 ? " has" : "s have"} an open impact. ${impact.activeClients} client${impact.activeClients === 1 ? " is" : "s are"} active right now. Review required.`
        : impact.activeClients > 0
          ? `${impact.healthyClients} of ${impact.activeClients} active authenticated clients have no open impact.`
          : "No authenticated clients are currently active and no open impact requires attention.";

  const latencyText = latencyMs == null ? null : latencyMs < 1000 ? `${latencyMs} ms` : `${(latencyMs / 1000).toFixed(1)} s`;
  const recheck = () => {
    if (health === "checking") return;
    setHealth("checking");
    void checkHealth();
    void checkImpact();
  };

  const alert = Boolean(impact?.attentionRequired) && !impactUnavailable;

  return (
    <footer aria-label="Admin workspace status and resources" className={styles.foot}>
      <div className={styles.state} data-down={health === "unavailable" || undefined}>
        <Link href="/admin/observability" title={`${statusTitle} · Open observability`} aria-label={`${statusLabel}. ${statusTitle}. Open observability.`}>
          <span className={styles.light} data-state={health} aria-hidden />
          <b>{statusLabel}</b>
          {health === "healthy" && latencyText && latencyMs != null && <span className={styles.speed} data-slow={latencyMs >= 400 || undefined}>{latencyText}{latencyMs >= 400 ? " slow" : ""}</span>}
          {checkedTime && <span className={styles.time}>{checkedTime} EAT</span>}
        </Link>
        {/* aria-disabled, not disabled: browsers restore a native disabled state on
            reload, which made hydration mismatch the server HTML. */}
        <button type="button" onClick={recheck} aria-disabled={health === "checking"} aria-label="Check again" title="Check again" className={styles.check}><RefreshCw aria-hidden /></button>
      </div>

      <nav aria-label="Admin footer shortcuts" className={styles.links}>
        {quickLinks.map(({ href, label, Icon }) => (
          <Link key={href} href={href} title={label}><Icon aria-hidden /><span className={styles.word}>{label}</span></Link>
        ))}
        <Link href="/admin/observability" title={impactTitle} aria-label={`${impactLabel}. ${impactTitle}`} className={styles.impact} data-alert={alert || undefined}>
          <Activity aria-hidden />
          {alert ? <><b>{impact?.impactedClients}</b><span className={styles.word}>impacted</span></> : <span className={styles.word}>{impactLabel}</span>}
          {impactDetail && <span className={styles.word}>{impactDetail}</span>}
        </Link>
      </nav>

      <div className={styles.build}><span>{environment}</span><i aria-hidden /><em>v{VERSION}</em></div>
    </footer>
  );
}
