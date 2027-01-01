// Which step of a visit a page is. Only pages named here are ever sent, so a
// link that carries a code, a token or a booking number never leaves the browser.

export type StepKey = "HOME" | "SEARCH" | "HOUSE" | "LONG_STAYS" | "TOURS" | "TOUR" | "EVENTS" | "EVENT" | "GROUP_STAYS" | "DETAILS" | "PAY" | "SIGN_IN" | "ACCOUNT" | "HELP" | "POLICY" | "WORK" | "OTHER" | "COST" | "TRY" | "PAID" | "TROUBLE" | "SENT";
/** What can stand in the way (TROUBLES in apps/api/src/lib/visitSteps.ts). */
export type Trouble = "NO_ANSWER" | "REFUSED" | "NOT_SENT" | "NOT_BOOKED" | "ROOM_GONE" | "BROKE" | "NOT_OPENED" | "ASKED_SIGN_IN" | "NOTHING_FOUND" | "EXPIRED" | "CANCELLED" | "WAY_CLOSED" | "SERVICE_DOWN" | "NO_COST";
export type PageStep = { step: StepKey; subject?: string };

/** Words only: every digit goes, and with it ids, phone numbers and codes. */
const words = (text: string | null | undefined): string | undefined => {
  const clean = String(text ?? "").replace(/[^\p{L} '-]/gu, " ").replace(/[-\s]+/g, " ").trim().slice(0, 60).trim();
  return clean.length >= 2 ? clean : undefined;
};
/** "sea-view-house-k3j9..." without the key at its end. */
const fromSlug = (slug: string | undefined) => words(String(slug ?? "").replace(/(^|-)[a-z0-9]{20,40}$/i, ""));
const with_ = (step: StepKey, subject?: string): PageStep => subject ? { step, subject } : { step };

const EXACT: Record<string, StepKey> = {
  "/": "HOME", "/public": "HOME", "/public/long-stays": "LONG_STAYS", "/public/tour-packages": "TOURS", "/public/events": "EVENTS", "/public/group-stays": "GROUP_STAYS",
  "/login": "SIGN_IN", "/register": "SIGN_IN", "/account/login": "SIGN_IN", "/account/register": "SIGN_IN", "/account/forgot-password": "SIGN_IN",
  "/terms": "POLICY", "/privacy": "POLICY", "/cookies-policy": "POLICY", "/cancellation-policy": "POLICY", "/verification-policy": "POLICY", "/security": "POLICY", "/stay-safe": "POLICY", "/account-deletion": "POLICY",
  "/disbursement-policy": "POLICY", "/driver-disbursement-policy": "POLICY", "/property-owner-disbursement-policy": "POLICY", "/tour-operator-disbursement-policy": "POLICY", "/public/nolscope": "COST",
};
/** The last two steps say what is being booked. */
const BOOKING: Record<string, PageStep> = { confirm: { step: "DETAILS", subject: "Stay" }, "tour-confirm": { step: "DETAILS", subject: "Tour" }, payment: { step: "PAY", subject: "Stay" }, "tour-payment": { step: "PAY", subject: "Tour" }, receipt: { step: "ACCOUNT", subject: "receipt" } };
const WORKSPACES: Record<string, string> = { admin: "Admin", owner: "Owner", driver: "Driver", sales: "Sales", "agent-portal": "Agent", nrms: "NRMS" };
const OTHERS = new Set(["about", "careers", "updates", "app", "tourism", "services", "newsletter", "join-team", "get-driver-app", "verify"]);
/** Pages under /public that are not on the way to a booking, by the words the team reads. */
const PUBLIC_OTHERS: Record<string, string> = { countries: "countries", "request-a-visit": "ask for a visit", "sales-partner": "sales partner", "no4p-ai": "Twiga", "n-sat": "NoLSAF events" };

export function stepOf(pathname: string, query?: { get(name: string): string | null } | null): PageStep | null {
  const path = pathname.replace(/\/+$/, "") || "/", [first, second, third, fourth, fifth] = path.split("/").slice(1);
  if (path === "/public/properties") return with_("SEARCH", words(query?.get("region")));
  if (EXACT[path]) return { step: EXACT[path] };
  if (first === "public") {
    if (second === "properties" && third && !fourth) return with_("HOUSE", fromSlug(third));
    if (second === "events" && third) return with_("EVENT", fromSlug(third));
    if (second === "booking") return Object.hasOwn(BOOKING, third) && (!fourth || third === "confirm") ? BOOKING[third] : null;
    if (second === "tour-packages" && third === "operators" && fifth && fifth !== "submitted-profile") return with_("TOUR", fromSlug(fifth));
    if (second === "tour-packages" && third === "operators") return fourth && !fifth ? { step: "TOURS" } : null;
    if (second === "event-venues") return { step: "EVENTS" };
    return Object.hasOwn(PUBLIC_OTHERS, second) ? with_("OTHER", PUBLIC_OTHERS[second]) : null;
  }
  if (first === "help") return with_("HELP", words(second));
  if (first === "account") return second === "agent" ? with_("WORK", words(`Operator ${/^[a-z-]{2,24}$/.test(third ?? "") ? third : ""}`)) : with_("ACCOUNT", /^[a-z-]{2,24}$/.test(second ?? "") ? words(second) : undefined);
  // Public NRMS links carry a guest's own token, so only the page's first name is kept, never the rest.
  if (WORKSPACES[first]) return with_("WORK", words(`${WORKSPACES[first]} ${/^[a-z-]{2,24}$/.test(second ?? "") ? second : ""}`));
  return OTHERS.has(first) ? with_("OTHER", words(first)) : null;
}

const CONSENT_KEY = "nolsaf_cookie_consent";
/** Raise it when analytics comes to mean more, and everyone who said yes is asked again. */
export const ANALYTICS_WORDING = 2;
export function analyticsAllowed(stored: string | null): boolean {
  try { const saved = JSON.parse(stored ?? "null") as { analytics?: unknown; v?: unknown } | null; return saved?.analytics === true && saved.v === ANALYTICS_WORDING; } catch { return false; }
}

const VISIT_KEY = "nolsaf.visit";
let off = false, last = "";
const newVisit = () => { const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(""); sessionStorage.setItem(VISIT_KEY, key); return key; };

/** Sends one step, or wipes the visit when analytics is not allowed. Never throws. */
async function send(page: PageStep, again: boolean): Promise<void> {
  try {
    if (!analyticsAllowed(localStorage.getItem(CONSENT_KEY))) { sessionStorage.removeItem(VISIT_KEY); last = ""; return; }
    const same = JSON.stringify(page);
    if (off || same === last && !again) return;
    last = same;
    const post = async (visit: string) => (await fetch("/api/public/visit-steps", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visit, ...page }) })).json() as Promise<{ off?: boolean; again?: boolean }>;
    const answer = await post(sessionStorage.getItem(VISIT_KEY) ?? newVisit());
    if (answer.off) off = true;
    // Someone else signed in or out in this tab: their steps are a visit of their own.
    else if (answer.again) await post(newVisit());
  } catch { /* A step that is lost is no loss to the visitor. */ }
}

// One after the other, so the steps are kept in the order they happened.
let line: Promise<void> = Promise.resolve(), waiting: (() => void) | null = null;
const inLine = (page: PageStep) => { line = line.then(() => send(page, false)); };

/** A page was opened. It counts after a moment, as a page that only passes the visitor on is not a step. */
export function pageOpened(page: PageStep | null): () => void {
  if (!page) return () => undefined;
  const now = () => { clearTimeout(timer); if (waiting === now) waiting = null; inLine(page); };
  const timer = setTimeout(now, 1_200);
  waiting = now;
  return () => { clearTimeout(timer); if (waiting === now) waiting = null; };
}
/** They pressed pay, it was paid, or something stood in the way. Safe to call anywhere, as often as wanted. */
export function noteAct(step: "TRY" | "PAID"): void;
export function noteAct(step: "TROUBLE", what: Trouble): void;
/** A payment that has no page of its own, or a request that reached us. The words are read by apps/api/src/lib/visitSteps.ts. */
export function noteAct(step: "PAY" | "SENT", what: "Group stay" | "Long stay" | "Event venue" | "Trip cost" | "Visit request"): void;
export function noteAct(step: "TRY" | "PAID" | "TROUBLE" | "PAY" | "SENT", what?: string): void {
  waiting?.();
  inLine(what ? { step, subject: what } : { step });
}
/** The answer to the cookie question changed: record this page from now on, or wipe the visit. */
export const consentChanged = (page: PageStep | null): void => { line = line.then(() => send(page ?? { step: "OTHER" }, true)); };
