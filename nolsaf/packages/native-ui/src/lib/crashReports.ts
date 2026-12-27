import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { apiBaseUrl } from "./apiClient";

/**
 * Tells NoLSAF when an app crashes, so it appears on the admin Observability
 * page. Sent: the error, the code position, the screen name, the app version,
 * the system version and a random number made only for this. Never sent: who is
 * signed in, what they typed, or a record's address.
 */
type AppName = "traveller" | "driver" | "partners";
type Crash = { message: string; stack: string | null; componentStack: string | null; screen: string | null; fatal: boolean };
type GlobalHandler = (error: unknown, isFatal?: boolean) => void;

const WAITING = "nolsaf.crash.waiting";
const PHONE = "nolsaf.crash.phone";
const OPENED = "nolsaf.crash.opened";
/** The phone's secure storage takes about 2,000 characters for one value. */
const STORED_STACK = 900;
const PAUSE_MS = 60_000;

let app: { name: AppName; version: string } | null = null;
let screen: string | null = null;
let connected = false;
const lastSent = new Map<string, number>();

const text = (value: unknown, most: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, most) : null);
/** "address at /data/.../index.android.bundle" is written "index.android.bundle". */
const plainStack = (stack: string | null) => stack?.replace(/(?:address at )?(?:file:\/\/)?\/[^\s():]*\/([^\s/():]+\.(?:bundle|jsbundle|hbc))/g, "$1").replace(/address at /g, "") ?? null;

function phoneNumber(): string {
  const kept = SecureStore.getItem(PHONE);
  if (kept) return kept;
  let made = "";
  while (made.length < 20) made += Math.random().toString(36).slice(2);
  made = made.slice(0, 20);
  SecureStore.setItem(PHONE, made);
  return made;
}

async function post(path: string, body: object): Promise<boolean> {
  if (!app) return false;
  const response = await fetch(`${apiBaseUrl()}/api/client-errors${path}`, {
    method: "POST",
    credentials: "omit",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ app: app.name, version: app.version, os: `${Platform.OS === "ios" ? "iOS" : "Android"} ${Platform.Version}`, phone: phoneNumber(), ...body })
  });
  return response.ok;
}

/** Reports a crash. It is written down first: an app that closes sends it when it opens again. */
export function reportCrash(error: unknown, more: { componentStack?: string | null; fatal?: boolean } = {}): void {
  if (!app) return;
  try {
    const source = error as { message?: unknown; stack?: unknown } | null;
    const crash: Crash = {
      message: text(source?.message, 400) ?? text(error, 400) ?? "Unknown app error",
      stack: plainStack(text(source?.stack, 6_000)),
      componentStack: plainStack(text(more.componentStack, 2_000)),
      screen,
      fatal: more.fatal === true
    };
    const now = Date.now();
    if (now - (lastSent.get(crash.message) ?? 0) < PAUSE_MS) return;
    lastSent.set(crash.message, now);
    SecureStore.setItem(WAITING, JSON.stringify({ ...crash, message: crash.message.slice(0, 300), stack: crash.stack?.slice(0, STORED_STACK) ?? null, componentStack: null }));
    if (connected) void send(crash);
  } catch {
    // Reporting must never cause a problem of its own.
  }
}

async function send(crash: Crash): Promise<void> {
  try {
    if (await post("", crash)) await SecureStore.deleteItemAsync(WAITING);
  } catch {
    // No connection: it waits for the next start.
  }
}

/** Remembers the open screen by name only, never its parameters. */
export function recordScreen(name: string | null | undefined): void {
  screen = name ?? null;
}

/**
 * Call once the app may use the network (after certificate pinning where there
 * is any). Sends a crash that is waiting and, once a day, that the app opened.
 */
export async function connectCrashReports(): Promise<void> {
  if (!app || connected) return;
  connected = true;
  try {
    const waiting = SecureStore.getItem(WAITING);
    if (waiting) await send(JSON.parse(waiting) as Crash);
    const today = `${new Date().toISOString().slice(0, 10)} ${app.version}`;
    if (SecureStore.getItem(OPENED) !== today && (await post("/opened", {}))) SecureStore.setItem(OPENED, today);
  } catch {
    // Tried again at the next start.
  }
}

/** Starts listening. Development builds and the web keep their own error screens. */
export function startCrashReports(name: AppName, version: string): void {
  if (app || __DEV__ || Platform.OS === "web") return;
  app = { name, version };
  const runtime = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler?: () => GlobalHandler; setGlobalHandler?: (handler: GlobalHandler) => void };
    HermesInternal?: { enablePromiseRejectionTracker?: (options: { allRejections: boolean; onUnhandled: (id: number, reason: unknown) => void }) => void };
  };
  const before = runtime.ErrorUtils?.getGlobalHandler?.();
  runtime.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
    reportCrash(error, { fatal: isFatal });
    before?.(error, isFatal);
  });
  runtime.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    // A refused or lost request carries a status: that is not a crash, and the API counts it already.
    onUnhandled: (_id, reason) => {
      if (reason instanceof Error && typeof (reason as { status?: unknown }).status !== "number" && !/network request failed|abort/i.test(`${reason.name} ${reason.message}`)) reportCrash(reason);
    }
  });
}
