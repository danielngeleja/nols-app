import { beforeEach, expect, it, vi } from "vitest";

const kept = new Map<string, string>();
vi.mock("react-native", () => ({ Platform: { OS: "android", Version: 14 } }));
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), deleteItemAsync: async (key: string) => void kept.delete(key)
}));
vi.mock("./apiClient", () => ({ apiBaseUrl: () => "https://api.test" }));

const fetchMock = vi.fn();
let handler: (error: unknown, fatal?: boolean) => void;
let rejected: (id: number, reason: unknown) => void;
const before = vi.fn();
const flush = () => new Promise((done) => setTimeout(done, 0));
const sent = (path: string) => fetchMock.mock.calls.filter(([url]) => url === `https://api.test/api/client-errors${path}`).map(([, options]) => JSON.parse(options.body));

/** A fresh start of the app: memory is empty, the phone's storage is kept. */
async function open(dev = false) {
  vi.resetModules();
  vi.stubGlobal("__DEV__", dev);
  handler = before;
  vi.stubGlobal("ErrorUtils", { getGlobalHandler: () => before, setGlobalHandler: (next: typeof handler) => { handler = next; } });
  vi.stubGlobal("HermesInternal", { enablePromiseRejectionTracker: (options: { onUnhandled: typeof rejected }) => { rejected = options.onUnhandled; } });
  const reports = await import("./crashReports");
  reports.startCrashReports("traveller", "0.1.3 (55)");
  return reports;
}

beforeEach(() => { kept.clear(); before.mockReset(); fetchMock.mockReset(); fetchMock.mockResolvedValue({ ok: true }); vi.stubGlobal("fetch", fetchMock); });

it("keeps a crash that closed the app and sends it at the next start", async () => {
  await open();
  const error = Object.assign(new Error("x is null"), { stack: "Error: x is null\n    at Card (address at /data/app/base/index.android.bundle:1:9921)" });
  handler(error, true);
  expect(before).toHaveBeenCalledWith(error, true);
  expect(fetchMock).not.toHaveBeenCalled();
  await (await open()).connectCrashReports();
  expect(sent("")).toEqual([expect.objectContaining({ app: "traveller", version: "0.1.3 (55)", os: "Android 14", message: "x is null", fatal: true, stack: expect.stringContaining("(index.android.bundle:1:9921)") })]);
  expect(kept.has("nolsaf.crash.waiting")).toBe(false);
});

it("sends at once when connected, one time a minute, with the screen name", async () => {
  const reports = await open();
  await reports.connectCrashReports();
  reports.recordScreen("BookingDetails");
  for (let i = 0; i < 5; i += 1) reports.reportCrash(new Error("loop"));
  await flush();
  expect(sent("")).toEqual([expect.objectContaining({ message: "loop", screen: "BookingDetails", fatal: false })]);
});

it("keeps the crash when there is no connection, and never throws", async () => {
  fetchMock.mockRejectedValue(new Error("Network request failed"));
  const reports = await open();
  await reports.connectCrashReports();
  for (const odd of [undefined, null, "text", { message: 4 }, new Error("y")]) reports.reportCrash(odd);
  await flush();
  expect(kept.get("nolsaf.crash.waiting")).toContain("\"y\"");
});

it("fits the phone's storage limit", async () => {
  (await open()).reportCrash(Object.assign(new Error("m".repeat(3_000)), { stack: "s".repeat(9_000) }));
  expect(kept.get("nolsaf.crash.waiting")!.length).toBeLessThan(2_000);
});

it("says the app opened once a day, with the same phone number each time", async () => {
  await (await open()).connectCrashReports();
  await (await open()).connectCrashReports();
  expect(sent("/opened")).toHaveLength(1);
  kept.delete("nolsaf.crash.opened");
  await (await open()).connectCrashReports();
  const [first, second] = sent("/opened");
  expect(first.phone).toMatch(/^[a-z0-9]{20}$/);
  expect(second.phone).toBe(first.phone);
});

it("ignores refused and lost requests, and stays silent in development", async () => {
  const reports = await open();
  await reports.connectCrashReports();
  rejected(1, Object.assign(new Error("Not found"), { status: 404 }));
  rejected(2, new TypeError("Network request failed"));
  await flush();
  expect(sent("")).toHaveLength(0);
  rejected(3, new TypeError("undefined is not a function"));
  await flush();
  expect(sent("")).toHaveLength(1);
  (await open(true)).reportCrash(new Error("dev"));
  await flush();
  expect(sent("")).toHaveLength(1);
});
