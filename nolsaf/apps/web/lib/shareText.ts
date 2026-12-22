/** The first words of a text, for Google and shared links: never cut in the middle of a word. */
export function shareText(value: string, max = 155): string {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 2);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.(-]+$/, "")}...`;
}

/** "DAR-ES-SALAAM" and "GUEST_HOUSE" as people write them. */
export function readable(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.toLowerCase().split(/[\s_-]+/).filter(Boolean).map((word) => (word === "es" ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
}

/** "Coral Inn: Hotel in Arusha", or "Coral Hotel, Arusha" when the name already says what it is. */
export function stayTitle(name: string, type: unknown, place: unknown): string {
  const kind = readable(type) === "Other" ? "Stay" : readable(type) || "Stay", where = readable(place);
  if (!where || name.toLowerCase().includes(where.toLowerCase())) return name;
  return name.toLowerCase().includes(kind.toLowerCase()) ? `${name}, ${where}` : `${name}: ${kind} in ${where}`;
}
