import { PHONE_APPS, type PhoneApp } from "./phoneApps.js";

export type PlatformPart = "website" | "apps" | "api" | "database" | "payments" | "payouts" | "partners";

/**
 * Plain names for the addresses people meet, most exact first. An address with
 * no name here is shown as it is, never guessed.
 */
const NAMES: Array<[RegExp, string]> = [
  // Browser pages
  [/^\/$/, "Home page"],
  [/^\/public\/properties\/:id/, "A stay page"],
  [/^\/public\/properties/, "Stays list"],
  [/^\/public\/booking\/(view|confirm)?/, "Booking page"],
  [/^\/public\/events/, "Events page"],
  [/^\/public\/tour-packages/, "Tours page"],
  [/^\/public\/group-stays/, "Group stays page"],
  [/^\/public\/event-venues/, "Event venues page"],
  [/^\/public\/sales-partner/, "Partner collection page"],
  [/^\/account\/(login|register|forgot|reset)/, "Sign-in pages"],
  [/^\/verify/, "Verification page"],
  // Money
  [/^\/(api\/)?webhooks\/.*(azampay|coral|payment|disbursement)/, "Payment provider answers"],
  [/^\/api\/public\/nrms\/.*payment/, "Guest payment page"],
  [/^\/api\/payments\/azampay\/(bank|card)|^\/api\/payments\/coral/, "Card and bank payment"],
  [/^\/api\/payments\/azampay/, "Mobile money payment"],
  [/^\/api\/payments/, "Paying for a booking"],
  [/^\/api\/admin\/(payments|payment-cases)/, "Admin payments"],
  [/^\/api\/admin\/disbursements/, "Admin payouts"],
  [/^\/api\/owner\/(payouts|revenue|invoices)/, "Owner money"],
  [/^\/api\/sales\/(payouts|earnings)/, "Partner earnings"],
  // Public API
  [/^\/api\/public\/properties\/home-summary/, "Home page stays"],
  [/^\/api\/public\/properties\/:id/, "Opening a stay"],
  [/^\/api\/public\/properties/, "Searching stays"],
  [/^\/api\/public\/availability/, "Checking free rooms"],
  [/^\/api\/public\/bookings?/, "Booking a stay"],
  [/^\/api\/public\/.*tour/, "Tours"],
  [/^\/api\/public\/.*events?/, "Events"],
  [/^\/api\/public\/visit-requests/, "Asking for a visit"],
  [/^\/api\/public\/sales/, "Partner collection"],
  [/^\/api\/(group-bookings|customer\/group-stays|owner\/group-stays|admin\/group-stays)/, "Group stays"],
  [/^\/api\/chatbot/, "Twiga"],
  // Accounts
  [/^\/api\/auth/, "Signing in"],
  [/^\/api\/account/, "Account settings"],
  [/^\/api\/customer\/bookings/, "Customer bookings"],
  [/^\/api\/customer/, "Customer account"],
  [/^\/api\/transport|^\/api\/driver/, "Transport"],
  [/^\/api\/uploads/, "Uploading photos"],
  [/^\/api\/(owner\/nrms|nrms)/, "NRMS"],
  [/^\/api\/owner\/properties/, "Owner properties"],
  [/^\/api\/owner/, "Owner portal"],
  // Admin
  [/^\/api\/admin\/nav-counts/, "Admin menu counts"],
  [/^\/api\/admin\/notifications/, "Admin alerts"],
  [/^\/api\/admin\/sales/, "Admin sales"],
  [/^\/api\/admin\/security/, "Security Centre"],
  [/^\/api\/admin\/(revenue|finance)/, "Admin finance"],
  [/^\/api\/admin\/(stats|summary|analytics|performance)/, "Admin figures"],
  [/^\/api\/admin/, "Admin records"],
  [/^\/api\/sales/, "Sales portal"],
  [/^\/api\/agent/, "Tour operator portal"],
];

/** Each portal has too many pages to list: they are named after their own address. */
const PORTALS: Array<[RegExp, string]> = [
  [/^\/account/, "Customer account"], [/^\/owner\/nrms/, "NRMS"], [/^\/owner/, "Owner portal"],
  [/^\/admin/, "Admin"], [/^\/driver/, "Driver portal"], [/^\/sales/, "Sales portal"],
];
const PORTAL_ONLY = new Set(["account", "nrms", "owner", "admin", "driver", "sales", "home", "dashboard"]);

export function routeName(route: string | null): string | null {
  if (!route) return null;
  const screen = /^\/app\/([a-z]+)(?:\/([^/]+))?$/.exec(route), app = screen && PHONE_APPS[screen[1] as PhoneApp];
  if (app) return screen[2] ? `${app}, ${screen[2].replace(/-/g, " ")}` : app;
  const name = NAMES.find(([shape]) => shape.test(route))?.[1];
  if (name) return name;
  const portal = PORTALS.find(([shape]) => shape.test(route))?.[1];
  if (!portal) return null;
  const parts = route.split("/").filter((part) => part && !part.startsWith(":"));
  const page = parts[parts.length - 1] ?? "", words = page.replace(/-/g, " ");
  return parts.length < 2 || PORTAL_ONLY.has(page) ? portal : `${portal}, ${words}`;
}

/** Which part of the platform a failed request belongs to. */
export function partOfRoute(route: string | null): PlatformPart {
  const address = route ?? "";
  // An admin page that fails is ours to fix; it does not mean a guest cannot pay or an owner is not paid.
  if (address.startsWith("/api/admin/")) return "api";
  if (/payout|disburse|withdraw/i.test(address)) return "payouts";
  if (/payment|azampay|coral|checkout|\/pay(\/|$)/i.test(address)) return "payments";
  if (/^\/api\/(public\/)?sales/.test(address)) return "partners";
  return "api";
}
