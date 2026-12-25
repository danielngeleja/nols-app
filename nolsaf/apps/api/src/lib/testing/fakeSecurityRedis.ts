// In-memory stand-in for the Redis commands the security code uses. Shared by
// tests to simulate several API instances talking to one Redis.
type Entry = { value: string | Set<string> | Map<string, string>; expiresAt: number | null };

export function createFakeSecurityRedis() {
  const store = new Map<string, Entry>();
  const state = { down: false, status: "ready" as string };

  const live = (key: string) => {
    const e = store.get(key);
    if (!e) return null;
    if (e.expiresAt !== null && e.expiresAt <= Date.now()) {
      store.delete(key);
      return null;
    }
    return e;
  };
  const guard = () => {
    if (state.down) throw new Error("ECONNREFUSED");
  };
  const pttl = (key: string) => {
    const e = live(key);
    if (!e) return -2;
    return e.expiresAt === null ? -1 : e.expiresAt - Date.now();
  };
  const str = (key: string) => {
    const v = live(key)?.value;
    return typeof v === "string" ? v : null;
  };

  const redis = {
    get status() {
      return state.status;
    },
    async get(key: string) {
      guard();
      return str(key);
    },
    async pttl(key: string) {
      guard();
      return pttl(key);
    },
    /** set(key, value, ["PX", ms | "EX", s], ["NX"]) in any order. */
    async set(key: string, value: string, ...args: Array<string | number>) {
      guard();
      let ms: number | null = null;
      let nx = false;
      for (let i = 0; i < args.length; i++) {
        const a = String(args[i]).toUpperCase();
        if (a === "PX") ms = Number(args[++i]);
        else if (a === "EX") ms = Number(args[++i]) * 1000;
        else if (a === "NX") nx = true;
      }
      if (nx && live(key)) return null;
      store.set(key, { value: String(value), expiresAt: ms == null ? null : Date.now() + ms });
      return "OK";
    },
    async del(...keys: string[]) {
      guard();
      let n = 0;
      for (const k of keys) if (store.delete(k)) n++;
      return n;
    },
    async incr(key: string) {
      guard();
      const e = live(key);
      const n = Number(typeof e?.value === "string" ? e.value : 0) + 1;
      store.set(key, { value: String(n), expiresAt: e?.expiresAt ?? null });
      return n;
    },
    async pexpire(key: string, ms: number) {
      guard();
      const e = live(key);
      if (!e) return 0;
      e.expiresAt = Date.now() + Number(ms);
      return 1;
    },
    async smembers(key: string) {
      guard();
      const v = live(key)?.value;
      return v instanceof Set ? [...v] : [];
    },
    async sadd(key: string, ...members: string[]) {
      guard();
      let e = live(key);
      if (!e) {
        e = { value: new Set<string>(), expiresAt: null };
        store.set(key, e);
      }
      const s = e.value as Set<string>;
      let added = 0;
      for (const m of members) {
        if (s.has(m)) continue;
        s.add(m);
        added++;
      }
      return added;
    },
    async scard(key: string) {
      guard();
      const v = live(key)?.value;
      return v instanceof Set ? v.size : 0;
    },
    async hset(key: string, field: string, value: string) {
      guard();
      let e = live(key);
      if (!e) {
        e = { value: new Map<string, string>(), expiresAt: null };
        store.set(key, e);
      }
      (e.value as Map<string, string>).set(field, value);
      return 1;
    },
    async hgetall(key: string) {
      guard();
      const v = live(key)?.value;
      return v instanceof Map ? Object.fromEntries(v) : {};
    },
    async hdel(key: string, ...fields: string[]) {
      guard();
      const v = live(key)?.value;
      if (!(v instanceof Map)) return 0;
      let n = 0;
      for (const f of fields) if (v.delete(f)) n++;
      return n;
    },
    async scan(_cursor: string, _match: string, pattern: string) {
      guard();
      const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      return ["0", [...store.keys()].filter((k) => live(k) && re.test(k))];
    },
    // Implements the RECORD_FAILURE script in securityCounter.ts.
    async eval(_script: string, _numKeys: number, fails: string, lock: string, limit: string, windowMs: string, lockMs: string) {
      guard();
      const lockTtl = pttl(lock);
      if (lockTtl > 0) return [0, lockTtl, 0];
      const n = Number(str(fails) ?? 0) + 1;
      store.set(fails, { value: String(n), expiresAt: Date.now() + Number(windowMs) });
      if (n >= Number(limit)) {
        store.set(lock, { value: "1", expiresAt: Date.now() + Number(lockMs) });
        store.delete(fails);
        return [n, Number(lockMs), 1];
      }
      return [n, -1, 0];
    },
  };

  return { redis, store, state };
}
