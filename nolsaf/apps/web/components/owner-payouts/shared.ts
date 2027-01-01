"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import apiClient from "@/lib/apiClient";

/**
 * Shared vocabulary and data for the owner Payouts workspace
 * (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md). Every screen uses STAGES for its
 * wording, so one state is never described two ways. The stage itself is
 * computed by the API (ownerPayoutStage in services/payouts/release.ts).
 */

export type PayoutStage =
  | "UNLOCKING"
  | "WAITING"
  | "ON_HOLD"
  | "READY"
  | "PROCESSING"
  | "SENDING"
  | "UNDER_REVIEW"
  | "PAID"
  | "SETTLED"
  | "CANCELLED";

export type OwnerPayout = {
  bookingReference: string;
  invoiceReference: string;
  propertyTitle: string | null;
  guestName: string | null;
  checkIn: string;
  checkOut: string;
  amount: number | string | null;
  originalAmount?: number | string | null;
  readyAmount?: number;
  inProgressAmount?: number;
  paidAmount?: number;
  recoveryDeducted: number;
  currency: string;
  stage: PayoutStage;
  rule: "CHECKIN_CONFIRMED" | "CHECKIN_24H" | "CARD_CHECKOUT_24H" | string;
  releaseAt: string;
  availableAt: string | null;
  reason: string | null;
  releasedAt: string | null;
  paidAt: string | null;
};

/** One confirmed withdrawal as the API reports it (services/payouts/ownerWithdrawalView.ts). */
export type OwnerWithdrawalState = "PREPARING" | "CHECKING" | "SENDING" | "PAID" | "RETURNED";

export type OwnerWithdrawal = {
  reference: string;
  amount: number;
  currency: string;
  /** "vodacom ***846": provider key plus the last three digits. */
  destination: string;
  state: OwnerWithdrawalState;
  /** Released by the system, with no person in between. */
  automatic?: boolean;
  requestedAt: string | null;
  checkedAt: string | null;
  sendingAt: string | null;
  paidAt: string | null;
  returnedAt: string | null;
};

/** What is ready for one account. More than one only while a place hosts a sponsored event. */
export type OwnerBalance = {
  key: string; kind: "USUAL" | "EVENT"; ready: number; destination: string; holder: string; waitsUntil: string | null;
  places: Array<{ title: string; event: string; sponsor: string; until: string; /** The sponsor's account is not working, so the usual one is used. */ resting: boolean }>;
};

export const PROVIDER_NAMES: Record<string, string> = {
  vodacom: "M-Pesa",
  mpesa: "M-Pesa",
  airtel: "Airtel Money",
  yas: "Mixx by Yas",
  tigo: "Mixx by Yas",
  halotel: "HaloPesa",
  halopesa: "HaloPesa",
  azampesa: "AzamPesa",
};

/** "vodacom ***846" becomes "M-Pesa ***846". */
export function readableDestination(destination: string): string {
  const [provider, ...rest] = destination.split(" ");
  const name = PROVIDER_NAMES[provider.toLowerCase()] ?? provider;
  return [name, ...rest].join(" ");
}

/** wait: grey-green, held: orange, ready: green, moving: blue, done: quiet green, off: grey. */
export type StageTone = "wait" | "held" | "ready" | "moving" | "done" | "off";

export const STAGES: Record<PayoutStage, { label: string; tone: StageTone }> = {
  UNLOCKING: { label: "Being checked", tone: "wait" },
  WAITING: { label: "Waiting", tone: "wait" },
  ON_HOLD: { label: "On hold", tone: "held" },
  READY: { label: "Ready", tone: "ready" },
  PROCESSING: { label: "On its way", tone: "moving" },
  SENDING: { label: "On its way", tone: "moving" },
  UNDER_REVIEW: { label: "Under review", tone: "moving" },
  PAID: { label: "Paid", tone: "done" },
  SETTLED: { label: "Settled", tone: "off" },
  CANCELLED: { label: "Cancelled", tone: "off" },
};

export function formatTzs(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return `TZS ${Math.round(Number.isFinite(n) ? n : 0).toLocaleString("en-US")}`;
}

export function formatEat(iso: string | Date | null | undefined, withTime = true): string {
  if (!iso) return "";
  try {
    const text = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Dar_es_Salaam",
      day: "2-digit",
      month: "short",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : { year: "numeric" }),
    }).format(new Date(iso));
    return withTime ? `${text} EAT` : text;
  } catch {
    return String(iso);
  }
}

export function stayDates(checkIn: string, checkOut: string): string {
  const fmt = (d: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "2-digit", month: "short" }).format(new Date(d));
  return `${fmt(checkIn)} to ${fmt(checkOut)}`;
}

export function timeLeft(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return "any moment";
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (hours >= 48) return `in ${Math.floor(hours / 24)} days`;
  if (hours >= 1) return `in ${hours}h ${minutes}m`;
  return `in ${Math.max(1, minutes)}m`;
}

export function ruleLabel(rule: string): string {
  if (rule === "CHECKIN_CONFIRMED") return "After validated check-in and payout checks";
  if (rule === "CARD_CHECKOUT_24H") return "24h after checkout, because the guest paid by card";
  return "24h after check-in";
}

type ReleasesReply = {
  enabled: boolean; releases: OwnerPayout[]; withdrawals?: OwnerWithdrawal[]; balances?: OwnerBalance[]; recoveryDue?: number;
  dailyLimit?: number; dailyRemaining?: number; dailyResetAt?: string | null; withdrawalsPaused?: string | null;
};

/** How often an open page looks again while money is still moving. */
const LOOK_AGAIN_MS = 45_000;
/** And while a withdrawal is on its way, which the owner is likely watching. */
const WATCH_MS = 15_000;

/**
 * Loads the owner's payouts and keeps them fresh: again when the owner comes
 * back to the page, and quietly while money is moving. A failed refresh keeps
 * the last good figures, so a half-typed code is never thrown away.
 * `enabled` is false while payouts still go by invoice claim.
 */
export function useOwnerPayouts() {
  const [reply, setReply] = useState<ReleasesReply | null>(null);
  const [error, setError] = useState(false);

  const reload = useCallback(async () => {
    try {
      const { data } = await apiClient.get<ReleasesReply>("/api/owner/payouts/releases");
      setReply(data);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  const on = Boolean(reply?.enabled);
  const watching = on && Boolean(reply?.withdrawals?.some((w) => w.state === "PREPARING" || w.state === "SENDING"));
  const moving = on && Boolean(
    reply?.withdrawals?.some((w) => ["PREPARING", "CHECKING", "SENDING"].includes(w.state)) ||
    reply?.releases?.some((p) => ["UNLOCKING", "WAITING"].includes(p.stage)));

  useEffect(() => {
    void reload();
    const back = () => { if (document.visibilityState === "visible") void reload(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [reload]);

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, watching ? WATCH_MS : LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [moving, watching, reload]);

  return {
    payouts: useMemo(() => (on ? reply?.releases ?? [] : []), [on, reply]),
    withdrawals: useMemo(() => (on ? reply?.withdrawals ?? [] : []), [on, reply]),
    /** Empty while all the money goes to one account. */
    balances: useMemo(() => (on && (reply?.balances?.length ?? 0) > 1 ? reply!.balances! : []), [on, reply]),
    enabled: on,
    recoveryDue: on ? Number(reply?.recoveryDue ?? 0) : 0,
    dailyLimit: on ? Number(reply?.dailyLimit ?? 0) : 0,
    dailyRemaining: on ? Number(reply?.dailyRemaining ?? 0) : 0,
    dailyResetAt: on ? reply?.dailyResetAt ?? null : null,
    /** Set when withdrawing is paused for everyone; the balance is still true. */
    paused: on ? reply?.withdrawalsPaused ?? null : null,
    loading: !reply && !error,
    error: !reply && error,
    /** The last refresh failed; what is on screen may be a little old. */
    stale: Boolean(reply) && error,
    reload,
  };
}

/** One claim of the invoice flow, which pays stays that are not in the withdrawal flow. */
export type OwnerClaim = {
  id: number;
  invoiceReference?: string | null;
  invoiceNumber: string;
  status: string;
  issuedAt: string;
  paidAt?: string | null;
  netPayable: number | string;
  receiptNumber?: string | null;
  booking?: { property?: { title: string } };
};

/** Every claim in these states, page after page, or null when one page failed. */
export function useOwnerClaims(status: string) {
  const [claims, setClaims] = useState<OwnerClaim[] | null>(null);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const all: OwnerClaim[] = [];
      let beforeId: number | undefined;
      for (let page = 0; page < 10; page += 1) {
        const { data } = await apiClient.get<{ items: OwnerClaim[]; hasMore?: boolean; nextBeforeId?: number | null }>(
          "/api/owner/revenue/invoices", { params: { status, scope: "legacy", take: 200, ...(beforeId ? { beforeId } : {}) } });
        all.push(...(data.items ?? []));
        if (!data.hasMore || !data.nextBeforeId) break;
        beforeId = data.nextBeforeId;
      }
      setClaims(all.filter((claim) => String(claim.invoiceNumber || "").startsWith("OINV-")));
      setError(false);
    } catch {
      setError(true);
    }
  }, [status]);
  useEffect(() => { void reload(); }, [reload]);
  return { claims: claims ?? [], loading: !claims && !error, error: !claims && error, reload };
}

/** Re-renders every minute so countdowns stay current. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
