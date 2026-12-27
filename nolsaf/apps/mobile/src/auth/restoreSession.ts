import type { AuthUser } from "./types";

type Failure = { status?: number; payload?: unknown } | null | undefined;

/**
 * True only when our server says this sign-in is over. A lost connection, a busy
 * server or a hotel Wi-Fi page is not that, and must never sign anyone out.
 */
export function sessionEnded(error: unknown): boolean {
  const { status, payload } = (error as Failure) ?? {};
  if (status === 401) return true;
  const code = payload && typeof payload === "object" ? (payload as { code?: unknown }).code : undefined;
  return status === 403 && (code === "ACCOUNT_SUSPENDED" || code === "ACCOUNT_DISABLED");
}

/** A Wi-Fi sign-in page can answer 200 with something that is not an account. */
export function isAccount(value: unknown): value is AuthUser {
  return Boolean(value) && typeof value === "object" && Number((value as AuthUser).id) > 0 && Boolean((value as AuthUser).role);
}

type Restore = {
  token: string;
  /** The account as last seen on this phone, if any. */
  saved: AuthUser | null;
  ask: (token: string) => Promise<unknown>;
  /** False once the person signed out, signed in again or left. */
  live: () => boolean;
  open: (user: AuthUser) => void;
  ended: () => void;
  /** Nothing is known about the account and the server stays silent. The sign-in is kept. */
  giveUp: () => void;
  wait?: (ms: number) => Promise<void>;
};

/** With a saved account the app opens after this, answer or not. */
export const OPEN_AFTER = 4000;
export const GIVE_UP_AFTER = 20000;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Opens with the saved account when the server is slow or away, and keeps asking until it answers. */
export async function restoreSession({ token, saved, ask, live, open, ended, giveUp, wait = pause }: Restore): Promise<void> {
  let opened = false, over = false;
  const openSaved = () => {
    if (opened || over || !saved || !live()) return;
    opened = true;
    open(saved);
  };
  void wait(OPEN_AFTER).then(openSaved);
  if (!saved) {
    void wait(GIVE_UP_AFTER).then(() => {
      if (over || !live()) return;
      over = true;
      giveUp();
    });
  }
  for (let delay = 3000; !over && live(); delay = Math.min(delay * 2, 30000)) {
    try {
      const user = await ask(token);
      if (over || !live()) return;
      if (isAccount(user)) {
        over = true;
        open(user);
        return;
      }
    } catch (error) {
      if (over || !live()) return;
      if (sessionEnded(error)) {
        over = true;
        ended();
        return;
      }
    }
    openSaved();
    await wait(delay);
  }
}
