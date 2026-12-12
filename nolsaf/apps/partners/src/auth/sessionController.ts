import type { AuthState, AuthUser } from "./types";
const EXPIRED = "Your session has expired. Please sign in again.";
type Dependencies = { getToken: () => Promise<string | null>; saveToken: (token: string) => Promise<void>; clearToken: () => Promise<void>; getAccount: (token: string) => Promise<AuthUser>; logout: (token: string | null) => Promise<unknown>; onState: (state: AuthState) => void };
const unauthorized = (error: unknown) => !!error && typeof error === "object" && "status" in error && error.status === 401;
/** Owns session transitions and serializes secure storage, including stale async responses. */
export class PartnerSessionController {
  private current: string | null = null;
  private revision = 0;
  private storage = Promise.resolve();
  constructor(private deps: Dependencies) {}
  private persist(operation: () => Promise<void>) { const work = this.storage.catch(() => {}).then(operation); this.storage = work.catch(() => {}); return work; }
  private guest(error: string | null) { this.deps.onState({ status: "guest", token: null, user: null, error }); }
  private authenticated(token: string, user: AuthUser) { this.deps.onState({ status: "authenticated", token, user, error: null }); }
  invalidate(token: string) {
    if (!token || this.current !== token) return;
    this.revision++; this.current = null;
    this.guest(EXPIRED); // Remove protected screens before waiting on disk or network.
    void this.persist(this.deps.clearToken).catch(() => {});
  }
  async bootstrap() {
    const rev = ++this.revision;
    let token: string | null = null;
    try {
      token = await this.deps.getToken(); if (rev !== this.revision) return;
      if (!token) { this.guest(null); return; }
      this.current = token;
      const user = await this.deps.getAccount(token);
      if (rev === this.revision && this.current === token) this.authenticated(token, user);
    } catch (e) {
      if (rev !== this.revision) return;
      if (token && unauthorized(e)) this.invalidate(token);
      else { this.current = null; this.guest("We could not check your saved session. Check your connection and sign in again."); }
    }
  }
  async establish(token: string, fallback: AuthUser) {
    const rev = ++this.revision; this.current = token;
    this.deps.onState({ status: "loading", token: null, user: null, error: null });
    try {
      await this.persist(() => this.deps.saveToken(token));
      if (rev !== this.revision || this.current !== token) return;
      let user: AuthUser;
      try { user = await this.deps.getAccount(token); }
      catch (e) { if (unauthorized(e)) { this.invalidate(token); throw e; } user = fallback; }
      if (rev === this.revision && this.current === token) this.authenticated(token, user);
    } catch (e) {
      if (rev === this.revision) { this.revision++; this.current = null; this.guest("We could not save your session. Please sign in again."); void this.persist(this.deps.clearToken).catch(() => {}); }
      throw e;
    }
  }
  async refresh() {
    const token = this.current, rev = this.revision; if (!token) return;
    try { const user = await this.deps.getAccount(token); if (rev === this.revision && this.current === token) this.authenticated(token, user); }
    catch (e) { if (unauthorized(e)) this.invalidate(token); throw e; }
  }
  async signOut() {
    const token = this.current; this.revision++; this.current = null; this.guest(null);
    const cleared = this.persist(this.deps.clearToken);
    void this.deps.logout(token).catch(() => {});
    await cleared.catch(() => {});
  }
}
