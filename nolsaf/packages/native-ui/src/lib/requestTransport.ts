export type ConnectionSnapshot = { pending: number; issue: "connection" | "service" | null; lastSuccess: number | null };
let snapshot: ConnectionSnapshot = { pending: 0, issue: null, lastSuccess: null };
const listeners = new Set<(value: ConnectionSnapshot) => void>();
function update(next: Partial<ConnectionSnapshot>) { snapshot = { ...snapshot, ...next }; for (const listener of listeners) { try { listener(snapshot); } catch { /* UI observers do not change request results. */ } } }
export function connectionSnapshot() { return snapshot; }
export function subscribeConnection(listener: (value: ConnectionSnapshot) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
/** One bounded attempt. Writes are never retried automatically. The deadline includes reading the response body. */
export async function requestTransport(url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal) {
  const controller = new AbortController(); let timedOut = false;
  const abort = () => controller.abort();
  if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
  update({ pending: snapshot.pending + 1 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("REQUEST_TIMEOUT")); }, timeoutMs); });
    const result = await Promise.race([fetch(url, { ...init, signal: controller.signal }).then(async response => ({ response, text: await response.text() })), deadline]);
    update(result.response.status >= 500 ? { issue: "service" } : { issue: null, ...(result.response.ok ? { lastSuccess: Date.now() } : {}) });
    return result;
  } catch (error) {
    if (!signal?.aborted) update({ issue: "connection" });
    if (signal?.aborted) throw Object.assign(new Error("Request cancelled."), { name: "AbortError" });
    throw Object.assign(new Error(timedOut ? "The request took too long. Reload to check whether your change was saved before trying again." : "We could not connect to NoLSAF. Check your connection and try again."), { cause: error, timedOut });
  } finally {
    if (timer) clearTimeout(timer); signal?.removeEventListener("abort", abort); update({ pending: Math.max(0, snapshot.pending - 1) });
  }
}
