import {
  Beer, Car, Check, CircleCheck, Coffee, ConciergeBell, Dumbbell, FireExtinguisher, Gamepad2, type LucideIcon, Plus, ShieldCheck, ShoppingBag, Stethoscope, Thermometer, Utensils,
  WashingMachine, Waves, Wifi, Wind
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, spacing } from "../theme";
import { AppCard } from "./AppCard";
import { AppText } from "./AppText";

const ICONS: Array<[RegExp, LucideIcon]> = [
  [/restaurant/, Utensils], [/\bbar\b/, Beer], [/pool|swim/, Waves], [/sauna/, Thermometer], [/laundry|wash/, WashingMachine], [/room service/, ConciergeBell],
  [/security|guard/, ShieldCheck], [/first aid|clinic|medical/, Stethoscope], [/fire/, FireExtinguisher], [/shop/, ShoppingBag], [/sport|game/, Gamepad2],
  [/gym|fitness/, Dumbbell], [/parking|garage/, Car], [/breakfast|coffee/, Coffee], [/wi ?fi|internet/, Wifi], [/air ?con/, Wind]
];
const SAFETY = /security|guard|first aid|fire|extinguisher|smoke|alarm|cctv|emergency|safe\b/i;
const FEW = 6;

const plain = (item: string) => item.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
/** "Free parking" under "In your price" is only "Parking". */
const withoutFree = (item: string) => item.replace(/\b(free|included|inclusive|complimentary)\b/gi, "").replace(/\s+/g, " ").trim() || item;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).replace(/\b([A-Z])([a-z]+)\b/g, (_, first, rest) => first.toLowerCase() + rest).replace(/ & /g, " and ");

/** What the price covers, what else is here, and what keeps guests safe: one list on one line. */
export function StayOffersCard({ included, available }: { included: string[]; available: string[] }) {
  const [all, setAll] = useState(false);
  const names = available.map(plain);
  const safety = names.filter((item) => SAFETY.test(item));
  const extras = names.filter((item) => !SAFETY.test(item));
  const groups = [
    { name: "In your price", Icon: Check, items: included.map((item) => withoutFree(plain(item))) },
    { name: "Here too, may cost extra", Icon: Plus, items: all ? extras : extras.slice(0, FEW), more: extras.length - FEW },
    { name: "Keeps you safe", Icon: ShieldCheck, items: safety }
  ].filter((group) => group.items.length);
  if (!groups.length) return null;

  return (
    <AppCard>
      <AppText accessibilityRole="header" variant="body" weight="bold" style={styles.title}>What this place offers</AppText>
      {groups.map(({ name, Icon, items, more = 0 }, i) => {
        const paid = name === "In your price";
        return (
          <View key={name} style={[styles.group, i < groups.length - 1 && styles.gap]}>
            {i < groups.length - 1 ? <View style={styles.line} /> : null}
            <View style={[styles.mark, paid && styles.paid]}><Icon color={paid ? colors.white : colors.primary} size={15} strokeWidth={2.2} /></View>
            <View style={styles.flex}>
              <AppText variant="label" weight="semiBold" style={styles.name}>{name}</AppText>
              <View style={styles.items}>
                {items.map((item, n) => {
                  const ItemIcon = ICONS.find(([word]) => word.test(item.toLowerCase()))?.[1] ?? CircleCheck;
                  return (
                    <View key={`${item}-${n}`} style={styles.item}>
                      <ItemIcon color={colors.primary} size={15} strokeWidth={1.8} />
                      <AppText variant="bodySmall" tone="muted" style={styles.shrink}>{sentence(item)}</AppText>
                    </View>
                  );
                })}
              </View>
              {more > 0 ? (
                <Pressable accessibilityRole="button" onPress={() => setAll(!all)} hitSlop={6} style={styles.more}>
                  <AppText variant="label" weight="semiBold" tone="primary">{all ? "Show fewer" : `${more} more`}</AppText>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </AppCard>
  );
}

const styles = StyleSheet.create({
  title: { marginBottom: spacing[3] },
  group: { flexDirection: "row", gap: 10 },
  gap: { paddingBottom: spacing[3] },
  line: { position: "absolute", left: 13.25, top: 28, bottom: 0, width: 1.5, backgroundColor: colors.brand[100] },
  mark: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: colors.brand[100], alignItems: "center", justifyContent: "center" },
  paid: { borderColor: colors.primary, backgroundColor: colors.primary },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  name: { lineHeight: 28 },
  items: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 5 },
  item: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6 },
  more: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" }
});
