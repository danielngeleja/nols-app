"use client";

/**
 * Looking for a home is choosing its size, not a room. Once only homes are being
 * searched, the chosen kind stays at the head of the line and the sizes follow
 * it. A size nobody has cannot be picked, and picking the chosen one again goes
 * back to any size.
 */
import { HOME_SIZES } from "@/lib/homeSizes";
import NameLine from "./NameLine";

export const HOME_EXTRAS = [
  { tag: "Free parking", label: "Parking" },
  { tag: "Laundry", label: "Laundry" },
  { tag: "Pool", label: "Pool" },
  { tag: "24h security", label: "Security" },
];

export default function HomeFinder({ name, size, sizes, extras, onSize, onExtra, onLeave }: {
  /** What is being looked for: "Apartment". */
  name: string;
  size: string;
  /** Places per size; undefined until they are known. */
  sizes?: Record<string, number>;
  extras: string[];
  onSize: (value: string) => void;
  onExtra: (tag: string) => void;
  onLeave: () => void;
}) {
  return (
    <NameLine
      label="The home you want"
      names={[
        { key: "kind", name, on: true, leaves: true, says: `${name}. Leave, and see every kind of stay`, onPick: onLeave },
        ...HOME_SIZES.map((option) => {
          const on = size === option.value, count = sizes ? sizes[option.value] ?? 0 : null;
          return {
            key: `size-${option.value}`, on, off: count === 0 && !on, onPick: () => onSize(on ? "" : option.value),
            name: option.value === "0" ? "Room only" : `${option.label} bed${option.value === "1" ? "" : "s"}`,
            says: count == null ? option.name : `${option.name}, ${count} ${count === 1 ? "place" : "places"}`,
          };
        }),
        ...HOME_EXTRAS.map(({ tag, label }) => ({ key: tag, name: label, on: extras.includes(tag), onPick: () => onExtra(tag) })),
      ]}
    />
  );
}
