import { beforeEach, expect, it, vi } from "vitest";
import { noteOwnersPage, noteStayOpened, readEventOwner, readOwnEventVisit, saveOwnEventVisit, saveSalesPortfolioToken, visitArriving, whenVisitKnown } from "./salesPortfolioToken";

const TOKEN = "a".repeat(32);
beforeEach(() => {
  const kept = new Map<string, string>();
  const tab = new Map<string, string>();
  vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v), removeItem: (k: string) => void tab.delete(k) }, localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
  visitArriving(Promise.resolve());
});

it("waits for the visit a shared page is still asking for", async () => {
  let answer = () => {};
  visitArriving(new Promise<void>((done) => { answer = done; }).then(() => saveSalesPortfolioToken(TOKEN)));
  const stay = whenVisitKnown();
  answer();
  expect(await stay).toBe(TOKEN);
});

it("goes on without a visit when the count fails or nobody shared the page", async () => {
  expect(await whenVisitKnown()).toBeNull();
  visitArriving(Promise.reject(new Error("offline")));
  expect(await whenVisitKnown()).toBeNull();
});

it("remembers a guest nobody sent past this tab only when cookies are allowed", () => {
  saveOwnEventVisit(TOKEN);
  expect(readOwnEventVisit()).toBe(TOKEN);
  expect(window.localStorage.getItem("nolsaf.eventVisit")).toBeNull();
  window.localStorage.setItem("nolsaf_cookie_consent", JSON.stringify({ marketing: true }));
  saveOwnEventVisit(TOKEN);
  expect(window.localStorage.getItem("nolsaf.eventVisit")).toContain(TOKEN);
  // Sent by a partner after all: theirs from now on.
  saveOwnEventVisit(null);
  expect(readOwnEventVisit()).toBeNull();
});

it("tells the right counter that a stay was opened", async () => {
  const asked = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", asked);
  await noteStayOpened("a-stay");
  expect(asked).not.toHaveBeenCalled();
  saveOwnEventVisit(TOKEN);
  await noteStayOpened("a-stay");
  expect(asked.mock.calls.map(([path]) => path)).toEqual(["/api/public/event-stays/stay-open"]);
});

it("remembers the owner page until a place is listed, and sends the partner's code", async () => {
  const asked = vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify({ owner: TOKEN })));
  vi.stubGlobal("fetch", asked);
  expect(readEventOwner()).toBeNull();
  await noteOwnersPage("kili-run", "b".repeat(20));
  expect(readEventOwner()).toBe(TOKEN);
  expect(window.localStorage.getItem("nolsaf.eventOwner")).toBeNull();
  await noteOwnersPage("kili-run");
  expect(asked.mock.calls.map((c) => JSON.parse(String(c[1]?.body)))).toEqual([{ owner: null, code: "b".repeat(20) }, { owner: TOKEN, code: null }]);
});
