/** The partner collection a guest came from, so the operator's page can lead back to it. This tab only. */
const KEY = "nolsaf.collectionReturn";
const PATH = /^\/public\/sales-partner\/[a-f0-9]{20}$/;

export function rememberCollection(path: string): void {
  try { if (PATH.test(path)) window.sessionStorage.setItem(KEY, path); } catch { /* The page still works. */ }
}

export function collectionToReturnTo(): string | null {
  try {
    const path = window.sessionStorage.getItem(KEY);
    return path && PATH.test(path) ? path : null;
  } catch { return null; }
}
