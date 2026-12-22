"use client";

/**
 * Owner policy for event hire. It states what the system enforces: api lib/eventHire.ts
 * (terms, fees), eventHireRequests.ts (requests, holds) and eventHireBookings.ts (payment,
 * claims, cancellation, settlement). Change the wording and the date when those rules change.
 */
import Link from "@/components/PolicyLink";
import { numberPolicy } from "./policyClauses";

const link = "text-blue-600 hover:text-blue-800 underline";

export const EVENT_HIRE_POLICY_LAST_UPDATED = "22 December 2026";

export const EVENT_HIRE_POLICY_SECTIONS = numberPolicy([
  {
    title: "General Overview",
    clauses: [
      ["Purpose", "This Event Hire Policy explains how a space is listed, requested, booked and paid for when it is hired for an event through NoLSAF, such as a wedding, party, meeting, workshop or church gathering."],
      ["Who This Policy Applies To", "This policy applies to every Property Owner who offers a space for events through NoLSAF. In this policy, \"you\" means that Property Owner, and \"client\" means the person or organisation hiring the space."],
      ["Relationship with Other Policies", <>This policy adds to the <Link href="/terms" className={link}>Terms of Service</Link> and the <Link href="/property-owner-disbursement-policy" className={link}>Property Owner Disbursement Policy</Link>. Where they differ on event hire, this policy applies. Overnight stays remain under the <Link href="/cancellation-policy" className={link}>Cancellation Policy</Link>.</>],
      ["NoLSAF's Role", "NoLSAF arranges the hire of the space, takes the client's payment, holds the refundable deposit, reviews damage claims and pays you. NoLSAF is not the organiser of the event."],
    ],
  },
  {
    title: "Eligibility and Approval",
    clauses: [
      ["Authority to Host Events", "You must own or control the space. You must also be sure that events are allowed there by the building, by any landlord and by the rules that protect the neighbours."],
      ["Separate Approval", "NoLSAF approves event hire separately from your accommodation listing. The accommodation listing must be approved first."],
      ["Your Consent", "Event hire goes to review only after you have personally confirmed the details and the fees, in the app or through the link NoLSAF sends you. A sales partner may prepare the details but cannot give consent for you."],
      ["Changes After Submission", "The details are locked once sent for review. If NoLSAF returns them, you can correct and resubmit them. To change a space that is already approved, contact NoLSAF."],
      ["Pausing Event Hire", "NoLSAF may pause event hire on a property and will record the reason. A paused space cannot receive new requests. Bookings already paid remain your responsibility unless NoLSAF cancels them."],
    ],
  },
  {
    title: "Describing Your Space",
    clauses: [
      ["Accurate Information", "The space must be as described. State its type, the kinds of events it suits, what is allowed and what you provide, such as chairs, parking, toilets, water and backup power."],
      ["Capacity", "State the number of guests the space safely holds, both seated and standing. A request above the stated capacity is refused."],
      ["Hours", "State the earliest start, the latest end and any time after which noise must stop. An event may last up to 18 hours."],
      ["Photos", "Add between 7 and 12 current photos of the event space itself."],
      ["Prices", "You set your own prices for the packages you offer.",
        ["Half day", "Up to 5 hours."],
        ["Full day", "Any time within your event hours."],
        ["Evening", "Starts from 17:00 and lasts up to 6 hours. This package is optional."],
        ["Cleaning fee", "You may add one fixed cleaning fee. It is optional and is paid to you in full."]],
      ["Refundable Deposit", "You choose the deposit as a percentage of the price or as a fixed amount. It may be zero, but without a deposit there is nothing from which NoLSAF can award you compensation for damage."],
    ],
  },
  {
    title: "Requests and Availability",
    clauses: [
      ["Answering a Request", "Answer each date request within 24 hours, and before the event would start. A request you do not answer expires. If you decline, you must give a reason."],
      ["Confirming a Date", "Confirm a date only if the space is truly free and you can host the event on the approved terms. By confirming, you accept NoLSAF's terms for that request."],
      ["Holding the Date", "After you confirm, the date is held for a short time so that the client can pay.",
        ["Direct requests", "The date is held for up to 1 hour."],
        ["Requests handled by a partner", "The date is held for up to 2 working hours while the request is checked. Working hours are 09:00 to 18:00, East Africa Time."],
        ["If the client does not pay", "The hold ends and the date opens again. The client owes you nothing."]],
      ["When a Booking Is Confirmed", "A date is booked only when NoLSAF has confirmed the client's payment. Do not buy supplies or refuse other work on the strength of a request alone."],
      ["Keeping Your Calendar Correct", "Block any time when the space is not available. You must not take another event for a time that is booked or held through NoLSAF."],
    ],
  },
  {
    title: "Fees and What You Receive",
    clauses: [
      ["Owner Fee", "NoLSAF keeps 10% of your price for each booking."],
      ["Client Service Fee", "The client pays NoLSAF a service fee of 6% of your price, added to the price. It is not deducted from your payout."],
      ["Amounts Without a Fee", "No fee is taken from the cleaning fee or the refundable deposit."],
      ["Example", "Your price is TZS 1,000,000, with a cleaning fee of TZS 50,000 and a deposit of TZS 250,000. The client pays TZS 1,360,000: the price, the service fee of TZS 60,000, the cleaning fee and the deposit. You receive TZS 950,000: the price less TZS 100,000, plus the cleaning fee. The deposit goes back to the client unless damage is proven."],
      ["Price Fixed for Each Booking", "The price, fees and deposit are fixed when the client makes the request. You must not ask the client for more for the same booking."],
      ["Taxes", "You are responsible for the taxes that apply to your income from event hire."],
    ],
  },
  {
    title: "Payments by the Client",
    clauses: [
      ["Payment Through NoLSAF", "The venue price, the service fee, the cleaning fee and the deposit are all paid through NoLSAF. You must not ask for or accept any of them directly, and neither may a sales partner."],
      ["Extra Services", "Catering, music, decoration, tents and other extras are not sold by NoLSAF. Any arrangement for them is separate from the booking, and is not covered by NoLSAF's payment, deposit or refund rules."],
      ["Client Information", "The client's first name is shown to you only after payment. Use what you learn about the client and the guests only for the event."],
    ],
  },
  {
    title: "Your Duties for the Event",
    clauses: [
      ["Before the Event", "Have the space ready, clean and safe at the agreed start time, with everything your listing says you provide. Take clear photos of its condition before the client takes over."],
      ["During the Event", "Give the client use of the space for the whole time booked. Apply only the rules shown in the approved details. You may act to stop anything illegal or dangerous."],
      ["Permits and Local Rules", "You are responsible for having the right to run the space for events. Tell the client in good time about any permit or local rule you know applies to their event."],
      ["Danger", <>In danger, call <strong>112</strong> first, then contact NoLSAF.</>],
      ["After the Event", "Check the space with the client if you can, take photos of its condition, and mark the event as completed in the app."],
    ],
  },
  {
    title: "Refundable Deposit",
    clauses: [
      ["Holding the Deposit", "NoLSAF holds the deposit from payment until the booking is settled. It belongs to the client and is not part of your income."],
      ["Return to the Client", "If you make no damage claim within 48 hours after the event ends, the deposit is prepared for return to the client in full."],
      ["What the Deposit Covers", "The deposit covers proven damage to the space or its contents caused during the event. It does not cover normal wear, damage that was already there, or a disagreement about the price."],
    ],
  },
  {
    title: "Damage Claims",
    clauses: [
      ["Time Limit", "You must make a claim in the app within 48 hours after the event ends. A later claim cannot be accepted. You can make one claim for each booking, so include all the damage in it."],
      ["Evidence Required", "Your claim must contain enough for NoLSAF to decide it fairly.",
        ["Description", "Explain what was damaged and how."],
        ["Photos", "Provide evidence of the condition before the event and after it. A claim without both cannot be submitted."],
        ["Cost", "List each item with its cost, and the reduction for its age and wear. Add receipts or quotations where you have them."]],
      ["The Client's Response", "The client has 48 hours to respond and may add evidence. NoLSAF does not decide the claim before the client has responded or this time has passed."],
      ["Decision", "An independent NoLSAF reviewer examines both sides and records an award and the reason for it. The award may be all, part or none of the amount claimed."],
      ["Limit", "An award is never more than the proven loss after age and wear, and never more than the deposit. The rest of the deposit is returned to the client."],
      ["False Claims", "A claim that is knowingly false or exaggerated is a serious breach of this policy, and may lead to event hire being paused."],
    ],
  },
  {
    title: "Your Payout",
    clauses: [
      ["When the Event Is Completed", "An event is completed when you and the client have both marked it as completed. If this does not happen, it is treated as completed 48 hours after it ended, unless a claim or a cancellation request is open."],
      ["When Your Payout Is Prepared", "Your payout is prepared once the event is completed and the 48-hour claim period has passed. It is your price less the 10% owner fee, plus the cleaning fee and any damage award."],
      ["Review Before Payment", "NoLSAF reviews and approves each payout before it is sent. You must have a verified payout account."],
      ["Payout on Hold", "Your payout is held while a damage claim or a cancellation request is open. It continues once NoLSAF has decided."],
    ],
  },
  {
    title: "Cancellation and Refunds",
    clauses: [
      ["Before Payment", "The client may cancel a request before paying, and you may decline a request you have not yet confirmed. No fee applies to either of you."],
      ["After Payment", "You or the client may ask in the app to cancel a paid booking, and must give a reason. The booking stands until NoLSAF decides, so continue to keep the date."],
      ["Review", "NoLSAF considers the reason given and the records of the booking. It may contact both parties before it decides.",
        ["If the booking is cancelled", "The client is refunded everything paid through NoLSAF, including the deposit. You receive no payout for that booking."],
        ["If the booking is kept", "It goes ahead on the same terms, and your payout is no longer on hold."]],
      ["Cancelling as the Owner", "Ask to cancel only when you truly cannot host the event, and do so as early as possible. NoLSAF may pause event hire if you cancel repeatedly or fail to host a paid event."],
      ["Payment Received Too Late", "If a client's payment arrives after the date is no longer available, no booking is confirmed. NoLSAF reviews the payment for a full refund, and you owe the client nothing."],
    ],
  },
  {
    title: "Disputes",
    clauses: [
      ["Settling Between the Parties", "You and the client should first try to settle a disagreement about the event in good faith."],
      ["Help from NoLSAF", "If you cannot agree, contact NoLSAF with the booking details and your evidence. NoLSAF decides what happens to the money it holds, and records the reason."],
      ["Legal Rights", "Nothing in this policy limits a right you or the client has under the laws of Tanzania, including a claim for loss greater than the deposit."],
    ],
  },
  {
    title: "Amendments to This Policy",
    clauses: [
      ["Policy Changes", "NoLSAF may amend this policy to reflect changes in the service, the law or business practice. Significant changes are communicated by email or through notifications on the platform at least 21 days before they take effect."],
      ["Applicability", "The version in effect when the client paid applies to that booking."],
    ],
  },
  {
    title: "Contact Information",
    body: [
      "For questions about this policy, a request, a booking or a payout, contact NoLSAF:",
      <><strong>Email:</strong> <a href="mailto:info@nolsaf.com" className={link}>info@nolsaf.com</a><br /><strong>Support Page:</strong> <Link href="/help" className={link}>Help Center</Link><br /><strong>Platform:</strong> Event hire, in your Property Owner dashboard</>,
    ],
  },
  {
    title: "Glossary of Terms",
    body: [
      <><strong>Award:</strong> The amount NoLSAF decides you receive from the deposit for proven damage.</>,
      <><strong>Client:</strong> The person or organisation that hires the space and pays NoLSAF.</>,
      <><strong>Claim Period:</strong> The 48 hours after the event ends, in which you may claim for damage.</>,
      <><strong>Hold:</strong> The short time a confirmed date is kept for the client to pay, as set out in clause 4.3.</>,
      <><strong>Owner Fee:</strong> The 10% of your price that NoLSAF keeps, as set out in clause 5.1.</>,
      <><strong>Refundable Deposit:</strong> Money paid by the client and held by NoLSAF against proven damage, as set out in section 8.</>,
      <><strong>Service Fee:</strong> The 6% of your price that the client pays to NoLSAF.</>,
    ],
  },
  {
    title: "Acknowledgment and Acceptance",
    body: ["By offering a space for events through NoLSAF, you acknowledge that you have read and understood this policy and agree to follow it, together with the Terms of Service."],
  },
]);
