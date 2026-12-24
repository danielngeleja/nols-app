import { prisma } from "@nolsaf/prisma";
import { disbursementSendingEnabled } from "../services/payouts/senderSwitch.js";
import { notifyAdmins } from "./notifications.js";

/**
 * The background jobs that move or settle money. Each one records every finished
 * pass, so the Observability pages can show it is alive, and admins are told
 * when one has not finished a good pass for too long. Rows share the
 * nrms_worker_health table under a "money:" name; the NRMS page leaves them out.
 */
export const MONEY_JOB_PREFIX = "money:";

const MINUTE = 60_000;
const envOn = (name: string) => ["1", "true", "yes", "on"].includes(String(process.env[name] || "").trim().toLowerCase());

const JOBS = {
  "payment-attempts": { label: "Ending payments with no answer", everyMs: MINUTE },
  "payment-reconciliation": { label: "Settling paid bookings", everyMs: 5 * MINUTE },
  "payout-release": { label: "Releasing owner payouts", everyMs: 5 * MINUTE, enabled: () => envOn("PAYOUT_RELEASE_ENABLED") },
  "payout-batches": { label: "Sending payout batches", everyMs: MINUTE, enabled: disbursementSendingEnabled },
  "payout-reconciliation": { label: "Checking sent payouts", everyMs: 5 * MINUTE },
  "long-stay-payments": { label: "Long stay payments", everyMs: 15 * MINUTE },
  "sales-commission": { label: "Sales partner earnings", everyMs: 5 * MINUTE },
  "tour-completion": { label: "Closing finished tours", everyMs: 15 * MINUTE },
} satisfies Record<string, { label: string; everyMs: number; enabled?: () => boolean }>;

export type MoneyJobKey = keyof typeof JOBS;
export type MoneyJobState = "healthy" | "failing" | "stopped" | "waiting" | "off";
export type MoneyJob = {
  key: MoneyJobKey;
  label: string;
  everyMs: number;
  state: MoneyJobState;
  lastGoodAt: string | null;
  lastFailureAt: string | null;
  problem: string | null;
};

type HealthRow = { worker: string; lastSuccessAt: Date | null; lastFailureAt: Date | null; lastError: string | null };

/** Whether this process is allowed to run background jobs at all (see workers/index.ts). */
export function backgroundWorkersAllowed(): boolean {
  if (process.env.NODE_ENV === "test") return false;
  if (String(process.env.RUN_BACKGROUND_WORKERS || "").trim() !== "") return envOn("RUN_BACKGROUND_WORKERS");
  return process.env.NODE_ENV === "production";
}

async function record(key: MoneyJobKey, data: Record<string, unknown>) {
  try {
    const worker = MONEY_JOB_PREFIX + key;
    await prisma.nrmsWorkerHealth.upsert({
      where: { worker },
      update: { ...data, runCount: { increment: 1 } },
      create: { worker, ...data, runCount: 1 },
    });
  } catch (err: any) {
    // Reporting must never stop the job itself.
    console.warn(`[money-jobs] could not record ${key}:`, err?.message || err);
  }
}

/** Short and safe to show: the code and last line, without the numbers a query error may carry. */
function describe(error: unknown): string {
  const err = error as { code?: unknown; name?: unknown; message?: unknown } | null;
  const line = String(err?.message ?? error ?? "").trim().split(/\r?\n/).pop() ?? "";
  const text = line.replace(/\S+@\S+/g, "[email]").replace(/\+?\d{6,}/g, "[number]").replace(/[\w-]{24,}/g, "[hidden]");
  return `${err?.code ? `${String(err.code)}: ` : ""}${text || String(err?.name ?? "Unknown error")}`.slice(0, 240);
}

/** A pass finished. `problem` says what in it did not work, if anything. */
export async function moneyJobDone(key: MoneyJobKey, problem?: string | null): Promise<void> {
  if (problem) await record(key, { status: "FAILED", lastFailureAt: new Date(), lastError: problem.slice(0, 240) });
  else await record(key, { status: "HEALTHY", lastSuccessAt: new Date(), lastError: null });
}

export async function moneyJobFailed(key: MoneyJobKey, error: unknown): Promise<void> {
  await moneyJobDone(key, describe(error));
}

/** Three missed passes, and never less than 15 minutes, so a deploy or one bad pass is not an alarm. */
export const moneyJobPatienceMs = (key: MoneyJobKey) => Math.max(3 * JOBS[key].everyMs, 15 * MINUTE);

export function judgeMoneyJob(key: MoneyJobKey, row: HealthRow | undefined, now: number, runningForMs: number, allowed: boolean): MoneyJob {
  const job: { label: string; everyMs: number; enabled?: () => boolean } = JOBS[key];
  const good = row?.lastSuccessAt?.getTime() ?? 0;
  const bad = row?.lastFailureAt?.getTime() ?? 0;
  const patience = moneyJobPatienceMs(key);
  const recent = Math.max(good, bad) > now - patience;
  const expected = allowed && (job.enabled?.() ?? true);
  let state: MoneyJobState;
  if (job.enabled && !job.enabled()) state = "off";
  else if (recent) state = bad > good ? "failing" : "healthy";
  else if (!expected) state = "off";
  else state = runningForMs < patience ? "waiting" : "stopped";
  return {
    key, label: job.label, everyMs: job.everyMs, state,
    lastGoodAt: row?.lastSuccessAt?.toISOString() ?? null,
    lastFailureAt: row?.lastFailureAt?.toISOString() ?? null,
    problem: state === "failing" ? row?.lastError ?? null : null,
  };
}

/** Every money job and how it stands. Null when the records cannot be read. */
export async function getMoneyJobs(now = Date.now()): Promise<MoneyJob[] | null> {
  const keys = Object.keys(JOBS) as MoneyJobKey[];
  try {
    const rows: HealthRow[] = await prisma.nrmsWorkerHealth.findMany({
      where: { worker: { in: keys.map((key) => MONEY_JOB_PREFIX + key) } },
      select: { worker: true, lastSuccessAt: true, lastFailureAt: true, lastError: true },
    });
    const byName = new Map(rows.map((row) => [row.worker, row] as const));
    return keys.map((key) => judgeMoneyJob(key, byName.get(MONEY_JOB_PREFIX + key), now, process.uptime() * 1000, backgroundWorkersAllowed()));
  } catch (err: any) {
    console.warn("[money-jobs] could not read job health:", err?.message || err);
    return null;
  }
}

const ALERT = "money_job_stopped";

/** Tell admins once about a job with no good pass, and close that alert when it works again. */
export async function checkMoneyJobs(now = Date.now()): Promise<{ raised: number; closed: number }> {
  const jobs = await getMoneyJobs(now);
  if (!jobs) return { raised: 0, closed: 0 };
  const open = await prisma.notification.findMany({
    where: { userId: null, ownerId: null, resolvedAt: null, meta: { path: "$.notificationKind", equals: ALERT } },
    select: { id: true, meta: true, unread: true },
  });
  const jobOf = (row: { meta: unknown }) => (row.meta as { job?: string } | null)?.job;
  let raised = 0;
  let closed = 0;
  for (const job of jobs) {
    const mine = open.filter((row) => jobOf(row) === job.key);
    const lastGood = job.lastGoodAt ? Date.parse(job.lastGoodAt) : 0;
    const broken = job.state === "stopped" || (job.state === "failing" && lastGood < now - moneyJobPatienceMs(job.key));
    if (broken && mine.length === 0) {
      await notifyAdmins(ALERT, { job: job.key, label: job.label, state: job.state, problem: job.problem, lastGoodAt: job.lastGoodAt, href: "/admin/observability" });
      raised += 1;
    }
    if (job.state !== "healthy") continue;
    for (const row of mine) {
      await prisma.notification.update({
        where: { id: row.id },
        data: {
          resolvedAt: new Date(now), resolvedById: null, unread: false,
          ...(row.unread ? { readAt: new Date(now) } : {}),
          meta: { ...(row.meta as object), autoResolved: "The job is working again." },
        },
      });
      closed += 1;
    }
  }
  return { raised, closed };
}

/**
 * Runs in every API process, not only the one that holds the worker lease: if no
 * process holds it, no job runs, and that is exactly what must be noticed.
 */
export function startMoneyJobWatch({ intervalMs = 5 * MINUTE }: { intervalMs?: number } = {}): void {
  if (!backgroundWorkersAllowed()) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { raised, closed } = await checkMoneyJobs();
      if (raised || closed) console.log(`[money-jobs] alerts raised ${raised}, closed ${closed}`);
    } catch (err: any) {
      console.error("[money-jobs] check failed:", err?.message || err);
    } finally {
      running = false;
    }
  };
  // Spread out, so two servers started together do not both raise the same alert.
  setInterval(() => void run(), intervalMs + Math.round(Math.random() * 45_000)).unref?.();
}
