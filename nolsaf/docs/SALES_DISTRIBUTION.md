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

## Lines of business (decided by Daniel 2026-12-19)

Every partner sells one or more lines, set by an admin on the partner record
("What they sell"). Partners are told when their lines change.

| Line | What the partner may do |
|---|---|
| Stays (`STAYS`) | Sign nightly properties, list them for owners, share them, add nightly NoLSAF picks |
| Long stays (`LONG_STAY`) | Sign landlords, request long stay for an owner, share monthly homes, add long-stay picks |
| Tours (`TOURS`) | Add operator packages to the collection, send Agency Desk tour links |

One rule everywhere (`lib/salesLines.ts`): **a line decides what the partner
may show and start.** It filters the public collection, the picks search,
the tour catalogue, Agency Desk tour links, long-stay requests and the submit
of an assisted listing (a nightly listing needs Stays, a monthly one Long
stays; saving a draft is never refused). **Taking a line away never claws back
money:** what the partner already signed keeps earning under its own rules.

Defaults: every partner keeps Stays and Long stays (what they sold before);
partners holding the Agency Desk also get Tours, because they already send
clients to tours. A partner who sells only long stays is a setting, not a
separate product.

**Who supplies what.** Partners sign properties and landlords. **NoLSAF signs
tour operators**, and the operators already agreed to list. So a Tours partner
sells and never recruits operators: no partner owns an operator, and no
partner earns on an operator's tours unless that partner made the sale.

## Tours

- **Catalogue:** every bookable package of every active operator with an
  approved profile (the same rule as the public tour pages). A partner never
  sees or sells their own operator business.
- **Collection:** up to 30 tours (`sales_portfolio_tour`), shown on page one of
  the public collection with a Tours tab. A package the operator withdrew, or
  an operator NoLSAF paused, leaves the collection by itself.
- **Price:** the guest pays the operator's listed price plus NoLSAF's tour
  commission, on the normal tour checkout. The partner never sets a price.
- **Opened:** a card opens the operator's public page with that tour selected,
  so the guest reviews the itinerary and the operator before booking. Another
  package they pick there only counts if it is also in the collection.
- **Counted:** a tour opened from the collection (`sales_portfolio_tour_open`,
  on the operator's page or the checkout) and booked within 30 days
  (`sales_portfolio_tour_booking`). Not when an Agency Desk link already
  credited the booking, or when the partner is the traveller.
- **Earned (`DISTRIBUTION_TOUR`):** the contract's `distributionReferralRate`
  (15% by default, the same as a stay pick, because no partner signed the
  operator) of NoLSAF's own commission on the tour, in TZS at the rate frozen
  on the booking, less VAT. Only when the tour is COMPLETED; withdrawable 3
  days later; reversed if the tour is refunded, offset if already paid.
- **Refused and recorded:** Agency Desk credit on the same tour (one partner per
  tour), partner is the traveller or the operator, partner not active or no
  contract at payment, payout hold, collection paused, tour refunded.
- **One answer for "who sells tours":** Agency Desk tour links now also need
  the Tours line. Desk tours keep the desk's accepted agency rate; tours from
  the collection use the referral rate.
- **The operator sees the result:** "Brought by the NoLSAF sales network" on
  the operator home (web `/api/agent/me`, app `/api/agent/home-summary`): paid
  tours through any partner channel, this month and last, counts and amounts
  only, never which partner.

Worked example: a USD 1,000 package, 15% NoLSAF commission, so the guest pays
USD 1,150 and NoLSAF earns USD 150. At TSh 2,500 that is TSh 375,000; less
18% VAT (TSh 67,500), TSh 307,500 eligible; the partner earns TSh 46,125 when
the tour is completed.

## Long stays in the collection

- A Long stays partner may add **long-stay picks**: approved monthly homes no
  partner signed, under the same pick rules (rating, blocks, not their own).
- A tenant who opens one from the collection and reserves within 30 days is
  counted (`sales_portfolio_tenancy`, now for picks as well as signed homes).
- **Earned (`DISTRIBUTION_LONG_STAY`):** the referral rate on NoLSAF's long-stay
  fees for that tenancy (tenant fee plus landlord commission, charged once with
  the first month), treated as tax-inclusive, the same figures the revenue
  ledger uses. At confirmed move-in; withdrawable 14 days later; reversed if
  the first month is refunded.
- **A home a partner signed never pays a referral:** that partner earns their
  long-stay share on every tenancy (docs/LONG_STAY_RENTALS.md section 14).

## Event stays

One NoLSAF page per public event (a marathon, a tournament, a festival) at
`/public/events/<name-year>`, listing the stays near each of its places. All
events are listed at `/public/events`.

- **Places:** an event has 1 to 16 cities, also across borders, each with its
  own venue, point, distance and key days ("Opening match"). `?city=<slug>`
  opens one of them, so a partner can share only their city.
- **Countries:** any country can be written down. Rooms are offered only where
  NoLSAF is open: `NOLSAF_STAY_COUNTRIES` (comma separated ISO codes, `TZ` when
  unset). A page needs at least one city in an open country before it can go
  live, and says plainly where NoLSAF does not book yet. Add a country only when
  owners there can be verified, contracted, paid and taxed: mobile money
  (`TZ_PHONE_RE`), region data and assisted listing are Tanzanian today, and the
  pages use East Africa Time.
- **Dates:** up to 45 days. Before the organiser gives dates, the page says when
  the event is expected and offers no rooms. Rooms open 365 days before the
  first day, because owners have not set prices for later. An event longer than
  4 days starts from the next key day of the city, not the whole event.
- **Prices** show in the visitor's chosen currency as a guide; guests pay in the
  stay's currency.

- **NoLSAF owns the page.** Admins write the name, dates, cities
  and story in Sales, Events, and may put a stay first or hide it. A partner can
  suggest an event (up to 3 waiting) with its organiser, a proof and the guests
  it brings; an answer that looks like a hotel's must be explained. It is public
  only after an admin publishes it. The page always says NoLSAF is not the organiser or an official partner.
  Never use an event's logo.
- **Admin screen:** a timeline of what is coming, then each event with the stays
  its cities really have. The studio asks for the event, dates and cities; the
  guest page and a map show the result while it is typed, and stays are counted
  around the pin before anything is saved. Directions end at the pin, so an
  event goes live only when a car can come within 100 m of it. Events we know are coming
  (`STARTERS` in the page's `model.ts`) fill in a draft only: a person places
  the pins and checks dates and venues with the organiser.
- **Which stays:** approved nightly stays within the chosen distance with a room
  free on every chosen night, nearest first. Blocked picks and stays rated below
  the pick rating stay out. Private homes are measured from their shifted point
  (`propertyLocationPrivacy.ts`), so a distance never reveals the address.
- **Sharing:** a partner with the Stays line shares the page with
  `?by=<collection code>`. It uses the same anonymous visit, 30-day window and
  self and bot rules as the collection. A collection that is off or paused gives
  no event credit, but the page still works for guests.
- **Counted** when the guest opens the stay from the event and books it
  (`sales_event_open`, `sales_event_booking`, and the usual
  `sales_portfolio_booking`).
- **Earned:** an unsigned stay earns the normal collection referral. The
  partner's own signed stay earns their normal commission. A stay another
  partner signed earns the sharer `sharerRatePercent` of NoLSAF's commission,
  set per event by an admin (0.5% to 15%); empty, the default, earns nothing.
  The signing partner's commission never changes. The share is copied to the
  booking when it is made. Everything goes through the same switch, cap and
  review queue.
- **Partner's workspace** (`/sales/events/<slug>`): what to do next, then three
  parts. Guests: their link, a ready message in Swahili or English, a poster and
  their own graphs. Owners: what each city still needs and their link to the
  owners' page. My places: free rooms on the event nights in places they signed.
- **Owners a partner brings:** the owners' page takes the same `?by=<code>`. A
  visit request sent from it keeps the event and the partner in the audit log
  (`SALES_EVENT_OWNER`), and the admin sees that partner as a good fit. NoLSAF
  still chooses who goes; the partner is told that an owner came, never who.
- **Owners who list by themselves** within 30 days of opening the owners' page
  are counted too, for the event and for the partner whose link it was, by the
  same audit note. It is counting only: the place is not signed by that partner
  and no commission changes. One owner is counted once, also after a visit request.
- **Coming events** (`/admin/sales/events/coming`): NoLSAF's own list of events
  that have no page yet. They are `sales_event` rows with status `COMING`, or
  `DROPPED` once removed; no partner or guest route reads either. The few events
  in `STARTERS` (code) begin the list; changing or removing one saves it, and its
  slug keeps the first name so it is not offered again. Starting a page turns the
  same row into a `DRAFT`. An event in a country where stays are sold is asked
  about 240 days before it starts if it still has no page.
- **Result of a finished event** (`/admin/sales/events/results`,
  `lib/salesEventReport.ts`): ready the day after the event, worked out from the
  records when it is read, so later refunds are in it; the money is called final
  seven days after the last day. It has guests, cities (places with a paid guest
  on event nights, however the guest found them), when people booked, owners,
  groups, the edition before it, and at most four things to do next time. The
  printed copy is sealed with the server's figures (`EVENT_RESULT` ticket) and
  every print is recorded. Admins, and partners whose link was opened, are told
  once, three days after the end.
- Tours on the page credit a partner only when the tour is in their collection.

### Event pages in search

- `apps/web/lib/eventSeo.ts` writes the title, description, Google facts (Event, no organiser, no tickets) and the "Good to know" answers.
- `/public/events/:slug/picture?city=` draws the picture an event is shared with. Its `v=` changes with the name, days or place, because WhatsApp keeps old pictures. When it cannot be drawn it falls back to the general one.
- A finished event stays in search while it has a story, and links to its next year (same name without the year). The sitemap reads `/api/public/event-stays?past=1` (400 days).
- When the API cannot be read, the pages never ask Google to forget them.

### Twiga and events

`apps/api/src/lib/twiga/bigEventAnswers.ts` answers from the live events (read again every minute), so publishing one teaches it. It matches names with typos and short forms ("kili marathon"), lists what is coming by sort and city, and says so when something is not listed. It is asked before the other subjects, and gives way to tours, rides, halls, payments and cancelling. Signed-in owners reach it too.

### Group requests for an event

A guest who comes from an event page, or whose group is of the kind "Event",
picks a listed event instead of a region (`components/groupstays/EventPicker.tsx`).
"My event is not here" brings the region fields back. The request keeps its
event and city in `group_booking_event` (migration
`20261224090000_group_booking_event`, one new table, prepared, not applied).

Once an admin opens it for offers, only owners with an approved property within
the city's `radiusKm` of the venue see it, and the same distance decides whether
an offer is taken; the region and district are not compared
(`lib/groupStayEvent.ts`). Requests without an event keep the region rule.

## One referral system

Stay, tour and long-stay referrals share one switch (`salesReferralsEnabled`),
one rate (the contract's `distributionReferralRate`), one monthly soft cap per
partner across all three, one admin review queue for held earnings, and one
writer (`writeReferral` in `lib/salesDistributionReferral.ts`). Regional lead
overrides do not apply to any referral, as before.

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
- `20261219090000_sales_lines_tours_long_stay` (`salesLines` on the partner
  profile with Tours for Agency Desk holders, `sales_portfolio_tour`,
  `sales_portfolio_tour_open`, `sales_portfolio_tour_booking`). Prepared, not
  applied. Apply before deploying the API: the Prisma client selects
  `salesLines`.
- `20261223180000_sales_event_stays` (`sales_event`, `sales_event_place`, `sales_event_stay`,
  `sales_event_open`, `sales_event_booking`). New tables only. Prepared, not
  applied. The API runs without it: event pages answer "not found" until then.

## Not covered yet

- The native app: collection and stay links opened inside the app are not tracked.
- Partners recruiting tour operators (decided: NoLSAF signs operators).
- Sharing one tour by its own link (partners share the collection).
