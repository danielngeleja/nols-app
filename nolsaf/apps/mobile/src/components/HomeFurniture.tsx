import { AirVent, BedDouble, Blinds, ChevronDown, CookingPot, DoorClosed, Droplets, Fan, Heater, House, type LucideIcon, Microwave, PanelsTopLeft, Refrigerator, Sofa, Table2, Tv, Utensils, WashingMachine } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { furnishingKind, type HomeFurnishing } from "../properties/furnishing";
import { colors, radius, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";
import { FurnitureKeyLine, OWN } from "./FurnitureLine";
import { HomeScene } from "./HomeScene";

const FEW = 8;
const PICTURES: Array<[RegExp, LucideIcon]> = [
  [/air condition/i, AirVent], [/water heater/i, Heater], [/\bfans?\b/i, Fan], [/wardrobe|clothes/i, DoorClosed], [/cupboard|cabinet/i, PanelsTopLeft], [/sink|water/i, Droplets], [/curtain|blind/i, Blinds],
  [/\bbeds?\b|mattress/i, BedDouble], [/sofa|couch|chair/i, Sofa], [/table|desk/i, Table2], [/stove|cook|oven|hob/i, CookingPot], [/fridge|freezer|refrigerat/i, Refrigerator],
  [/washing/i, WashingMachine], [/\btv\b/i, Tv], [/microwave/i, Microwave], [/dish|cutlery|kettle/i, Utensils]
];

/** How the home comes: someone moving in, then what stays and what the tenant brings, as the lease will say it. */
export function HomeFurniture({ furnishing }: { furnishing: HomeFurnishing }) {
  const kind = furnishingKind(furnishing.kind)!, { items, lists, fittings } = furnishing;
  return (
    <AppCard style={styles.card}>
      <View style={styles.head}>
        <AppText accessibilityRole="header" variant="title" weight="bold">{kind.name}</AppText>
        <AppText variant="label" tone="muted">{kind.promise}</AppText>
      </View>
      {items.length ? <HomeScene kind={kind.key} items={items} fittings={fittings} /> : null}
      {lists && (lists.stays.length || lists.brings === null || lists.brings.length) ? (
        <View style={styles.sides}>
          {lists.stays.length ? <Side title={kind.key === "UNFURNISHED" ? "fixed in place" : "in the home"} items={lists.stays} /> : null}
          {lists.brings === null || lists.brings.length ? (
            <View>
              {/* The open flaps of a moving box; what the tenant brings is packed in it. */}
              <Svg width="100%" height={13} viewBox="0 0 320 13" preserveAspectRatio="none">
                <Path d="M10 12.5 1 1H150L160 12.5 170 1H319L310 12.5Z" fill="#f1cd9c" stroke="#d3a066" strokeWidth={1.5} strokeLinejoin="round" />
              </Svg>
              <View style={styles.box}>
                {lists.brings ? <Side own title="you bring" items={lists.brings} /> : <Side own title="You bring" items={[]} note="The owner has not said yet. Ask before you book." />}
              </View>
            </View>
          ) : null}
        </View>
      ) : items.length ? <View style={styles.key}><FurnitureKeyLine items={items} /></View> : null}
    </AppCard>
  );
}

/** How many, then each thing by name, in the colour it has in the drawing. */
function Side({ title, items, own, note }: { title: string; items: string[]; own?: boolean; note?: string }) {
  const [all, setAll] = useState(false), color = own ? OWN : colors.primary;
  const shown = all || items.length <= FEW + 1 ? items : items.slice(0, FEW);
  return (
    <View>
      <View accessible accessibilityRole="header" accessibilityLabel={note ? title : `${items.length} ${title}`} style={styles.title}>
        {note ? null : <AppText variant="title" weight="extraBold" style={{ color }}>{items.length}</AppText>}
        <AppText variant="label" weight="bold" numberOfLines={1} style={[styles.flex, { color }]}>{title}</AppText>
      </View>
      {own ? <View style={styles.air} /> : <View style={styles.rule} />}
      {note ? <AppText variant="label" tone="muted">{note}</AppText> : null}
      <View style={styles.two}>
        {shown.map((item) => {
          const Icon = PICTURES.find(([match]) => match.test(item))?.[1] ?? House;
          return (
            <View key={item} style={styles.item}>
              <Icon color={color} size={18} strokeWidth={1.8} />
              <AppText variant="label" weight="medium" style={styles.flex}>{item.charAt(0).toUpperCase() + item.slice(1)}</AppText>
            </View>
          );
        })}
      </View>
      {shown.length < items.length ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setAll(true)} style={styles.more}><AppText variant="label" weight="bold" style={{ color }}>{items.length - shown.length} more</AppText><ChevronDown color={color} size={16} /></Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { padding: 0, overflow: "hidden", borderRadius: radius.md, borderColor: "#c6ddd5" },
  head: { paddingHorizontal: spacing[4], paddingTop: 14, paddingBottom: spacing[3] },
  key: { padding: spacing[4] },
  sides: { gap: spacing[3], padding: spacing[4], paddingTop: 14 },
  box: { borderWidth: 1.5, borderTopWidth: 0, borderColor: "#d3a066", borderBottomLeftRadius: radius.sm, borderBottomRightRadius: radius.sm, marginHorizontal: "3%", paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8, backgroundColor: "#fdf5e9" },
  title: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  air: { height: 5 },
  rule: { height: 3, borderRadius: 2, marginTop: 4, marginBottom: 6, backgroundColor: colors.primary },
  two: { flexDirection: "row", flexWrap: "wrap" },
  item: { width: "50%", paddingRight: spacing[2], minHeight: 32, flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 3 },
  more: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 3 }
});
