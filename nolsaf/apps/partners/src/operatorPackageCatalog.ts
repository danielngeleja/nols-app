export type PackageRecord = Record<string, unknown>;
export type ApprovedPackage = { key: string; item: PackageRecord };
export function approvedPackageCatalog(value: unknown): ApprovedPackage[] | null {
  if (!Array.isArray(value)) return null;
  if (value.some(entry => !entry || typeof entry !== "object" || typeof entry.key !== "string" || !entry.item || typeof entry.item !== "object" || Array.isArray(entry.item))) return null;
  if (new Set(value.map(entry => entry.key)).size !== value.length) return null;
  return value.map(entry => ({ key: entry.key, item: entry.item }));
}
export function packageText(value: unknown): string { return typeof value === "string" ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : Array.isArray(value) ? value.filter(v => typeof v === "string").join(" · ") : ""; }
export function packagePrice(item: PackageRecord) {
  const raw = packageText(item.pricePerPerson), currency = packageText(item.currency).toUpperCase();
  if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(Number(raw)) || !/^[A-Z]{3}$/.test(currency)) return "Price unavailable";
  return `${currency} ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(Number(raw))}`;
}
export function matchingPackages(packages: ApprovedPackage[], search: string, category: string | null) { const query = search.trim().toLocaleLowerCase(); return packages.filter(({ item }) => (!category || packageText(item.category) === category) && (!query || [item.name, item.title, item.destination, item.category, item.description].some(v => packageText(v).toLocaleLowerCase().includes(query)))); }
