// Enumerates every API route and the guards in front of it (Express 4).
//
// Used by the route manifest test (docs/SECURITY_CENTRE_SPEC.md, A6) to prove
// that no door exists without a decision about how it is guarded.
import { doorGuardOf, type DoorGuardInfo } from "./doorGuard.js";

export type MountRecord = { path: string; handlers: unknown[] };

export type WalkedRoute = {
  /** Mount path as registered with app.use / app.METHOD. */
  mount: string;
  method: string;
  /** Full path: mount + nested router paths + route path. */
  path: string;
  guards: DoorGuardInfo[];
};

const METHODS = ["get", "post", "put", "patch", "delete", "all", "options", "head"] as const;

/** A stand-in for an Express app that records what the registrars mount. */
export function createRecordingApp() {
  const mounts: MountRecord[] = [];
  const direct: Array<{ method: string; path: string; handlers: unknown[] }> = [];
  const app: any = {
    locals: {},
    settings: {},
    set() {
      return app;
    },
    enable() {
      return app;
    },
    disable() {
      return app;
    },
    use(...args: unknown[]) {
      const first = args[0];
      const hasPath = typeof first === "string" || first instanceof RegExp || Array.isArray(first);
      const paths = hasPath ? (Array.isArray(first) ? first : [first]) : ["/"];
      const handlers = hasPath ? args.slice(1) : args;
      for (const p of paths) mounts.push({ path: String(p), handlers: handlers.flat() });
      return app;
    },
  };
  for (const m of METHODS) {
    app[m] = (path: unknown, ...handlers: unknown[]) => {
      if (typeof path === "string" && handlers.length === 0 && m === "get") return app.settings[path];
      direct.push({ method: m.toUpperCase(), path: String(path), handlers: handlers.flat() });
      return app;
    };
  }
  return { app, mounts, direct };
}

function joinPath(a: string, b: string): string {
  const left = a === "/" ? "" : a.replace(/\/+$/, "");
  const right = b === "/" || b === "" ? "" : b.startsWith("/") ? b : `/${b}`;
  return left + right || "/";
}

/** Recovers the mount path of a router.use layer from its regexp (Express 4). */
function layerPath(layer: any): string {
  if (layer?.regexp?.fast_slash) return "/";
  const src: string = layer?.regexp?.source ?? "";
  const cleaned = src
    .replace(/^\^/, "")
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
    .replace(/\(\?:\(\[\^\\\/]\+\?\)\)/g, ":param")
    .replace(/\\\//g, "/");
  return cleaned || "/";
}

function isRouter(fn: any): boolean {
  return typeof fn === "function" && Array.isArray(fn.stack);
}

function guardsIn(handlers: unknown[]): DoorGuardInfo[] {
  return handlers.map(doorGuardOf).filter((g): g is DoorGuardInfo => g !== null);
}

const within = (path: string, base: string) =>
  base === "/" || path === base || path.startsWith(base.endsWith("/") ? base : `${base}/`);

function walkRouter(router: any, mount: string, prefix: string, inherited: DoorGuardInfo[], out: WalkedRoute[]) {
  // Guards from router.use layers apply to routes registered after them whose
  // path falls under the layer's path ("/" = everything).
  const scoped: Array<{ path: string; guard: DoorGuardInfo }> = [];
  const activeFor = (relPath: string) => [
    ...inherited,
    ...scoped.filter((s) => within(relPath, s.path)).map((s) => s.guard),
  ];
  for (const layer of router.stack as any[]) {
    if (layer.route) {
      const rel = String(layer.route.path);
      const routeGuards = guardsIn(layer.route.stack.map((l: any) => l.handle));
      const methods = Object.keys(layer.route.methods ?? {}).filter((k) => layer.route.methods[k]);
      for (const method of methods.length ? methods : ["all"]) {
        out.push({
          mount,
          method: method.toUpperCase(),
          path: joinPath(prefix, rel),
          guards: [...activeFor(rel), ...routeGuards],
        });
      }
      continue;
    }
    const handle = layer.handle;
    const at = layerPath(layer);
    if (isRouter(handle)) {
      walkRouter(handle, mount, joinPath(prefix, at), activeFor(at), out);
      continue;
    }
    const guard = doorGuardOf(handle);
    if (guard) scoped.push({ path: at, guard });
  }
}

/** Every route reachable through the recorded mounts, with its guards. */
export function walkMounts(mounts: MountRecord[], direct: Array<{ method: string; path: string; handlers: unknown[] }> = []): WalkedRoute[] {
  const out: WalkedRoute[] = [];
  // App-level path-scoped guards (app.use("/api/x", requireAuth)) apply to later mounts under that path.
  const appGuards: Array<{ path: string; guard: DoorGuardInfo }> = [];
  const under = within;

  for (const m of mounts) {
    const inherited = appGuards.filter((g) => under(m.path, g.path)).map((g) => g.guard);
    const leading: DoorGuardInfo[] = [];
    let sawRouter = false;
    for (const h of m.handlers) {
      if (isRouter(h)) {
        sawRouter = true;
        walkRouter(h, m.path, m.path, [...inherited, ...leading], out);
        continue;
      }
      const g = doorGuardOf(h);
      if (g) leading.push(g);
    }
    if (!sawRouter) {
      // Plain middleware mounted on a path: guards here protect what follows.
      for (const g of leading) appGuards.push({ path: m.path, guard: g });
    }
  }
  for (const d of direct) {
    out.push({ mount: d.path, method: d.method, path: d.path, guards: guardsIn(d.handlers) });
  }
  return out;
}

/** Every route of a live Express 4 app, with its guards. */
export function walkApp(app: any): WalkedRoute[] {
  const out: WalkedRoute[] = [];
  const root = app?._router;
  if (root && Array.isArray(root.stack)) walkRouter(root, "/", "", [], out);
  return out;
}

export function authenticated(route: WalkedRoute): boolean {
  return route.guards.some((g) => g.authenticates);
}

export function hasRole(route: WalkedRoute, role: string): boolean {
  return authenticated(route) && route.guards.some((g) => g.role === role);
}
