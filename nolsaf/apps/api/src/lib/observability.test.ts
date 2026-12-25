import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ auditLog: { createMany: vi.fn(), create: vi.fn() }, notification: { create: vi.fn() } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));

import { recordObservedRequest, watchRoutes } from "./observability.js";

const base = { requestId: "r", method: "GET", path: "/api/a", route: "/api/a", ip: null, userAgent: null, timestamp: new Date().toISOString() };

beforeEach(() => vi.clearAllMocks());

describe("recording requests", () => {
  it("records a captured exception once, even when it was slow", async () => {
    vi.useFakeTimers();
    recordObservedRequest({ ...base, statusCode: 500, durationMs: 3000, exceptionCaptured: true });
    await vi.advanceTimersByTimeAsync(2500);
    expect(db.auditLog.createMany).not.toHaveBeenCalled();
    recordObservedRequest({ ...base, statusCode: 200, durationMs: 3000 });
    await vi.advanceTimersByTimeAsync(2500);
    expect(db.auditLog.createMany).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("records the next good answer of a watched route", () => {
    const good = { ...base, route: "/api/watched", statusCode: 200, durationMs: 50 };
    recordObservedRequest(good);
    expect(db.auditLog.create).not.toHaveBeenCalled();
    watchRoutes(["/api/watched"]);
    recordObservedRequest(good);
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
