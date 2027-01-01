import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fetchPublicProperties, type PropertySearchParams } from "../properties";
import { FURNISHING_KINDS } from "../properties/furnishing";
import type { FurnishingKind } from "../properties/types";
import { colors, radius } from "../theme";
import { AppText } from "./AppText";
import { FurnitureLine } from "./FurnitureLine";

const SHOWN = new Set(["BED", "SEATING", "FRIDGE"]);

/** The three ways a monthly home can come, joined, each with how many homes of this search are like that. Touching the chosen one again shows all. */
export function FurnishingKinds({ value, search, onPick }: { value?: FurnishingKind; /** The search without the kind, so choosing one does not count again. */ search: PropertySearchParams; onPick: (kind?: FurnishingKind) => void }) {
  const [counts, setCounts] = useState<Partial<Record<FurnishingKind, number>>>({});
  const asked = JSON.stringify(search);
  useEffect(() => {
    let live = true;
    setCounts({});
    // A kind that could not be counted is still there to choose, without its number.
    for (const { key } of FURNISHING_KINDS) {
      fetchPublicProperties({ ...(JSON.parse(asked) as PropertySearchParams), furnishing: key, page: 1, pageSize: 1 })
        .then(({ total }) => { if (live) setCounts((now) => ({ ...now, [key]: total })); }).catch(() => undefined);
    }
    return () => { live = false; };
  }, [asked]);
  return (
    <View style={styles.three}>
      {FURNISHING_KINDS.map(({ key, name, promise, items }, i) => {
        const on = value === key, count = counts[key], none = count === 0 && !on;
        return (
          <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on, disabled: none }} disabled={none} onPress={() => onPick(on ? undefined : key)}
            accessibilityLabel={`${name}. ${promise}.${count === undefined ? "" : ` ${count} ${count === 1 ? "home" : "homes"}`}`}
            style={({ pressed }) => [styles.kind, i > 0 && styles.beside, on && styles.on, pressed && styles.pressed]}>
            <View style={[styles.top, none && styles.none]}>
              <FurnitureLine quiet items={items.filter((item) => SHOWN.has(item.key))} height={17} />
              <AppText variant="label" weight="bold" tone="primary" maxFontSizeMultiplier={1.2}>{count === undefined ? " " : count}</AppText>
            </View>
            <AppText variant="caption" weight={on ? "bold" : "semiBold"} tone={on ? "primary" : none ? "soft" : "default"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>{name}</AppText>
            {on ? <View style={styles.under} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  three: { flexDirection: "row", overflow: "hidden", borderWidth: 1, borderColor: "#a9cfc3", borderRadius: radius.sm, backgroundColor: colors.card },
  kind: { flex: 1, minWidth: 0, minHeight: 58, justifyContent: "center", gap: 5, paddingHorizontal: 8, paddingTop: 7, paddingBottom: 8 },
  beside: { borderLeftWidth: 1, borderColor: "#cfe2dc" },
  on: { backgroundColor: "#e3f3ed" },
  pressed: { opacity: 0.7 },
  none: { opacity: 0.4 },
  top: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  under: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: colors.primary }
});
