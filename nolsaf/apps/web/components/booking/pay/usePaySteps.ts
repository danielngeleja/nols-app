"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { noteAct, type Trouble } from "@/lib/visitSteps";
import type { PaymentStatus } from "./methods";

/**
 * Notes how a payment went, so the team sees where paying fails. `refused` is the card's bank saying no,
 * `why` is the reason the server gave; any other failure is a request that never left. `excused` is no failure: an account or a short wait was asked for.
 */
export function usePaySteps(status: PaymentStatus, { refused, why, excused, gone = false }: { refused: boolean; why: MutableRefObject<Trouble | null>; excused: boolean; gone?: boolean }): void {
  const before = useRef<PaymentStatus>("idle");
  useEffect(() => {
    const was = before.current;
    before.current = status;
    if (status === was) return;
    if (status === "pending") noteAct("TRY");
    else if (status === "timeout") noteAct("TROUBLE", "NO_ANSWER");
    else if (status === "failed" && !excused) noteAct("TROUBLE", why.current ?? (refused && was === "idle" ? "REFUSED" : "NOT_SENT"));
    // A paid booking that is only looked at again is not a payment.
    else if (status === "success" && was !== "idle") noteAct("PAID");
    if (status !== "failed") why.current = null;
    // What was true when the payment ended is what counts, so only a new status is noted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  useEffect(() => { if (gone) noteAct("TROUBLE", "ROOM_GONE"); }, [gone]);
}
