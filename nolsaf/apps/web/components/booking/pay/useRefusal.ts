"use client";

import { useRef } from "react";
import type { Trouble } from "@/lib/visitSteps";

/** Why the newest try to pay failed, as the server tells it (apps/api/src/lib/payRefusal.ts). */
export type Refusal = { at: string; reason: string; message: string };

/**
 * What the team is told. Someone's money stays their own business, so no money, a wrong PIN
 * and a bank's no are all one word there: refused.
 */
const TOLD: Record<string, Trouble> = { EXPIRED: "EXPIRED", CANCELLED: "CANCELLED", WAY_CLOSED: "WAY_CLOSED", SERVICE_DOWN: "SERVICE_DOWN", OTHER: "NOT_SENT" };

export function useRefusal() {
  const seen = useRef<string | null | undefined>(undefined), why = useRef<Trouble | null>(null);
  return {
    why,
    /** A request was turned down at once. */
    note: (answer: { reason?: string; error?: string } | null | undefined) => { why.current = answer?.reason ? TOLD[answer.reason] ?? "REFUSED" : answer?.error === "payment_method_unavailable" ? "WAY_CLOSED" : null; },
    /** A failure that happened since this page was opened, told once. An older one belongs to an older try. */
    fresh: (refusal: Refusal | null | undefined): Refusal | null => {
      const at = refusal?.at ?? null, before = seen.current;
      if (at !== null || before === undefined) seen.current = at;
      if (!refusal || before === undefined || at === before) return null;
      // The request did reach them, so a failure without a reason is still a refusal.
      why.current = refusal.reason === "OTHER" ? "REFUSED" : TOLD[refusal.reason] ?? "REFUSED";
      return refusal;
    },
  };
}
