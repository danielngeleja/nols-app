import { moneyJobDone, moneyJobFailed } from "../lib/moneyJobs.js";
import { alertOverdueOwnerClaims } from "../lib/ownerClaimTime.js";
import { reconcileStalePayouts } from "../services/payouts/reconciliation.js";
import { tellOwnersOfDelayedPayouts } from "../services/payouts/ownerPayoutNotices.js";

const DEFAULT_INTERVAL_MS = 5 * 60_000; // 5 minutes — reconciliation is a fallback, not the primary path (callbacks are)

export function startDisbursementReconciliationWorker({ intervalMs = DEFAULT_INTERVAL_MS }: { intervalMs?: number } = {}): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    // Its own try: a missed reminder must not stop the money check.
    try {
      const told = await alertOverdueOwnerClaims();
      if (told) console.log(`[owner-claims] claims past the target: alerted ${told}`);
    } catch (error) {
      console.error("[owner-claims] overdue alert failed", error);
    }
    try {
      const result = await reconcileStalePayouts();
      if (result.checked > 0) {
        console.log(
          `[disbursement-reconciliation] checked ${result.checked}, resolved ${result.resolved}, ` +
            `still pending ${result.stillPending}, amount mismatches ${result.mismatched}, errors ${result.errors}`
        );
      }
      await moneyJobDone("payout-reconciliation", result.errors ? `${result.errors} payout${result.errors === 1 ? "" : "s"} could not be checked` : null);
    } catch (error) {
      console.error("[disbursement-reconciliation] worker failed", error);
      await moneyJobFailed("payout-reconciliation", error);
    }
    // After the check above, so a transfer it just confirmed is not called late.
    try {
      const told = await tellOwnersOfDelayedPayouts();
      if (told) console.log(`[owner-payouts] delayed payouts told to their owners: ${told}`);
    } catch (error) {
      console.error("[owner-payouts] delay notice failed", error);
    } finally {
      running = false;
    }
  };
  void run();
  setInterval(() => void run(), intervalMs);
  console.log(`[disbursement-reconciliation] started, interval ${intervalMs / 1000}s`);
}
