const SMALL = new Set(["es", "ya", "wa", "la"]);
const KEEP = new Set(["CBD"]);

/** "UPANGA MAGHARIBI" reads "Upanga Magharibi"; a name already written normally is left alone. */
export function placeName(text: string): string {
  const name = text.trim();
  if (name !== name.toUpperCase()) return name;
  return (/^DAR[- ]ES[- ]SALAAM$/.test(name) ? "DAR ES SALAAM" : name).split(" ")
    .map((word, i) => KEEP.has(word) ? word : i && SMALL.has(word.toLowerCase()) ? word.toLowerCase() : word.toLowerCase().replace(/(^|[-'(])([a-z])/g, (_, before, letter) => before + letter.toUpperCase()))
    .join(" ");
}

/** An address as its nearest two names, then the rest without the country: "Upanga Magharibi, Ilala CBD" and "Dar es Salaam". */
export function placeLines(address: string): { near: string; rest: string } {
  const parts = address.split(",").map(placeName).filter((part, i, all) => part && part !== "Tanzania" && all.indexOf(part) === i);
  return { near: parts.slice(0, 2).join(", "), rest: parts.slice(2).join(", ") };
}
