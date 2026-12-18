/**
 * Lines of business (docs/SALES_DISTRIBUTION.md, Lines of business).
 *
 * Every Sales Partner sells one or more lines, set by an admin:
 *
 *   STAYS      nightly properties: sign them, share them, NoLSAF picks
 *   LONG_STAY  monthly homes: sign landlords, share homes, long-stay picks
 *   TOURS      operator packages NoLSAF signed: share and send clients
 *
 * One rule everywhere: a line decides what the partner may SHOW and START
 * (collection, picks, tours, tour links, long-stay requests, new listings).
 * What the partner already signed keeps earning under its own rules when a
 * line is removed, so taking a line away never claws back earned money.
 *
 * Who supplies what: partners sign properties and landlords; NoLSAF signs tour
 * operators. So a TOURS partner sells, never recruits, operators.
 */
export const SALES_LINES = ["STAYS", "LONG_STAY", "TOURS"] as const;
export type SalesLine = (typeof SALES_LINES)[number];

/** What a partner sells before an admin changes it: what every partner sold before lines existed. */
export const DEFAULT_SALES_LINES: SalesLine[] = ["STAYS", "LONG_STAY"];

export const SALES_LINE_LABELS: Record<SalesLine, string> = {
  STAYS: "Stays",
  LONG_STAY: "Long stays",
  TOURS: "Tours",
};

/** Parse the stored comma list. Unknown words are dropped; order is always STAYS, LONG_STAY, TOURS. */
export function parseSalesLines(value: unknown): SalesLine[] {
  if (value == null) return [...DEFAULT_SALES_LINES];
  const words = new Set(String(value).split(",").map((w) => w.trim().toUpperCase()).filter(Boolean));
  return SALES_LINES.filter((line) => words.has(line));
}

export function formatSalesLines(lines: Iterable<SalesLine>): string {
  const set = new Set(lines);
  return SALES_LINES.filter((line) => set.has(line)).join(",");
}

export function hasLine(lines: readonly SalesLine[], line: SalesLine): boolean {
  return lines.includes(line);
}

/** The line a property belongs to, from its rental mode. */
export function lineForRentalMode(rentalMode: unknown): SalesLine {
  return String(rentalMode || "").toUpperCase() === "LONG_STAY" ? "LONG_STAY" : "STAYS";
}

/** Property rental modes a partner with these lines may show. Empty when they sell only tours. */
export function rentalModesFor(lines: readonly SalesLine[]): Array<"NIGHTLY" | "LONG_STAY"> {
  const modes: Array<"NIGHTLY" | "LONG_STAY"> = [];
  if (lines.includes("STAYS")) modes.push("NIGHTLY");
  if (lines.includes("LONG_STAY")) modes.push("LONG_STAY");
  return modes;
}

/** The sentence a partner sees when they try something outside their lines. */
export function missingLineMessage(line: SalesLine): string {
  return `${SALES_LINE_LABELS[line]} is not one of your lines. Ask NoLSAF to add it.`;
}

/** Validate an admin's choice: at least one line, known lines only. */
export function checkSalesLines(input: unknown): { ok: true; lines: SalesLine[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Choose the lines this partner sells." };
  const known = new Set<string>(SALES_LINES);
  if (input.some((v) => typeof v !== "string" || !known.has(v.toUpperCase()))) return { ok: false, error: "Unknown line." };
  const lines = parseSalesLines(input.join(","));
  if (!lines.length) return { ok: false, error: "A partner sells at least one line." };
  return { ok: true, lines };
}

/**
 * The partner's lines. Before the migration that adds the column runs, the
 * read fails and every partner sells the default lines, as they did before.
 */
export async function partnerLines(db: any, salesPartnerId: number): Promise<SalesLine[]> {
  try {
    const row = await db.salesPartnerProfile.findUnique({ where: { id: salesPartnerId }, select: { salesLines: true } });
    return row ? parseSalesLines(row.salesLines) : [...DEFAULT_SALES_LINES];
  } catch {
    return [...DEFAULT_SALES_LINES];
  }
}
