// Only the combined development command waits. Standalone web and production are unchanged.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const web = new URL("../apps/web/", import.meta.url);
const { loadEnvConfig } = createRequire(new URL("package.json", web))("@next/env");
loadEnvConfig(fileURLToPath(web), true);

// Follow the same origin precedence and health route as apps/web/next.config.ts.
const base = process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const health = new URL(base.replace(/\/$/, "") + "/health");
if (["localhost", "127.0.0.1", "[::1]"].includes(health.hostname)) {
  console.log("Waiting for the local NoLSAF API at " + health.origin + " before starting Next.js...");
  const deadline = Date.now() + 180_000;
  let problem = "No response";
  while (true) {
    try {
      const response = await fetch(health, { signal: AbortSignal.timeout(2500), redirect: "error" });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.status === "ok") {
        console.log("Local API is listening. Starting Next.js.");
        break;
      }
      problem = "Unexpected health response (HTTP " + response.status + ")";
    } catch (error) {
      problem = error.cause?.code || error.message;
    }
    if (Date.now() >= deadline) {
      console.error("Local API unavailable at " + health.origin + " after 3 minutes (" + problem + "). Check the [api] startup output and confirm PORT matches the web API origin.");
      process.exitCode = 1;
      break;
    }
    await pause(750);
  }
}
