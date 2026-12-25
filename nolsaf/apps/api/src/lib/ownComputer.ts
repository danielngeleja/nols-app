/**
 * Errors met while building NoLSAF on somebody's own computer. They are kept
 * and shown, but never counted as a problem of the platform.
 */
const OWN_FILE = /localhost|127\.0\.0\.1|^[a-z]:[\\/]|^file:\/\/\/[a-z]:/i;

/** Our servers run Linux; an API on Windows or a Mac is a developer's. Spread into what is stored. */
export const ownComputerMark = process.platform === "win32" || process.platform === "darwin" ? { local: true } : {};

export function fromOwnComputer(after: Record<string, unknown>): boolean {
  const frame = (after.diagnostic as { primaryFrame?: { file?: unknown } } | null | undefined)?.primaryFrame;
  return after.local === true || OWN_FILE.test(String(frame?.file ?? after.source ?? ""));
}
