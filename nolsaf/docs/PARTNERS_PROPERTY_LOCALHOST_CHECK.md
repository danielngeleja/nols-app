# Localhost property API verification

Checked on 11 December 2026 using shell HTTP requests and code tests. No browser, emulator or desktop controls were used. App edits and the new upload regression test remain in `D:/nolsapp2.1-integration`.

## Live localhost API

`http://localhost:4000/health` and `http://127.0.0.1:4000/health` return 200. The initial network sandbox could not reach the server; the network-approved requests succeeded. A duplicate API process started while investigating was stopped without replacing the existing server.

The following unauthenticated requests return 401:

| Route | Method |
| --- | --- |
| `/api/uploads/cloudinary/upload` | POST |
| `/api/owner/properties` | POST |
| `/api/owner/properties/0/submit` | POST |
| `/api/owner/long-stay/eligibility` | GET |
| `/api/owner/long-stay/quote` | POST |
| `/api/owner/long-stay/lease-preview` | POST |

One login attempt with the repository's documented development owner returned 401, incorrect email or password. No other passwords were tried. A working development-owner login is required before attempting a real upload, authenticated save or submission. No live property records or cloud images were created by these checks.

## Photo uploads

Added `apps/api/src/routes/property-upload-route.test.ts` to the existing app checkout. Nine tests exercise the real Express router and Multer multipart parser, with authentication and Cloudinary mocked. They cover property, room and event photo folders; exact file bytes; authentication; role permission; invalid folder; missing file; unsupported MIME; and upstream upload failure.

The upload route implementation from `router.post("/upload"...)` onward is identical in the app checkout and the current backend source. Its SHA256 is `57bfa93c941dfabb730077a13218d596c8187bfe893491179845cffe70a890f8`.

These tests verify handler behavior, not actual Cloudinary delivery or the running server's credentials.

## Apartments, units and long stays

The app's 39 property tests pass for room groups, entire apartments, separate self contained unit inventory, bedroom capacity, extra guest pricing, canonical web payloads, monthly lease terms, photo labels and submission sequencing.

The current backend source at `D:/nolsapp2.1/nolsaf` passes 58 tests across `longStay/listing.test.ts`, `longStay.routes.test.ts`, `photoAreas.test.ts` and `roomSelectionCode.test.ts`. These cover actual backend eligibility and monthly validation, whole-home restrictions, required photo areas and stable inventory codes, using test database doubles.

Total: 106 automated checks pass (48 in the app checkout, 58 against the current backend source). The older API source bundled in the app checkout lacks long-stay support; it must not replace the existing current localhost backend.

## Remaining live verification

With a valid development-owner session: upload test photos, create explicitly named disposable nightly apartment and separate-unit drafts, read them back to compare inventory, and exercise submission. For monthly homes, first check the owner's eligibility, then verify monthly terms, required labelled photos and submission. Do not grant long-stay access, bypass MFA, reset passwords, mint sessions or change existing properties merely to make these checks pass.
