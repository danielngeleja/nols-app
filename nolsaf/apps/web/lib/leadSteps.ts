/** What NoLSAF waits for on a lead: the owner was called, followed up and visited. Mirrors contactOf in the API. */
export type LeadStepKey = "CALLED" | "FOLLOWED_UP" | "VISITED";
export type StepActivity = { type: string; description: string; createdAt: string };
export type LeadStep = { key: LeadStepKey; label: string; done: boolean; note: string; late?: boolean };
type StepLead = { status: string; nextFollowUpAt: string | null; visit?: { verified: boolean; at: string } | null; activities: StepActivity[] };

const REACHED = ["CALL", "MEETING"], FOLLOWED = [...REACHED, "FOLLOW_UP", "EMAIL", "PROPOSAL_SENT", "DOCUMENT_RECEIVED"];
export const eat = (at: string) => `${new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT`;

/** Activities come newest first, as the lead sends them. */
export function leadSteps(lead: StepLead, now = Date.now()): LeadStep[] {
  const oldest = [...lead.activities].reverse(), called = oldest.find((a) => REACHED.includes(a.type));
  const followed = lead.activities.find((a) => a !== called && FOLLOWED.includes(a.type));
  const reached = Boolean(called) || !["NEW", "LOST", "CANCELLED"].includes(lead.status);
  const next = lead.nextFollowUpAt, late = Boolean(next && Date.parse(next) < now), seen = lead.visit;
  return [
    { key: "CALLED", label: "Called", done: reached, note: called ? eat(called.createdAt) : reached ? "Done" : next ? `${late ? "Was due" : "Before"} ${eat(next)}` : "Tap when you have spoken", late: !reached && late },
    { key: "FOLLOWED_UP", label: "Followed up", done: Boolean(followed), note: reached && next && Date.parse(next) > now ? `Next ${eat(next)}` : followed ? eat(followed.createdAt) : reached && late ? `Was due ${eat(next!)}` : "Tap after the next step", late: reached && late },
    { key: "VISITED", label: "Visited", done: Boolean(seen?.verified), note: seen ? (seen.verified ? eat(seen.at) : "NoLSAF is checking it") : "Check in at the property" },
  ];
}

export const CALL_RESULTS = [
  { key: "VISIT", label: "Agreed to a visit", type: "CALL", text: "Spoke to the owner, who agreed to a visit.", when: "Visit on" },
  { key: "LATER", label: "Call back later", type: "CALL", text: "Spoke to the owner, who asked for a call later.", when: "Call again" },
  { key: "NO", label: "Not interested", type: "CALL", text: "Spoke to the owner, who is not interested.", when: null },
  // Not reached is not called: the tick stays open, but NoLSAF sees the try.
  { key: "SILENT", label: "No answer", type: "NOTE", text: "Called the owner, no answer.", when: "Try again" },
] as const;
