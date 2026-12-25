import { CreditCard, Database, Globe, HeartHandshake, Plug, Send, Smartphone, type LucideIcon } from "lucide-react";

export type PartKey = "website" | "apps" | "api" | "database" | "payments" | "payouts" | "partners";

export type DiagnosticFrame = {
  functionName: string | null; file: string; line: number | null; column: number | null; mapped: boolean;
  codeContext?: Array<{ line: number; content: string; highlight: boolean }>; sourceLink?: string | null;
};
export type ErrorDiagnostic = { service: "web" | "api"; release: string | null; fingerprint: string; primaryFrame: DiagnosticFrame | null; frames: DiagnosticFrame[] };

export type Problem = {
  key: string;
  kind: "server" | "browser" | "app" | "job";
  part: PartKey;
  name: string | null;
  route: string | null;
  state: "active" | "quiet" | "closed";
  local: boolean;
  startedAt: string | null;
  startKnown: boolean;
  lastAt: string | null;
  times: number;
  people: number;
  visitors: number;
  known: Array<{ name: string; role: string | null; href: string }>;
  closedAt: string | null;
  closedBy: string | null;
  closeNote: string | null;
  evidence: { statusCode: number | null; message: string | null; path: string | null; requestId: string | null; release: string | null; stack: string | null; code: string | null; device: string | null; diagnostic: ErrorDiagnostic | null } | null;
};
export type Job = { key: string; label: string; part: PartKey; state: "healthy" | "failing" | "stopped" | "waiting" | "off"; lastGoodAt: string | null };
export type PartHour = { errors: number; slow: number };
export type PlatformHealth = {
  checkedAt: string;
  api: { averageMs: number; errorRate: number; requests: number };
  database: { answerMs: number };
  failing: number;
  toCheck: number;
  people: number;
  problems: Problem[];
  jobs: Job[] | null;
  hours: Record<PartKey, PartHour[]> | null;
  slow: Array<{ route: string; name: string | null; times: number; averageMs: number }>;
  /** Versions of the phone apps opened in the last 7 days. */
  apps: Array<{ app: string; version: string; phones: number }> | null;
};

export const PARTS: Array<{ key: PartKey; label: string; Icon: LucideIcon }> = [
  { key: "website", label: "Website", Icon: Globe },
  { key: "apps", label: "Phone apps", Icon: Smartphone },
  { key: "api", label: "API", Icon: Plug },
  { key: "database", label: "Database", Icon: Database },
  { key: "payments", label: "Payments", Icon: CreditCard },
  { key: "payouts", label: "Payouts", Icon: Send },
  { key: "partners", label: "Partners", Icon: HeartHandshake },
];

const EAT = "Africa/Dar_es_Salaam";
const day = (at: Date) => at.toLocaleDateString("en-GB", { timeZone: EAT, day: "numeric", month: "short" });
/** "20:41" today, "22 Dec, 20:41" before. Always East Africa Time. */
export function clock(value: string | number | null, now = new Date()): string {
  if (value == null) return "Not known";
  const at = new Date(value);
  const time = at.toLocaleTimeString("en-GB", { timeZone: EAT, hour: "2-digit", minute: "2-digit" });
  return day(at) === day(now) ? time : `${day(at)}, ${time}`;
}
export const speed = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const problemName = (problem: Problem) => problem.name ?? problem.route ?? "Unnamed address";
export const isOpen = (problem: Problem) => problem.state !== "closed";

/** What a part looks like. Orange is only ever for something failing now. */
export type PartState = "failing" | "check" | "off" | "well";
export const failing = (problem: Problem) => problem.state === "active" && !problem.local;
export const toCheck = (problem: Problem) => problem.state === "quiet" && !problem.local;

/** The one sentence at the top of the page. */
export function headline(health: PlatformHealth): string {
  const met = health.people ? ` ${count(health.people, "person", "people")} met ${health.failing + health.toCheck === 1 ? "it" : "them"}.` : "";
  const check = health.toCheck ? `${health.toCheck} went quiet and need${health.toCheck === 1 ? "s" : ""} a check.` : "";
  if (health.failing) return `${count(health.failing, "problem is", "problems are")} failing now.${check ? ` ${check}` : ""}${met}`;
  if (check) return `Nothing is failing now. ${check}${met}`;
  // A part that is off or silent was not seen working, so "everything" would be untrue.
  const unseen = PARTS.filter(({ key }) => partSays(key, health).state === "off").length;
  return unseen ? `Nothing is failing. ${unseen} part${unseen === 1 ? " is" : "s are"} not checked here.` : "Everything is working.";
}

/** The few words under a part on the line. */
export function partSays(key: PartKey, health: PlatformHealth): { state: PartState; words: string } {
  const mine = health.problems.filter((problem) => problem.part === key), now = mine.filter(failing).length, later = mine.filter(toCheck).length;
  if (now) return { state: "failing", words: `${now} failing` };
  if (later) return { state: "check", words: `${later} to check` };
  const words = wellWords(key, health);
  return { state: /^(Off here|Waiting|Not read|Starting)$/.test(words) ? "off" : "well", words };
}

function wellWords(key: PartKey, health: PlatformHealth): string {
  if (key === "website") return "No crash";
  if (key === "apps") return !health.apps ? "Not read" : health.apps.length ? "No crash" : "Waiting";
  if (key === "api") return health.api.requests ? speed(health.api.averageMs) : "Ready";
  if (key === "database") return "Ready";
  if (!health.jobs) return "Not read";
  const jobs = health.jobs.filter((job) => job.part === key);
  if (jobs.every((job) => job.state === "off")) return "Off here";
  return jobs.some((job) => job.state === "healthy") ? "On time" : "Starting";
}

/** The sentence of a part with nothing open. */
export function calmWords(key: PartKey, health: PlatformHealth): string {
  if (key === "website") return "No page is crashing";
  if (key === "apps") return !health.apps ? "The phone apps could not be read" : health.apps.length ? "No app is crashing" : "No app version that reports has been opened yet";
  if (key === "api") return health.api.requests ? `Answering in ${speed(health.api.averageMs)}` : "Ready";
  if (key === "database") return `Ready, answered in ${speed(health.database.answerMs)}`;
  const jobs = health.jobs?.filter((job) => job.part === key);
  if (!jobs) return "The jobs could not be read";
  if (jobs.every((job) => job.state === "off")) return "Background jobs are off on this server";
  return jobs.some((job) => job.state === "healthy") ? "Running as it should" : "The jobs are starting";
}

export function jobSays(job: Job): string {
  if (job.state === "off") return "Off here";
  if (job.state === "waiting") return "Starting";
  const good = job.lastGoodAt ? clock(job.lastGoodAt) : null;
  if (job.state === "healthy") return good ?? "Working";
  return `${job.state === "failing" ? "Failing" : "Stopped"}${good ? `, last good ${good}` : ""}`;
}

/** The money jobs in one short sentence. */
export function moneySays(jobs: Job[] | null): { broken: boolean; words: string } {
  if (!jobs) return { broken: false, words: "Money jobs could not be read" };
  const bad = jobs.filter((job) => job.state === "failing" || job.state === "stopped");
  if (bad.length === 1) return { broken: true, words: `${bad[0].label}: ${jobSays(bad[0]).toLowerCase()}` };
  if (bad.length) return { broken: true, words: `${bad.length} of ${jobs.length} money jobs are not working` };
  const good = jobs.filter((job) => job.state === "healthy").length;
  if (good === jobs.length) return { broken: false, words: `All ${good} money jobs on time` };
  if (jobs.every((job) => job.state === "off")) return { broken: false, words: "Money jobs are off on this server" };
  return { broken: false, words: `${good} of ${jobs.length} money jobs on time` };
}
