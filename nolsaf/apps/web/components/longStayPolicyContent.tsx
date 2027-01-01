"use client";

/**
 * Owner policy for long stays. It states what the system enforces: api lib/longStay
 * (fees, listing, offerService, moveIn, payout, lifecycle, claims, problemReasons) and
 * the standard lease (lease.ts). Change the wording and the date when those rules change.
 */
import Link from "@/components/PolicyLink";
import { numberPolicy } from "./policyClauses";

const link = "text-blue-600 hover:text-blue-800 underline";

export const LONG_STAY_POLICY_LAST_UPDATED = "22 December 2026";

export const LONG_STAY_POLICY_SECTIONS = numberPolicy([
  {
    title: "General Overview",
    clauses: [
      ["Purpose", "This Long-Stay Policy explains how homes are listed, reserved, let and paid for by the month through NoLSAF. It sets out what a Property Owner may expect from NoLSAF, and what NoLSAF and tenants may expect from the Property Owner."],
      ["Who This Policy Applies To", "This policy applies to every Property Owner whose account NoLSAF has switched on for long stays. In this policy, \"you\" means that Property Owner, acting as landlord."],
      ["Relationship with Other Policies", <>This policy adds to the <Link href="/terms" className={link}>Terms of Service</Link> and the <Link href="/property-owner-disbursement-policy" className={link}>Property Owner Disbursement Policy</Link>. Where they differ on a long stay, this policy applies. Nightly bookings remain under the <Link href="/cancellation-policy" className={link}>Cancellation Policy</Link>.</>],
      ["Relationship with the Lease", "Each tenancy also has its own lease, accepted by you and the tenant. The lease governs the relationship between the two of you. Nothing in this policy removes a right that either of you has under the lease or the law."],
    ],
  },
  {
    title: "Eligibility and Access",
    clauses: [
      ["Approval by NoLSAF", "Long stays are available only to Property Owners NoLSAF has approved for the service. Approval for nightly stays does not include long stays."],
      ["Authority to Let", "You must own the home or have the legal authority to let it for the whole lease term. NoLSAF may ask for proof at any time."],
      ["Suspension of Access", "NoLSAF may pause long stays on your account for the reasons in this policy, including repeated cancellations (clause 9.3) and unpaid amounts owed to a tenant (clause 11.3).",
        ["Effect of a pause", "While your account is paused you cannot offer homes for new long stays or accept renewals."],
        ["Existing leases", "A pause does not end a lease that is already running. You must continue to meet your obligations to the tenant."]],
    ],
  },
  {
    title: "Listing a Home",
    clauses: [
      ["Accurate Information", "The photos, address, rooms, furniture, amenities and rules in your listing must describe the home as it is. The tenant relies on them, and a home that is not the one listed may lead to a full refund under clause 9.4."],
      ["Rent and Terms", "You set the terms of the let within the following limits.",
        ["Rent", "The monthly rent is entered in Tanzanian shillings (TZS)."],
        ["Lease length", "The shortest lease you accept is 3, 6 or 12 months. No lease is longer than 24 months."],
        ["Rent paid up front", "You may ask for at least 1 month and never more than your shortest lease."],
        ["Security deposit", "You may ask for no deposit, half a month, 1 or 2 months of rent, or a fixed amount in TZS. The amount is shown before a tenant reserves."],
        ["Notice period", "The notice period is between 14 and 90 days."],
        ["Longer-lease discounts", "You may offer a discount of 1% to 30% on leases of 6 months or more and of 12 months or more."]],
      ["Bills", "You must state which bills are included in the rent and which the tenant pays: water, electricity, internet, security and service charge. Any estimate you give is a guide for the tenant and must be realistic."],
      ["Review by NoLSAF", "NoLSAF reviews a new listing, and any change to its rent and terms, before new tenants can reserve on those terms."],
      ["Effect of Changes on Existing Leases", "A change to your listing never changes a lease already agreed. That lease keeps the terms accepted by both parties until it ends."],
      ["One Calendar", "Where the same property is also offered by the night, a lease takes its dates from the same calendar. Nightly guests cannot book a room or home for dates held by a lease."],
    ],
  },
  {
    title: "Home Inspection",
    clauses: [
      ["Inspection Before Reservations", "A NoLSAF partner visits and photographs the home before tenants can reserve it. The visit checks that the home exists, matches the listing and meets the required items."],
      ["Cost of the Visit", "You do not pay for the inspection. If anyone asks you to pay for it, do not pay and report it to NoLSAF."],
      ["Your Cooperation", "You must give the partner safe access to the home at the agreed time, and answer questions about it truthfully."],
      ["Validity", "A passed inspection is valid for 12 months. The home must then be inspected again to remain open for new reservations."],
      ["Failed Inspection", "If the home does not pass, NoLSAF tells you what must be corrected. Send your corrections in the app. The home must then pass a new visit."],
      ["Inspection After a Complaint", "If NoLSAF upholds a tenant's complaint about the home itself, it may end the current inspection. The home must then pass a new one before further reservations."],
    ],
  },
  {
    title: "Reservations and the Lease",
    clauses: [
      ["Answering a Reservation", "You must confirm or decline each reservation within 24 hours. A reservation you do not answer lapses, and the tenant is free to choose another home."],
      ["Move-In Date", "A tenant may choose a move-in date from 2 to 60 days ahead, and not before the date from which you marked the home available."],
      ["The Lease", "After you confirm, you and the tenant are shown the same NoLSAF standard lease, completed with the agreed terms.",
        ["Acceptance", "The lease is signed when each of you accepts it in the app. NoLSAF records who accepted it, when, and the exact text accepted."],
        ["Changes to the text", "Read the lease before accepting it. A change is valid only when it is in writing and accepted by both parties."]],
      ["Payment by the Tenant", "Once both parties have accepted the lease, the tenant has 48 hours to pay NoLSAF. If payment is not made in time, the reservation lapses and neither party owes the other anything under it."],
      ["Contact Details", "Your name and telephone number, and the tenant's, are shared between you only after the tenant has paid. You must not ask a tenant to pay or to complete the let outside NoLSAF before that."],
      ["NoLSAF's Role", "The lease is between you and the tenant. NoLSAF is not a party to it, does not insure the tenancy and does not carry out evictions."],
    ],
  },
  {
    title: "Payments by the Tenant",
    clauses: [
      ["Payment Through NoLSAF", "At booking, the tenant pays NoLSAF the first month's rent and the tenant's service fee. NoLSAF holds the first month's rent until move-in is confirmed or the booking is cancelled."],
      ["Payment to You at Move-In", "On move-in day the tenant pays you directly for the rest of the rent due up front, together with any security deposit.",
        ["Method", "These amounts are paid by bank transfer or mobile money, as stated in the lease."],
        ["Timing", "The tenant should inspect the home before paying. You may not ask for the balance before the walk-through."],
        ["Record", "You and the tenant must each record in the app the exact balance paid. If an amount recorded does not match the lease, your payout is reviewed before it is sent."]],
      ["Money NoLSAF Does Not Hold", "NoLSAF does not receive, hold or guarantee the balance or the security deposit. If either must be returned, you return it to the tenant yourself."],
      ["Later Rent", "Rent for months after the prepaid period is paid to you in advance, on or before the first day of each month, by the method agreed in writing with the tenant."],
    ],
  },
  {
    title: "NoLSAF Commission",
    clauses: [
      ["Standard Rate", "The standard commission is 5% of the rent for the whole lease term, and never more than half of one month's rent."],
      ["How It Is Collected", "The commission is taken once for each lease, from the first month's rent held by NoLSAF. Nothing is taken from the security deposit, the balance paid to you, or rent for later months of that lease."],
      ["Example", "For rent of TZS 1,000,000 a month on a 6-month lease, the rent for the term is TZS 6,000,000 and 5% of it is TZS 300,000. You receive TZS 700,000 of the first month from NoLSAF and all other rent directly from the tenant."],
      ["Rate Fixed for Each Booking", "You are shown the exact amount before you confirm. NoLSAF may change its standard rate for future bookings, but the amount agreed for a booking does not change afterwards."],
      ["Tenant's Service Fee", "The tenant pays a separate service fee to NoLSAF. It is not part of your rent and is not deducted from your payout."],
      ["Renewals", "A renewal is a new lease. Commission applies to it on the same basis."],
    ],
  },
  {
    title: "Move-In and Your Payout",
    clauses: [
      ["Your Duties on Move-In Day", "On the agreed date you must have the home ready, clean and empty of other occupants.",
        ["Walk-through", "Go through the home with the tenant and record its condition with photos in the app. These photos are the evidence used if there is a later claim for damage."],
        ["Keys", "Once you have received the money due to you, hand over all keys, access cards and codes."]],
      ["Confirming Move-In", "You and the tenant each confirm the move-in in the app. If one of you confirms and the other neither confirms nor reports a problem within 72 hours, the move-in is treated as confirmed."],
      ["When Your Payout Is Due", "After move-in is confirmed, the first month's rent less the commission becomes ready for payment and appears in Payments and payouts."],
      ["Review Before Payment", "NoLSAF approves each long-stay payout before it is sent, to protect you and the tenant."],
      ["Payout Account", "Payouts are sent in Tanzanian shillings to your verified bank or mobile money account. You must have an active, verified account in your own name. NoLSAF is not responsible for a delay caused by missing or wrong account details."],
      ["Payout on Hold", "Your payout is held while NoLSAF decides a problem that stopped the move-in, or reviews a report of danger. It is released, reduced or refunded to the tenant according to the decision."],
    ],
  },
  {
    title: "Cancellation Before Move-In",
    clauses: [
      ["Tenant Cancels More Than 14 Days Before", "The tenant receives the first month's rent back. NoLSAF keeps the tenant's service fee. You receive no payout, and the dates open again."],
      ["Tenant Cancels 14 Days or Less Before", "You receive the first month's rent less 5% of that month. The tenant receives no refund of the first month or the service fee."],
      ["You Cancel After the Tenant Has Paid", "The tenant receives the first month's rent and the service fee back in full, and you receive no payout.",
        ["Repeated cancellations", "After two such cancellations, long stays are paused on your account until NoLSAF has reviewed it."]],
      ["Home Not Available or Not as Listed", "If NoLSAF confirms that the home was not available on the move-in date, or is not the one listed, the tenant receives the first month's rent and the service fee back in full.",
        ["Balance already paid", "If the tenant had already paid you the balance, you must return it to the tenant within 14 days."]],
      ["Tenant Does Not Arrive or Does Not Pay the Balance", "Do not hand over the keys. Report it in Problems and support. The money is held while NoLSAF reviews the facts and decides under the lease."],
      ["Cancelling on Move-In Day", "Once move-in day has arrived, a booking can no longer be cancelled in the ordinary way. Either party must report a problem, and NoLSAF decides what happens to the money it holds."],
    ],
  },
  {
    title: "During the Tenancy",
    clauses: [
      ["Quiet Enjoyment", "The tenant has the right to live in the home without interruption by you or anyone acting for you."],
      ["Entering the Home", "You must give the tenant at least 24 hours' notice before entering for an inspection or repairs, and enter at a reasonable time. The only exception is an emergency that threatens life or property."],
      ["Repairs", "You must keep the structure, roof, and water, drainage, electricity and gas installations in repair, and repair or replace items you supplied that fail through normal wear. The tenant looks after the interior and minor repairs."],
      ["Changes to Rent", "The rent stated in the lease applies for its whole term. A new rent can apply only from a renewal, or if the tenant agrees in writing."],
      ["Taxes and Legal Duties", "You are responsible for tax on your rental income, for property rates and land rent, and for complying with every law that applies to letting the home. Stamp duty or registration fees on the lease are shared equally unless the law provides otherwise."],
    ],
  },
  {
    title: "Ending the Tenancy",
    clauses: [
      ["Notice", "Either party may give notice in the app, for at least the number of days stated in the lease.",
        ["Notice from the tenant", "You may keep rent up to the end of the notice period. You must return prepaid rent for the months after it within 14 days after the tenant leaves."],
        ["Notice from you", "You may end a lease early only on a ground permitted by law, and must state that ground. You must return all prepaid rent for the time after the tenant leaves within 14 days."]],
      ["Security Deposit", "You must return the deposit within 14 days after the tenant leaves. You may keep only the reasonable cost of repairing damage beyond normal wear, as shown by the move-in and move-out photos, and must give the tenant a written account of each deduction."],
      ["Money You Owe the Tenant", "If NoLSAF confirms that you owe the tenant money under the lease, you have 14 days to pay it.",
        ["If you do not pay", "Long stays are paused on your account, and the amount is recovered from your later long-stay payouts and passed to the tenant."]],
      ["Renewal", "The tenant may ask to renew from 60 days before the lease ends. You have 24 hours to confirm. A new lease and a new first-month payment through NoLSAF then follow."],
      ["Move-Out", "Confirm the move-out in the app on or after the end date. If it is not confirmed within 3 days after that date, the tenancy is marked overdue and NoLSAF may contact both parties."],
      ["Tenant Stays After the End", "A tenant who stays without a renewal is in breach of the lease. You must use the lawful process. You must not change locks, remove belongings or cut off water or electricity."],
    ],
  },
  {
    title: "Problems, Safety and Disputes",
    clauses: [
      ["Reporting a Problem", "Report late rent, damage, broken rules, too many occupants or any other problem in Problems and support, with enough detail for NoLSAF to understand it."],
      ["Danger", <>In danger, call <strong>112</strong> first and then report it in the app. NoLSAF may hold a payout while a report of danger is open.</>],
      ["Your Right to Answer", "When a problem freezes the booking, the party that did not report it is asked for its side and has 48 hours to answer in the app, with photos if needed. NoLSAF does not decide against that party before then unless it has already answered or NoLSAF has spoken to it. NoLSAF keeps reports of danger, harassment or similar matters private and does not ask the other party to answer them."],
      ["Time for a Decision", "NoLSAF aims to decide within 5 working days after a problem freezes the booking. Working days are Monday to Friday. If a case needs longer, it stays open until NoLSAF decides, and the money remains held."],
      ["Settling Between the Parties", "You and the tenant should first try to settle a disagreement in good faith. Either of you may ask NoLSAF to help. NoLSAF acts as a facilitator between you."],
      ["Decisions About Money NoLSAF Holds", "NoLSAF decides what happens to money it holds, using the lease, the app records, the photos and what each party has said. It tells both parties the outcome."],
      ["Courts and Tribunals", "Nothing in this policy stops either party from taking a dispute under the lease to the District Land and Housing Tribunal or another competent court or tribunal in Tanzania."],
    ],
  },
  {
    title: "Personal Data",
    clauses: [
      ["Use of Tenant Information", <>Use the tenant&apos;s personal data only for the tenancy. Keep it confidential, and do not share it unless the law requires it. NoLSAF handles personal data under its <Link href="/privacy" className={link}>Privacy Policy</Link>.</>],
      ["Records", "NoLSAF keeps the lease, receipts, confirmations, notices and condition photos. They may be used as evidence by you, the tenant or NoLSAF."],
    ],
  },
  {
    title: "Amendments to This Policy",
    clauses: [
      ["Policy Changes", "NoLSAF may amend this policy to reflect changes in the service, the law or business practice. Significant changes are communicated by email or through notifications on the platform at least 21 days before they take effect."],
      ["Applicability", "The version in effect when the tenant paid applies to that booking."],
    ],
  },
  {
    title: "Contact Information",
    body: [
      "For questions about this policy, a home, a tenancy or a payout, contact NoLSAF:",
      <><strong>Email:</strong> <a href="mailto:info@nolsaf.com" className={link}>info@nolsaf.com</a><br /><strong>Support Page:</strong> <Link href="/help" className={link}>Help Center</Link><br /><strong>Platform:</strong> Problems and support, in your Property Owner dashboard</>,
    ],
  },
  {
    title: "Glossary of Terms",
    body: [
      <><strong>Balance:</strong> The rent due up front, other than the first month, paid directly to you on move-in day.</>,
      <><strong>Commission:</strong> The amount NoLSAF keeps from the first month&apos;s rent for each lease, as set out in section 7.</>,
      <><strong>Lease:</strong> The NoLSAF standard tenancy agreement accepted in the app by you and the tenant.</>,
      <><strong>Move-In Confirmation:</strong> The confirmation in the app that the tenant has received the home, as set out in clause 8.2.</>,
      <><strong>Prepaid Rent:</strong> All rent paid up front, being the first month paid through NoLSAF and the balance paid to you.</>,
      <><strong>Security Deposit:</strong> Money you hold against damage and return at the end of the tenancy, as set out in clause 11.2.</>,
      <><strong>Service Fee:</strong> The fee the tenant pays to NoLSAF at booking.</>,
    ],
  },
  {
    title: "Acknowledgment and Acceptance",
    body: ["By offering a home for long stays through NoLSAF, you acknowledge that you have read and understood this policy and agree to follow it, together with the Terms of Service and the lease for each tenancy."],
  },
]);
