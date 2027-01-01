// Entries of sponsored events: puts unpaid ones back on sale after their 30 minutes, deletes
// the runners of abandoned bookings and sends tickets that were missed (lib/eventEntries.ts).
// Runs on the leader process.
import { tidyEntries } from "../lib/eventEntries.js";

export function startEventEntriesWorker(): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await tidyEntries(); }
    catch (error: any) { console.error("[event-entries] Worker failed:", error?.message || error); }
    finally { running = false; }
  };
  void run();
  setInterval(() => void run(), 60_000).unref?.();
  console.log("[event-entries] Started, checked every minute");
}
