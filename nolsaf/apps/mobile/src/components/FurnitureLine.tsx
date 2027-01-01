import { StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { furnitureInWords } from "../properties/furnishing";
import type { FurnitureAt, FurnitureItem, FurnitureKey } from "../properties/types";
import { colors } from "../theme";
import { AppText } from "./AppText";

/** The brown of a moving box is the tenant's own, everywhere this is drawn. */
export const OWN = "#96521a";
const TALL = 26, GAP = 5;
export const WIDE: Record<FurnitureKey, number> = { BED: 38, WARDROBE: 19, SEATING: 34, TABLE: 28, COOKING: 19, FRIDGE: 17 };

/** One piece, 26 high, standing on its floor. Solid green is in the home, dashed brown is brought, green without a fill is only partly there. */
export function Piece({ item, x = 0, y = 0, scale = 1 }: { item: FurnitureItem; x?: number; y?: number; scale?: number }) {
  const own = item.at === "BRING";
  return (
    <G transform={`translate(${x} ${y}) scale(${scale})`} fill={own ? "none" : item.at === "PART" ? colors.white : "#dff2ec"} stroke={own ? OWN : colors.primary}
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={own ? "3.4 2.4" : undefined}>
      {item.key === "BED" ? <><Path d="M2 3v22M36 16v9" /><Rect x={2} y={13} width={34} height={8} rx={2} /><Rect x={5} y={8.5} width={10} height={4.5} rx={1.5} /></>
        : item.key === "WARDROBE" ? <><Rect x={2} y={1.5} width={15} height={23} rx={1} /><Path d="M9.5 1.5v23M7 12v3M12 12v3" /></>
        : item.key === "SEATING" ? <><Rect x={6} y={6} width={22} height={10} rx={2.5} /><Rect x={6} y={15} width={22} height={6.5} /><Rect x={2} y={11} width={5} height={11} rx={2.2} /><Rect x={27} y={11} width={5} height={11} rx={2.2} /><Path d="M5 22v3M29 22v3" /></>
        : item.key === "TABLE" ? <><Rect x={2} y={11} width={24} height={3} rx={1} /><Path d="M5 14v11M23 14v11M14 11V7" /><Circle cx={14} cy={4.8} r={2.3} /></>
        : item.key === "COOKING" ? <><Rect x={2} y={7} width={15} height={17.5} rx={1} /><Path d="M2 12h15M5.5 9.5h.5M9.3 9.5h.5M13 9.5h.5" /><Rect x={5} y={15} width={9} height={6} rx={1} /><Path d="M5 7V4h7v3" /></>
        : <><Rect x={2} y={1.5} width={13} height={23} rx={2} /><Path d="M2 10h13M5 5v2M5 13v4" /></>}
    </G>
  );
}

/** Where each piece stands when they are side by side. */
export function placed(items: FurnitureItem[], gap = GAP): { at: number[]; wide: number } {
  let x = 0;
  const at = items.map(({ key }) => { const here = x; x += WIDE[key] + gap; return here; });
  return { at, wide: Math.max(0, x - gap) };
}

/** A home's furniture on one floor. `quiet` when the words beside it already say the same. */
export function FurnitureLine({ items, height = 22, quiet }: { items: FurnitureItem[]; height?: number; quiet?: boolean }) {
  if (!items.length) return null;
  const { at, wide } = placed(items), box = wide + 6;
  return (
    <View accessible={!quiet} accessibilityRole={quiet ? undefined : "image"} accessibilityLabel={quiet ? undefined : furnitureInWords(items)} accessibilityElementsHidden={quiet} importantForAccessibility={quiet ? "no-hide-descendants" : "auto"}>
      <Svg width={box * height / (TALL + 2)} height={height} viewBox={`0 0 ${box} ${TALL + 2}`}>
        {items.map((item, i) => <Piece key={item.key} item={item} x={at[i] + 3} />)}
        <Path d={`M0 ${TALL + 1}H${box}`} stroke="#9ac5b8" strokeWidth={2} />
      </Svg>
    </View>
  );
}

const MEANS: Array<[FurnitureAt, string]> = [["STAYS", "In the home"], ["PART", "Partly in the home"], ["BRING", "You bring"]];
/** What the colours mean, naming only the ones drawn. */
export function FurnitureKeyLine({ items }: { items: FurnitureItem[] }) {
  return (
    <View style={styles.key}>
      {MEANS.filter(([at]) => items.some((item) => item.at === at)).map(([at, words]) => (
        <View key={at} style={styles.means}>
          <View style={[styles.box, at === "PART" && styles.part, at === "BRING" && styles.own]} />
          <AppText variant="caption" tone="muted">{words}</AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  key: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 2 },
  means: { flexDirection: "row", alignItems: "center", gap: 6 },
  box: { width: 14, height: 10, borderRadius: 3, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: "#dff2ec" },
  part: { backgroundColor: colors.white },
  own: { borderColor: OWN, borderStyle: "dashed", backgroundColor: "transparent" }
});
