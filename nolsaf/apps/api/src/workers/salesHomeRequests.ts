// Homes that sales partners look for: reminds a silent partner, and tells the
// team when nothing was heard or a visitor waits for us (lib/salesHomeRequests.ts). Runs on the leader process.
import { prisma } from "@nolsaf/prisma";
import { notifyAdmins } from "../lib/notifications.js";
import { remindTeam } from "../lib/salesHomeDemand.js";
import { chaseHomes } from "../lib/salesHomeRequests.js";

export function startSalesHomeRequestsWorker(): void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await chaseHomes(prisma, notifyAdmins); await remindTeam(prisma, notifyAdmins); }
    catch (error: any) { console.error("[sales-home-requests] Worker failed:", error?.message || error); }
    finally { running = false; }
  };
  void run();
  setInterval(() => void run(), 60 * 60_000).unref?.();
  console.log("[sales-home-requests] Started, checked every hour in the daytime");
}
