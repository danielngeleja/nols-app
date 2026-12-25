/** Text somebody else wrote must open in a spreadsheet as text, never as a formula. Plain numbers and phone numbers stay as they are. */
export function plainCell(value: unknown): string {
  const text = String(value ?? "");
  if (typeof value === "number") return text;
  return /^[\s]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text) && !/^[+-]?\d[\d ,.]*$/.test(text) ? `'${text}` : text;
}
