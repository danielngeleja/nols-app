import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  nrmsWorkerHealth: { upsert: vi.fn(), findMany: vi.fn() },
  notification: { findMany: vi.fn(), update: vi.fn() },
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("./notifications.js", () => ({ notifyAdmins: notify }));

import { checkMoneyJobs, judgeMoneyJob, moneyJobDone, moneyJobFailed } from "./moneyJobs.js";

const NOW = Date.parse("2026-12-24T18:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);
const row = (good: number | null, bad: number | null) => ({
  worker: "money:payment-reconciliation", lastSuccessAt: good == null ? null : ago(good), lastFailureAt: bad == null ? null : ago(bad), lastError: "boom",
});
const judge = (r: ReturnType<typeof row> | undefined, { upFor = 9e9, allowed = true } = {}) => judgeMoneyJob("payment-reconciliation", r, NOW, upFor, allowed).state;

describe("how a money job stands", () => {
  it("follows the last finished pass", () => {
    expect(judge(row(3, null))).toBe("healthy");
    expect(judge(row(3, 60))).toBe("healthy");
    expect(judge(row(8, 3))).toBe("failing");
    expect(judge(row(40, null))).toBe("stopped");
    expect(judge(undefined)).toBe("stopped");
  });

  it("gives a fresh server time, and is quiet where jobs do not run", () => {
    expect(judge(row(40, null), { upFor: 60_000 })).toBe("waiting");
    expect(judge(row(40, null), { allowed: false })).toBe("off");
  });
});

describe("recording and alerting", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.RUN_BACKGROUND_WORKERS = "";
    db.notification.findMany.mockResolvedValue([]);
  });

  it("never stops the job when the record cannot be written, and hides personal details", async () => {
    db.nrmsWorkerHealth.upsert.mockRejectedValueOnce(new Error("db down"));
    await expect(moneyJobDone("tour-completion")).resolves.toBeUndefined();
    await moneyJobFailed("tour-completion", new Error("Invalid call\nNo payout for a@b.co 255712345678"));
    expect(db.nrmsWorkerHealth.upsert.mock.calls[1][0].update.lastError).toBe("No payout for [email] [number]");
  });

  it("tells admins once when a job keeps failing, and closes it when it works again", async () => {
    db.nrmsWorkerHealth.findMany.mockResolvedValue([row(40, 2)]);
    expect(await checkMoneyJobs(NOW)).toEqual({ raised: 1, closed: 0 });
    expect(notify).toHaveBeenCalledWith("money_job_stopped", expect.objectContaining({ job: "payment-reconciliation", state: "failing" }));

    db.notification.findMany.mockResolvedValue([{ id: 5, unread: true, meta: { job: "payment-reconciliation" } }]);
    expect(await checkMoneyJobs(NOW)).toEqual({ raised: 0, closed: 0 });

    db.nrmsWorkerHealth.findMany.mockResolvedValue([row(2, 9)]);
    expect(await checkMoneyJobs(NOW)).toEqual({ raised: 0, closed: 1 });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("does not alarm on one bad pass", async () => {
    db.nrmsWorkerHealth.findMany.mockResolvedValue([row(7, 2)]);
    expect(await checkMoneyJobs(NOW)).toEqual({ raised: 0, closed: 0 });
  });
});
