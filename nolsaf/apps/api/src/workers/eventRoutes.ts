// Places in sponsored events: ends payout routes on their day, reminds owners, notices a
// sponsor's account that fails and rooms that are no longer kept (lib/eventProgrammeWatch.ts).
// Runs on the leader process.
import { watchProgrammes } from "../lib/eventProgrammeWatch.js";

export function startEventRoutesWorker(): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await watchProgrammes(); }
    catch (error: any) { console.error("[event-routes] Worker failed:", error?.message || error); }
    finally { running = false; }
  };
  void run();
  setInterval(() => void run(), 10 * 60_000).unref?.();
  console.log("[event-routes] Started, checked every 10 minutes");
}
