# Sales Partner distribution portfolio

The public URL `/public/sales-partner/{distributionCode}` is stable until the
partner asks for a new one. The opaque public code is generated on first use
and does not disclose the partner's internal agent number. It displays only
approved properties with a verified or active attribution to a partner whose Sales Partner
profile and contract are currently active, whose collection is switched on and
which NoLSAF has not paused. The partner's name (full or first name, their
choice), an optional welcome note and region are public; owner and guest
details are never returned. Removing approval or attribution removes the
property from the next public collection response.
The collection API is not cached, so a page refresh fetches current eligibility.

## Partner controls (Sales workspace, Distribution)

- **Collection on/off.** Off shows guests that the collection is unavailable.
- **Name guests see.** Full name or first name only.
- **Welcome note.** Up to 280 characters. Phone numbers, emails, handles and
  links are refused on the server so guests book on NoLSAF, not around it.
- **New link.** Replaces the code; the old link and QR code stop working.
- **Pin to top / Hide** per property. Up to 6 pins lead the collection in pin
  order and show a "Recommended" tag. Hidden stays leave the collection only;
  attribution and earnings are unchanged. Eligibility is still checked on every
  read, so a pin can never add a property that is not approved and attributed.
- **Stay link.** `?stay={slug}` on the collection URL records the visit, then
  opens that stay directly (only if the stay is in the collection).
- **Share.** Tagged copies for Instagram, TikTok and websites; WhatsApp and
  Facebook share; the phone's own share sheet where available; and a
  downloadable QR code (reported as the "QR code" source).

Changes are blocked during an impersonated session and audited
(`SALES_DISTRIBUTION_SETTINGS`, `SALES_DISTRIBUTION_ROTATE`).

## Monitoring

- **Admin, Sales workspace > Distribution** (`/admin/sales/distribution`):
  network totals, link-to-stay funnel, sources, daily activity, regions, and a
  ranked partner table with CSV export. Filters for partners sharing, live but
  quiet, and paused. An admin can **pause** a collection with a reason (audited
  `SALES_DISTRIBUTION_PAUSE`, partner notified, earnings untouched) and resume it.
- **Regional lead, My region:** the same figures for the region's partners,
  read only. "Live, not shared yet" marks partners to coach.

## What is counted

Tagged collection links support Instagram, Facebook, WhatsApp, TikTok,
website, search, copy, QR code and other. An untagged first visit may be
classified from a usable referrer; otherwise it is Direct / unknown. Only the
category is stored, not a referrer URL.

Not counted: a reopen of the collection, or of the same property on the same
visit, within 30 minutes; the partner's own visits while signed in; link
previews and crawlers (judged from the request's user agent, which is never
stored).

| Metric | Source and meaning |
| --- | --- |
| Collection opens | `SalesPortfolioOpen` rows, one per counted open. |
| New browser sessions | `SalesPortfolioVisit` rows first created in the period. No visitor IP, agent string or identity is stored. |
| Property opens | `SalesPortfolioPropertyOpen` rows for approved, actively attributed properties opened with a portfolio visit token. |
| Bookings created | `SalesPortfolioBooking` rows, written only after the normal booking succeeds and the property remains actively attributed. |
| Unfinished bookings | Link-attributed bookings whose current booking status is not yet confirmed or checked out. It does **not** count checkout forms abandoned before a booking was created. |
| Confirmed stays | Link-attributed bookings currently confirmed or checked in. |
| Completed stays | Link-attributed bookings currently checked out. |
| Cancelled or expired | Link-attributed bookings with a terminal cancellation, no-show or expiry status. |
| All property bookings | Aggregate bookings for the partner's currently approved properties with verified or active attribution, from every channel. Displayed separately from link-attributed bookings. |
| Long stay reservations | `SalesPortfolioTenancy` rows for a tenancy reservation created from the link, grouped as in progress, active, closed or cancelled. |
| Source performance | Grouped by the source of the anonymous visitor's **first** collection open. Later reopens do not rewrite that source. |
| Conversion (monitor) | Bookings plus reservations per new browser session. |

Days are East Africa Time calendar days (UTC+3, no daylight saving), for the
selected 7/30/90-day period. The partner's own report covers their currently
attributed properties; the admin and region monitors count every recorded
event for each partner in the period.

The anonymous visit token is kept in the browser's local storage for up to 30
days from the first open (like the Agency Desk link), so a guest who returns in
a new tab is still recognised. It is sent with a booking or long stay
reservation request for reporting only. The server checks that it is at most 30
days old, that the visitor opened the booked property from that collection, and
that the property is actively attributed to the partner or is one of their
NoLSAF picks. It never changes prices, payment, owner visibility or Agency Desk
attribution. The only earning it can lead to is the collection referral below. The booking status remains the source of truth for
outcomes, so status changes update the report without a second ledger.

## Collection referrals (NoLSAF picks)

Approved by Daniel on 2026-12-17. The rule that keeps it safe for NoLSAF:
**only one partner is ever paid per booking.**

What a partner can share and earn:

| Property in the collection | Booked from the partner's link | Partner earns |
|---|---|---|
| One they signed | Their normal contract commission (as from any channel) | No referral on top |
| One another partner signed | Not available: it cannot be added | Nothing |
| A NoLSAF pick (no partner signed it) | Collection referral | 15% of eligible net NoLSAF revenue |

Worked example, TSh 1,000,000 stay at a NoLSAF pick, 10% NoLSAF commission:
100,000 gross, 12,000 tax and processing, 88,000 eligible net. The partner earns
13,200 and NoLSAF keeps 74,800, more than the 70,400 it keeps on a stay a
partner signed.

Picks:

- Approved, nightly (long stays are left out for now), with no partner
  attribution that is pending, verified, active or disputed.
- Published reviews, if any, must average at least 3.5.
- Up to 30 per partner. Their own signed properties do not count.
- Not a property the partner owns or shares a payout account with.
- Checked on every read: a pick that gets signed by a partner, unapproved or
  falls below the rating leaves the collection by itself.
- Guests see a "NoLSAF pick" label, so nobody thinks the partner signed it.

Earning rules (`lib/salesDistributionReferral.ts`, run by the commission
lifecycle worker 15 minutes after payment, after the supply-side accrual):

- The booking must be in `sales_portfolio_booking`: the guest opened the
  property from the partner's collection and booked within 30 days.
- Rate: the contract's `distributionReferralRate` (default 15.00), snapshotted
  on the earning. Base: NoLSAF's commission on the invoice, less tax, like
  every other sales earning.
- Refused, recorded as a reversed earning with the reason: the property was
  signed by a partner at booking or payment time (or a supply commission stands
  on the invoice), an Agency Desk link or a driver referral is on the booking,
  the partner owns the property or booked the stay, the stay was cancelled, the
  partner was not active with an earning contract when the guest paid, a payout
  hold is open, or NoLSAF paused the collection.
- Paid only after checkout plus the complaint window; a cancellation or refund
  reverses it, or offsets it from the next payout if already paid.
- No regional lead override is paid on referral earnings.

Monthly soft cap: TSh 300,000 of referral earnings per partner per EAT month
are released normally. Anything above is recorded but held
(`heldForReviewAt`) and never becomes payable until an admin releases it on
Admin, Sales, Distribution, Collection referrals. Every held earning raises an
admin alert (`sales_referral_held`). Releasing or rejecting tells the partner;
rejecting reverses it with the admin's reason.

Admin controls (Admin, Sales, Distribution, Collection referrals). Each change
needs a reason and is audited:

- On/off switch, stored on `SystemSetting` (`salesReferralsEnabled`). Off by
  default: picks can be added and are reported, but nothing is earned.
  Switching off stops new earnings only; recorded ones stay.
- Monthly cap per partner (`salesReferralMonthlyCap`, default 300000). Review
  it after the first 3 months.
- Blocked stays (`sales_pick_block`): pasting a stay's link takes it out of
  every partner's picks at once (partners are told) and stops it being added
  again. Bookings already made keep their referral.
- Per partner: the Picks button on the partners table lists one partner's
  picks; an admin removes one with a reason the partner sees.
- Referral rate per contract: set on the promote form (default 15%, at most
  30%, always below the marketplace rate).

Server hard off: `SALES_DISTRIBUTION_REFERRALS_ENABLED=false` in the API
environment overrides the admin switch.

The executed contract text does not mention the referral yet. Add a clause to
the next contract version before relying on the rate in a dispute.

## Database

Forward-only migrations, deploy before the API and web changes using the
normal staging and release gates:

- `20261217120000_sales_partner_distribution`
- `20261217140000_sales_distribution_public_code`
- `20261217160000_sales_distribution_controls` (collection settings, admin
  pause, `sales_portfolio_item`)
- `20261217170000_sales_distribution_referrals` (contract referral rate,
  held earnings, picks on `sales_portfolio_item`)
- `20261217180000_sales_referral_admin_controls` (referral switch and cap on
  `SystemSetting`, `sales_pick_block`)

## Not covered yet

- The native app: collection and stay links opened inside the app are not tracked.
- Referrals on long stays.
