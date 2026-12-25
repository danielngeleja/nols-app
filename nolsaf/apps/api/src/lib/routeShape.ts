import { createHmac } from "node:crypto";

/**
 * How an address is written down once it leaves the request: in the server log,
 * the audit log and the Observability pages. The changing part of a link (a
 * record reference, a booking code, a guest's private token) is replaced, so
 * no private link is ever stored and one route is always counted as one route.
 */

const RECORD_REFERENCE = /^[a-z]{2,4}_[A-Za-z0-9_-]{8,}$/;
const HEX = /^(?=.*\d)[0-9a-f]{12,}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{23,}$/i;
const JWT = /^[\w-]{10,}\.[\w-]+\.[\w-]+$/;
const CODE = /^(?=.*\d)(?=.*[A-Z])[A-Z0-9-]{5,}$/;
const RANDOM = /^(?=.*[A-Z0-9])[A-Za-z0-9_-]{16,}$/;
const CONTACT = /@|%40|^\+\d{6,}|^%2B\d{6,}/i;

/** True for a segment that names one record or grants access, not a place in the app. */
export function isPrivateSegment(segment: string): boolean {
  if (/^\d+$/.test(segment)) return false;
  if (RECORD_REFERENCE.test(segment) || HEX.test(segment) || UUID.test(segment) || JWT.test(segment) || CODE.test(segment) || CONTACT.test(segment)) return true;
  // A readable slug ("7-day-safari-serengeti-2026") is lower case words; a token is not.
  return RANDOM.test(segment) && (/[A-Z]/.test(segment) || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(segment));
}

/** Public pages whose last part is a name: they all count as the same page. */
const NAMED_PAGES = /^(\/public\/(?:properties|events|event-venues|countries|booking|booking\/view|booking\/confirm|sales-partner|nolscope\/report)|\/tourism\/tanzania|\/services|\/founders|\/sales\/events|\/r|\/q|\/menu|\/event-confirm|\/listing-notice|\/share\/trip)\/(?!view(?:\/|$)|confirm(?:\/|$))[^/]+/;

function fill(path: string, pattern: unknown, keepNumbers: boolean): string | null {
  if (typeof pattern !== "string" || /[*]/.test(pattern)) return null;
  const want = pattern.split("/").filter(Boolean);
  const have = path.split("/").filter(Boolean);
  if (want.length === 0 || want.length > have.length) return null;
  const start = have.length - want.length;
  for (let i = 0; i < want.length; i += 1) {
    const value = have[start + i];
    if (want[i].startsWith(":")) have[start + i] = keepNumbers && /^\d+$/.test(value) ? value : ":id";
    else if (want[i].toLowerCase() !== value.toLowerCase()) return null;
  }
  return `/${have.join("/")}`;
}

function shape(path: string, pattern: unknown, keepNumbers: boolean): string {
  const clean = String(path || "").split(/[?#]/)[0];
  return (fill(clean, pattern, keepNumbers) ?? clean)
    .replace(NAMED_PAGES, "$1/:id")
    .split("/")
    .map((part) => {
      if (part === ":hash" || part === ":uuid") return ":id"; // written by earlier versions
      if (/^\d+$/.test(part)) return keepNumbers ? part : ":id";
      return isPrivateSegment(part) ? ":id" : part;
    })
    .join("/");
}

/**
 * The route an address belongs to. `pattern` is the route Express matched
 * (req.route.path); with it even a short or readable value is recognised.
 */
export function normalizeRoute(path: string, pattern?: unknown): string {
  return shape(path, pattern, false);
}

/** The address as it may be stored: plain row numbers stay for support, nothing private does. */
export function storablePath(path: string, pattern?: unknown): string {
  return shape(path, pattern, true);
}

/**
 * Tells two visitors on one mobile network apart without keeping who they are:
 * a keyed digest of the full address and browser. The address itself is not stored.
 */
export function visitorMark(ip: string | null | undefined, userAgent: string | null | undefined): string | null {
  const secret = process.env.JWT_SECRET;
  if (!ip || !secret) return null;
  return createHmac("sha256", secret).update(`observability-visitor|${ip}|${userAgent ?? ""}`).digest("hex").slice(0, 16);
}
