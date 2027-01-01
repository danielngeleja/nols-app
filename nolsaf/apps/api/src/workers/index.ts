import type { Server as SocketServer } from "socket.io";
import { startEventHireRequestsWorker } from "./eventHireRequests.js";
import { startExpireGroupBookingDeposits } from "./expireGroupBookingDeposits.js";
import { startLongStayPaymentsWorker } from "./longStayPayments.js";
import { startCloseUnpaidPastGroupStays } from "./closeUnpaidPastGroupStays.js";
import { startExpireAgentHoldsWorker } from "./expireAgentHolds.js";
import { startExpireStaleBookings } from "./expireStaleBookings.js";
import { startOwnerBusinessLicenceExpiryReminders } from "./ownerBusinessLicenceExpiryReminders.js";
import { startDriverLicenceExpiryReminders } from "./driverLicenceExpiryReminders.js";
import { startTransportAutoDispatch } from "./transportAutoDispatch.js";
import { setLeadershipLostHandler, startLeaderElection } from "./leaderLock.js";
import { startLifecycleHealthWorker } from "./lifecycleHealth.js";
import { startGuestSmsCampaignWorker } from "./guestSmsCampaigns.js";
import { startUserMessagesWorker } from "./userMessages.js";
import { startNewsletterWorker } from "./newsletter.js";
import { startVisitStepsWorker } from "./visitSteps.js";
import { startDailyOccupiedHousekeepingWorker } from "./dailyOccupiedHousekeeping.js";
import { startNrmsDunningWorker } from "./nrmsDunning.js";
import { startNrmsFiscalDeliveryWorker } from "./nrmsFiscalDelivery.js";
import { startNrmsPaymentReconcileAlertWorker } from "./nrmsPaymentReconcileAlert.js";
import { startNrmsIntegritySignalsWorker } from "./nrmsIntegritySignals.js";
import { startNrmsRetentionWorker } from "./nrmsRetention.js";
import { startNrmsUsageAccrualWorker } from "./nrmsUsageAccrual.js";
import { startNrmsGuestAutomationWorker } from "./nrmsGuestAutomation.js";
import { startNrmsMetaMessagingWorker } from "./nrmsMetaMessaging.js";
import { startNrmsStockDigestWorker } from "./nrmsStockDigest.js";
import { startBookingComReservationSyncWorker } from "../lib/channels/bookingComReservationSync.js";
import { startBookingComOutboundDeliveryWorker } from "../lib/channels/bookingComDelivery.js";
import { startChannelOperationsWorker } from "../lib/channels/channelOperations.js";
import { startIcalCalendarSyncWorker } from "../lib/channels/icalSync.js";
import { startExpediaReservationSyncWorker } from "../lib/channels/expediaReservationSync.js";
import { startExpediaOutboundDeliveryWorker } from "../lib/channels/expediaDelivery.js";
import { startSalesCommissionLifecycleWorker } from "./salesCommissionLifecycle.js";
import { startNrmsInquiryFollowUpWorker } from "./nrmsInquiryFollowUps.js";
import { startSalesLeadReminderWorker } from "./salesLeadReminders.js";
import { startSalesEventNeedsWorker } from "./salesEventNeeds.js";
import { startEventEntriesWorker } from "./eventEntries.js";
import { startEventRoutesWorker } from "./eventRoutes.js";
import { startSalesHomeRequestsWorker } from "./salesHomeRequests.js";
import { startAuditRetentionWorker } from "./auditRetention.js";
import { startAdminNotificationRetentionWorker } from "../lib/adminNotificationRetention.js";
import { startTravellerTripReminders } from "./travellerTripReminders.js";
import { startStayReviewPromptWorker } from "../lib/stayReviews.js";
import { startDisbursementReconciliationWorker } from "./reconcileProcessingDisbursements.js";
import { startUnsettledPaymentReconciliationWorker } from "./reconcileUnsettledPayments.js";
import { startDisbursementBatchWorker } from "./processAuthorizedBatches.js";
import { disbursementSendingEnabled } from "../services/payouts/senderSwitch.js";
import { startPayoutReleaseWorker } from "./payoutRelease.js";
import { startGuestCodeRequestReminders } from "./guestCodeRequestReminders.js";
import { startTwigaAutoResolveWorker } from "./twigaAutoResolve.js";
import { startFinalizeTourCompletionWorker } from "./finalizeTourCompletion.js";
import { startMobilePushWorker } from "./mobilePush.js";
import { startBookingPaymentNoResultWorker } from "../lib/bookingPaymentAttempt.js";
import { startSecurityRulesWorker } from "./securityRules.js";
import { startAuditChainWorker } from "./auditChain.js";
import { backgroundWorkersAllowed, startMoneyJobWatch } from "../lib/moneyJobs.js";

/**
 * Decide whether this process is *allowed* to run background workers.
 *
 * Policy:
 *   - tests:        always OFF (never run timers, especially the destructive
 *                   stale-booking expiry, during the test suite).
 *   - explicit env: RUN_BACKGROUND_WORKERS, if set, always wins (true/false).
 *                   This is the manual kill-switch / force-on override.
 *   - default:      ON in production, OFF everywhere else. This means a normal
 *                   production deploy runs the workers WITHOUT needing any AWS
 *                   env var, while a developer's machine never runs them by
 *                   accident. Duplicate safety across instances is handled by
 *                   the distributed lease in startLeaderElection().
 */
const shouldRunBackgroundWorkers = backgroundWorkersAllowed;

export function startBackgroundWorkers(io: SocketServer): void {
  if (!shouldRunBackgroundWorkers()) {
    if (process.env.NODE_ENV !== "test") {
      console.log(
        "[workers] Background workers disabled for this process (set RUN_BACKGROUND_WORKERS=true to force-enable)."
      );
    }
    return;
  }

  // Every process watches the money jobs, also when no process holds the lease.
  startMoneyJobWatch();

  // Timers and in-flight work cannot safely continue after the lease expires.
  // Process exit is the fencing boundary; the supervisor restarts a clean web
  // instance while another process may acquire worker leadership.
  setLeadershipLostHandler((reason) => {
    console.error(`[workers] Stopping process after leadership loss: ${reason}`);
    process.exit(1);
  });

  // This process is allowed to run workers, but only ONE process may actually
  // run them. The distributed lease decides — every instance can attempt this,
  // and exactly one wins, so we're safe on a single instance, under
  // auto-scaling, and during rolling deploys without any AWS configuration.
  startLeaderElection(
    () => {
      console.log("[workers] Background workers enabled for this process (worker lease acquired).");

      // Kill-switch for outgoing AzamPay disbursements.
      // DISBURSEMENTS_ENABLED=false keeps the batch sender dark; ledger's
      // submitToAzamPay also enforces it for manual retries. The
      // reconciliation worker below is intentionally NOT gated: it is a cheap
      // no-op when nothing is in flight, and leaving it on means this flag can
      // never strand an already-submitted payout. Unset or set to "true" (the
      // default) once the disbursement keys are in place.
      const disbursementSenderEnabled = disbursementSendingEnabled();
      if (!disbursementSenderEnabled) {
        console.log("[workers] Disbursement batch sender DISABLED (DISBURSEMENTS_ENABLED=false).");
      }

      // Auto-assign near-term paid transport bookings. If no driver is assigned
      // within the grace window, the trip will later become claimable.
      startTransportAutoDispatch({ io });
      startOwnerBusinessLicenceExpiryReminders({ io });
      // Approved drivers and admins hear 14 days before a driving licence runs out, and when it has.
      startDriverLicenceExpiryReminders({ io });
      startTravellerTripReminders({ io });
      // "How was your stay?" for stays that ended without a check-out press
      // (NRMS properties, or a forgotten check-out). Each booking is asked once.
      startStayReviewPromptWorker();
      startMobilePushWorker();
      // Security Centre detection rules over audit events, drift and dormant admins.
      startSecurityRulesWorker();
      // Tamper-evident audit chain: link new rows, daily anchor, nightly verification (idle until M2).
      startAuditChainWorker();
      // Expire NEW bookings that were never paid within 30 minutes (anti-squatting).
      startExpireStaleBookings();
      // End room-booking payments the provider never answered (5 min mobile money, 15 min card).
      startBookingPaymentNoResultWorker();
      // Remind admins when a guest code request waits past 30 minutes.
      startGuestCodeRequestReminders();
      // Expire group stay offers whose 24h deposit window has passed.
      startExpireGroupBookingDeposits();
      // Long stays: close leases unpaid after 48 hours; open move-in day for reserved homes.
      startLongStayPaymentsWorker();
      // Close unpaid group stays once their arrival day has passed.
      startCloseUnpaidPastGroupStays();
      // Flip lapsed agent request-to-book holds to EXPIRED and free their rooms.
      startExpireAgentHoldsWorker();
      startGuestSmsCampaignWorker();
      // Messages the team sends to whole groups of users.
      startUserMessagesWorker();
      // Newsletters, to confirmed subscribers only.
      startNewsletterWorker();
      startDailyOccupiedHousekeepingWorker();
      startNrmsUsageAccrualWorker();
      startNrmsDunningWorker();
      startNrmsPaymentReconcileAlertWorker();
      startNrmsFiscalDeliveryWorker();
      startNrmsIntegritySignalsWorker();
      startNrmsRetentionWorker();
      startNrmsGuestAutomationWorker();
      startNrmsMetaMessagingWorker();
      // Owner stock digest: off unless the owner switches it on per property.
      startNrmsStockDigestWorker();
      startSalesCommissionLifecycleWorker();
      // Sales partners: follow-up dates that have arrived, and lead claims about to lapse.
      startSalesLeadReminderWorker();
      startSalesEventNeedsWorker();
      startSalesHomeRequestsWorker();
      startEventEntriesWorker();
      startEventRoutesWorker();
      startEventHireRequestsWorker();
      startNrmsInquiryFollowUpWorker();
      startAuditRetentionWorker();
      // Visit steps older than 30 days become daily totals.
      startVisitStepsWorker();
      // Admin alerts: read and resolved ones clear after 7 days; nothing unread or unresolved is ever removed.
      startAdminNotificationRetentionWorker();
      // Twiga threads an agent took and then left go to Resolved after 12 quiet
      // hours, so the Open view only holds chats someone still has to act on.
      startTwigaAutoResolveWorker();
      // Tour Operator Disbursement Policy: an operator-completed trip becomes
      // COMPLETED once its dispute window closes with no open case, so the
      // balance never waits on a traveller who does not tap "confirm".
      startFinalizeTourCompletionWorker();
      // Fallback for missed/delayed AzamPay disbursement callbacks: polls
      // transaction-status for any payout stuck in SUBMITTED/PROCESSING and
      // applies the result through the same idempotent ledger path a callback
      // uses. Cheap when idle (no AzamPay call unless a stale payout exists).
      startDisbursementReconciliationWorker();
      // The same fallback for money coming IN. A SUCCESS callback writes its
      // PaymentEvent before settlement runs, so a crash in between leaves a paid
      // customer with an unconfirmed booking. This re-runs the idempotent
      // settlement path and escalates anything that will not settle.
      startUnsettledPaymentReconciliationWorker();
      // Submits authorized batches to AzamPay. Authorization is the human
      // decision; this is what actually moves the money, so that an HTTP
      // timeout can never strand a released batch half-submitted.
      if (disbursementSenderEnabled) startDisbursementBatchWorker();
      // Date lock on owner payouts (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md).
      // Moves no money; self-disables unless PAYOUT_RELEASE_ENABLED is set.
      startPayoutReleaseWorker();
      startChannelOperationsWorker();
      // Calendar feeds need no credentials and no provider partnership, so this
      // one runs unconditionally: with no feeds attached it is a single indexed
      // query per tick.
      startIcalCalendarSyncWorker();
      if (["1", "true", "yes", "on"].includes(String(process.env.RUN_BOOKING_COM_WORKER || "").trim().toLowerCase())) {
        startBookingComReservationSyncWorker();
        startBookingComOutboundDeliveryWorker();
      } else {
        console.log("[booking-com-reservations] worker disabled (set RUN_BOOKING_COM_WORKER=true to enable)");
      }
      if (["1", "true", "yes", "on"].includes(String(process.env.RUN_EXPEDIA_WORKER || "").trim().toLowerCase())) {
        startExpediaReservationSyncWorker();
        startExpediaOutboundDeliveryWorker();
      } else {
        console.log("[expedia-reservations] worker disabled (set RUN_EXPEDIA_WORKER=true to enable)");
      }
      if (["1", "true", "yes", "on"].includes(String(process.env.RUN_LIFECYCLE_HEALTH_WORKER || "").trim().toLowerCase())) {
        startLifecycleHealthWorker();
      } else {
        console.log("[lifecycle-health] worker disabled (set RUN_LIFECYCLE_HEALTH_WORKER=true to enable)");
      }
    },
    {
      onWaiting: (retryIntervalMs) => {
        console.log(
          `[workers] Another process holds the worker lease; this instance will retry in ${Math.round(retryIntervalMs / 1000)} seconds.`,
        );
      },
    },
  );
}
