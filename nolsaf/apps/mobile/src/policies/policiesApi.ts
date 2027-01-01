import AsyncStorage from "@react-native-async-storage/async-storage";

import { webOrigin } from "../lib/webOrigin";
import type { PolicyPart, PolicyPoint } from "./policyText";

/** One policy as served by the website's /policies.json (apps/web/lib/policyFeed.ts on staging). */
export type PolicySummary = {
  key: string;
  title: string;
  /** Public page on the website. */
  path: string;
  /** As printed on the page, e.g. "10 October 2026". Empty when not loaded yet. */
  lastUpdated: string;
  /** YYYY-MM-DD, for "updated recently". */
  lastUpdatedIso: string;
  /** What a guest would ask, e.g. "If your plans change". */
  ask: string;
  summary: string;
  /** The short version; each point names the clause it stands on. */
  points: PolicyPoint[];
  latestChanges: string[];
};

export type PolicyFeed = { policies: PolicySummary[]; source: "live" | "saved" | "basic" };

const CACHE_KEY = "nolsaf:policies:v2";
/** How long an update counts as recent enough to flag. */
const RECENT_DAYS = 45;

/**
 * Shown only before the first successful load: titles and pages, no dates or
 * rules, so the app never presents an out-of-date summary as current.
 */
const BASIC: PolicySummary[] = [
  ["cancellation", "Cancellation policy", "/cancellation-policy", "If your plans change"],
  ["terms", "Terms of service", "/terms", "What you agree to"],
  ["privacy", "Privacy policy", "/privacy", "What happens to your details"],
  ["verification", "Verification policy", "/verification-policy", "Is the place real?"],
  ["cookies", "Cookies policy", "/cookies-policy", "What is kept on your device"],
  ["disbursement", "Disbursement policy", "/disbursement-policy", "How owners and drivers are paid"]
].map(([key, title, path, ask]) => ({ key, title, path, ask, summary: "", lastUpdated: "", lastUpdatedIso: "", points: [], latestChanges: [] }));

function isPolicyList(value: unknown): value is PolicySummary[] {
  return Array.isArray(value) && value.every((p) => p && typeof p.key === "string" && typeof p.title === "string" && typeof p.path === "string");
}

/** The last list this app had, kept while it is open so a policy page shows at once. */
let held: PolicyFeed | null = null;
export const heldPolicies = () => held;

export async function loadSavedPolicies(): Promise<PolicyFeed> {
  if (held) return held;
  const saved = await readSaved(CACHE_KEY);
  return isPolicyList(saved) ? { policies: saved, source: "saved" } : { policies: BASIC, source: "basic" };
}

/** The live list from the website; saved on the device for next time and offline use. */
export async function fetchPolicies(): Promise<PolicyFeed> {
  const body = (await readWeb("/policies.json")) as { policies?: unknown };
  if (!isPolicyList(body.policies)) throw new Error("Unexpected policies response");
  const policies = body.policies.map((p) => ({
    ...p,
    ask: p.ask || p.title,
    points: Array.isArray(p.points) ? p.points : [],
    latestChanges: Array.isArray(p.latestChanges) ? p.latestChanges : []
  }));
  save(CACHE_KEY, policies);
  held = { policies, source: "live" };
  return held;
}

export type PolicyWords = { lastUpdated: string; parts: PolicyPart[]; saved?: boolean };
const words = new Map<string, PolicyWords>();
export const heldWords = (key: string) => words.get(key) ?? null;

/** Every word of one policy from the website, or the copy saved on this phone when there is no internet. */
export async function loadPolicyWords(key: string): Promise<PolicyWords> {
  const place = `${CACHE_KEY}:${key}`;
  let found: PolicyWords;
  try {
    const body = (await readWeb(`/policies/${key}`)) as PolicyWords;
    if (!hasParts(body)) throw new Error("Unexpected policy response");
    found = { lastUpdated: body.lastUpdated, parts: body.parts };
    save(place, found);
  } catch (error) {
    const saved = await readSaved(place);
    if (!hasParts(saved)) throw error;
    found = { ...saved, saved: true };
  }
  words.set(key, found);
  return found;
}

const hasParts = (value: unknown): value is PolicyWords => Array.isArray((value as PolicyWords | null)?.parts) && (value as PolicyWords).parts.length > 0;

async function readWeb(path: string): Promise<unknown> {
  const response = await fetch(`${webOrigin()}${path}`, { headers: { Accept: "application/json" }, credentials: "omit" });
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return response.json();
}

async function readSaved(place: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(place);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function save(place: string, value: unknown) {
  AsyncStorage.setItem(place, JSON.stringify(value)).catch(() => undefined);
}

/** True when the policy changed within the last few weeks and the change is worth pointing out. */
export function isRecentlyUpdated(policy: PolicySummary, now = Date.now()) {
  if (!policy.lastUpdatedIso || !policy.latestChanges.length) return false;
  const at = Date.parse(`${policy.lastUpdatedIso}T00:00:00Z`);
  return Number.isFinite(at) && now - at <= RECENT_DAYS * 86_400_000;
}

/** "10 October 2026" reads as "10 Oct 2026" in tight rows. */
export function shortPolicyDate(policy: PolicySummary) {
  if (!policy.lastUpdatedIso) return "";
  const d = new Date(`${policy.lastUpdatedIso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? policy.lastUpdated : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
