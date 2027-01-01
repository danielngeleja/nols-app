"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * A step the server refused until the finance code is given. apiClient opens the code window by
 * itself; this keeps the step and runs it once the code is right.
 */
export function useFinanceRetry() {
  const waiting = useRef<(() => void) | null>(null);
  useEffect(() => {
    const go = () => { const next = waiting.current; waiting.current = null; next?.(); };
    window.addEventListener("finance-grant-granted", go);
    return () => window.removeEventListener("finance-grant-granted", go);
  }, []);
  /** True when the refusal was only about the finance code, and `again` is kept for later. */
  const keep = useCallback((cause: unknown, again: () => void) => {
    const asked = Boolean((cause as { response?: { data?: { require2fa?: boolean } } })?.response?.data?.require2fa);
    waiting.current = asked ? again : null;
    return asked;
  }, []);
  const drop = useCallback(() => { waiting.current = null; }, []);
  return { keep, drop };
}
