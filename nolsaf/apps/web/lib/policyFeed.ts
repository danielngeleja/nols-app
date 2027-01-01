import { CANCELLATION_POLICY_LAST_UPDATED, CANCELLATION_POLICY_SECTIONS } from "@/components/cancellationPolicyContent";
import { COOKIES_LAST_UPDATED, COOKIES_SECTIONS } from "@/components/cookiesContent";
import { DISBURSEMENT_POLICY_LAST_UPDATED, DISBURSEMENT_POLICY_SECTIONS } from "@/components/disbursementPolicyContent";
import { PRIVACY_LAST_UPDATED, PRIVACY_SECTIONS } from "@/components/privacyContent";
import { TERMS_LAST_UPDATED, TERMS_SECTIONS } from "@/components/termsContent";
import { VERIFICATION_LAST_UPDATED, VERIFICATION_SECTIONS } from "@/components/verificationContent";
import { readPolicy, textOf, type PolicySection } from "@/components/policy/policyText";

/**
 * The policies as the phone apps read them: /policies.json (the list and each
 * summary) and /policies/<key> (every word). Dates and text come from the same
 * content files the web pages show, so the two can never differ.
 *
 * Only the short summaries are written here. Each point names the clause it
 * stands on. A point whose clause is gone, or whose numbers are not in that
 * clause any more, is left out of the feed and fails policy-feed.test.cjs.
 * `changed` shows only while its date is the policy's own "last updated" date.
 */
export type PolicyPoint = { big: string; says: string; clause: string; tone?: "all" | "part" | "none" };
export type PolicyLine = { kind: "head" | "clause" | "text" | "note" | "example" | "summary"; num?: string; lead?: string; text: string } | { kind: "list"; items: Array<{ mark: string; text: string }> };
export type PolicyTextPart = { id: string; num: string; title: string; lines: PolicyLine[] };

type Source = {
  key: string; title: string; path: string; ask: string; summary: string;
  lastUpdated: string; sections: PolicySection[]; points: PolicyPoint[]; changed: { on: string; what: string[] };
};

const SOURCES: Source[] = [
  {
    key: "cancellation", title: "Cancellation policy", path: "/cancellation-policy", ask: "If your plans change",
    summary: "When you can cancel a stay or a tour, and how much comes back.",
    lastUpdated: CANCELLATION_POLICY_LAST_UPDATED, sections: CANCELLATION_POLICY_SECTIONS,
    points: [
      { big: "All back", tone: "all", clause: "2.1", says: "Cancel within 24 hours of booking, and 72 hours or more before check-in." },
      { big: "50% back", tone: "part", clause: "2.2", says: "You may get this later on, up to 4 days before check-in. Refund charges are taken off." },
      { big: "Nothing back", tone: "none", clause: "2.5", says: "Less than 4 days before check-in, unless the free period still applies. For bookings made from 1 February 2027." },
      { big: "After check-in", tone: "none", clause: "3.1", says: "Nothing back, except in a proven emergency." },
      { big: "TZS 25,000", clause: "8.4", says: "Taken from a refund, with the card or transfer cost. Never from a free cancellation." },
      { big: "5-10 business days", clause: "8.1", says: "For the money to go back the way you paid." },
      { big: "The owner cancels", clause: "9.1", says: "We look for a similar or better place at no extra cost, or you get everything back." },
      { big: "Tours", clause: "4A.4", says: "After the first 24 hours, 50% back if you cancel 96 hours or more before the start." },
    ],
    changed: { on: "1 January 2027", what: ["A new clause says what happens when you cancel less than 4 days before check-in. It starts with bookings made on 1 February 2027."] },
  },
  {
    key: "terms", title: "Terms of service", path: "/terms", ask: "What you agree to",
    summary: "The agreement between you and NoLSAF.",
    lastUpdated: TERMS_LAST_UPDATED, sections: TERMS_SECTIONS,
    points: [
      { big: "Your booking code", clause: "1.2", says: "Your booking counts from the moment you have it." },
      { big: "Pay on NoLSAF", clause: "1.4.3", says: "We are not responsible for money paid outside it." },
      { big: "Your part", clause: "1.9.2", says: "Give true details, pay on time, and respect the place and its rules." },
      { big: "Our part", clause: "1.10.1", says: "NoLSAF connects you. The owner gives the stay and the driver gives the ride." },
      { big: "Tanzanian law", clause: "1.13", says: "It governs these terms, and its courts decide." },
      { big: "A complaint", clause: "1.14", says: "Write to support@nolsaf.com and our team looks into it." },
    ],
    changed: { on: "1 January 2027", what: ["The ways to pay now match the payment page.", "Cash is only for the balance of a group stay."] },
  },
  {
    key: "privacy", title: "Privacy policy", path: "/privacy", ask: "What happens to your details",
    summary: "What we keep about you, who sees it, and your rights over it.",
    lastUpdated: PRIVACY_LAST_UPDATED, sections: PRIVACY_SECTIONS,
    points: [
      { big: "Never sold", clause: "4", says: "We do not sell your details. We share them only in the cases listed here." },
      { big: "Who sees them", clause: "4.2", says: "The place, driver or tour operator you book gets what they need to serve you." },
      { big: "Your own copy", clause: "7.1", says: "Ask for it in the app, as a PDF or a JSON file." },
      { big: "Delete them", clause: "7.3", says: "You can ask us to. Some may stay where the law needs it." },
      { big: "7 years", clause: "6.2", says: "The least we keep booking and payment records, for tax rules." },
      { big: "Not happy?", clause: "7.8", says: "Write to us, or go to the Personal Data Protection Commission at any time." },
    ],
    changed: { on: "1 January 2027", what: ["If you allow analytics, the pages you open on our website and app are kept for 30 days, with your account if you are signed in.", "The list of companies that process payments is up to date.", "From 24 December 2026: trip estimates made on the website in the 90 days before you sign in may join your account."] },
  },
  {
    key: "verification", title: "Verification policy", path: "/verification-policy", ask: "Is the place real?",
    summary: "What we check before a place is shown as verified.",
    lastUpdated: VERIFICATION_LAST_UPDATED, sections: VERIFICATION_SECTIONS,
    points: [
      { big: "We go there", clause: "2.1", says: "Someone from NoLSAF visits the place and checks it." },
      { big: "The papers", clause: "2.3.1", says: "The owner proves they have the right to rent it out." },
      { big: "The address", clause: "2.2", says: "We check that the place is where it says it is." },
      { big: "The photos", clause: "3.4.3", says: "They must show the place as it really is." },
      { big: "Checked again", clause: "5.1.1", says: "Some verified places get a visit without warning." },
      { big: "Something wrong?", clause: "6.2.1", says: "Write to report@nolsaf.com and we look into it." },
    ],
    changed: { on: "1 January 2026", what: [] },
  },
  {
    key: "cookies", title: "Cookies policy", path: "/cookies-policy", ask: "What is kept on your device",
    summary: "The small files that keep you signed in, and the ones you can refuse.",
    lastUpdated: COOKIES_LAST_UPDATED, sections: COOKIES_SECTIONS,
    points: [
      { big: "Always on", clause: "2.1", says: "The ones that keep you signed in and protect your account." },
      { big: "Your choice", clause: "6.2", says: "Accept or refuse the ones for statistics and marketing." },
      { big: "In the app", clause: "7", says: "Your sign-in and settings are kept on the phone." },
      { big: "Up to 400 days", clause: "5.2", says: "How long our website remembers a device, counted from the last renewal." },
    ],
    changed: { on: "1 January 2027", what: ["Statistics now note the pages you open for 30 days, with your account if you are signed in. We ask you again first.", "From 24 December 2026: a new cookie that remembers a device you have signed in on, so we can warn you about a new one."] },
  },
  {
    key: "disbursement", title: "Disbursement policy", path: "/disbursement-policy", ask: "How owners and drivers are paid",
    summary: "What happens to your payment after you pay NoLSAF.",
    lastUpdated: DISBURSEMENT_POLICY_LAST_UPDATED, sections: DISBURSEMENT_POLICY_SECTIONS,
    points: [
      { big: "NoLSAF first", clause: "1.3", says: "Your payment comes to us, then we pay the owner or the driver." },
      { big: "No cash", clause: "1.2", says: "Owners and drivers are paid by digital ways only." },
      { big: "After your stay", clause: "6.1.2", says: "The owner is paid for a booking that was completed and checked." },
      { big: "All on record", clause: "2.2", says: "Owners and drivers can see every payment made to them." },
    ],
    changed: { on: "1 January 2027", what: ["Payout times are now written once, and older ones are gone."] },
  },
];

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** Every word of a policy as plain lines, in the parts and clauses its web page shows. */
function wordsOf(sections: PolicySection[]): PolicyTextPart[] {
  return readPolicy(sections).map((part) => ({
    id: part.id, num: part.num, title: tidy(textOf(part.title)),
    lines: part.blocks.map((block): PolicyLine => {
      if (block.kind === "list") return { kind: "list", items: block.items.map((item) => ({ mark: item.mark, text: tidy(textOf(item.nodes)) })) };
      if (block.kind === "head") return { kind: "head", num: block.num, text: tidy(textOf(block.title)) };
      if (block.kind !== "clause") return { kind: block.kind, text: tidy(textOf(block.nodes)) };
      const first = block.nodes[0];
      const lead = typeof first === "object" ? tidy(textOf(first)) : "";
      return { kind: "clause", num: block.num, ...(lead ? { lead } : {}), text: tidy(textOf(lead ? block.nodes.slice(1) : block.nodes)) };
    }),
  }));
}

const inside = (num: string, clause: string) => num === clause || num.startsWith(`${clause}.`);

/** The text a point stands on: its clause with everything under it, or the opening of a whole part. Null when it is gone. */
export function clauseText(parts: PolicyTextPart[], clause: string): string | null {
  const said = (line: PolicyLine) => line.kind === "list" ? line.items.map((item) => item.text).join(" ") : `${line.lead ?? ""} ${line.text}`;
  for (const part of parts) {
    if (part.num === clause) return part.lines.map(said).join(" ");
    const from = part.lines.findIndex((line) => "num" in line && line.num === clause);
    if (from < 0) continue;
    const length = part.lines.slice(from + 1).findIndex((line) => "num" in line && line.num && !inside(line.num, clause));
    return part.lines.slice(from, length < 0 ? undefined : from + 1 + length).map(said).join(" ");
  }
  return null;
}

/** What is wrong with a point, or null: a missing clause, or a number or address the clause does not have. */
export function pointProblem(point: PolicyPoint, parts: PolicyTextPart[]): string | null {
  const text = clauseText(parts, point.clause);
  if (text === null) return `clause ${point.clause} is gone`;
  const wanted = `${point.big} ${point.says}`.match(/\d[\d,]*|\S+@\S+\.\w+/g) ?? [];
  const numbers = new Set(text.match(/\d[\d,]*/g)?.map((n) => n.replace(/,$/, "")));
  const missing = wanted.find((value) => value.includes("@") ? !text.includes(value) : !numbers.has(value.replace(/,$/, "")));
  return missing ? `clause ${point.clause} does not say ${missing}` : null;
}

function isoDate(words: string) {
  const at = new Date(`${words} UTC`);
  return Number.isNaN(at.getTime()) ? "" : at.toISOString().slice(0, 10);
}

const ready = SOURCES.map(({ sections, points, changed, ...about }) => {
  const parts = wordsOf(sections);
  const problems = points.map((point) => pointProblem(point, parts));
  const kept = points.filter((_point, i) => !problems[i]);
  const latestChanges = changed.on === about.lastUpdated ? changed.what : [];
  return {
    problems: [...problems.flatMap((problem) => problem ? [problem] : []), ...(changed.on === about.lastUpdated ? [] : [`"changed" is still about ${changed.on}`])],
    parts,
    // keyPoints is what apps up to 0.1.4 read.
    summary: { ...about, lastUpdatedIso: isoDate(about.lastUpdated), points: kept, keyPoints: kept.map((point) => `${point.big}: ${point.says}`), latestChanges },
  };
});

export const policyList = () => ready.map((policy) => policy.summary);
export const policyKeys = () => ready.map((policy) => policy.summary.key);
export const policyProblems = () => ready.flatMap((policy) => policy.problems.map((problem) => `${policy.summary.key}: ${problem}`));
export function policyWords(key: string) {
  const found = ready.find((policy) => policy.summary.key === key);
  return found ? { key, title: found.summary.title, path: found.summary.path, lastUpdated: found.summary.lastUpdated, parts: found.parts } : null;
}
