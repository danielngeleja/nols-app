// apps/api/src/lib/csv.ts
/**
 * Text a visitor wrote must open as text, never as a spreadsheet formula. Plain numbers and phone numbers stay as they are.
 */
export function plainCell(value: unknown): string {
  const text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === "number") return text;
  return /^[\s]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text) && !/^[+-]?\d[\d ,.]*$/.test(text) ? `'${text}` : text;
}

export function toCsv(rows: any[], headers?: string[]) {
  if (!rows.length) return "";
  const cols = headers ?? Object.keys(rows[0]);
  const esc = (v: any) => {
    if (v == null) return "";
    const s = plainCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map(r => cols.map(c => esc((r as any)[c])).join(","))].join("\n");
}
