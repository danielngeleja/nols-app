// Door manifest: how every API route is meant to be guarded
// (docs/SECURITY_CENTRE_SPEC.md, A6).
//
// routes/doors.test.ts walks every mounted route and fails CI when:
//   - a route matches no prefix below (an unclassified door),
//   - a route under an "admin" prefix lacks requireAuth + requireRole("ADMIN"),
//   - a route under a "signed-in" prefix lacks an authenticating guard,
// unless the route is listed in OPEN_ROUTES with a reason.
//
// Adding a route under an existing prefix needs nothing here if it carries
// the right guard. Opening a route needs an entry, so it is a decision that
// shows up in review.

export type Door =
  | "admin" // admin role required
  | "signed-in" // any authenticated user; ownership is checked in the handler
  | "public" // open by design (marketing, listings, public tokens)
  | "auth" // sign-in, sign-up, recovery flows
  | "webhook" // provider callbacks; each prefix names its verification
  | "health"; // load balancer probes

export type DoorPrefix = { prefix: string; door: Door; verifiedBy?: string };

/** Longest matching prefix wins. */
export const DOOR_PREFIXES: DoorPrefix[] = [
  { prefix: "/", door: "health" }, // the root path only, never a catch-all
  { prefix: "/codes", door: "health" },
  { prefix: "/oauth", door: "webhook", verifiedBy: "Signed OAuth state per provider" },
  { prefix: "/health", door: "health" },
  { prefix: "/ready", door: "health" },
  { prefix: "/live", door: "health" },

  { prefix: "/api/admin", door: "admin" },
  { prefix: "/admin", door: "admin" },

  { prefix: "/api/auth", door: "auth" },
  { prefix: "/api/public", door: "public" },

  { prefix: "/webhooks/azampay", door: "webhook", verifiedBy: "AzamPay HMAC over raw body (fails closed without secret)" },
  { prefix: "/webhooks/coralcommerce", door: "webhook", verifiedBy: "Payload encrypted with the shared Coral key" },
  { prefix: "/webhooks/expedia", door: "webhook", verifiedBy: "Expedia HMAC over raw body, rotating secret" },
  { prefix: "/webhooks/meta", door: "webhook", verifiedBy: "Meta X-Hub-Signature-256 over raw body" },
  { prefix: "/webhooks/security", door: "webhook", verifiedBy: "AWS feed key header (timing-safe) or GitHub X-Hub-Signature-256; refused when unset" },
  { prefix: "/webhooks", door: "webhook", verifiedBy: "Per-provider signature check in the handler" },

  // Everything else on the API needs a signed-in user.
  { prefix: "/api", door: "signed-in" },
  { prefix: "/account", door: "signed-in" },
  { prefix: "/owner", door: "signed-in" },
  { prefix: "/uploads", door: "signed-in" },
];

export type OpenRoute = {
  kind: "public" | "callback" | "token-link" | "own-session" | "probe";
  reason: string;
  /** For callbacks: how the request is proven to come from the provider. */
  verifiedBy?: string;
};

/**
 * Routes under "admin" or "signed-in" prefixes that are open on purpose.
 * Key: "METHOD /path" exactly as the walker reports it.
 */
export const OPEN_ROUTES: Record<string, OpenRoute> = {
  "GET /": { kind: "probe", reason: "Root health response" },
  "POST /codes/search": { kind: "probe", reason: "Rate-limited placeholder; returns a fixed message, reads nothing" },

  // Admin prefix, open on purpose
  "GET /api/admin/email/verify": { kind: "token-link", reason: "Admin email verification link; the signed token is the credential" },
  "GET /admin/trust-partners/public": { kind: "public", reason: "Published trust partner list shown on the public site" },
  "GET /api/admin/trust-partners/public": { kind: "public", reason: "Published trust partner list shown on the public site" },

  // Payment and provider callbacks
  "POST /api/payments/azampay/disbursement/callback": {
    kind: "callback",
    reason: "AzamPay disbursement result",
    verifiedBy: "Callback secret header or IP allowlist; fails closed when neither is configured",
  },
  "GET /api/payments/azampay/card/callback": {
    kind: "callback",
    reason: "Card return page redirect",
    verifiedBy: "Read-only; payment state is written only by the HMAC-verified AzamPay webhook",
  },
  "POST /api/payments/coralcommerce/card/callback": {
    kind: "callback",
    reason: "Coral card result",
    verifiedBy: "Payload encrypted with the shared Coral key",
  },
  "ALL /api/payments/coralcommerce/card/postback": {
    kind: "callback",
    reason: "Coral browser postback",
    verifiedBy: "Payload encrypted with the shared Coral key; CORAL_POSTBACK_SETTLE=off stops it settling",
  },
  "POST /api/nrms/payments/callback": {
    kind: "callback",
    reason: "NRMS property payment result",
    verifiedBy: "x-nrms-callback-secret header, timing-safe compare; refused when unset",
  },
  "POST /api/event-hire/card-callback": {
    kind: "callback",
    reason: "Event hire card result",
    verifiedBy: "IP allowlist (EVENT_HIRE_CARD_CALLBACK_ALLOWED_IPS); event payments refuse to start unless EVENT_HIRE_CARD_CALLBACK_VERIFIED=true",
  },
  "GET /oauth/meta/instagram/callback": {
    kind: "callback",
    reason: "Meta OAuth redirect",
    verifiedBy: "Signed OAuth state (META_OAUTH_STATE_SECRET)",
  },

  // Public features that sit outside /api/public for historical reasons
  "POST /api/careers/apply": { kind: "public", reason: "Job applications from the public site, rate limited" },
  "POST /api/client-errors": { kind: "public", reason: "Browser crash reports, rate limited, no reads" },
  "POST /api/client-errors/opened": { kind: "public", reason: "Phone app opened beacon, rate limited, no reads" },
  "POST /api/client-errors/health": { kind: "public", reason: "Browser route health beacons, rate limited, no reads" },
  "POST /api/geocoding/public/forward": { kind: "public", reason: "Address search for public forms, rate limited" },
  "POST /api/geocoding/public/reverse": { kind: "public", reason: "Map pin lookup for public forms, rate limited" },
  "GET /api/fx/rates": { kind: "public", reason: "Published exchange rates" },
  "GET /api/property-reviews/:propertyId": { kind: "public", reason: "Published reviews of a listing" },
  "GET /api/sales-join/preview": { kind: "token-link", reason: "Sales team invite preview; the invite token is the credential" },

  // Chatbot: anonymous visitors chat; each transcript is bound to the caller's own session cookie
  "POST /api/chatbot/find-home": { kind: "own-session", reason: "A home request, kept in the caller's own chatbot session" },
  "POST /api/chatbot/message": { kind: "own-session", reason: "Visitor chat, bound to the caller's chatbot session" },
  "GET /api/chatbot/hello": { kind: "public", reason: "Where stays are; adds the caller's own next booking only when signed in" },
  "GET /api/chatbot/mentions": { kind: "public", reason: "Public listing mentions for chat links" },
  "GET /api/chatbot/conversations/:sessionId": {
    kind: "own-session",
    reason: "Returns only the transcript of the caller's own session; the path id is ignored when it differs",
  },
  "POST /api/chatbot/resume-after-sign-in": { kind: "own-session", reason: "Returns 401 unless signed in (checked in handler)" },
  "POST /api/chatbot/cancel-handoff": { kind: "own-session", reason: "canAccessConversation check in handler" },
  "GET /api/chatbot/updates": { kind: "own-session", reason: "Updates for the caller's own session only" },
  "POST /api/chatbot/set-language": { kind: "own-session", reason: "Changes the caller's own session language" },
};

export function doorFor(path: string): DoorPrefix | null {
  let best: DoorPrefix | null = null;
  for (const p of DOOR_PREFIXES) {
    const matches = p.prefix === "/" ? path === "/" : path === p.prefix || path.startsWith(`${p.prefix}/`);
    if (matches && (!best || p.prefix.length > best.prefix.length)) best = p;
  }
  return best;
}
