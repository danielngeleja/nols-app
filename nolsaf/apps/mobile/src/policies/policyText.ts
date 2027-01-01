/** A policy as the website serves it (apps/web/lib/policyFeed.ts). */
export type PolicyPoint = { big: string; says: string; clause: string; tone?: "all" | "part" | "none" };
export type PolicyLine =
  | { kind: "head" | "clause" | "text" | "note" | "example" | "summary"; num?: string; lead?: string; text: string }
  | { kind: "list"; items: Array<{ mark: string; text: string }> };
export type PolicyPart = { id: string; num: string; title: string; lines: PolicyLine[] };

const numOf = (line: PolicyLine) => (line.kind === "list" ? "" : line.num ?? "");

/** Where a clause is: its part, and its own lines up to the next numbered one. The whole opening when it names a part. */
export function findClause(parts: PolicyPart[], clause: string): { part: PolicyPart; from: number; to: number } | null {
  for (const part of parts) {
    const from = part.num === clause ? 0 : part.lines.findIndex((line) => numOf(line) === clause);
    if (from < 0) continue;
    const next = part.lines.findIndex((line, i) => i > from && Boolean(numOf(line)));
    return { part, from, to: next < 0 ? part.lines.length : next };
  }
  return null;
}

/** A clause that opens a new matter, such as 2.1 or 4A.3, but not 2.1.4. */
export const opensMatter = (line: PolicyLine) => numOf(line).split(".").length === 2;

export const partName = (part: PolicyPart) => part.title || "Overview";
