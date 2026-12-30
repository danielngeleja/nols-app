"use client";

import { whileVisible } from "@/lib/whileVisible";
import { useCallback, useEffect, useState } from "react";
import { Popover } from "@headlessui/react";
import {
  ChevronUp,
  Database,
  RefreshCw,
  Server,
  Wifi,
} from "lucide-react";
import css from "./SystemHealthPopover.module.css";

type HealthState = "checking" | "healthy" | "unavailable";
type HealthSamples = {
  connection: boolean[];
  api: boolean[];
  database: boolean[];
};

const SAMPLE_LIMIT = 10;

type SystemHealthPopoverProps = {
  variant?: "light" | "dark";
  className?: string;
  /** Says the state in full and opens from the left edge, for bars with room. */
  wide?: boolean;
};

function appendSample(samples: boolean[], value: boolean) {
  return [...samples, value].slice(-SAMPLE_LIMIT);
}

function healthPercent(samples: boolean[]) {
  if (!samples.length) return null;
  return Math.round((samples.filter(Boolean).length / samples.length) * 100);
}

/** Green when every recent check passed, amber when some did, red when the last one failed. */
function toneOf(status: HealthState, percent: number | null) {
  if (status === "checking" || percent == null) return "wait";
  if (status === "unavailable") return "bad";
  return percent < 100 ? "some" : "good";
}

function latencyDescription(latencyMs: number | null, health: HealthState) {
  if (health === "checking") return "Checking";
  if (health !== "healthy" || latencyMs == null) return "Problem";
  if (latencyMs <= 300) return "Fast";
  if (latencyMs <= 800) return "Stable";
  return "Slow";
}

export default function SystemHealthPopover({
  variant = "light",
  className = "",
  wide = false,
}: SystemHealthPopoverProps) {
  const [health, setHealth] = useState<HealthState>("checking");
  const [api, setApi] = useState<HealthState>("checking");
  const [database, setDatabase] = useState<HealthState>("checking");
  const [online, setOnline] = useState(true);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [samples, setSamples] = useState<HealthSamples>({
    connection: [],
    api: [],
    database: [],
  });

  const recordSample = useCallback((connectionReady: boolean, apiReady: boolean, databaseReady: boolean) => {
    setSamples((current) => ({
      connection: appendSample(current.connection, connectionReady),
      api: appendSample(current.api, apiReady),
      database: appendSample(current.database, databaseReady),
    }));
  }, []);

  const checkHealth = useCallback(async (signal?: AbortSignal, manual = false) => {
    const browserOnline = typeof navigator === "undefined" || navigator.onLine;
    setOnline(browserOnline);
    if (manual) setRefreshing(true);

    if (!browserOnline) {
      setHealth("unavailable");
      setApi("unavailable");
      setDatabase("unavailable");
      setLatencyMs(null);
      setLastCheckedAt(new Date());
      setRefreshing(false);
      recordSample(false, false, false);
      return;
    }

    const startedAt = performance.now();
    try {
      const response = await fetch("/api/ready", {
        cache: "no-store",
        credentials: "include",
        signal,
      });
      const payload = await response.json().catch(() => null);
      const apiReady = response.ok && payload?.status === "ready";
      const databaseReady = apiReady && payload?.checks?.database === "ok";

      setHealth(apiReady && databaseReady ? "healthy" : "unavailable");
      setApi("healthy");
      setDatabase(databaseReady ? "healthy" : "unavailable");
      setLatencyMs(Math.max(1, Math.round(performance.now() - startedAt)));
      setLastCheckedAt(new Date());
      recordSample(true, true, databaseReady);
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") {
        setHealth("unavailable");
        setApi("unavailable");
        setDatabase("unavailable");
        setLatencyMs(null);
        setLastCheckedAt(new Date());
        recordSample(true, false, false);
      }
    } finally {
      setRefreshing(false);
    }
  }, [recordSample]);

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    const stop = whileVisible(checkHealth, 60_000);
    const onOnline = () => {
      setHealth("checking");
      setApi("checking");
      setDatabase("checking");
      setOnline(true);
      void checkHealth();
    };
    const onOffline = () => {
      setOnline(false);
      setHealth("unavailable");
      setApi("unavailable");
      setDatabase("unavailable");
      setLatencyMs(null);
      setLastCheckedAt(new Date());
      recordSample(false, false, false);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      controller.abort();
      stop();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [checkHealth, recordSample]);

  const performanceDegraded = health === "healthy" && latencyMs != null && latencyMs > 800;
  const statusLabel =
    health === "healthy"
      ? performanceDegraded ? "Systems slow" : "Systems ok"
      : health === "checking"
        ? "Checking"
        : "Connection issue";
  // One short word on the button so it never wraps on a phone; the full
  // sentence stays in the accessible label and the details panel.
  const shortLabel =
    health === "healthy"
      ? performanceDegraded ? "Slow" : "Ok"
      : health === "checking"
        ? "Checking"
        : "Poor";
  const buttonState = health === "healthy" ? (performanceDegraded ? "some" : "good") : health === "checking" ? "wait" : "bad";
  const checkedTime = lastCheckedAt?.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
  const runs = samples.connection.map((ok, i) => ok && Boolean(samples.api[i]) && Boolean(samples.database[i]));
  const stops = [
    { Icon: Wifi, label: "You", status: online ? "healthy" as const : "unavailable" as const, percent: healthPercent(samples.connection) },
    { Icon: Server, label: "NoLSAF", status: api, percent: healthPercent(samples.api) },
    { Icon: Database, label: "Records", status: database, percent: healthPercent(samples.database) },
  ];

  return (
    <Popover className={`${css.root} ${className}`}>
      <Popover.Button type="button" className={css.button} data-dark={variant === "dark" || undefined} data-state={buttonState} aria-label={`${statusLabel}. Open system health details.`}>
        <i aria-hidden />
        {wide ? <>
          <span className={css.long}>{{ good: "Everything is working", some: "Working, but slow", wait: "Checking", bad: "Connection problem" }[buttonState]}</span>
          <span className={css.short}>{{ good: "Working", some: "Slow", wait: "Checking", bad: "Problem" }[buttonState]}</span>
        </> : <span>{shortLabel}</span>}
        <ChevronUp aria-hidden />
      </Popover.Button>
      <Popover.Panel className={css.panel} data-left={wide || undefined}>
        <header>
          <div>
            <strong data-state={buttonState}>{latencyDescription(latencyMs, health)}</strong>
            <p>{latencyMs == null ? "NoLSAF did not answer" : <>NoLSAF answered in <b>{latencyMs.toLocaleString("en-US")} ms</b></>}</p>
          </div>
          <button type="button" onClick={() => void checkHealth(undefined, true)} disabled={refreshing} aria-label="Check again"><RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden /></button>
        </header>
        <ol>
          {stops.map(({ Icon, label, status, percent }) => (
            <li key={label} data-state={toneOf(status, percent)}><span aria-hidden><Icon /></span><b>{label}</b><small>{percent == null ? "Checking" : status === "unavailable" ? "No answer" : `${percent}%`}</small></li>
          ))}
        </ol>
        <footer>
          <span role="img" aria-label={`${runs.filter(Boolean).length} of the last ${runs.length} checks passed`}>{Array.from({ length: SAMPLE_LIMIT }, (_, i) => <i key={i} data-state={runs[i] === undefined ? undefined : runs[i] ? "good" : "bad"} />)}</span>
          <small>{checkedTime ? `Checked ${checkedTime} EAT` : "Checking now"}</small>
        </footer>
      </Popover.Panel>
    </Popover>
  );
}
