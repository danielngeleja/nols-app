import { prisma } from "@nolsaf/prisma";
import type { Notification, Prisma } from "@prisma/client";
import { customerBookingReference } from "./customerBookingReference.js";
import { adminKindOf } from "./adminNotificationKinds.js";
import { longStayAdminNotificationHref } from "./longStay/adminNotificationHref.js";

/** What a guest reads when their cancellation moves: words, never our own status names. */
function cancellationWords(status: unknown, note: unknown): string {
  const words: Record<string, string> = {
    REVIEWING: "NoLSAF is looking at your request to cancel.", NEED_INFO: "NoLSAF needs an answer from you before deciding on your cancellation.",
    APPROVED: "Your cancellation is approved. The booking is closed and your refund is next.", REFUND_PENDING: "Your refund is being sent back the way you paid. Most arrive in 5 to 10 business days.",
    REFUNDED: "Your refund was sent. The reference is in your cancellation.", REJECTED: "Your cancellation was not approved. Your booking stays as it was.",
  };
  return [words[String(status || "").toUpperCase()] ?? "There is news about your cancellation.", String(note || "").trim()].filter(Boolean).join(" ");
}

function withdrawalRequestLabel(data: any): string {
  const id = data.challengeId ?? data.releaseId;
  return id == null || String(id).trim() === "" ? "withdrawal request" : `withdrawal request #${id}`;
}

function adminWithdrawalReviewBody(data: any): string {
  const subject = data.challengeId != null
    ? `Withdrawal #${data.challengeId}`
    : data.releaseId != null ? `Withdrawal release #${data.releaseId}` : "An owner withdrawal";
  const ownerName = String(data.ownerName ?? "").trim();
  const owner = ownerName
    ? ` for ${ownerName}${data.ownerId != null ? ` (owner #${data.ownerId})` : ""}`
    : data.ownerId != null ? ` for owner #${data.ownerId}` : "";
  const invoice = data.challengeId == null && data.invoiceId != null ? `, invoice #${data.invoiceId}` : "";
  const reason = String(data.reason ?? "").trim();
  const detail = /AzamPay disbursement error \(503\)/i.test(reason)
    ? "AzamPay returned 503 during the withdrawal handoff."
    : reason ? `Reason: ${reason.replace(/[.\s]+$/u, "")}.` : "Check the withdrawal and its transfer history.";
  return `${subject}${owner}${invoice} needs finance review. ${detail} Open Owner payouts and check transfers on record before retrying the handoff. Do not create a separate payout.`;
}

/**
 * Notify all admins (creates notification with userId=null, ownerId=null so it appears in admin notifications)
 */
export async function notifyAdmins(template: string, data: any) {
  try {
    const isOwnerAccountChange = template.startsWith("owner_account_");
    const notificationTemplates: Record<string, { title: string; body: string }> = {
      admin_access_granted: {
        title: "A new admin was added",
        body: `${data.by || "An admin"} gave ${data.name || "a user"} admin access. Reason: ${data.reason || "not given"}. If you did not expect this, remove the access straight away.`
      },
      booking_guest_code_overdue: {
        title: "Guest code request still waiting",
        body: `A guest check-in code request for booking ${data.bookingReference || ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} has waited ${data.minutesOpen || 30} minutes. The guest may be at the desk now. Handle it under Bookings, guest code requests.`
      },
      booking_guest_code_review: {
        title: "Guest check-in code needs checking",
        body: `An owner asked NoLSAF to resend the guest check-in code for booking ${data.bookingReference || ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} (${data.reason || "needs checking"}). Handle it under Bookings, guest code requests.`
      },
      operator_profile_submitted: {
        title: data.firstSubmission ? "New operator profile to review" : "Operator profile changes to review",
        body: `${data.operatorName || "An operator"} submitted ${data.firstSubmission ? "their profile" : `${data.changeCount ? `${data.changeCount} change${data.changeCount === 1 ? "" : "s"}` : "changes"} to their profile`} for review. Nothing goes live until it is approved.${data.changeSummary ? ` Changes: ${data.changeSummary}` : ""}`
      },
      operator_contract_signed: {
        title: "Operator signed the partnership agreement",
        body: `${data.operatorName || "An operator"} signed the partnership agreement${data.contractId ? ` ${data.contractId}` : ""}${data.version ? ` (version ${data.version})` : ""}. It is now in force.`
      },
      tour_case_operator_escalated: {
        title: "Operator escalated a case",
        body: `${data.operatorName || "An operator"} escalated case ${data.caseId ? `#${data.caseId}` : ""} on booking ${data.bookingCode || ""} and asks NoLSAF to step in.${data.message ? ` They wrote: "${data.message}"` : ""}`
      },
      tour_case_operator_update: {
        title: "Operator responded to a case",
        body: `${data.operatorName || "An operator"} ${String(data.action || "").toUpperCase() === "ACKNOWLEDGE" ? "acknowledged" : String(data.action || "").toUpperCase() === "RESOLVE" ? "marked as resolved" : "declined"} case ${data.caseId ? `#${data.caseId}` : ""} on booking ${data.bookingCode || ""}.${data.message ? ` "${data.message}"` : ""}`
      },
      tour_traveller_document_concern: {
        title: "Operator flagged a traveller document",
        body: `${data.operatorName || "An operator"} raised a document concern for ${data.memberName || "a traveller"} on booking ${data.bookingCode || ""}${data.concernType ? ` (${String(data.concernType).toLowerCase().replace(/_/g, " ")})` : ""}. The traveller was told.${data.message ? ` "${data.message}"` : ""}`
      },
      tour_trip_started: {
        title: "Tour started",
        body: `${data.operatorName || "An operator"} met the traveller and validated the pickup for booking ${data.bookingCode || ""}. The trip is now in progress.`
      },
      tour_trip_completed_by_operator: {
        title: "Operator finished a trip",
        body: `${data.operatorName || "An operator"} ticked the last activity of a trip. The traveller can now confirm it, or the dispute window closes on its own.`
      },
      careers_application_submitted: {
        title: "New Career Application",
        body: `A new application was submitted${data.jobTitle ? ` for "${data.jobTitle}"` : ""}${data.fullName ? ` by ${data.fullName}` : ""}${data.email ? ` (${data.email})` : ""}.`
      },
      property_submitted: {
        title: "Property Submitted for Review",
        body: `A new property "${data.propertyTitle || 'Property'}" has been submitted for review and is awaiting your approval.`
      },
      event_hire_submitted: {
        title: "Event hire to review",
        body: `"${data.propertyTitle || "A property"}" asks to be hired for events (up to ${data.capacityStanding || "?"} guests). The owner confirmed${data.via === "SMS_LINK" ? " by SMS link" : " in the app"}. Review it in Properties, Event hire.`
      },
      property_approved: {
        title: "Property Approved",
        body: `Property "${data.propertyTitle || 'Property'}" has been approved${data.approvedByName ? ` by ${data.approvedByName}` : ''}.`
      },
      property_rejected: {
        title: "Property Review Update",
        body: `Property "${data.propertyTitle || 'Property'}" has been rejected. ${data.reasons ? `Reasons: ${Array.isArray(data.reasons) ? data.reasons.join(', ') : data.reasons}.` : ''}`
      },
      cancellation_submitted: {
        title: "New Cancellation Claim Submitted",
        body: `A customer submitted a cancellation claim${data.bookingCode ? ` (code: ${data.bookingCode})` : ""}.`
      },
      cancellation_message: {
        title: "New Cancellation Message",
        body: `There is a new message on cancellation claim${data.requestId ? ` #${data.requestId}` : ""}${data.bookingCode ? ` (code: ${data.bookingCode})` : ""}.`
      },
      tour_cancellation_submitted: {
        title: "New Tour Cancellation Request",
        body: `Tour cancellation case #${data.caseId || ""} was submitted for booking ${data.bookingCode || ""}. Review policy eligibility, booking impact, and operator evidence.`
      },
      tour_cancellation_evidence_submitted: {
        title: "Tour Cancellation Evidence Submitted",
        body: `${data.actor || "A participant"} submitted evidence for tour cancellation case #${data.caseId || ""}, booking ${data.bookingCode || ""}.`
      },
      booking_created: {
        title: "New Booking Created",
        body: `A new booking${data.bookingId ? ` #${data.bookingId}` : ""} has been created${data.propertyTitle ? ` for "${data.propertyTitle}"` : ""}${data.checkIn ? ` (check-in: ${data.checkIn})` : ""}.`
      },
      nrms_channel_health_alert: {
        title: `${data.severity === "CRITICAL" ? "Critical" : "Channel"} OTA Sync Alert`,
        body: `${data.provider || "OTA"} synchronization for "${data.propertyTitle || "a property"}" needs attention.${Array.isArray(data.reasons) && data.reasons.length ? ` ${data.reasons.join("; ")}.` : ""} Open OTA Control to investigate.`
      },
      nrms_payment_reconcile_needed: {
        title: "NRMS Payment Needs Reconciliation",
        body: `A ${data.method || "payment"} attempt of ${Number(data.amount || 0).toLocaleString()} ${data.currency || "TZS"} for "${data.propertyTitle || "an NRMS property"}" has had no provider verdict for ${data.waitedMinutes || 10}+ minutes. Verify with the provider before acting: reconcile it if the money arrived, void it if the owner never completed the prompt. Open NRMS reconciliation to review.`
      },
      nrms_stop_sell_approval_requested: {
        title: "Emergency Stop-sell Approval Required",
        body: `${data.requestedBy || "An administrator"} requested ${data.action === "RELEASE" ? "release of" : "an"} emergency stop-sell for "${data.propertyTitle || "a property"}" on ${data.provider || "its OTA"}. A different administrator must review the request.`
      },

      group_stay_message: {
        title: "Group Stay Follow-up",
        body: `${data.customerName || "A customer"} sent a message on group stay #${data.groupBookingId}${data.messageType && data.messageType !== "General" ? ` (${data.messageType})` : ""}: "${data.message}"`
      },

      payout_claim_submitted: {
        title: "Tour Payout Claim Submitted",
        body: `${data.operatorName ? `${data.operatorName} ` : "An operator "}submitted a payout claim for booking ${data.bookingCode || `#${data.tourBookingId}`}. Review it in the tour revenue dashboard.`
      },

      owner_payout_recovery_overdue: {
        title: "Owner recovery overdue",
        body: `${data.amountText || "An amount"} owed by owner #${data.ownerId} (recovery #${data.recoveryId}, booking #${data.bookingId}) was not covered by payouts within 7 business days. The owner has been asked to repay. Review it in Disbursements, Recoveries.`
      },
      owner_payout_claim_submitted: {
        title: "Owner Payout Invoice Submitted",
        body: `${data.ownerName ? `${data.ownerName} ` : "A property owner "}submitted invoice ${data.invoiceNumber || `#${data.invoiceId}`} for a payout claim${data.propertyTitle ? ` for "${data.propertyTitle}"` : data.bookingId ? ` on booking #${data.bookingId}` : ""}. Review it in the admin revenue dashboard.`
      },
      owner_payout_claim_overdue: {
        title: "Owner payout claim waiting too long",
        body: `${data.ownerName ? `${data.ownerName}'s ` : "An owner's "}claim ${data.invoiceNumber || ""} for ${data.amountText || "an amount"} has waited ${data.hoursWaiting || "several"} hours and is still waiting for ${data.waitingFor || "NoLSAF"}. Owners are told 5 hours at most.`
      },
      owner_payout_withdrawal_review: {
        title: "Owner withdrawal needs finance review",
        body: adminWithdrawalReviewBody(data)
      },
      owner_payout_withdrawal_requested: {
        title: "Owner withdrawal waiting for approval",
        body: `${data.ownerName ? `${data.ownerName} ` : "A property owner "}confirmed a withdrawal of ${data.amountText || "an amount"}. It needs a person: ${data.reason || "checked by our payments team"}. The owner is waiting; approve or decline it in Disbursements.`
      },
      owner_payout_withdrawal_overdue: {
        title: "Owner withdrawal waiting too long",
        body: `${data.ownerName ? `${data.ownerName}'s ` : "An owner's "}withdrawal of ${data.amountText || "an amount"} has waited ${data.hoursWaiting || "several"} hours for approval. The money is owed now; approve or decline it in Disbursements.`
      },

      // Transport (driver allocation) escalations
      transport_auto_dispatch_no_drivers_2m: {
        title: "No Driver Acceptance Yet (2 min)",
        body: `A transport trip${data.transportBookingId ? ` #${data.transportBookingId}` : ""} has no driver acceptance after 2 minutes. The system will keep scanning/offering, but you may start preparing manual assignment.`
      },
      transport_auto_dispatch_warning: {
        title: "Trip Allocation Delay (5 min)",
        body: `A transport trip${data.transportBookingId ? ` #${data.transportBookingId}` : ""} has not been assigned after 5 minutes. Prepare for manual assignment if no driver accepts by 10 minutes.`
      },
      transport_auto_dispatch_takeover: {
        title: "Manual Assignment Required (10 min)",
        body: `A transport trip${data.transportBookingId ? ` #${data.transportBookingId}` : ""} was not assigned within 10 minutes. Admin manual assignment is now required.`
      },
      transport_payout_claim_submitted: {
        title: "Driver Payout Claim Submitted",
        body: `${data.driverName ? `${data.driverName} ` : "A driver "}submitted a payout claim for trip${data.transportBookingId ? ` #${data.transportBookingId}` : ""}. Review and approve it in the driver payouts dashboard.`
      },
      sales_partner_contract_signed: {
        title: "Sales partner agreement awaiting activation",
        body: `${data.agentCode || "A sales partner"} signed agreement ${data.contractNumber || ""}. Review and countersign it before activating workspace access.`
      },
        long_stay_reservation_created: {
        title: "New long-stay reservation",
        body: `A tenant reserved "${data.propertyTitle || "a long-stay home"}". The landlord has 24 hours to respond.`
        },
        long_stay_cancelled_paid: {
        title: "Paid long stay cancelled",
        body: `The ${data.by === "LANDLORD" ? "landlord" : "tenant"} cancelled a paid long stay for "${data.propertyTitle || "a home"}".${Number(data.refund) > 0 ? ` Refund the tenant ${Number(data.refund).toLocaleString("en-US")}.` : ""}${Number(data.payout) > 0 ? ` The landlord is owed ${Number(data.payout).toLocaleString("en-US")}.` : ""}${data.landlordPaused ? " The landlord's long stays were paused after repeated cancellations." : ""} Handle it in Long stays.`
        },
        long_stay_landlord_notice: {
        title: "Landlord gave notice on a long stay",
        body: `The landlord of "${data.propertyTitle || "a home"}" asked the tenant to leave on ${data.leaveOn || ""}. Ground given: "${data.reason || ""}". Check it is a lawful ground and that unused prepaid months are refunded.`
        },
        long_stay_overdue_admin: {
        title: "Long stay overdue",
        body: `"${data.propertyTitle || "A home"}" is past its end date with no move-out confirmed (${data.tenancyRef || ""}). Call both sides.`
        },
        long_stay_claim_overdue: {
        title: "Long-stay claim past due",
        body: `A landlord did not pay a long-stay claim within 14 days. Their long stays are paused and the claim will be taken from their next long-stay payout. See Long stays, Claims.`
        },
        long_stay_payout_ready: {
        title: data.ownerRequest ? "Owner requested a TZS payout" : data.lateHandover ? "Check a late handover balance" : data.mismatch ? "Long-stay payout to review" : "Long-stay payout to approve",
        body: data.ownerRequest ? `Review the owner request for ${data.tenancyRef} in Long stays, Tenancies, Payouts.` : data.lateHandover ? `A confirmation after move-in differs from the lease balance (${data.tenancyRef}). Review both declarations and check the existing payout status.` : data.auto
          ? `${data.count || 1} long-stay move-in${Number(data.count) === 1 ? " was" : "s were"} confirmed by one side after 72 hours. Review and approve the landlord payouts in Long stays, Tenancies.`
          : `Move-in is confirmed for "${data.propertyTitle || "a home"}".${data.mismatch ? " The balance confirmed did not match the lease, so check it first." : ""} Approve the landlord payout in Long stays, Tenancies.`
        },
        long_stay_dispute_opened: {
        title: "Long-stay problem reported",
        body: `The ${data.side === "TENANT" ? "tenant" : "landlord"} of "${data.propertyTitle || "a home"}" reported a problem: "${data.reason || ""}". The tenancy and payout are frozen. Decide it in Long stays, Tenancies.`
        },
        long_stay_dispute_reply: {
        title: "Long-stay problem answered",
        body: `The ${data.side === "TENANT" ? "tenant" : "landlord"} of "${data.propertyTitle || "a home"}" answered the reported problem. Both sides are heard: decide it in Long stays, Tenancies.`
        },
        long_stay_dispute_late: {
        title: "Long-stay problem past its decision time",
        body: `The problem at "${data.propertyTitle || "a home"}" has waited more than 5 working days, with the booking and money frozen. Decide it in Long stays, Tenancies.`
        },
        long_stay_emergency_reported: {
        title: "Long-stay emergency reported",
        body: `The ${data.side === "TENANT" ? "tenant" : "landlord"} of "${data.propertyTitle || "a home"}" reported danger: "${data.reason || ""}". They were shown the police number. Call them now, then record the outcome in Long stays, Tenancies.`
        },
        long_stay_issue_reported: {
        title: "Long-stay issue to follow up",
        body: `The ${data.side === "TENANT" ? "tenant" : "landlord"} of "${data.propertyTitle || "a home"}" reported: "${data.reason || ""}". Nothing is frozen. Follow it up in Long stays, Tenancies.`
        },
        long_stay_move_in_silent: {
        title: "Long-stay move-in not confirmed",
        body: `Nobody has confirmed move-in a week after the date (${data.tenancyRef || ""}). Call both sides, then decide it in Long stays, Tenancies.`
        },
        long_stay_payment_review: {
        title: "Long-stay payment to check",
        body: data.reason === "closed"
          ? `A long-stay first month (${data.currency || ""} ${data.received ?? ""}) arrived for a lease that was already closed (${data.status || "closed"}). Refund it to the tenant. Payment ref ${data.paymentRef || ""}.`
          : data.reason === "twice"
          ? `A tenant paid the same long-stay first month twice (${data.currency || ""} ${data.received ?? ""}, lease ${data.tenancyRef || ""}). The booking is safe. Refund the second payment. Payment ref ${data.paymentRef || ""}.`
          : `A long-stay payment did not match the lease amount (expected ${data.currency || ""} ${data.expected ?? ""}). The home was not reserved. Check payment ref ${data.paymentRef || ""} in the Coral portal.`
        },
        long_stay_access_requested: {
        title: "Long stay requested for an owner",
        body: `${data.partnerName || "A Sales Partner"} asks to switch on long stay for the owner of "${data.propertyTitle || "an assisted listing"}". Approve or decline it in Long stays, Requests.`
        },
        long_stay_addon_pending: {
        title: data.changed ? "Monthly terms changed on a listing" : "Monthly renting to review",
        body: `"${data.propertyTitle || "A nightly listing"}" ${data.changed ? "changed its monthly terms" : "wants to also rent by the month"}. Review the monthly part on the listing. The nightly listing stays on sale.`
        },
        long_stay_inspection_needed: {
        title: data.corrections ? "Owner submitted inspection corrections" : "Long-stay home to inspect",
        body: data.corrections ? `Review the corrections for ${data.propertyTitle || "this home"} in Long stays, Inspections.` : `"${data.propertyTitle || "A long-stay home"}" has an on-site inspection request. Assign a Sales Partner in Long stays, Inspections.`
        },
        long_stay_inspection_report: {
        title: "Inspection report to review",
        body: `A Sales Partner sent the inspection of "${data.propertyTitle || "a long-stay home"}" (recommends ${data.recommendation === "PASS" ? "pass" : "fail"}${Array.isArray(data.flags) && data.flags.length ? `, warnings: ${data.flags.join(", ")}` : ""}). Review it in Long stays, Inspections.`
        },
        long_stay_enquiry: {
        title: data.kind === "VISIT" ? "Tenant wants to visit a home" : "Tenant question about a home",
        body: `A tenant ${data.kind === "VISIT" ? "asked to visit" : "asked about"} "${data.propertyTitle || "a long-stay home"}". Answer in Long stays, Ask NoLSAF.`
        },
        long_stay_tenant_id_submitted: {
        title: "Tenant ID to check",
        body: `A tenant sent a ${data.idType === "PASSPORT" ? "passport" : data.idType === "RES_PERMIT" ? "residence permit" : "national ID card"} for long stays. Open the photos and the selfie in Long stays, Tenant IDs, confirm the name and face, then approve or reject it.`
        },
        sales_assisted_owner_rent_confirmed: {
        title: "Owner confirmed the rent",
        body: `The owner of "${data.propertyTitle || "a property"}" confirmed the monthly rent their sales partner set (${data.rentSummary || "long stay"}). The listing can be approved.`
        },
        sales_assisted_listing_submitted: {
        title: "Assisted listing to review",
        body: `${data.partnerCode || "A sales partner"} listed "${data.propertyTitle || "a property"}" for its owner. Review it in Properties (it carries the Assisted listing badge), then verify the conversion in Sales.`
        },
        sales_assisted_listing_objection: {
        title: "Owner queried an assisted listing",
        body: `The owner of "${data.propertyTitle || "a property"}" tapped "Not expecting this?" on a listing prepared by ${data.partnerCode || "a sales partner"}. The listing is paused. Call the owner, then cancel or resume it in Sales, Assisted listings.${data.note ? ` They wrote: "${data.note}"` : ""}`
        },
        sales_partner_conversion_requested: {
        title: "Sales lead conversion awaiting review",
        body: `${data.propertyName || "A sales prospect"} was submitted for ${data.proposedProduct || "product"} conversion review${data.duplicateReviewStatus === "POSSIBLE_DUPLICATE" ? " and has a possible duplicate warning" : ""}.`
        },
        sales_partner_payout_requested: {
          title: "Sales partner payout awaiting review",
          body: `Payout ${data.referenceNumber || ""} for ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} is ready for finance review.`
        },
        sales_region_recommendation: {
          title: "Regional lead recommendation",
          body: `The ${data.regionName || "regional"} lead recommends ${data.type === "SALES_PAYOUT" ? "a partner's first withdrawal" : "switching on long stay for an owner"} (${data.ref || ""}). It still needs your decision.`
        },
        sales_visit_request_new: {
          title: "Owner asked for a visit",
          body: `${data.contactName || "An owner"} asked for a NoLSAF visit to ${data.propertyName || "their property"} in ${data.location || "an unnamed place"}${data.regionName ? ` (${data.regionName})` : " (no region chosen)"}. Request ${data.ref || ""}. ${data.regionLead ? "The regional lead was told too; assign it if they have not." : "Assign a Sales Partner in Sales, Visit requests."}`
        },
        sales_event_suggested: {
          title: "Partner suggests an event page",
          body: `${data.partnerName || "A sales partner"}${data.agentCode ? ` (${data.agentCode})` : ""} suggests ${data.eventName || "an event"} in ${data.region || "Tanzania"}. Check the dates and start point in Sales, Events, then publish or decline it.`
        },
        sales_home_word: {
          title: "A partner wrote about a home",
          body: `About the home near ${data.place || "a place in Tanzania"}: ${data.said || ""}`
        },
        sales_home_waiting: {
          title: Number(data.count) === 1 ? "A visitor waits for a home" : `${data.count || "Some"} visitors wait for a home`,
          body: `The first asked for a home near ${data.place || "a place in Tanzania"} and has waited ${data.waited || "some time"}. Open Homes to find.`
        },
        sales_home_quiet: {
          title: "No word on a home for three days",
          body: `${data.name || "The partner"} has not found the home near ${data.place || "a place in Tanzania"} yet. Give it to another partner, or let the visitor know.`
        },
        sales_home_answered: {
          title: Number(data.found) > 0 ? "A partner found a home" : "A partner found nothing",
          body: `The home a visitor asked for near ${data.place || "a place in Tanzania"}: ${Number(data.found) > 0 ? `${data.found} to offer. Tell the visitor in their chat.` : "nothing yet. Choose another partner, or tell the visitor."}`
        },
        sales_event_needs: {
          title: Number(data.count) === 1 ? "An event needs you" : `${data.count || "Some"} things to do for events`,
          body: `${(Array.isArray(data.lines) ? data.lines : []).join(" ")}${Number(data.more) > 0 ? ` And ${data.more} more.` : ""} Open Event Management.`
        },
        event_entry_refund: {
          title: `Entry money to send back`,
          body: `${data.count || "Entries"} for ${data.eventName || "an event"}: ${data.why || "the money goes back"}. Open Programmes, Money.`
        },
        event_route_down: {
          title: `Payouts to ${data.sponsor || "a sponsor"} stopped working`,
          body: `${data.propertyTitle || "A place"} in ${data.eventName || "an event"} had no payout arrive for 24 hours. ${data.hasOther ? "The owner is paid to their usual account until it works again." : "The owner has no other account, so their money waits."} Open Programmes, Route.`
        },
        event_route_ended: {
          title: `${data.propertyTitle || "A place"} left its payout route`,
          body: `${data.eventName || "An event"}, ${data.sponsor || "the sponsor"}. ${data.reason || ""} The owner is paid to their usual account again.`
        },
        event_rooms_short: {
          title: `${data.propertyTitle || "A place"} keeps fewer rooms than promised`,
          body: `${data.missing} of the ${data.promised} rooms promised for ${data.eventName || "the event"} are not open on NoLSAF. It is no longer shown first. Call the owner.`
        },
        event_programme_joined: {
          title: `${data.propertyTitle || "A property"} joined ${data.eventName || "a programme"}`,
          body: `The owner of ${data.propertyTitle || "a property"} in ${data.region || "Tanzania"} accepted the terms. Open Programmes to see everyone who joined.`
        },
        event_programme_host: {
          title: `${data.propertyTitle || "A property"} wants to host`,
          body: `${data.propertyTitle || "A property"} in ${data.region || "Tanzania"} could keep ${data.rooms || "some"} ${Number(data.rooms) === 1 ? "room" : "rooms"} for ${data.eventName || "the event"}. Open Programmes to see everyone who said yes.`
        },
        sales_event_result: {
          title: `The result of ${data.eventName || "an event"} is ready`,
          body: `${data.eventName || "The event"} is over. See what it brought, city by city, and what to do differently next time.`
        },
        sales_line_requested: {
          title: `Partner asks to sell ${data.lineLabel || "another line"}`,
          body: `${data.partnerName || "A sales partner"}${data.agentCode ? ` (${data.agentCode})` : ""} asks NoLSAF to switch on ${data.lineLabel || "another line"}. Open the partner and change their lines; they are told at once.`
        },
        sales_team_at_risk: {
          title: "Sales team at risk",
          body: `${data.teamName || "A sales team"} (lead ${data.leadName || "unknown"}) is at risk: ${data.reason || "warning signs found"} Review it in Sales, Teams.`
        },
        sales_partner_card_photo_review: {
          title: "ID card photo needs a check",
          body: `${data.partnerName || data.agentCode || "A sales partner"}${data.agentCode && data.partnerName ? ` (${data.agentCode})` : ""} ${data.replacing ? "asked for a replacement" : "is getting their first"} ID card ${data.cardNumber || ""}. Confirm the photo is a clear face of this person before it verifies. Open the partner, ID card tab.`
        },
        sales_team_invite_review: {
          title: "Team invite waiting for review",
          body: `${data.inviteeName || "A recruit"} accepted an invite to ${data.teamName || "a sales team"}.${Number(data.warnings) > 0 ? ` ${data.warnings} warning sign${Number(data.warnings) === 1 ? "" : "s"} found: check before approving.` : ""} Review it in Sales partners, Team invites.`
        },
        sales_partner_payout_review: {
          title: "Sales withdrawal needs a review",
          body: `${data.agentCode || "A sales partner"} confirmed withdrawal ${data.referenceNumber || ""} for ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")}. It was not sent automatically. ${data.reasons || ""}`.trim()
        },
        sales_referral_held: {
          title: "Collection referral waiting for review",
          body: `${data.agentCode || "A sales partner"} went over the monthly referral cap. ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")}${data.propertyTitle ? ` on "${data.propertyTitle}"` : ""} is held until you release or reject it in Sales, Distribution, Collection referrals.`
        },
        sales_partner_payout_hold: {
          title: "Sales partner withdrawals frozen",
          body: `${data.agentCode || "A sales partner"}'s withdrawals are paused after a warning sign. ${data.reason || ""} Review the partner and clear the pause with a reason when settled.`.trim()
        },
        payment_amount_mismatch: {
          title: "Payment amount mismatch held for review",
          body: `${data.target || "A payment"} expected ${Number(data.expected || 0).toLocaleString("en-US")} TZS but the provider reported ${Number(data.received || 0).toLocaleString("en-US")} TZS. It was NOT settled. Reconcile it in Payments.`
        },
        payment_shortfall_absorbed: {
          title: "Payment settled with a shortfall",
          body: `${data.target || "A payment"} settled for ${Number(data.received || 0).toLocaleString("en-US")} TZS against ${Number(data.expected || 0).toLocaleString("en-US")} TZS expected, a shortfall of ${Number(data.shortfall || 0).toLocaleString("en-US")} TZS inside the accepted tolerance.`
        },
        money_job_stopped: {
          title: data.state === "failing" ? "A money job keeps failing" : "A money job has stopped",
          body: `"${data.label || data.job}" has not finished properly${data.lastGoodAt ? ` since ${new Date(data.lastGoodAt).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT` : " yet"}.${data.problem ? ` Last problem: ${data.problem}.` : ""} Payments or payouts may be waiting.`
        },
        payment_stuck_unsettled: {
          title: "Paid but not settled, needs a human",
          body: `${data.target || "A payment"} received ${Number(data.amount || 0).toLocaleString("en-US")} TZS but has stayed unsettled for ${data.stuckMinutes || 0} minutes. The customer has paid. Settle or refund it manually.`
        },
        stay_moves_pattern: {
          title: "The same name in many moves",
          body: `${data.who || "Someone"} (${data.name || "name not saved"}) is in ${data.count || 3} guest moves in the last ${data.days || 30} days. Look at those moves before the next refund.`
        },
        stay_move_started: {
          title: data.by === "OWNER" ? "An owner cannot host their guest" : "A guest says their host cannot take them",
          body: data.by === "OWNER"
            ? `${data.propertyTitle || "A place"} cannot host the guest of booking ${data.bookingReference || ""}. The guest was asked to choose another place. Judge the owner's reason.`
            : `Booking ${data.bookingReference || ""} at ${data.propertyTitle || "their place"}. We asked the owner. Call them now if they do not answer: the guest cannot choose another place before that.`
        },
        stay_move_disputed: {
          title: "An owner says they can host the guest",
          body: `${data.ownerName || "The first owner"} says they never refused the guest at ${data.propertyTitle || "their place"}. The move is stopped until another admin checks with both of them.`
        },
        stay_move_refund: {
          title: "A full refund waits for a second admin",
          body: `A guest could not be moved${data.bookingReference ? ` (booking ${data.bookingReference})` : ""}. The full refund is in Cancellations. The admin who ran the move cannot approve it.`
        },
        security_account_locked: {
          title: "Account locked after failed sign-ins",
          body: `${data.identifier || "An account"} was locked for ${data.lockoutMinutes || 0} min after ${data.attempts || 0} failed sign-in attempts${data.ip ? ` (last from ${data.ip})` : ""}${data.userAgent ? `; reported client: ${data.userAgent}` : ""}${data.requestId ? `; request ID: ${data.requestId}` : ""}. If this was not the owner, consider resetting the password.`
        },
        security_ip_burst: {
          title: "Many failed sign-ins from one address",
          body: `${data.ip || "One address"} made ${data.attempts || 0} failed sign-in attempts in the last hour, possibly against several accounts. Consider blocking it at the firewall.`
        },
        security_admin_mfa_locked: {
          title: "Admin verification failed repeatedly",
          body: `Admin account ${data.identifier || `#${data.userId || ""}`} passed the password step but failed passkey or authenticator verification ${data.attempts || 0} times${data.ip ? ` from ${data.ip}` : ""}. The password may be compromised.`
        },
        security_incident: {
          title: `${data.severity || "P2"} security incident: ${data.ruleTitle || "rule fired"}`,
          body: `The Security Centre opened incident ${data.ref || ""} (${data.ruleTitle || "a detection rule"}). Open it to see the evidence and respond.`
        },
        security_admin_ip_blocked: {
          title: "Admin access blocked by the IP allowlist",
          body: `A request to the admin area from ${data.ip || "an unknown address"} was refused because it is not on the IP allowlist.`
        },
        // A customer's own copy of their data: the alert never carries the data, only who, why and where to look.
        data_export_legal: {
          title: "Customer took their data for legal reasons",
          body: `${data.customerName || "A customer"} downloaded a copy of their personal data and said they need it for legal reasons${data.otherReason ? ` ("${data.otherReason}")` : ""}. A formal request or claim may follow. Open their record, Karibu and data tab. Asking for their data is their right: treat them as usual.`
        },
        data_export_dispute: {
          title: "Customer took their data for a dispute",
          body: `${data.customerName || "A customer"} downloaded a copy of their personal data for a support or dispute matter${data.otherReason ? ` ("${data.otherReason}")` : ""}. Check for an open refund, cancellation or booking issue on their record and reach out first.`
        },
        security_data_export_locked: {
          title: "Data downloads locked after wrong codes",
          body: `Someone entered ${data.attempts || 3} wrong codes while asking for ${data.customerName || "a customer"}'s personal data, so data downloads on that account are locked. Confirm with the customer that it was them before unlocking it from their record, Karibu and data tab.`
        },
        booking_payment_case_reported: {
          title: data.codeReady
            ? "Traveller reported payment; code is now ready"
            : data.unverified
              ? "Traveller says they paid, no attempt on record"
              : "Traveller paid but has no check-in code",
          body: `A traveller${data.propertyTitle ? ` booked at "${data.propertyTitle}"` : ""} reported paying ${Number(data.amount || 0).toLocaleString("en-US")} TZS without receiving a check-in code${data.paymentMethod ? ` (${String(data.paymentMethod).replace(/_/g, " ").toLowerCase()})` : ""}. ${data.codeReady ? "A provider confirmation arrived meanwhile: confirm the code reached them." : data.unverified ? "No payment attempt was recorded, so check with the provider before acting." : "Recheck the provider result, then repair the booking or follow up."} Case ${data.caseReference || ""}.`.trim()
        },
        coral_postback_settlement: {
          title: "Card payment confirmed by the browser only: check it",
          body: `A ${data.kind || "card"} payment of ${Number(data.amount || 0).toLocaleString("en-US")} ${data.currency || "TZS"} was confirmed from Coral's browser postback, without Coral's server callback. Open the Coral portal, Transactions, and check that transaction ${data.coralTransactionId || ""} is green and the amount matches. If it is red or missing, reverse the booking.`
        },
        coral_postback_unverified: {
          title: "Card approval not confirmed: check Coral now",
          body: `A ${data.kind || "card"} payment came back from Coral looking approved, but NoLSAF did not accept it (${data.reason || "unverified"}) and no server confirmation arrived. Open the Coral portal, Transactions${data.coralTransactionId ? ` and find transaction ${data.coralTransactionId}` : ` and search reference ${data.paymentRef || ""}`}. If it is green, confirm the payment from the statement so the traveller is not asked to pay again. If it is red or missing, treat it as a possible tampering attempt.`
        },
        payment_unmatched: {
          title: "Payment received but not matched",
          body: `A ${data.status || "SUCCESS"} callback for ${Number(data.amount || 0).toLocaleString("en-US")} TZS matched no invoice, tour, group booking or NRMS token. Find it under Payments, unmatched events.`
        },
        tour_cancellation_auto_cancelled_unpaid: {
          title: "Unpaid tour booking cancelled",
          body: `Tour booking ${data.bookingCode || ""} was cancelled by the traveller before any payment, so it closed automatically with nothing to refund.`.replace(/\s+/g, " ")
        },

        // Money in that had no admin alert before.
        tour_booking_paid: {
          title: "Tour booking paid",
          body: `${data.guestName || "A traveller"} paid ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} for tour booking ${data.bookingCode || ""}${data.title ? ` ("${data.title}")` : ""} by ${data.provider || "the payment provider"}. The operator has been told.`
        },
        group_stay_deposit_paid: {
          title: "Group stay deposit paid",
          body: `The deposit of ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} for group stay ${data.reference || ""}${data.destination ? ` to ${data.destination}` : ""} was paid by ${data.provider || "the payment provider"}. The booking is confirmed.`
        },
        property_price_watch: {
          title: "Price change to check",
          body: `${data.propertyTitle || "A property"}${data.roomType ? `, ${data.roomType}` : ""}: ${data.flagReason || "large price change"} (${data.priceBefore ?? "?"} to ${data.priceAfter ?? "?"} ${data.currency || "TZS"}). Owner's reason: ${data.reason || "none given"}.`
        },
        sales_agency_shortlist_review: {
          title: "Agency group shortlist needs approval",
          body: `A sales partner shortlisted offers for a large group stay (request ${data.reference || ""}${data.rooms ? `, ${data.rooms} rooms` : ""}). Check the offers and release them to the client.`
        },
        sales_agency_group_lead_fast_track: {
          title: "Unlisted property waiting for a group",
          body: `A sales partner flagged ${data.propertyName || "a property"} for a group stay (request ${data.reference || ""}). Fast-track its onboarding if it qualifies.`
        },
        group_stay_owner_payout_due: {
          title: "Group stay owner payout due",
          body: `A fully prepaid group stay ${data.reference || ""} has checked in. Pay the owner ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} and record the transfer.`
        },
        group_stay_request_created: {
          title: "New group stay request",
          body: `${data.customerName || "A customer"} asked for a group stay for ${data.headcount || "a group of"} people${data.destination ? ` in ${data.destination}` : ""}${data.checkIn ? `, arriving ${data.checkIn}` : ""}. Review it and invite owners to bid.`
        },

        // Money out: payout transfers that failed or were held.
        payout_disbursement_failed: {
          title: "Payout transfer failed",
          body: `Payout #${data.disbursementId} of ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} (${data.sourceLabel || "payout"}) failed at the provider${data.message ? `: ${data.message}` : ""}. The payee has not been paid. Check the account details and request it again in Disbursements.`
        },
        payout_failed_then_paid: {
          title: "Failed payout reported paid: possible double payment",
          body: `AzamPay now reports payout ${data.reference || `#${data.disbursementId}`} (${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")}) as PAID, after NoLSAF recorded it as FAILED.${data.holdFailed ? " Holding other payouts to this payee FAILED: hold them by hand now." : ` ${Number(data.frozenCount || 0)} other payout(s) to this payee were held in security review.`}${Number(data.inFlightCount || 0) > 0 ? ` ${data.inFlightCount} are already with AzamPay and could not be stopped.` : ""} Confirm with AzamPay, then reconcile the payee's balance before clearing anything.`
        },
        payout_ready_to_batch: {
          title: Number(data.count) === 1 ? "Approved payout waiting for a batch" : `${data.count || "Some"} approved payouts waiting for a batch`,
          body: `${Number(data.count) === 1 ? "1 approved payout is" : `${data.count || "Some"} approved payouts are`} waiting to be batched (TZS ${Number(data.amount || 0).toLocaleString("en-US")}). Nothing is sent until a batch is formed and released. Form a batch in Disbursements, Batches.`
        },
        payout_security_review: {
          title: "Payout held for security review",
          body: `Payout #${data.disbursementId} was stopped before sending and moved to security review: ${data.reason || "an integrity check failed"}. Nothing was sent. Review it in Disbursements.`
        },
        payout_amount_mismatch: {
          title: "Payout amount differs from the provider",
          body: `Payout #${data.disbursementId}: ${data.reason || "the provider reported a different amount"}. Check the provider statement before it settles. Review it in Disbursements.`
        },
        payout_outcome_unknown: {
          title: "Payout sent, no answer from AzamPay",
          body: `Payout #${data.disbursementId}: we do not know if AzamPay paid it. Find it on the AzamPay statement before anyone pays this again.`
        },
        payout_correlation_mismatch: {
          title: "Payout callback does not match",
          body: `Payout #${data.disbursementId}: ${data.reason || "a provider callback did not match this payout"}. It was not settled from that callback. Review it in Disbursements.`
        },

        // People and partners
        partner_account_registered: {
          title: `New ${String(data.roleLabel || "partner").toLowerCase()} joined`,
          body: `${data.name || "Someone"} created a ${String(data.roleLabel || "partner").toLowerCase()} account${data.source ? ` from ${data.source}` : ""}. ${data.nextStep || "Review their details and documents."}`
        },
        driver_account_deleted: {
          title: "Driver deleted their account",
          body: `${data.driverName || "A driver"} deleted their account.${Number(data.tripsReturned) > 0 ? ` ${data.tripsReturned} assigned trip${Number(data.tripsReturned) === 1 ? " was" : "s were"} returned to the pool and need a new driver.` : " No trips were affected."}`
        },
        driver_application_submitted: data.resubmitted
          ? {
              title: "Driver sent their changes",
              body: `${data.driverName || "A driver"} answered your change request${Array.isArray(data.updated) && data.updated.length ? ` and updated ${data.updated.join(", ")}` : ""}.${Array.isArray(data.unchanged) && data.unchanged.length ? ` Kept as before: ${data.unchanged.join(", ")}.` : ""} Check the updated items in Driver vetting.`
            }
          : {
              title: "Driver application ready for review",
              body: `${data.driverName || "A driver"} submitted their application. Check their details and documents in Driver vetting.`
            },
        driver_document_updated: {
          title: "Driver uploaded a new document",
          body: `${data.driverName || "An approved driver"} uploaded a new ${data.documentLabel || "document"}${data.expiresOn ? ` (expires ${data.expiresOn})` : ""}. It is waiting for your check in Driver vetting.`
        },
        driver_licence_expiry: data.stage === "expired"
          ? {
              title: "Driver licence expired",
              body: `${data.driverName || "A driver"}'s driving licence expired on ${data.expiresOn || "its expiry date"} (EAT). Protected driver features are paused until a renewed licence is uploaded and checked. The driver has been told.`
            }
          : {
              title: "Driver licence expires soon",
              body: `${data.driverName || "A driver"}'s driving licence expires on ${data.expiresOn || "a near date"} (EAT), in ${data.daysLeft ?? "a few"} days. The driver has been asked to upload the renewed licence.`
            },
        driver_level_message: {
          title: "Message from a driver about their level",
          body: `${data.driverName || "A driver"} wrote: "${data.excerpt || ""}". Reply from Driver levels.`
        },
        driver_cancellations_repeated: {
          title: "Driver keeps cancelling trips",
          body: `${data.driverName || "A driver"} has cancelled ${data.cancellationsThisWeek || "several"} accepted trips in the last 7 days${data.lastReason ? `. Latest reason: ${data.lastReason}` : ""}. Review their trips.`
        },
        driver_trip_cancelled_paid: {
          title: "Driver cancelled a paid trip",
          body: `${data.driverName || "A driver"} cancelled a trip the customer had already paid for${data.reason ? ` (reason: ${data.reason})` : ""}. Arrange another driver or a refund.${Number(data.cancellationsThisWeek) > 1 ? ` This driver has cancelled ${data.cancellationsThisWeek} trips in 7 days.` : ""}`
        },
        driver_referral_withdrawal_requested: {
          title: "Driver asked to withdraw referral earnings",
          body: `${data.driverName || "A driver"} asked to withdraw ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} of referral earnings. Review it in Referrals.`
        },
        sales_partner_owner_disputed: {
          title: "Owner did not confirm a sales partner",
          body: `The owner of "${data.propertyTitle || "a property"}" said ${data.answer === "UNKNOWN_PARTNER" ? "they do not know" : "they were not helped by"} ${data.agentCode || "the sales partner"}. The claim is on hold. Review, revoke or reassign it in Sales.`
        },
        sales_partner_nrms_claim_lapsed: {
          title: "NRMS claim lapsed",
          body: `${data.agentCode || "A sales partner"}'s NRMS claim on "${data.propertyTitle || "a property"}" lapsed: NRMS was not switched on within ${data.days || 90} days. The property is free for a new NRMS claim.`
        },
    };

    const templateData = isOwnerAccountChange ? {
      title: data.changeTitle,
      body: `${data.ownerName ? `Owner ${data.ownerName}` : "An owner"} made this change. Open their account activity to review it.`,
    } : notificationTemplates[template] || {
      title: "Admin Notification",
      body: `Update: ${JSON.stringify(data)}`
    };

    // Severity, area and whether someone must act come from the registry, never from the title.
    const kind = adminKindOf({ meta: { notificationKind: template } });
    const longStayHref = longStayAdminNotificationHref(template, data);
    try {
      // Create notification for admins (no userId/ownerId = visible to all admins)
      const created = await prisma.notification.create({
        data: {
          userId: null,
          ownerId: null,
          title: templateData.title,
          body: templateData.body,
          unread: true,
          requiresAction: kind.requiresAction,
          meta: { ...data, ...(longStayHref ? { href: longStayHref } : {}), notificationKind: template, severity: kind.severity, category: kind.category },
          type: template.startsWith("security_") || isOwnerAccountChange
            ? "system"
            : template.startsWith("transport") || template.startsWith("driver_")
            ? "ride"
            : template.startsWith("careers")
              ? "careers"
            : template.startsWith("owner_payout") || template.startsWith("payment_") || template.startsWith("payout_")
              ? "invoice"
            : template.startsWith("cancellation")
              ? "cancellation"
            : template.startsWith("operator_")
              ? "agent"
            : template.startsWith("tour_")
              ? "booking"
              : template.startsWith("group_stay") || template.startsWith("tour_booking")
                ? "booking"
              : template.startsWith("booking")
                ? "booking"
                : "property"
        } as any
      });

      // Best-effort realtime delivery to authenticated admin dashboards.
      // The database record remains the source of truth if Socket.IO is unavailable.
      try {
        const io = (global as any).io;
        if (io && typeof io.to === "function") {
          const urgent = kind.severity === "critical";

          io.to("admin").emit("admin:notification:new", {
            id: created.id,
            title: created.title,
            body: created.body,
            type: created.type,
            template,
            priority: urgent ? "urgent" : "normal",
            severity: kind.severity,
            category: kind.category,
            requiresAction: kind.requiresAction,
            createdAt: created.createdAt,
            ...(longStayHref ? { meta: { notificationKind: template, href: longStayHref } } : isOwnerAccountChange ? { meta: {
              notificationKind: template,
              accountOwnerId: data.accountOwnerId,
              href: data.href,
            } } : {}),
          });
        }
      } catch {
        // Realtime delivery is optional; the saved inbox notification is not affected.
      }
    } catch (err: any) {
      console.error("[notify] admins - failed to create notification", err?.message || err, template);
    }
  } catch (err: any) {
    console.error("[notify] admins failed", err?.message || err);
  }
}

export async function notifyOwner(ownerId: number, template: string, data: any) {
  try {
    const bookingId = Number(data?.bookingId);
    const bookingReference = Number.isSafeInteger(bookingId) && bookingId > 0
      ? customerBookingReference(bookingId)
      : typeof data?.bookingReference === "string" ? data.bookingReference : null;
    // Create notification in database if Notification model exists
    const notificationTemplates: Record<string, { title: string; body: string }> = {
      event_programme_terms: {
        title: `The terms for ${data.eventName || "the event"} are ready`,
        body: `You can now join as a host. Read the terms for each place, choose what you give and where you are paid, then accept. Joining closes on ${data.joinBy || "the day shown on the page"}.`
      },
      event_programme_joined: {
        title: `${data.propertyTitle || "Your place"} is in ${data.eventName || "the event"}`,
        body: `You accepted the terms. ${data.propertyTitle || "This place"} is paid through ${data.sponsor || "the sponsor"} until ${data.until || "the day in the terms"}. You can read the terms again at any time.`
      },
      event_route_ending: {
        title: `${data.propertyTitle || "Your place"}: event payouts end on ${data.until || "the agreed day"}`,
        body: `Until then this place is paid through ${data.sponsor || "the sponsor"}. After that day payouts go to your usual account by themselves. Check that your usual account is right.`
      },
      event_route_ended: {
        title: `${data.propertyTitle || "Your place"} is paid to your usual account again`,
        body: `Payouts through ${data.sponsor || "the sponsor"} for ${data.eventName || "the event"} have ended. ${data.reason || ""} You do not need to do anything.`
      },
      event_route_fallback: {
        title: `Payouts through ${data.sponsor || "the sponsor"} are not working`,
        body: data.hasOther
          ? `${data.propertyTitle || "Your place"} is paid to your usual account until they work again. Nothing is lost, and you can withdraw now.`
          : `The money of ${data.propertyTitle || "your place"} is safe and waits in your balance. Add another payout account to be paid now.`
      },
      event_rooms_short: {
        title: `Open the rooms you promised for ${data.eventName || "the event"}`,
        body: `${data.propertyTitle || "Your place"} promised ${data.promised} ${Number(data.promised) === 1 ? "room" : "rooms"}, and ${data.missing} ${Number(data.missing) === 1 ? "is" : "are"} not open on NoLSAF. Open them so guests can book you.`
      },
      event_programme_selling: {
        title: `Tickets for ${data.eventName || "the event"} are open`,
        body: `Guests can now book your place together with their entry, ${data.dates || "for the event days"}. Keep the promised rooms open on NoLSAF.`
      },
      event_programme_ended: {
        title: `${data.propertyTitle || "Your place"} is no longer in ${data.eventName || "the event"}`,
        body: `${data.reason ? `Reason: ${data.reason}. ` : ""}Payouts go to your usual account again. Stays already booked are not changed.`
      },
      event_programme_invited: {
        title: `Would you like to host ${data.eventName || "a big event"}?`,
        body: `${data.eventName || "An event"} is planned in ${data.region || "your area"}, ${data.dates || "a date to be confirmed"}. ${data.stays || "Your place"} is near it. Say yes or no in a minute. Your answer does not bind you.`
      },
      event_guests_coming: {
        title: `Guests are coming for ${data.eventName || "an event"}`,
        body: `${data.eventName || "An event"} is in ${data.region || "your area"} on ${data.dates || "dates near you"}. ${data.stays || "Your place"} is near it. Open your rooms and check your prices for those nights, so NoLSAF can bring you guests.`
      },
      long_stay_addon_decided: {
        title: data.status === "APPROVED" ? "Monthly renting is on" : data.status === "PAUSED" ? "Monthly renting paused" : "Monthly renting not approved",
        body: data.status === "APPROVED"
          ? `Tenants can now reserve "${data.propertyTitle || "your listing"}" by the month. Each lease holds its dates on your nightly calendar on its own.`
          : `${data.status === "PAUSED" ? "New monthly reservations are paused" : "The monthly add-on was not approved"} for "${data.propertyTitle || "your listing"}"${data.note ? `: ${data.note}` : "."} Your nightly listing is not affected.`
      },
      long_stay_reservation_lapsed_owner: {
        title: "Reservation lapsed",
        body: `A reservation for "${data.propertyTitle || "your home"}" lapsed because it was not confirmed within 24 hours.`
      },
      long_stay_inspection_passed: {
        title: "Your home passed inspection",
        body: `"${data.propertyTitle || "Your home"}" passed the NoLSAF inspection. It shows as inspected by NoLSAF for a year.`
      },
      long_stay_reinspection_requested: {
        title: "Reinspection requested",
        body: `NoLSAF opened a follow-up visit for ${data.propertyTitle || "your home"}. Follow progress in Long stays, Homes & availability.`
      },
      long_stay_inspection_failed: {
        title: "Your home did not pass inspection",
        body: `"${data.propertyTitle || "Your home"}" did not pass the NoLSAF inspection.${data.note ? ` ${data.note}` : ""} Open Long stays, Homes & availability to submit corrections and photos.`
      },
      long_stay_cancelled_owner: {
        title: "Long stay cancelled by the tenant",
        body: `The tenant cancelled their booking for "${data.propertyTitle || "your home"}". See Long stays for what happens to the first month.`
      },
      long_stay_notice_owner: {
        title: "Tenant gave notice",
        body: `The tenant of "${data.propertyTitle || "your home"}" will leave on ${data.leaveOn || ""}. Refund any unused prepaid months within 14 days of move-out.`
      },
      long_stay_overdue_owner: {
        title: "Lease ended, move-out not confirmed",
        body: `The lease for "${data.propertyTitle || "your home"}" has ended. Confirm the move-out in Long stays once the tenant has left.`
      },
      long_stay_renewal_reminder_owner: {
        title: "Lease ending soon",
        body: `The lease for "${data.propertyTitle || "your home"}" is coming to an end. The tenant has the first right to renew.`
      },
      long_stay_renewal_owner: {
        title: "Tenant wants to renew",
        body: `The tenant of "${data.propertyTitle || "your home"}" asked to renew. Confirm or decline within 24 hours in Long stays.`
      },
      long_stay_claim_owner: {
        title: "Long-stay claim",
        body: `NoLSAF confirmed you owe your tenant ${data.currency || ""} ${Number(data.amount || 0).toLocaleString("en-US")} for "${data.propertyTitle || "your home"}": ${data.reason || ""}. Pay the tenant within 14 days, or it is taken from your next long-stay payout and your long stays are paused.`
      },
      long_stay_claim_overdue_owner: {
        title: "Long-stay claim past due",
        body: `A claim of ${data.currency || ""} ${Number(data.amount || 0).toLocaleString("en-US")} was not paid within 14 days. Your long stays are paused and it will be taken from your next long-stay payout.`
      },
      long_stay_moved_in_owner: {
        title: "Move-in confirmed",
        body: `Move-in at "${data.propertyTitle || "your home"}" is confirmed${data.by === "AUTO" ? " automatically, because one side did not answer within 72 hours" : data.by === "ADMIN" ? " by NoLSAF" : ""}. ${data.review
          ? data.mismatch ? "The balance you received and the balance the tenant paid do not match, so NoLSAF checks this before sending your first-month payout." : "NoLSAF is checking this booking before sending your first-month payout."
          : "NoLSAF reviews and sends your first-month payout next."}`
      },
      long_stay_payout_paid: {
        title: "Long-stay payout sent",
        body: `NoLSAF sent your first-month payout${data.propertyTitle ? ` for "${data.propertyTitle}"` : ""}${data.amount ? ` (TSh ${Number(data.amount).toLocaleString("en-US")})` : ""}. Reference ${data.reference || ""}. Confirm in Long stays when you receive it.`
      },
      long_stay_payout_failed_owner: {
        title: "Long-stay payout did not go through",
        body: `Your first-month payout for "${data.propertyTitle || "your home"}" did not reach your account. The money is still with NoLSAF. Check your payout account and ask for the payout again in Long stays.`
      },
      long_stay_problem_owner: {
        title: "Booking under review",
        body: `${data.problem ? `This problem was reported for "${data.propertyTitle || "your home"}": ${data.problem}.` : `A problem was reported for "${data.propertyTitle || "your home"}".`} ${data.replyBy ? `Give your side by ${data.replyBy}, before NoLSAF decides.` : "NoLSAF is reviewing it and will tell you the decision."}${data.payoutHeld ? " Your first-month payout waits until then." : ""}`
      },
      long_stay_issue_owner: {
        title: "Your tenant needs something fixed",
        body: `The tenant of "${data.propertyTitle || "your home"}" reported: ${data.problem || "a problem"}. Agree on the fix with them by message in Long stays.`
      },
      long_stay_report_closed_owner: {
        title: "Problem report closed",
        body: `NoLSAF closed the report "${data.problem || "Problem"}" for "${data.propertyTitle || "your home"}": ${data.outcome || "decided by NoLSAF"}.`
      },
      long_stay_decision_owner: {
        title: "NoLSAF decided on your booking",
        body: `${data.to === "ENDED" ? "The stay at" : "The booking for"} "${data.propertyTitle || "your home"}" ${data.to === "CANCELLED" ? "was cancelled" : data.to === "ENDED" ? "was ended" : "continues"}. ${data.money === "REFUND_DUE"
          ? "The first month goes back to the tenant."
          : data.money === "REVIEW" ? "The first month stays held while NoLSAF finishes its review."
          : data.money === "READY" ? "The hold on the first month is lifted. Your payout follows the normal steps." : "Your first-month payout is not changed."}`
      },
      long_stay_request_withdrawn_owner: {
        title: "Tenant withdrew",
        body: `The tenant withdrew their reservation for "${data.propertyTitle || "your home"}" before paying. Those dates are open again.`
      },
      long_stay_access_owner: {
        title: data.state === "ON" ? "Long stays are on" : data.state === "PAUSED" ? "Long stays paused" : "Long stays are off",
        body: data.state === "ON"
          ? "NoLSAF switched on long stays for your account. You can rent your homes by the month."
          : `NoLSAF ${data.state === "PAUSED" ? "paused" : "switched off"} long stays for your account${data.reason ? `: ${data.reason}` : ""}. Contact NoLSAF support if you have a question.`
      },
      long_stay_confirm_move_in_owner: {
        title: "Confirm the move-in",
        body: `The tenant confirmed move-in at "${data.propertyTitle || "your home"}". Confirm the balance you received, or report a problem, within 72 hours.`
      },
      long_stay_payment_expired_owner: {
        title: "Lease closed, not paid",
        body: `The tenant did not pay the first month for "${data.propertyTitle || "your home"}" within 48 hours, so the lease was closed. Your home is open to new requests.`
      },
      long_stay_reserved_owner: {
        title: "Home reserved",
        body: `The tenant paid the first month for "${data.propertyTitle || "your home"}". NoLSAF holds it until move-in is confirmed.`
      },
      long_stay_lease_waiting: {
        title: "Lease waiting for you",
        body: `The tenant accepted the lease for "${data.propertyTitle || "your home"}". Accept it in Long stays so they can pay.`
      },
      long_stay_lease_signed_owner: {
        title: "Lease signed",
        body: `Both sides accepted the lease for "${data.propertyTitle || "your home"}". The tenant now has 48 hours to pay the first month.`
      },
      long_stay_message: {
        title: "New message about a long stay",
        body: `${data.fromName || "Someone"} wrote about "${data.propertyTitle || "a home"}". Open Long stays to reply.`
      },
      assisted_listing_started: {
        title: "A NoLSAF partner is listing your property",
        body: `${data.partnerName || "A NoLSAF sales partner"} is preparing ${data.propertyTitle || "a property"} to go live on NoLSAF for you. You do not need to do anything. Not expecting this? Open ${data.noticeLink || "the link in this notice"} or contact NoLSAF support.`
      },
      assisted_listing_rent_confirm: {
        title: "Please confirm your monthly rent",
        body: `${data.partnerName || "A NoLSAF sales partner"} listed ${data.propertyTitle || "your property"} for monthly rent: ${data.rentSummary || "see the link"}. It goes live only after you confirm. Confirm or tell us it is wrong: ${data.noticeLink || "the link in this notice"}.`
      },
      assisted_listing_live: {
        title: "Your property is live on NoLSAF",
        body: `${data.propertyTitle || "Your property"} is now live on NoLSAF. Add your payout account to receive booking money. Not expecting this? Open ${data.noticeLink || "the link in this notice"}.`
      },
      guest_code_request_resolved: {
        title: "Guest check-in code resent",
        body: `NoLSAF resent the check-in code to the guest for booking ${data.bookingReference || ""}${data.destinationMasked ? ` (${data.destinationMasked})` : ""}. Ask the guest to show it at the desk.`
      },
      guest_code_request_rejected: {
        title: "Guest code request closed",
        body: `NoLSAF did not resend the check-in code for booking ${data.bookingReference || ""}${data.note ? `: ${data.note}` : "."}`
      },
      nrms_agent_booking_request: {
        title: "New agent booking request",
        body: `${data.agencyName || "A travel agent"} requested to book ${data.rooms || 1} room(s) at "${data.propertyTitle || "your property"}" (${data.checkIn || ""} to ${data.checkOut || ""}). Review it in Travel agents before the hold expires.`
      },
      nrms_agent_partnership_requested: {
        title: "New accommodation partnership request",
        body: `${data.agencyName || "A verified tour operator"} requested a partnership with "${data.propertyTitle || "your property"}". Review the request in Partnership requests; no rates or inventory are shared until you approve it.`
      },
      nrms_agent_invitation_accepted: {
        title: "Hotel invitation accepted",
        body: `${data.agencyName || "The tour operator"} accepted your invitation for "${data.propertyTitle || "your property"}". Review verification and commercial access before activation.`
      },
      nrms_agent_invitation_rejected: {
        title: "Hotel invitation declined",
        body: `${data.agencyName || "The tour operator"} declined your invitation for "${data.propertyTitle || "your property"}".${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      nrms_partnership_activated: {
        title: "Accommodation partnership active",
        body: `The partnership between "${data.propertyTitle || "your property"}" and ${data.agencyName || "the tour operator"} is active again.${data.reason ? ` Central review note: ${data.reason}` : ""}`
      },
      nrms_partnership_suspended: {
        title: "Accommodation partnership suspended",
        body: `The partnership between "${data.propertyTitle || "your property"}" and ${data.agencyName || "the tour operator"} was suspended. New booking activity is blocked while existing reservation records remain available.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      nrms_partnership_terminated: {
        title: "Accommodation partnership ended",
        body: `The partnership between "${data.propertyTitle || "your property"}" and ${data.agencyName || "the tour operator"} was terminated. New bookings and rate access are no longer available.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      owner_payout_recovery_opened: {
        title: "Amount to be recovered from your next payouts",
        body: `You were already paid for a stay that later had ${data.reasonText || "a refund"}. Your share, ${data.amountText || "the amount"}, will be deducted from your next payouts and shown on your statement (Property Owner Disbursement Policy 6.3.3).`
      },
      owner_payout_recovery_repay: {
        title: "Please repay an outstanding amount",
        body: `${data.amountText || "An amount"} from an earlier refund has not been covered by your payouts within 7 business days. Please repay it or contact NoLSAF support to agree how it will be settled (Property Owner Disbursement Policy 6.3.3).`
      },
      owner_payout_unclaimed_reminder: {
        title: "Your payout will be sent automatically",
        body: `${data.amountText || "Your payout"} is ready to withdraw. If you do not withdraw it, NoLSAF will send it to ${data.destination || "your verified payout account"} automatically on ${data.sendOnText || "the scheduled date"}. You can withdraw it sooner from My Payouts.`
      },
      owner_payout_withdrawal_review: {
        title: "Withdrawal request under review",
        body: `Your ${withdrawalRequestLabel(data)} needs a check by our payments team. Please do not submit it again. We will update its status after review.`
      },
      owner_payout_withdrawal_paid: {
        title: "Your money has been sent",
        body: `${data.amountText || "Your withdrawal"} was sent to ${data.destination || "your payout account"}${data.paidAt ? `, ${data.paidAt}` : ""}.`
      },
      owner_payout_event_paid: {
        title: "Your event money has been sent",
        body: `${data.amountText || "Your hired event payout"} was sent to your payout account.`
      },
      owner_payout_delayed: {
        title: "Your payout is taking longer",
        body: data.stage === "CONFIRMING"
          ? `${data.amountText || "Your payout"} was sent, and the payment company has not confirmed it yet. We keep checking and will tell you here. You do not need to ask again.`
          : `${data.amountText || "Your payout"} is being checked by our payments team before it is sent. Your money is safe with NoLSAF. We will tell you here when it is sent.`
      },
      owner_payout_not_sent: {
        title: "Your payout did not go through",
        body: `${data.amountText || "Your payout"} did not reach your account. It is still owed to you, and our payments team will follow it up. Check that your payout account is correct.`
      },
      owner_payout_withdrawal_failed: {
        title: "Withdrawal could not be sent",
        body: `Your withdrawal of ${data.amountText || "your requested amount"} could not be sent, so no money left your NoLSAF balance. It is back in Ready; you can withdraw it again from My Payouts.`
      },
      owner_payout_withdrawal_reset: {
        title: "Withdrawal is ready to confirm again",
        body: `Our payments team checked ${withdrawalRequestLabel(data)} and returned it to Ready. Request a new code in My Payouts if you still want to withdraw.`
      },
      property_review_received: {
        title: "New guest review",
        body: `A guest left a ${Number(data.rating) >= 1 && Number(data.rating) <= 5 ? `${Number(data.rating)}-star ` : ""}review on "${data.propertyTitle || "your property"}". Read it and reply from Guest reviews; your reply is shown under the review.`
      },
      property_submitted: {
        title: "Property Submitted for Review",
        body: `Your property "${data.propertyTitle || 'Property'}" has been submitted and is now under review by our team. You will be notified once the review is complete.`
      },
      property_approved: {
        title: "Property Approved",
        body: `Great news! Your property "${data.propertyTitle || 'Property'}" has been approved and is now live on the platform.`
      },
      event_hire_approved: {
        title: "Event hire approved",
        body: `"${data.propertyTitle || "Your property"}" is approved for event hire. NoLSAF sales partners can offer it for events once event booking opens.`
      },
      event_hire_returned: {
        title: "Event hire needs changes",
        body: `NoLSAF looked at the event hire for "${data.propertyTitle || "your property"}". ${data.reason ? `What to change: ${data.reason}` : "Open it to see what to change."}`
      },
      property_rejected: {
        title: "Property Review Update",
        body: `Your property "${data.propertyTitle || 'Property'}" requires some changes. ${data.reasons ? `Reasons: ${Array.isArray(data.reasons) ? data.reasons.join(', ') : data.reasons}.` : ''} ${data.note ? `Note: ${data.note}` : ''}`
      },
      property_suspended: {
        title: "Property Suspended",
        body: `Your property "${data.propertyTitle || 'Property'}" has been temporarily suspended. ${data.reason ? `Reason: ${data.reason}. ` : ''}${data.referenceCode ? `Reference: ${data.referenceCode}. Quote this code in any appeal.` : ''}`
      },
      property_unsuspended: {
        title: "Property Reinstated",
        body: `Your property "${data.propertyTitle || 'Property'}" has been reinstated and is now live again.`
      },
      cancellation_status_update: {
        title: "About your cancellation",
        body: cancellationWords(data.status, data.decisionNote)
      },
      cancellation_message: {
        title: "A message about your cancellation",
        body: "NoLSAF wrote to you about your cancellation. Open it to read and answer."
      },
      tour_cancellation_evidence_requested: {
        title: "Evidence requested for your tour cancellation",
        body: `NoLSAF requested supporting evidence for tour cancellation case #${data.caseId || ""}. Open your tour booking and upload the requested files in the cancellation case.`
      },
      agent_support_reply: { title: "NoLSAF replied to your support request", body: `Support request #${data.supportRequestId} has a new reply. Open the shared support record to read it.` },
      agent_support_resolved: { title: "Your support request was resolved", body: `Support request #${data.supportRequestId} was marked resolved. Open the shared record to review the replies.` },
      tour_case_operator_message: {
        title: "Tour operator responded to your case",
        body: `Your tour operator added an update to case #${data.caseId || ""}${data.bookingCode ? ` for booking ${data.bookingCode}` : ""}. Open the tour booking to review the shared case activity.`
      },
      booking_created: {
        title: "New Booking Received",
        body: `You have a new booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` for "${data.propertyTitle}"` : ""}${data.checkIn ? ` (check-in: ${data.checkIn})` : ""}. Open your bookings to view details and prepare for check-in.`
      },
      // Progressive cancellation stages — one template per admin step
      cancellation_reviewing: {
        title: "Cancellation Request Under Review",
        body: `A guest has requested to cancel their booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""}. The admin team is reviewing this request. No changes to your booking yet.`
      },
      cancellation_processing: {
        title: "Booking Cancelled — Refund Processing",
        body: `The cancellation request for booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} has been approved. The booking is now cancelled and the check-in code has been voided. The guest's refund is being processed.`
      },
      cancellation_refunded: {
        title: "Guest Refund Completed",
        body: `The refund for the cancelled booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} has been completed. The guest has received their payment.`
      },
      cancellation_withdrawn: {
        title: "The guest is coming after all",
        body: `The guest took back their request to cancel booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""}. The booking stays active and the check-in code is still valid.`
      },
      cancellation_rejected: {
        title: "Cancellation Request Rejected",
        body: `The cancellation request for booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} has been rejected. The booking remains active and the check-in code is still valid.`
      },
      // NRMS admin enforcement (NRMS_ADMIN_OVERSIGHT.md phase 2). Every action
      // is reasoned and the owner is always told what happened and why.
      nrms_enrollment_suspended: {
        title: "NRMS Access Suspended",
        body: `Your NRMS workspace has been suspended by NoLSAF. ${data.reason ? `Reason: ${data.reason}. ` : ""}${data.referenceCode ? `Reference: ${data.referenceCode}. ` : ""}Your marketplace account is not affected. Quote the reference when contacting partnerships.`
      },
      nrms_enrollment_restored: {
        title: "NRMS Access Restored",
        body: `Your NRMS workspace has been restored. ${data.reason ? `Note: ${data.reason}.` : ""} All property operations are available again.`
      },
      nrms_property_frozen: {
        title: "NRMS Property Frozen",
        body: `NRMS operations for "${data.propertyTitle || 'your property'}" have been frozen by NoLSAF. ${data.reason ? `Reason: ${data.reason}. ` : ""}${data.referenceCode ? `Reference: ${data.referenceCode}. ` : ""}Your other properties and marketplace listing are not affected.`
      },
      nrms_property_unfrozen: {
        title: "NRMS Property Reopened",
        body: `NRMS operations for "${data.propertyTitle || 'your property'}" are open again. ${data.reason ? `Note: ${data.reason}.` : ""}`
      },
      nrms_staff_disabled: {
        title: "NRMS Staff Member Disabled",
        body: `The staff member ${data.staffName || 'account'} has been disabled across all NRMS properties by NoLSAF. ${data.reason ? `Reason: ${data.reason}.` : ""} Their sessions have been signed out.`
      },
      nrms_invites_invalidated: {
        title: "Pending NRMS Staff Invites Cancelled",
        body: `Pending staff invites for "${data.propertyTitle || 'your property'}" were cancelled by NoLSAF. ${data.reason ? `Reason: ${data.reason}.` : ""} You can re-invite staff at any time.`
      },
      nrms_fiscal_suspended: {
        title: "TRA Receipts Paused",
        body: `TRA fiscal receipting for "${data.propertyTitle || 'your property'}" has been paused by NoLSAF pending review. ${data.reason ? `Reason: ${data.reason}. ` : ""}Your guests can still pay and every other part of your property works normally. Receipts already waiting to be sent are kept.`
      },
      nrms_fiscal_restored: {
        title: "TRA Receipts Resumed",
        body: `TRA fiscal receipting for "${data.propertyTitle || 'your property'}" has been restored. ${data.reason ? `Note: ${data.reason}. ` : ""}Receipts start again when your next business day opens.`
      },
      nrms_qr_ordering_frozen: {
        title: "Guest QR Ordering Paused",
        body: `Guest QR ordering for "${data.propertyTitle || 'your property'}" has been paused by NoLSAF. ${data.reason ? `Reason: ${data.reason}. ` : ""}${data.referenceCode ? `Reference: ${data.referenceCode}. ` : ""}Staff ordering continues to work normally.`
      },
      nrms_qr_ordering_unfrozen: {
        title: "Guest QR Ordering Resumed",
        body: `Guest QR ordering for "${data.propertyTitle || 'your property'}" is live again. ${data.reason ? `Note: ${data.reason}.` : ""}`
      },
      nrms_qr_points_deactivated: {
        title: "QR Order Points Deactivated",
        body: `All QR order points for "${data.propertyTitle || 'your property'}" were deactivated by NoLSAF. ${data.reason ? `Reason: ${data.reason}.` : ""} You can rotate them to print fresh codes once resolved.`
      },
      nrms_pay_instructions_cleared: {
        title: "Guest Payment Details Removed",
        body: `The guest payment details shown on your QR order page for "${data.propertyTitle || 'your property'}" were removed by NoLSAF pending review. ${data.reason ? `Reason: ${data.reason}.` : ""} Please re-enter correct details on the QR order points page.`
      },
      nrms_trial_changed: {
        title: "NRMS Trial Date Updated",
        body: `The NRMS trial for "${data.propertyTitle || 'your property'}" now ends on ${data.trialEndsAt ? new Date(data.trialEndsAt).toLocaleDateString("en-TZ") : 'the updated date'}. ${data.shortening ? 'This change includes at least 7 days notice. ' : ''}${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_unpaid_limit_changed: {
        title: "NRMS Account Limit Updated",
        body: `The unpaid NRMS limit for "${data.propertyTitle || 'your property'}" is now TZS ${Number(data.unpaidLimit || 0).toLocaleString("en-TZ")}. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_credit_granted: {
        title: "NRMS Credit Applied",
        body: `NoLSAF applied a TZS ${Number(data.amount || 0).toLocaleString("en-TZ")} credit to "${data.propertyTitle || 'your property'}". ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_policy_changed: {
        title: "NRMS Pricing Policy Updated",
        body: `"${data.propertyTitle || 'Your property'}" now uses NRMS pricing policy ${data.version || 'the selected version'}. Existing usage charges did not change. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_balance_reminder: {
        title: "NRMS Balance Reminder",
        body: `The NRMS balance for "${data.propertyTitle || 'your property'}" is TZS ${Number(data.unpaidBalance || 0).toLocaleString("en-TZ")}. You can continue operating and pay from the NRMS billing page.`
      },
      nrms_balance_warning: {
        title: "NRMS Balance Warning",
        body: `The NRMS balance for "${data.propertyTitle || 'your property'}" is TZS ${Number(data.unpaidBalance || 0).toLocaleString("en-TZ")}. If it reaches the TZS ${Number(data.unpaidLimit || 0).toLocaleString("en-TZ")} limit, a ${Number(data.graceDays || 0)} day grace period starts before operations are restricted.`
      },
      nrms_payment_required: {
        title: "NRMS Payment Required",
        body: `The grace period for "${data.propertyTitle || 'your property'}" has ended. Settle the NRMS statement to restore normal operations.`
      },
      nrms_payment_unconfirmed: {
        title: "Your NRMS Payment Is Being Verified",
        body: `Your payment of ${Number(data.amount || 0).toLocaleString("en-TZ")} ${data.currency || "TZS"} for "${data.propertyTitle || 'your property'}" has no provider confirmation yet. If you completed it, do not pay again. NoLSAF is verifying it and your account will update shortly.`
      },
      nrms_payment_reconciled: {
        title: "NRMS Payment Reconciled",
        body: `NoLSAF reconciled the NRMS payment for "${data.propertyTitle || 'your property'}". ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_payment_token_voided: {
        title: "NRMS Payment Attempt Voided",
        body: `A payment attempt for "${data.propertyTitle || 'your property'}" was voided so you can retry. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_signal_reviewed: {
        title: "NRMS Activity Review",
        body: `NoLSAF reviewed ${String(data.kind || 'an activity signal').replace(/_/g, ' ').toLowerCase()} for "${data.propertyTitle || 'your property'}". ${data.reason ? `Note: ${data.reason}.` : ""} This review did not automatically restrict your account.`
      },
      nrms_channel_health_alert: {
        title: `${data.severity === "CRITICAL" ? "Critical" : "Channel"} OTA Sync Alert`,
        body: `${data.provider || "OTA"} synchronization for "${data.propertyTitle || "your property"}" needs attention.${Array.isArray(data.reasons) && data.reasons.length ? ` ${data.reasons.join("; ")}.` : ""} NRMS operations has been alerted.`
      },
      nrms_stop_sell_confirmed: {
        title: data.action === "RELEASE" ? "OTA Inventory Reopened" : "Emergency OTA Stop-sell Confirmed",
        body: `${data.provider || "The OTA"} confirmed ${data.action === "RELEASE" ? "inventory restoration" : "the emergency stop-sell"} for "${data.propertyTitle || "your property"}" from ${data.from || "the selected date"} through ${data.to || "the selected date"}. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_dispute_exported: {
        title: "NRMS Support Export Created",
        body: `NoLSAF created a support export for "${data.propertyTitle || 'your property'}" covering the requested period. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      nrms_retention_scheduled: {
        title: "NRMS Data Retention Scheduled",
        body: `Closed-account retention was scheduled for "${data.propertyTitle || 'your property'}". Guest identifiers are retained for ${Number(data.guestRetentionDays || 730)} days and operational free text for ${Number(data.operationalRetentionDays || 2555)} days from closure. Financial and audit records remain. ${data.reason ? `Reason: ${data.reason}.` : ""}`
      },
      security_new_sign_in: {
        title: "New sign-in to your account",
        body: `Your account was just signed in from ${data.device || "a device"} you have not used before. If this was not you, sign that device out and change your password.`
      },
      // Legacy alias kept for backward compatibility
      booking_cancelled_by_guest: {
        title: "Booking Cancelled — Refund Processing",
        body: `A guest's cancellation request for booking${bookingReference ? ` ${bookingReference}` : ""}${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""} has been approved. The check-in code has been voided and the booking is now cancelled.`
      },
    };

    const templateData = notificationTemplates[template] || {
      title: "Notification",
      body: `Update regarding your property.`
    };

    // Create notification in database (this is the "on-site inbox")
    try {
      const created = await prisma.notification.create({
        data: {
          ownerId: Number(ownerId),
          userId: Number(ownerId), // Also set userId for consistency
          title: templateData.title,
          body: templateData.body,
          unread: true,
          meta: { ...data, ...(bookingReference ? { bookingReference } : {}), notificationKind: template },
          type: template.startsWith("cancellation")
            ? "cancellation"
            : template.startsWith("booking")
              ? "booking"
              : template.startsWith("owner_payout")
                ? "invoice"
                : "property"
        }
      });

      // Best-effort realtime emit (if clients join rooms)
      try {
        const io = (global as any).io;
        if (io && typeof io.to === "function") {
          io.to(`owner:${ownerId}`).emit("notification:new", { id: created.id, ownerId, type: created.type, title: created.title, body: created.body, createdAt: created.createdAt });
          io.to(`user:${ownerId}`).emit("notification:new", { id: created.id, userId: ownerId, type: created.type, title: created.title, body: created.body, createdAt: created.createdAt });
        }
      } catch {
        // ignore
      }
    } catch (err: any) {
      // Log error but don't fail the main operation
      console.error("[notify] owner - failed to create notification", err?.message || err, ownerId, template);
    }
  } catch (err: any) {
    console.error("[notify] owner failed", err?.message || err);
  }
}

/**
 * Persist a user notification, optionally alongside the change that triggered it.
 */
/**
 * Every sales_* template is shown in the Sales workspace (type "sales"),
 * except these, which go to people who are not (yet) partners: property owners
 * asked to confirm a partner, and an applicant whose team request was declined.
 */
const SALES_TEMPLATES_NOT_FOR_PARTNERS = new Set([
  "sales_owner_confirmation_requested",
  "sales_owner_confirmation_reminder",
  "sales_team_invite_declined",
]);

export async function createUserNotification(db: Pick<Prisma.TransactionClient, "notification">, userId: number, template: string, data: any) {
    const notificationTemplates: Record<string, { title: string; body: string }> = {
      nrms_agent_verification_decided: {
        title: data.decision === "VERIFIED" ? "Agency verified" : "Agency verification needs attention",
        body: data.decision === "VERIFIED"
          ? `${data.legalName || "Your agency"} has been verified by NoLSAF. You can accept hotel invitations and hotels can activate your booking access.`
          : `${data.legalName || "Your agency"} was not verified.${data.note ? ` Reason: ${data.note}` : " Contact NoLSAF support for assistance."}`,
      },
      nrms_agent_invitation_accepted: {
        title: "Agency accepted your invitation",
        body: `${data.agencyName || "A travel agency"} accepted the relationship with "${data.propertyTitle || "your property"}". Once NoLSAF verification is complete, you can activate its rate access.`,
      },
      nrms_agent_hotel_invitation: {
        title: "New hotel invitation",
        body: `${data.propertyTitle || "A hotel"} invited your agency to a booking relationship. Review and accept it in the Agent Portal before the hotel can activate access.`,
      },
      nrms_partnership_activated: {
        title: "Hotel partnership activated",
        body: `Your partnership with "${data.propertyTitle || "the hotel"}" is active. Only the approved rates, rooms and booking mode are available through your established accommodation workspace.`,
      },
      nrms_partnership_rejected: {
        title: "Hotel partnership request declined",
        body: `"${data.propertyTitle || "The hotel"}" declined the accommodation partnership request.${data.reason ? ` Reason: ${data.reason}` : ""}`,
      },
      nrms_partnership_suspended: {
        title: "Hotel partnership suspended",
        body: `Your partnership with "${data.propertyTitle || "the hotel"}" was suspended. New booking activity is blocked while existing reservation records remain available.${data.reason ? ` Reason: ${data.reason}` : ""}`,
      },
      nrms_partnership_terminated: {
        title: "Hotel partnership ended",
        body: `Your partnership with "${data.propertyTitle || "the hotel"}" was terminated. New bookings and rate access are no longer available.${data.reason ? ` Reason: ${data.reason}` : ""}`,
      },
      nrms_agent_request_approved: {
        title: "Booking approved",
        body: `Your request to book "${data.propertyTitle || "the hotel"}" (${data.checkIn || ""} to ${data.checkOut || ""}) was approved. Open My bookings to view it.`
      },
      nrms_agent_request_declined: {
        title: "Booking declined",
        body: `Your request to book "${data.propertyTitle || "the hotel"}" (${data.checkIn || ""} to ${data.checkOut || ""}) was declined.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      agent_assignment_assigned: {
        title: "New assignment assigned",
        body: `You have a new assignment${data.requestId ? ` #${data.requestId}` : ""}${data.tripType ? ` (${data.tripType})` : ""}. Open your dashboard to view details.`
      },
      agent_assignment_updated: {
        title: "Assignment updated by admin",
        body: `Your assignment${data.requestId ? ` #${data.requestId}` : ""} has an update from the admin team. Open the assignment to review the latest details.`
      },
      agent_assignment_completed: {
        title: "Assignment marked completed",
        body: `Assignment${data.requestId ? ` #${data.requestId}` : ""} was marked COMPLETED. Check the assignment for the final response and outputs.`
      },
      agent_tour_booking_paid: {
        title: "New paid tour booking",
        body: `Tour booking ${data.bookingCode || ""} has been paid. Guest: ${data.guestName || "not given"}. Amount: ${data.currency || ""} ${Number(data.amount || 0).toLocaleString("en-US")}.`
      },
      agent_payout_verified: {
        title: "Payout claim verified",
        body: `Your payout claim for booking ${data.bookingCode || "on your trip"} has been verified by NoLSAF. ${data.reason ? `Note: ${data.reason}` : "It is now awaiting approval."}`
      },
      agent_payout_approved: {
        title: "Payout approved",
        body: `Your payout for booking ${data.bookingCode || "on your trip"} has been approved and is queued for payment.`
      },
      agent_payout_disbursed: data.tranche === "ADVANCE"
        ? {
            title: "Trip advance paid",
            body: `Your advance${data.amount ? ` of ${[data.currency, Number(data.amount).toLocaleString("en-US")].filter(Boolean).join(" ")}` : ""} for booking ${data.bookingCode || "on your trip"} has been paid${data.paymentRef ? ` (ref: ${data.paymentRef})` : ""}. The balance follows after the trip.`
          }
        : {
            title: "Payout paid",
            body: `Your payout for booking ${data.bookingCode || "on your trip"} has been paid${data.paymentRef ? ` (ref: ${data.paymentRef})` : ""}.`
          },
      agent_advance_approved: {
        title: "Trip advance approved",
        body: `Your advance for booking ${data.bookingCode || "on your trip"} has been approved and is queued for payment.`
      },
      agent_advance_rejected: {
        title: "Trip advance not approved",
        body: `Your advance request for booking ${data.bookingCode || "on your trip"} was not approved. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."}`
      },
      // New sign-in alerts (lib/newSignInAlert.ts). In the app as well as by
      // email, so the person still sees it if someone else holds the inbox.
      security_new_sign_in: {
        title: "New sign-in to your account",
        body: `Your account was just signed in from ${data.device || "a device"} you have not used before. If this was not you, sign that device out and change your password.`
      },
      agent_new_sign_in: {
        title: "New sign-in to your account",
        body: `Your operator account was just signed in from ${data.device || "a device"} you have not used before. If this was not you, sign that device out and change your password.`
      },
      agent_balance_claimable: {
        title: "Trip balance ready to claim",
        body: `Booking ${data.bookingCode || "on your trip"} is completed. You can now claim your balance.`
      },
      agent_payout_rejected: {
        title: "Payout claim rejected",
        body: `Your payout claim for booking ${data.bookingCode || "on your trip"} was rejected. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."}`
      },
      // Operator account milestones. Each one links to where the operator acts
      // (see agentNotificationAction.ts).
      agent_contract_ready: {
        title: "Your partnership agreement is ready to sign",
        body: `NoLSAF has signed your Tour Operator Partnership Agreement${data.version ? ` (version ${data.version})` : ""}. Review it and add your signature to finish setting up your account.`
      },
      agent_profile_approved: {
        title: "Your operator profile is approved",
        body: `${data.companyName ? `${data.companyName} is` : "Your company profile is"} now live on NoLSAF. Travellers can see your company details and tours.`
      },
      agent_profile_changes_requested: {
        title: "Your operator profile needs changes",
        body: `NoLSAF reviewed your profile and asked for changes before it goes live.${data.reason ? ` Reason: ${data.reason}` : ""} Update it and submit it again.`
      },
      agent_document_approved: {
        title: "Document approved",
        body: `Your ${data.documentLabel || "document"} was checked and approved.`
      },
      agent_document_rejected: {
        title: "Document needs replacing",
        body: `Your ${data.documentLabel || "document"} could not be accepted.${data.reason ? ` Reason: ${data.reason}` : ""} Upload a new copy.`
      },
      agent_account_restored: {
        title: "Your operator access is restored",
        body: "Your account is active again. You can sign in, take bookings and claim payouts as before."
      },
      booking_payment_case_closed_not_paid: {
        title: "We checked your payment",
        body: `We checked with the payment provider and no payment reached NoLSAF for your booking${data.propertyTitle ? ` at "${data.propertyTitle}"` : ""}, so no check-in code was issued. If money left your account, keep the provider receipt and contact NoLSAF support with case ${data.caseReference || ""}. Otherwise you can book and pay again.`
      },
      // Sales Partner Workspace. See docs/SALES_PARTNER_WORKSPACE.md section 13.
      sales_partner_contract_sent: {
        title: "Your sales partner agreement is ready",
        body: `Agreement ${data.contractNumber || ""} is ready to review and sign. Your agent code is ${data.agentCode || ""}. The workspace opens once the agreement is signed and activated.`
      },
      sales_partner_contract_signed: {
        title: "Agreement signed",
        body: `We have received your signed agreement ${data.contractNumber || ""}. Your sales workspace opens once an administrator activates it.`
      },
      sales_partner_workspace_activated: {
        title: "Sales workspace activated",
        body: `Your sales partner workspace is now open. Agreement ${data.contractNumber || ""} runs until ${data.expiresAt ? new Date(data.expiresAt).toDateString() : "its expiry date"}.`
      },
      sales_partner_workspace_suspended: {
        title: "Sales workspace suspended",
        body: "Your NoLSAF sales workspace and ID card are paused. Your other NoLSAF account features still work. Contact NoLSAF support for details."
      },
      sales_partner_lines_changed: {
        title: "What you sell has changed",
        body: `NoLSAF updated your lines. You now sell: ${data.lines || "no lines"}.${data.added ? ` Added: ${data.added}.` : ""}${data.removed ? ` Removed: ${data.removed}; what you already signed keeps earning.` : ""}`
      },
      sales_partner_workspace_reinstated: {
        title: "Sales workspace open again",
        body: "Your NoLSAF sales workspace is open again and your ID card verifies, as long as it has not expired."
      },
      sales_partner_agency_granted: {
        title: "Agency Desk ready for your review",
        body: "NoLSAF has selected you for the Agency Desk. Read and accept the agency addendum in your sales workspace to start."
      },
      sales_partner_agency_suspended: {
        title: "Agency Desk paused",
        body: "Your Agency Desk access is paused and your booking links no longer credit new bookings. Your sales workspace still works. Contact NoLSAF support for details."
      },
      sales_partner_agency_group_confirmed: {
        title: "Your client confirmed the group stay",
        body: `Group stay request ${data.reference || ""} is confirmed and open for owner offers. Invite owners and shortlist the best offers for your client.`
      },
      sales_partner_agency_group_offer: {
        title: "A new owner offer",
        body: `An owner sent an offer for your client's group stay${data.clientName ? ` (${data.clientName})` : ""}. Shortlist up to three for your client to choose from.`
      },
      sales_partner_agency_group_chosen: {
        title: "Your client chose an offer",
        body: `Your client${data.clientName ? ` ${data.clientName}` : ""} chose a property. They have until ${data.dueAt || "the deadline"} to pay NoLSAF in full. Follow up so the dates are not lost.`
      },
      sales_partner_agency_group_paid: {
        title: "Your client paid in full",
        body: `The group stay${data.clientName ? ` for ${data.clientName}` : ""} is paid in full to NoLSAF. Your earning is recorded shortly.`
      },
      sales_partner_agency_group_expired: {
        title: "Payment window ended",
        body: `Your client${data.clientName ? ` ${data.clientName}` : ""} did not pay in time, so the held dates were released. Prepare a new request if they still want to travel.`
      },
      sales_partner_agency_revoked: {
        title: "Agency Desk closed",
        body: "Your Agency Desk access has ended and your booking links are closed. Bookings already credited to you are unaffected."
      },
      sales_partner_contract_expiring: {
        title: "Your agreement is expiring soon",
        body: `Agreement ${data.contractNumber || ""} expires in ${data.daysRemaining ?? "a few"} days. Earnings stop accruing once it lapses, so arrange a renewal before then.`
      },
      sales_partner_attribution_approved: {
        title: "Property approved to your portfolio",
        body: `${data.propertyName || "A property"} has been verified as yours for ${data.productType || "the agreed product"}. It will now generate earnings for you.`
      },
      sales_assisted_listing_returned: {
        title: "Listing returned for changes",
        body: `NoLSAF returned "${data.propertyTitle || "your assisted listing"}" for changes.${data.reasons ? ` ${data.reasons}` : ""} Open the lead to fix it and submit again.`
      },
      sales_assisted_owner_rent_confirmed: {
        title: "Owner confirmed the rent",
        body: `The owner of "${data.propertyTitle || "the property"}" confirmed the monthly rent you set (${data.rentSummary || "long stay"}). NoLSAF can now approve the listing.`
      },
      sales_assisted_listing_approved: {
        title: "Assisted listing is live",
        body: `"${data.propertyTitle || "The property"}" you listed for its owner is now live on NoLSAF. The owner has been told by SMS.`
      },
      sales_assisted_listing_paused: {
        title: "Assisted listing paused",
        body: `"${data.propertyTitle || "A listing"}" was paused${data.reason ? `: ${data.reason}` : " while NoLSAF checks with the owner"}. You cannot edit it until NoLSAF resolves it.`
      },
      sales_distribution_paused: {
        title: "Your collection link is paused",
        body: `NoLSAF paused your public collection${data.reason ? `: ${data.reason}` : ""}. Guests opening the link see that it is unavailable. Your earnings are not affected.`
      },
      sales_home_request: {
        title: `Find a home near ${data.place || "a place in your area"}`,
        body: `A visitor is coming and has not found a home there. NoLSAF chose you to look. Open the request to see what they need.`
      },
      sales_home_reminder: {
        title: `Still waiting: a home near ${data.place || "a place in your area"}`,
        body: "NoLSAF gave you this request yesterday. Open it to offer a place, or say that there is nothing there."
      },
      sales_home_place_live: {
        title: "Your new place can be offered now",
        body: `${data.title || "It"} is live, and a visitor still needs a home near ${data.place || "it"}. Open the request to send it.`
      },
      sales_home_shared: {
        title: "Your place reached the visitor",
        body: `NoLSAF sent what you found near ${data.place || "their place"} to the visitor. Keep it ready.`
      },
      sales_home_booked: {
        title: `${data.title || "Your place"} was booked`,
        body: `The visitor who needed a home near ${data.place || "your area"} booked the place you offered. Thank you for finding it.`
      },
      sales_home_request_ended: {
        title: "You can stop looking",
        body: `The search for a home near ${data.place || "a place in your area"} has ended. Thank you for looking.`
      },
      sales_home_request_moved: {
        title: "You can stop looking",
        body: `The home near ${data.place || "a place in your area"} is with another partner now. Thank you for looking.`
      },
      sales_event_region_need: {
        title: `${data.region || "Your region"} needs stays for ${data.eventName || "an event"}`,
        body: `${data.eventName || "An event"} is in ${data.region || "your region"} on ${data.dates || "dates to be confirmed"} and NoLSAF needs more places to sleep near ${data.venue || "the venue"}. Please bring owners close to it.${data.link ? ` A page you can send them: ${data.link}` : ""}`
      },
      sales_event_owner_asked: {
        title: "An owner came from your link",
        body: `An owner asked NoLSAF for a visit from your ${data.eventName || "event"} link. NoLSAF chooses who goes, and you are told if it is you.`
      },
      sales_event_owner_listed: {
        title: "An owner from your link is listing",
        body: `An owner who opened your ${data.eventName || "event"} link has started listing a place on NoLSAF. It is counted for you on the event.`
      },
      sales_event_result: {
        title: `See what you brought to ${data.eventName || "the event"}`,
        body: `${data.eventName || "The event"} is over. Open it to see the guests and owners who came from your link.`
      },
      event_tickets_ready: {
        title: `Your tickets for ${data.eventName || "the event"}`,
        body: `${data.count || "Your entry"} ${/^1 /.test(String(data.count || "")) ? "is" : "are"} paid. Every runner has their own ticket. Open it when you collect the race number.`
      },
      event_entries_full: {
        title: "Your entry money is coming back",
        body: `Your stay is confirmed, but the last entries for ${data.eventName || "the event"} had gone when your payment arrived. We send the money for ${data.count || "your entries"} back to you.`
      },
      event_called_off: {
        title: `${data.eventName || "The event"} will not happen`,
        body: `${data.reason ? `${data.reason}. ` : ""}Your entry money comes back in full. Your stay is still booked: keep it, or cancel it with a full refund.`
      },
      event_entry_refunded: {
        title: "We sent your entry money back",
        body: `${data.amount || "Your entry money"} for ${data.eventName || "the event"}${data.reference ? `, reference ${data.reference}` : ""}.`
      },
      sales_programme_open: {
        title: `Owners can ask to host ${data.eventName || "a big event"}`,
        body: `NoLSAF is looking for places in ${data.region || "Tanzania"} for ${data.eventName || "an event"}. Open Events for what to tell owners, and to see which of your places said yes.`
      },
      sales_programme_terms: {
        title: `Your owners can join ${data.eventName || "the event"} now`,
        body: `${Number(data.count) === 1 ? "1 of your places" : `${data.count || "Some"} of your places`} can accept the terms${data.joinBy ? ` until ${data.joinBy}` : ""}. Call the owner. They accept on their own phone, from their own account.`
      },
      sales_programme_joined: {
        title: `${data.propertyTitle || "Your owner's place"} joined ${data.eventName || "the event"}`,
        body: `The owner accepted the terms.${data.bonus ? ` Your bonus of ${data.bonus} comes after its first paid stay for the event is over.` : ""} Open Events to follow it.`
      },
      sales_event_open: {
        title: `${data.eventName || "A new event"} is open to share`,
        body: `${data.eventName || "An event"}, ${data.dates || "dates to be confirmed"}${data.cities ? `, in ${data.cities}` : ""}. Open Events to copy your own link and send it to people who are going.`
      },
      sales_event_received: {
        title: "NoLSAF received your event",
        body: `${data.eventName || "Your event"} is waiting for a check. We may call the organiser, then tell you what we decide.`
      },
      sales_event_live: {
        title: "Your event page is live",
        body: `NoLSAF published the page for ${data.eventName || "the event you suggested"}. Open Events to copy your own link and share it.`
      },
      sales_event_declined: {
        title: "NoLSAF did not publish your event",
        body: `${data.eventName || "The event you suggested"} was not published${data.reason ? `: ${data.reason}` : "."}`
      },
      sales_distribution_resumed: {
        title: "Your collection link is back",
        body: "NoLSAF resumed your public collection. Guests can open your link again."
      },
      sales_referral_released: {
        title: "Your referral earning was released",
        body: `NoLSAF reviewed and released ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} from a collection referral. It becomes available after the guest checks out.`
      },
      sales_referral_rejected: {
        title: "A referral earning was not approved",
        body: `NoLSAF did not approve ${data.currency || "TZS"} ${Number(data.amount || 0).toLocaleString("en-US")} from a collection referral${data.reason ? `: ${data.reason}` : "."}`
      },
      sales_pick_removed: {
        title: "A stay was removed from your collection",
        body: `NoLSAF removed "${data.propertyTitle || "a stay"}" from your NoLSAF picks${data.reason ? `: ${data.reason}` : "."} Bookings already made from it are not affected.`
      },
      sales_tour_removed: {
        title: "A tour was removed from your collection",
        body: `NoLSAF removed "${data.tourTitle || "a tour"}" from your collection${data.reason ? `: ${data.reason}` : "."} Tours already booked from it are not affected.`
      },
      long_stay_cancelled: {
        title: "Long stay cancelled by the landlord",
        body: `The landlord cancelled your booking for "${data.propertyTitle || "the home"}". You get the first month and the service fee back in full; NoLSAF will contact you about the refund.`
      },
      long_stay_notice: {
        title: "Notice to end your stay",
        body: `The landlord of "${data.propertyTitle || "your home"}" gave notice for you to leave on ${data.leaveOn || ""}.${data.reason ? ` Reason: ${data.reason}` : ""} Unused prepaid months must be refunded within 14 days of moving out. Report a problem in Long stays if this is wrong.`
      },
      long_stay_ended: {
        title: "Stay ended",
        body: `The landlord confirmed you moved out of "${data.propertyTitle || "the home"}". Any unused prepaid rent and your deposit are due back within 14 days.`
      },
      long_stay_overdue: {
        title: "Your lease has ended",
        body: `The lease for "${data.propertyTitle || "your home"}" has ended. Renew in Long stays, or agree your move-out with the landlord.`
      },
      long_stay_renewal_reminder: {
        title: "Renew your stay?",
        body: `Your lease for "${data.propertyTitle || "your home"}" is coming to an end. You have the first right to renew: open Long stays to renew, or give notice.`
      },
      long_stay_claim: {
        title: "Money owed to you",
        body: `NoLSAF confirmed the landlord of "${data.propertyTitle || "your home"}" owes you ${data.currency || ""} ${Number(data.amount || 0).toLocaleString("en-US")}. They have 14 days to pay you. Tell us in Long stays when you receive it.`
      },
      long_stay_moved_in: {
        title: "Welcome home",
        body: `Move-in at "${data.propertyTitle || "your home"}" is confirmed. The lease now governs your stay; notices and problems go through Long stays.`
      },
      long_stay_confirm_move_in: {
        title: "Confirm your move-in",
        body: `The landlord confirmed move-in at "${data.propertyTitle || "the home"}". Confirm on your side too, or report a problem, within 72 hours.`
      },
      long_stay_problem: {
        title: "Booking under review",
        body: `${data.problem ? `This problem was reported for "${data.propertyTitle || "your home"}": ${data.problem}.` : `A problem was reported for "${data.propertyTitle || "your home"}".`} ${data.replyBy ? `Give your side in Long stays by ${data.replyBy}, before NoLSAF decides.` : "NoLSAF is reviewing it and will tell you the decision."}`
      },
      long_stay_decision: {
        title: "NoLSAF decided on your booking",
        body: `Your ${data.to === "ENDED" ? "stay at" : "booking for"} "${data.propertyTitle || "the home"}" ${data.to === "CANCELLED" ? "was cancelled" : data.to === "ENDED" ? "was ended" : "continues"}.${data.money === "REFUND_DUE"
          ? " NoLSAF will send the first month back to you."
          : data.money === "REVIEW" ? " The first month stays held while NoLSAF finishes its review." : ""}`
      },
      long_stay_report_closed: {
        title: "Your report was closed",
        body: `NoLSAF closed your report "${data.problem || "Problem"}" for "${data.propertyTitle || "your home"}": ${data.outcome || "decided by NoLSAF"}.`
      },
      long_stay_refund_sent: {
        title: "Refund sent",
        body: `NoLSAF sent your refund${data.amountText ? ` of ${data.amountText}` : ""}${data.propertyTitle ? ` for "${data.propertyTitle}"` : ""}. Reference ${data.reference || ""}. Your bank may take a few days to show it.`
      },
      long_stay_payment_expired: {
        title: "Lease closed, not paid",
        body: `The 48 hours to pay the first month for "${data.propertyTitle || "the home"}" have passed, so the lease was closed. You can ask to view the home again.`
      },
      long_stay_reserved: {
        title: "Home reserved",
        body: `Payment received for "${data.propertyTitle || "the home"}". On move-in day, inspect the home before paying the landlord the balance.`
      },
      long_stay_offer_accepted: {
        title: "Reservation confirmed",
        body: `The landlord confirmed your reservation of "${data.propertyTitle || "the home"}". Read and accept the lease in Long stays, then pay within 48 hours.`
      },
      long_stay_reservation_closed: {
        title: "Reservation closed",
        body: `The landlord stopped renting "${data.propertyTitle || "the home"}" by the month, so your reservation was closed. Nothing was charged.`
      },
      long_stay_reservation_lapsed: {
        title: "Reservation lapsed",
        body: `The landlord did not confirm your reservation of "${data.propertyTitle || "the home"}" within 24 hours, so it lapsed. Nothing was charged.`
      },
      long_stay_enquiry_answered: {
        title: "NoLSAF answered your question",
        body: `NoLSAF answered your question about "${data.propertyTitle || "a long-stay home"}". Open Long stays to read it.`
      },
      long_stay_access_decided: {
        title: data.decision === "APPROVED" ? "Long stay switched on" : "Long stay not switched on",
        body: data.decision === "APPROVED"
          ? `NoLSAF switched on long stay for the owner of "${data.propertyTitle || "your assisted listing"}". Finish the monthly terms and submit the listing.`
          : `NoLSAF did not switch on long stay for the owner of "${data.propertyTitle || "your assisted listing"}".${data.note ? ` ${data.note}` : ""} You can still list it for nightly stays.`
      },
      long_stay_inspection_assigned: {
        title: "Home inspection invitation",
        body: `NoLSAF invites you to inspect "${data.propertyTitle || "a long-stay home"}". Accept or decline within 24 hours. Once you accept you get the landlord contact, the exact pin and 5 days to visit.`
      },
      long_stay_inspection_invite_lapsed: {
        title: "Inspection invitation expired",
        body: `Your invitation to inspect "${data.propertyTitle || "a long-stay home"}" expired without a reply, so NoLSAF will ask another partner.`
      },
      long_stay_inspection_redo: {
        title: "Inspection to redo",
        body: `Your inspection of "${data.propertyTitle || "a long-stay home"}" needs another visit.${data.note ? ` ${data.note}` : ""}`
      },
      long_stay_inspection_decided: {
        title: "NoLSAF reviewed your inspection",
        body: `"${data.propertyTitle || "The long-stay home"}" ${data.status === "PASSED" ? "passed" : "did not pass"} its inspection. Open the inspection for NoLSAF's decision.`
      },
      long_stay_visit_assigned: {
        title: "Tenant visit to accompany",
        body: `Accompany a tenant viewing "${data.propertyTitle || "a long-stay home"}". Open Long stays in your workspace for the time and contacts.`
      },
      long_stay_lease_waiting_tenant: {
        title: "Lease ready for you",
        body: `The landlord accepted the lease for "${data.propertyTitle || "the home"}". Read and accept it in Long stays.`
      },
      long_stay_lease_signed: {
        title: "Lease signed",
        body: `Both sides accepted the lease for "${data.propertyTitle || "the home"}". Pay the first month within ${data.hours || 48} hours to reserve it.`
      },
      long_stay_request_closed: {
        title: "Reservation closed",
        body: `Your reservation of "${data.propertyTitle || "a home"}" was closed.${data.reason ? ` ${data.reason}` : ""} Nothing was charged.`
      },
      long_stay_message_tenant: {
        title: "New message about a long stay",
        body: `${data.fromName || "The landlord"} wrote about "${data.propertyTitle || "a home"}". Open Long stays to reply.`
      },
      long_stay_id_approved: {
        title: "Your ID is verified",
        body: "NoLSAF checked your ID. You can now book long stays."
      },
      long_stay_id_rejected: {
        title: "Your ID check needs attention",
        body: `NoLSAF could not verify your ID.${data.reason ? ` ${data.reason}` : ""} Open Long-stay ID in your account to send it again.`
      },
      sales_assisted_listing_cancelled: {
        title: "Assisted listing cancelled",
        body: `"${data.propertyTitle || "A listing"}" was cancelled by NoLSAF.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      sales_partner_attribution_verified: {
        title: "Property attribution verified",
        body: `${data.propertyName || "A property"} has been verified for ${data.productType || "the agreed product"}. Earnings begin only after the attribution is activated.`
      },
      sales_owner_confirmation_requested: {
        title: "Confirm your sales partner",
        body: `${data.partnerName || "A NoLSAF sales partner"}${data.agentCode ? ` (${data.agentCode})` : ""} says they helped you list ${data.propertyName || "your property"}. Tell us if that is true in Partner confirmations.`
      },
      sales_owner_confirmation_reminder: {
        title: "Your answer is still needed",
        body: `Did ${data.partnerName || "this sales partner"} help you list ${data.propertyName || "your property"}? The request closes soon. Answer in Partner confirmations.`
      },
      sales_partner_owner_confirmed: {
        title: "Owner confirmed you",
        body: `The owner of ${data.propertyName || "the property"} confirmed you brought them to NoLSAF. NoLSAF can now activate the attribution.`
      },
      sales_partner_owner_disputed: {
        title: "Owner did not confirm you",
        body: `The owner of ${data.propertyName || "the property"} did not confirm your claim. The attribution is on hold while NoLSAF reviews it.`
      },
      sales_partner_card_approved: {
        title: "Your ID card is active",
        body: `NoLSAF checked your photo and ID card ${data.cardNumber || ""} now verifies. Open ID card to share it or show the QR code.`
      },
      sales_partner_card_photo_rejected: {
        title: "Your ID card photo was not approved",
        body: `NoLSAF could not approve the photo on ID card ${data.cardNumber || ""}.${data.reason ? ` Reason: ${data.reason}` : ""} Upload a clear, recent photo of your face, then request your card again.`
      },
      sales_partner_card_revoked: {
        title: "Your ID card was cancelled",
        body: `NoLSAF cancelled ID card ${data.cardNumber || ""}. It no longer verifies. Contact NoLSAF support about a new card.`
      },
      sales_partner_card_reissued: {
        title: "NoLSAF issued you a new ID card",
        body: `Your new ID card ${data.cardNumber || ""} is active and verifies now. Open ID card to share it or show the QR code.`
      },
      sales_partner_team_lead_appointed: {
        title: "You are now a team lead",
        body: `NoLSAF appointed you to lead ${data.teamName || "a sales team"}. Open My team to see your representatives, their leads and targets.`
      },
      sales_partner_team_lead_removed: {
        title: "Team lead role ended",
        body: `You no longer lead ${data.teamName || "your team"}.${data.reason ? ` Reason: ${data.reason}` : ""} Your own leads and earnings are unchanged.`
      },
      sales_partner_team_joined: {
        title: "You joined a team",
        body: `You are now part of ${data.teamName || "a sales team"}. Your team lead can help with your leads and targets.`
      },
      sales_region_lead_appointed: {
        title: "You lead a sales region",
        body: `NoLSAF appointed you Regional lead for ${data.regionName || "your region"}. Open My region to see its teams, partners and what is waiting.`
      },
      sales_region_team_at_risk: {
        title: "A team in your region is at risk",
        body: `${data.teamName || "A team"} (lead ${data.leadName || "unknown"}) is at risk: ${data.reason || "warning signs found"} Check in with the lead this week.`
      },
      sales_region_visit_request: {
        title: "Owner asked for a visit in your region",
        body: `An owner asked for a NoLSAF visit to ${data.propertyName || "their property"} in ${data.location || "your region"}. Open My region and assign a partner (request ${data.ref || ""}).`
      },
      sales_partner_visit_assigned: {
        title: "New visit request for you",
        body: `${data.by || "NoLSAF"} assigned you an owner who asked for a visit: ${data.propertyName || "a property"} in ${data.location || "your area"}. Call them within 48 hours. It is in your leads.`
      },
      sales_region_owner_objection: {
        title: "Owner query in your region",
        body: `An owner said they were not expecting "${data.propertyTitle || "a listing"}" prepared by ${data.partnerName || "a partner"} in your region. NoLSAF is checking; talk to the partner.`
      },
      sales_partner_team_health_tip: {
        title: "This week for your team",
        body: `${data.tip || "Check in with your team this week."}${data.reason ? ` Why: ${data.reason}` : ""}`
      },
      sales_partner_team_invite_accepted: {
        title: "Your invite was accepted",
        body: `${data.inviteeName || "The person you invited"} accepted your invite to ${data.teamName || "your team"}. NoLSAF will review the application and let you know.`
      },
      sales_partner_team_invite_approved: {
        title: "Invite approved",
        body: `NoLSAF approved ${data.inviteeName || "your recruit"} for ${data.teamName || "your team"}. They join your team once they sign their agreement and it is activated.`
      },
      sales_partner_team_invite_joined: {
        title: "New team member",
        body: `${data.agentCode || "Your recruit"} has joined ${data.teamName || "your team"}. Welcome them and help with their first leads.`
      },
      sales_partner_team_invite_rejected: {
        title: "Invite not approved",
        body: `NoLSAF did not approve ${data.inviteeName || "the person you invited"} for ${data.teamName || "your team"}. Contact support if you need more detail.`
      },
      sales_team_invite_declined: {
        title: "Team application not approved",
        body: `Your application to join ${data.teamName || "a NoLSAF sales team"} was not approved. Contact NoLSAF support if you have questions.`
      },
      sales_partner_team_member_added: {
        title: "New team member",
        body: `NoLSAF added ${data.memberName || "a representative"} to ${data.teamName || "your team"}. Welcome them and help with their first leads.`
      },
      sales_partner_team_member_removed: {
        title: "Team member left",
        body: `${data.memberName || "A representative"} is no longer part of ${data.teamName || "your team"}.${data.reason ? ` ${data.reason}` : ""} Their leads stay with them.`
      },
      sales_partner_team_left: {
        title: "Team change",
        body: `You are no longer part of ${data.teamName || "your team"}. Your leads and earnings are unchanged.`
      },
      sales_partner_lead_reassigned_to: {
        title: "A lead was moved to you",
        body: `Your team lead moved ${data.propertyName || "a lead"} to you.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      sales_partner_lead_reassigned_away: {
        title: "A lead was moved",
        body: `Your team lead moved ${data.propertyName || "a lead"} to another representative.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      sales_partner_target_set: {
        title: "Your target was set",
        body: `Your target for ${data.month || "this month"} is ${data.target ?? ""} confirmed properties.`
      },
      sales_partner_top_three: {
        title: "You are in the top 3",
        body: `You are number ${data.rank ?? ""} on the leaderboard this month with ${data.points ?? 0} points. Keep going.`
      },
      sales_partner_rank_nudge: {
        title: "Close to the next place",
        body: `You are ${data.gap ?? ""} points from number ${data.nextRank ?? ""} this month. One owner-confirmed property is worth 50.`
      },
      sales_partner_month_results: {
        title: "Your month on the leaderboard",
        body: `${data.month || "Last month"}: number ${data.rank ?? ""} of ${data.total ?? ""} with ${data.points ?? 0} points.${Array.isArray(data.badges) && data.badges.length ? " You earned a badge." : ""}`
      },
      sales_team_visit_flagged: {
        title: "A team visit needs attention",
        body: `${data.memberName || "A team member"} recorded a visit with warning signs at ${data.propertyName || "a property"}. Check in with them.`
      },
      sales_partner_conversion_returned: {
        title: "Conversion needs more work",
        body: `Your conversion request was returned to ${String(data.status || "the pipeline").replace(/_/g, " ").toLowerCase()}. ${data.reason ? `Reason: ${data.reason}` : "Review the lead before submitting it again."}`
      },
      sales_partner_attribution_revoked: {
        title: "Property attribution revoked",
        body: `${data.propertyName || "A property"} is no longer attributed to you for ${data.productType || "the product"}. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."}`
      },
      sales_partner_attribution_lapsed: {
        title: "NRMS claim lapsed",
        body: `${data.propertyName || "A property"} did not switch NRMS on within ${data.days || 90} days, so your NRMS claim has lapsed and the property is open again. Your other claims on it are not affected.`
      },
      sales_partner_attribution_reassigned_away: {
        title: "Property attribution reassigned",
        body: `${data.propertyName || "A property"} was reassigned for ${data.productType || "the product"}. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."}`
      },
      sales_partner_adjustment: {
        title: Number(data.amount) < 0 ? "Earnings adjusted down" : "Earnings credit added",
        body: `NoLSAF ${Number(data.amount) < 0 ? "took" : "added"} ${data.currency === "TZS" || !data.currency ? "TSh" : data.currency} ${Math.abs(Number(data.amount || 0)).toLocaleString("en-US")} ${Number(data.amount) < 0 ? "from" : "to"} your sales balance.${data.reason ? ` Reason: ${data.reason}` : ""}`
      },
      sales_partner_commission_earned: {
        title: `You earned ${!data.currency || data.currency === "TZS" ? "TSh" : data.currency} ${Number(data.amount || 0).toLocaleString("en-US")}`,
        body: `${data.stream || "An earning"}${data.propertyName ? ` on "${data.propertyName}"` : ""} was recorded in your sales workspace. It becomes withdrawable once the stay or service is complete and NoLSAF approves it.`
      },
      sales_partner_commission_available: {
        title: "Earnings ready to withdraw",
        body: `${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} is now available to withdraw from your sales workspace.`
      },
      sales_partner_commission_reversed: {
        title: "Earnings entry reversed",
        body: `A ${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} earnings entry was reversed. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."}`
      },
      sales_partner_payout_approved: {
        title: "Payout approved",
        body: `Your payout ${data.referenceNumber || ""} was approved for ${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} and is awaiting processing.`
      },
      sales_partner_payout_paid: {
        title: "Payout sent",
        body: `Your payout ${data.referenceNumber || ""} of ${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} has been sent${data.paymentReference ? ` (ref: ${data.paymentReference})` : ""}.`
      },
      sales_partner_payout_auto: {
        title: "Withdrawal approved",
        body: `Withdrawal ${data.referenceNumber || ""} of ${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} was approved and is on its way to your payout account.`
      },
      sales_partner_payout_review: {
        title: "Withdrawal being checked",
        body: `Withdrawal ${data.referenceNumber || ""} of ${data.currency || "TSh"} ${Number(data.amount || 0).toLocaleString("en-US")} is with our team. ${data.message || "We will notify you when it is sent."}`
      },
      sales_partner_payout_hold_cleared: {
        title: "Withdrawals open again",
        body: "Our review is complete and you can withdraw your available earnings again."
      },
      sales_partner_payout_rejected: {
        title: "Payout request rejected",
        body: `Your payout request ${data.referenceNumber || ""} was rejected. ${data.reason ? `Reason: ${data.reason}` : "Contact NoLSAF support for details."} The earnings have been returned to your available balance.`
      },
      sales_partner_lead_followup: {
        title: "Lead follow-up due",
        body: `Your follow-up with ${data.propertyName || "a lead"} was planned for ${data.nextFollowUpAt ? new Date(data.nextFollowUpAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "today"}. Log the call or visit, or set a new follow-up date.`
      },
      sales_partner_lead_protection_expiring: {
        title: Number(data.daysRemaining) <= 1 ? "Lead claim ends tomorrow" : "Lead claim ending soon",
        body: `Your claim on ${data.propertyName || "a lead"} ends in ${Number(data.daysRemaining) <= 1 ? "1 day" : `${data.daysRemaining} days`}. Log a call, email, meeting or proposal to keep it, or another partner may register this property.`
      },
      nrms_inquiry_followup_due: {
        title: "Guest follow-up due",
        body: `${data.guestName || data.reference || "A guest inquiry"} at ${data.propertyTitle || "your property"} is ready for follow-up.`,
      },
      cancellation_status_update: {
        title: "About your cancellation",
        body: cancellationWords(data.status, data.decisionNote)
      },
      cancellation_message: {
        title: "A message about your cancellation",
        body: "NoLSAF wrote to you about your cancellation. Open it to read and answer."
      },
      group_stay_update: {
        title: data.title || "Group Stay Update",
        body: data.body || data.message || "You have an update on your group stay booking."
      },
      agent_traveller_roster_updated: {
        title: "Traveller details updated",
        body: `The traveller group for booking ${data.bookingCode || ""} has changed. Open this booking to review its details and permit documents.`
      },
      tour_booking_document_reviewed: {
        title: "Trip document review",
        body: `Your operator reviewed ${data.documentLabel || "a trip document"} for booking ${data.bookingCode || ""}: ${String(data.reviewStatus || "updated").replace(/_/g, " ").toLowerCase()}.${data.reviewNote ? ` ${data.reviewNote}` : ""}`
      },
      tour_permit_status: {
        title: "Traveller permit update",
        body: `Permit processing for ${data.memberName || "a traveller"} on booking ${data.bookingCode || ""} is now ${String(data.permitStatus || "updated").replace(/_/g, " ").toLowerCase()}.${data.permitNote ? ` ${data.permitNote}` : ""}`
      },
      document_concern: {
        title: "Document concern on your booking",
        body: `Your tour operator raised a concern about traveller documents for booking ${data.bookingCode || ""}${data.memberName ? ` (traveller: ${data.memberName})` : ""}: ${data.message || "Please review your uploaded documents."}`
      },
    };

    const templateData = notificationTemplates[template] || {
      title: "Notification",
      body: "You have an update."
    };

    return db.notification.create({
      data: {
        userId: Number(userId),
        ownerId: null,
        title: templateData.title,
        body: templateData.body,
        unread: true,
        meta: { ...data, notificationKind: template },
        type: template.startsWith("agent_")
          ? "agent"
          : (template.startsWith("sales_") && !SALES_TEMPLATES_NOT_FOR_PARTNERS.has(template)) || template.startsWith("long_stay_inspection_")
            ? "sales"
            : template.startsWith("cancellation")
              ? "cancellation"
              : (template === "document_concern" || template === "tour_permit_status" || template === "tour_booking_document_reviewed")
                ? "booking"
                : "system"
      }
    });
}

export const LONG_STAY_RESERVATION_RECEIVED = "long_stay_reservation_received";

export function createOwnerReservationNotification(db: Pick<Prisma.TransactionClient, "notification">, ownerId: number, reservation: {
  tenancyRef: string; propertyTitle: string | null; moveInDate: string; termMonths: number;
}) {
  return db.notification.create({
    data: {
      ownerId,
      userId: ownerId,
      unread: true,
      type: "booking",
      title: "New long-stay reservation",
      body: `A tenant requested "${reservation.propertyTitle || "your home"}" for ${reservation.termMonths} months from ${reservation.moveInDate}. Review the request within 24 hours.`,
      meta: { notificationKind: LONG_STAY_RESERVATION_RECEIVED, ...reservation },
    },
  });
}

export function publishUserNotification(created: Pick<Notification, "id" | "userId" | "type" | "title" | "body" | "createdAt">, notificationKind?: string) {
  // Publish after commit. The inbox still reads from the database if sockets are unavailable.
  try {
    const io = (global as any).io;
    if (io && typeof io.to === "function") {
      const { id, userId, type, title, body, createdAt } = created;
      io.to(`user:${userId}`).emit("notification:new", { id, userId, type, title, body, createdAt, ...(notificationKind ? { notificationKind } : {}) });
    }
  } catch {
    // Best effort.
  }
}

export async function notifyUser(userId: number, template: string, data: any) {
  try {
    if (template === "admin_message") {
      const recipient = await prisma.user.findUnique({ where: { id: Number(userId) }, select: { role: true } });
      data = { ...data, recipientRole: recipient?.role || null };
    }
    publishUserNotification(await createUserNotification(prisma, userId, template, data));
  } catch (err: any) {
    console.error("[notify] user failed", err?.message || err);
  }
}
