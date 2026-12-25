"use client";

/**
 * Security Centre data (docs/SECURITY_CENTRE_SPEC.md). Every call goes to
 * /api/admin/security, which re-checks access on the server; this file only
 * shapes the data for the screens.
 */
import { whileVisible } from "@/lib/whileVisible";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";

export type Severity = "P1" | "P2" | "P3";
export type IncidentRow = {
  escalated?: boolean;
  ref: string;
  ruleKey: string;
  ruleTitle: string;
  severity: Severity;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "FALSE_POSITIVE";
  subjectType: string;
  subjectLabel: string;
  firstSeenAt: string;
  lastSeenAt: string;
  eventCount: number;
  autoResponse: Record<string, unknown> | null;
  resolution: string | null;
};

export type Access = { canRead: boolean; canAct: boolean; interimAccess: boolean; activeAdmins: number | null; passkeyFresh: boolean };

export type SecurityPulse = {
  access: Access | null;
  open: Record<Severity, number> | null;
  loading: boolean;
  error: string | null;
  denied: boolean;
  refresh: () => void;
};

export const SecurityContext = createContext<SecurityPulse | null>(null);
export const useSecurity = () => {
  const ctx = useContext(SecurityContext);
  if (!ctx) throw new Error("useSecurity outside the Security Centre");
  return ctx;
};

const REFRESH_EVENT = "nolsaf:security-refresh";
export const refreshSecurity = () => window.dispatchEvent(new Event(REFRESH_EVENT));

export function apiError(err: any, fallback: string): string {
  const d = err?.response?.data;
  return String(d?.message || d?.error || fallback);
}

export function useSecurityPulse(): SecurityPulse {
  const [state, setState] = useState<Omit<SecurityPulse, "refresh">>({ access: null, open: null, loading: true, error: null, denied: false });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const [a, o] = await Promise.all([apiClient.get("/api/admin/security/access"), apiClient.get("/api/admin/security/overview")]);
      setState({ access: a.data, open: o.data.open, loading: false, error: null, denied: false });
    } catch (err: any) {
      const denied = err?.response?.status === 403;
      setState({ access: null, open: null, loading: false, denied, error: denied ? null : apiError(err, "The Security Centre could not load.") });
    }
  }, []);
  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(REFRESH_EVENT, on);
    const stop = whileVisible(load, 60_000);
    return () => {
      window.removeEventListener(REFRESH_EVENT, on);
      stop();
    };
  }, [load]);
  return { ...state, refresh: () => void load() };
}

/** Reload a screen when the workspace refresh button is pressed. */
export function useOnSecurityRefresh(load: () => void) {
  useEffect(() => {
    window.addEventListener(REFRESH_EVENT, load);
    return () => window.removeEventListener(REFRESH_EVENT, load);
  }, [load]);
}

const EAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const eat = (v: string | Date | null | undefined) => (v ? `${EAT.format(new Date(v))} EAT` : "never");

export function ago(v: string | Date | null | undefined, now = Date.now()) {
  if (!v) return "never";
  const s = Math.max(0, Math.round((now - new Date(v).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const SEVERITY_STYLE: Record<Severity, string> = {
  P1: "border-rose-300 bg-rose-600 text-white",
  P2: "border-amber-300 bg-amber-100 text-amber-900",
  P3: "border-neutral-200 bg-neutral-100 text-neutral-700",
};

export const STATUS_LABEL: Record<IncidentRow["status"], string> = {
  OPEN: "Open",
  ACKNOWLEDGED: "Acknowledged",
  RESOLVED: "Resolved",
  FALSE_POSITIVE: "False positive",
};

/** What the system already did on its own, in a few words. */
export function autoResponseText(r: Record<string, unknown> | null): string | null {
  if (!r) return null;
  if (r.failed) return `Automatic response failed: ${String(r.failed)}`;
  if (r.action === "ip_blocked") return `Blocked ${String(r.target)} until ${eat(String(r.until))}`;
  if (r.action === "sms_paused") return `Paused SMS codes for ${String(r.target).replace(/^prefix:/, "+").replace(/^ip:/, "")} until ${eat(String(r.until))}`;
  if (r.action === "sessions_revoked") return "Signed the user out everywhere";
  if (r.action === "step_up_required") return `Password alone refused for this account until ${eat(String(r.until))}`;
  if (r.action === "payouts_held") {
    const parts = [r.owner === "held" || r.owner === "already" ? "owner payouts" : null, r.sales === "held" || r.sales === "already" ? "sales withdrawals" : null].filter(Boolean);
    return parts.length ? `Held ${parts.join(" and ")} until a finance admin releases them` : "No payouts to hold";
  }
  return String(r.action ?? "Automatic response taken");
}
