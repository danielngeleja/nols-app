import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whileVisible } from "./whileVisible";

const page = Object.assign(new EventTarget(), { hidden: false });
const show = (visible: boolean) => { page.hidden = !visible; page.dispatchEvent(new Event("visibilitychange")); };

describe("a timer for a tab somebody can see", () => {
  beforeEach(() => { vi.useFakeTimers(); page.hidden = false; vi.stubGlobal("document", page); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("runs on time while visible and never while hidden", () => {
    const run = vi.fn(), stop = whileVisible(run, 30_000);
    vi.advanceTimersByTime(90_000);
    expect(run).toHaveBeenCalledTimes(3);
    show(false);
    vi.advanceTimersByTime(3_600_000);
    expect(run).toHaveBeenCalledTimes(3);
    stop();
  });
  it("runs once at once after a long time away, then keeps its pace", () => {
    const run = vi.fn(), stop = whileVisible(run, 30_000);
    show(false);
    vi.advanceTimersByTime(600_000);
    show(true);
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(run).toHaveBeenCalledTimes(2);
    stop();
  });
  it("does not read again for a quick look away, nor wait longer than its turn", () => {
    const run = vi.fn(), stop = whileVisible(run, 30_000);
    vi.advanceTimersByTime(10_000);
    show(false); vi.advanceTimersByTime(5_000); show(true);
    vi.advanceTimersByTime(14_999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    stop();
  });
  it("stops when the page is left", () => {
    const run = vi.fn();
    whileVisible(run, 30_000)();
    show(false); show(true);
    vi.advanceTimersByTime(90_000);
    expect(run).not.toHaveBeenCalled();
  });
});
