# Partners add property parity

App checkout: `D:/nolsapp2.1-integration`. No new checkout is required.
Reference: current owner web wizard in `D:/nolsapp2.1/nolsaf/apps/web/app/(owner)/owner/properties/add/_components/PropertyListingWizard.tsx` and its related listing, inventory, photo, event and monthly rental modules.

## Complete flow

| Section | Connected fields and behavior |
| --- | --- |
| Basics | Property type, custom type, hotel stars, building type and floors, full Tanzania location hierarchy, postcode, apartment or building number, city, GPS or manual pin, tourism site and placement |
| Listing setup | Nightly or monthly rental, API monthly eligibility, room groups, entire place or separate self contained units, optional event hire |
| Rooms and units | Quantity, named bedrooms, four bed sizes, declared guest capacity, room distribution across floors, floor uses, nightly price, included guests, extra guest fee, kitchen access, home amenities, bathroom details, towel colour, smoking, description, custom amenities and room photos |
| Monthly terms | Rent and currency, minimum and maximum term, upfront months, furnishing, deposit, notice, occupancy, pets, availability, balance payment methods, five utility responsibilities and bill estimates, lease discounts, API fee calculation and sample lease |
| Services | Parking price, period, spaces and covering, food services, restaurant and bar, leisure, security and safety, private chef, playground, cleaning, nearby facility name, ownership, distance, travel modes and link |
| Details and rules | Derived bedroom and guest totals, bathroom count, description, group stays, check in and check out windows, pets, smoking policy, visitor nights, quiet hours, nightly electricity allowance and estimated cost, cancellation and payment methods |
| Photos | Shared authenticated API upload client, per photo error handling, cover selection, removal, photo area labels and required monthly kitchen, bedroom and bathroom evidence |
| Event hire | Separate terms and gallery, capacities, event types, time windows, prices, deposit, multi day discounts, permissions, facilities, permit note, locked status and explicit consent to the saved version |
| Review | Readiness for every required section, all saved fields and direct links back to edit each section, optional event status, save latest changes before submit |

## Persistence and API contracts

Accommodation uses POST `/api/owner/properties`, PUT and GET `/api/owner/properties/:id`, and POST `/api/owner/properties/:id/submit`. Autosave and navigation writes are serialized to prevent duplicate creates. Failed loads cannot silently become a new listing. Local recovery drafts are scoped to the account and cleared after successful submission.

Monthly helpers use `/api/owner/long-stay/eligibility`, `/quote`, and `/lease-preview`. Event hire uses the property's `/event-hire`, `/event-hire/extra-photos`, and `/event-hire/submit`. Event approval remains separate from accommodation approval. Photo upload uses `/api/uploads/cloudinary/upload` through the existing configured API client, including native localhost routing.

Canonical web room fields are preferred when reading a listing last changed on web. Saving writes current canonical aliases, preserves room codes and unknown room metadata, and retains saved service metadata such as commission overrides. No example revenue, fee or eligibility data is substituted.

The configured localhost API must serve the current web model. These endpoints and payloads were checked against the newer API source in `D:/nolsapp2.1/nolsaf/apps/api`; this app change does not migrate or replace an older API server or database.

## Verification scope

Property contract tests cover nightly rooms, separate units, whole homes, monthly rentals, photo labels, time windows, guest pricing, floor allocation, unknown metadata, and event submission consent. Screen tests exercise every section's initial render plus failed loading, navigation saves and rapid save taps, using mocked native components and API requests. Android and web Expo exports check bundling.

No device, emulator, browser or live owner account is operated. Visual inspection, real upload completion and submission against the running localhost API remain user preview checks.

## Continue on web

Every property listing step offers Visit web or Continue on web. The destination uses EXPO_PUBLIC_WEB_URL when configured, the existing local API's port 3000 web origin for local development, or the NoLSAF website. Android localhost links use the emulator host, matching the API client's local routing.

For a savable listing, the app saves current accommodation and optional event draft details before opening the same property id in the web editor. A failed save keeps the owner in the app. Incomplete basics are kept on device, with explicit text that the web starts a new listing. The resume picker links to the web listings page. Returning to the native app reloads the saved listing to fetch web changes. Browser sign in uses the same owner account; no app tokens are placed in URLs.
