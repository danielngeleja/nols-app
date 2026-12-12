# Partners notification center

Implemented in the existing `D:/nolsapp2.1-integration/nolsaf` checkout. No new checkout, device control or live notification writes were used.

## Evaluation and connections

| Area | Finding / resulting behavior |
| --- | --- |
| Owner entry | The bell called an unhandled destination. It now opens the native inbox; Account also includes Notifications. |
| Operator entry | Added a notification bell using the operator inbox, separate from the owner audience. |
| API | Authenticated GET `/api/{owner,agent}/notifications` with the web's `unread` / `viewed` tabs and numbered pagination. Counts come from the server. |
| Update details | Full title, body, topic and Tanzania timestamp. Reading details alone does not silently mark an update read. |
| Topics | Bookings, long stays, hired events, properties, payments, NRMS and other updates, following the newer web inbox. Search and topic filters explicitly apply to loaded updates; pagination remains reachable. |
| Read state | POST `/:id/mark-read` and `/mark-all-read`; state changes only after server acknowledgement. Opening a linked record marks it read after the browser accepts the link. |
| Removal | DELETE `/:id`, for read updates only, with an explicit confirmation. Unread updates cannot be removed from the UI. |
| Destinations | Property status updates open the exact native property workspace by ID, including native editing, without launching the browser. Other destinations retain web parity for opaque booking references, properties, merchant applications, receipts, tenancies, hired-event requests/bookings, reviews and partner confirmations; operator tour records, earnings and document requests. Unknown metadata never becomes an arbitrary external link. |
| Authentication | Existing bearer API client; owner/user predicates remain on notification reads and writes. Browser links use the configured web origin and contain no API token. Browser login may be required. |
| Realtime | Authenticated Socket.IO `notification:new` plus reconnect refresh; duplicate emits are debounced. Server-verified owners automatically join their own owner and user rooms, fixing owner-only payout event delivery. |
| Fallback | Foreground polling every 60 seconds, app-resume refresh, pull-to-refresh and explicit retry. Backgrounding disconnects the socket. Token/role changes discard stale reads and writes. |
| Failures | API persistence failures have an explicit error and owner/operator list routes return 503. Client rejects incomplete/false-empty payloads, retains previously loaded updates on refresh failure and clears the bell's unknown count. |

## Validation

- Partners TypeScript check.
- Focused tests cover API contracts, approved destination links (including long stays/events), hostile URL rejection, pagination merging, server account scoping, read-only deletion, persistence failure, socket room isolation, stale responses, session changes, foreground/realtime refresh and UI actions.
- Localhost notification endpoint responds 401 without authentication, as required.
- Metro Android bundle responds 200 and contains the new notification center and hired-event/long-stay categories.

## Practical limits

Authenticated live delivery, live read/delete writes and device rendering were not exercised. Tests use mocks and did not send guest messages or change account data. This is an in-app inbox with foreground realtime updates; operating-system push delivery while the app is closed is not added by this change. Existing notification producers feed the inbox; the UI does not invent updates for business workflows that do not yet emit a notification. Changes to API socket membership and error responses require the updated API source to be running.
