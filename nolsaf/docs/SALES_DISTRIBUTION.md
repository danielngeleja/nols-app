# Sales Partner distribution portfolio

The public URL `/public/sales-partner/{distributionCode}` is stable. The opaque
public code is generated on first use and does not disclose the partner's
internal agent number. It displays only
approved properties with a verified or active attribution to a partner whose Sales Partner
profile and contract are currently active. The partner's name and region are
public; owner and guest details are never returned. Removing approval or
attribution removes the property from the next public collection response.
The collection API is not cached, so a page refresh fetches current eligibility.

The Sales workspace's **Distribution** page shares that URL and reports 7, 30
or 90 days of activity. Tagged collection links support Instagram, Facebook,
WhatsApp, TikTok, website, search, copy and other. An untagged first visit may
be classified from a usable referrer; otherwise it is Direct / unknown.
Referrers are often unavailable in social apps, so platform-specific copied
links are the reliable way to label a channel. Only the category is stored,
not a referrer URL. The share menu copies URLs for Instagram, TikTok and
websites; it does not publish to those services.

## Metric definitions

| Metric | Source and meaning |
| --- | --- |
| Collection opens | Anonymous `SalesPortfolioOpen` rows, one per successful page open. Refreshes count again. |
| New browser sessions | `SalesPortfolioVisit` rows first created in the period. No visitor IP, agent string or identity is stored. |
| Property opens | `SalesPortfolioPropertyOpen` rows for approved, actively attributed properties opened with a portfolio visit token. |
| Bookings created | `SalesPortfolioBooking` rows, written only after the normal booking succeeds and the property remains actively attributed. |
| Unfinished bookings | Link-attributed bookings whose current booking status is not yet confirmed or checked out. It does **not** count checkout forms abandoned before a booking was created. |
| Confirmed stays | Link-attributed bookings currently confirmed or checked in. |
| Completed stays | Link-attributed bookings currently checked out. |
| Cancelled or expired | Link-attributed bookings with a terminal cancellation, no-show or expiry status. |
| All property bookings | Aggregate bookings for the partner's currently approved properties with verified or active attribution, from every channel. It is displayed separately from link-attributed bookings. |
| Long stay reservations | `SalesPortfolioTenancy` rows for a tenancy reservation created from the link, with current tenancy status grouped as in progress, active, closed or cancelled. These are separate from stay bookings. |
| Source performance | Collection opens, property opens, stay bookings and long-stay reservations grouped by the source of the anonymous visitor's **first** collection open. Later reopens do not rewrite that source. |

The active-days view groups recorded collection opens, plus activity for the
partner's currently approved attributed properties, by UTC calendar day for the selected
7/30/90-day period. It shows only days with recorded activity, with values and
bar lengths calculated from those events. Property rows are paged and can be searched or sorted;
each row shows the matching booking model for that property's rental mode.
“Verified” and “Earning active” describe the property's Sales Partner
attribution, not the listing's public approval state.

The anonymous browser-session token is held in session storage and sent with a
booking or long stay reservation request for reporting only. The server checks that it is at most 30
days old, that the visitor opened the booked property from that collection, and
that the property is actively attributed to the partner.
It never changes prices, payment, owner visibility, Agency Desk attribution or
Sales Partner commission. The booking status remains the source of truth for
outcomes, so status changes update the report without a second ledger.

The database changes are the forward-only
`20261217120000_sales_partner_distribution` and
`20261217140000_sales_distribution_public_code` migrations. Deploy both
before the API and web changes using the normal staging and release gates.
