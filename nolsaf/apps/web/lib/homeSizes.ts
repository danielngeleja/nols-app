/** Places chosen by their bedrooms rather than by the room, as saved in Property.type. */
const HOME_TYPES = new Set(["APARTMENT", "VILLA", "CONDO", "BUNGALOW", "CABIN", "HOMESTAY", "TOWNHOUSE", "HOUSE"]);

export const isHomeType = (type?: string | null) => HOME_TYPES.has(String(type ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_"));
/** Bedrooms are asked for only when everything being searched is a home. */
export const onlyHomes = (types: string[]) => types.length > 0 && types.every(isHomeType);

/** The choices, as the API reads them: 0 is a private room, 4 is four or more. */
export const HOME_SIZES = [
  { value: "1", label: "1", name: "1 bedroom" },
  { value: "2", label: "2", name: "2 bedrooms" },
  { value: "3", label: "3", name: "3 bedrooms" },
  { value: "4", label: "4+", name: "4 or more bedrooms" },
  { value: "0", label: "Private room", name: "Private room" },
] as const;
export const homeSizeName = (value: string) => HOME_SIZES.find((size) => size.value === value)?.name;

/** What a card says about size: "2 bedrooms", "2 and 3 bedrooms", "Private rooms". */
export function sizeText(type: string | null | undefined, sizes: number[] | undefined, matched?: number): string {
  if (matched != null) return matched === 0 ? "Private room" : `${matched} bedroom${matched === 1 ? "" : "s"}`;
  if (!isHomeType(type) || !sizes?.length) return "";
  const homes = sizes.filter((n) => n > 0);
  if (!homes.length) return "Private rooms";
  if (homes.length > 2) return `${homes[0]} to ${homes[homes.length - 1]} bedrooms`;
  return `${homes.join(" and ")} bedroom${homes.length === 1 && homes[0] === 1 ? "" : "s"}`;
}
