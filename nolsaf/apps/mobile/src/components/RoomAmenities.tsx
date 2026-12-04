import { Bath, Check, ChevronDown, CookingPot, Home, Lock, LucideIcon, MapPinned, Share2, ShieldCheck, Sofa, Sparkles, Zap } from "lucide-react-native";
import { useMemo, useState } from "react";
import { LayoutAnimation, Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

/**
 * Everything inside a room or unit, under the headings a guest reads in.
 *
 * Owners of apartments and houses tick kitchen, spaces, water and power, security and more, and
 * all of it lands in one flat list. Here it is sorted into groups and shown in full (nothing is
 * cut), with the longer lists folded behind one "Show all" so the card stays calm.
 */

type Group = { key: string; title: string; icon: LucideIcon; test: RegExp };

// First match wins, so the narrow rules sit above the broad ones.
const GROUPS: Group[] = [
  { key: "kitchen", title: "Kitchen", icon: CookingPot, test: /(kitchen|cook|stove|oven|fridge|refrigerat|freezer|microwave|kettle|dishes|cutlery|dining table|cupboard|sink|coffee)/i },
  { key: "comfort", title: "Comfort", icon: Sofa, test: /(water heater|wi.?fi|\btv\b|television|flat screen|air ?con|fan|heating|sofa|couch|wardrobe|curtain|mosquito|bed|mattress|desk|table|chair|iron|lamp|\bsafe\b|rack|mirror|phone|ps station|console|washing machine)/i },
  { key: "power", title: "Water and power", icon: Zap, test: /(water|borehole|meter|luku|generator|solar|fibre|fiber|internet)/i },
  { key: "security", title: "Security", icon: ShieldCheck, test: /(gated|cctv|burglar|fence|alarm|guard|security)/i },
  { key: "spaces", title: "Rooms and spaces", icon: Home, test: /(sitting|living|dining area|balcony|store|laundry|servant|dsq|entrance|garden|courtyard|barbecue|terrace|yard)/i },
  { key: "around", title: "Around the home", icon: MapPinned, test: /(road|public transport|near |shops|rubbish|market)/i }
];

const FOLD_AT = 8;

function tidy(label: string) {
  const s = String(label || "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function RoomAmenities({
  items,
  bathItems = [],
  bathPrivate = ""
}: {
  items: string[];
  bathItems?: string[];
  /** "yes" for a private bathroom, "no" for shared. */
  bathPrivate?: string;
}) {
  const [open, setOpen] = useState(false);

  const groups = useMemo(() => {
    const seen = new Set<string>();
    const unique = items.map(tidy).filter((s) => {
      const k = s.toLowerCase();
      if (!s || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const out = GROUPS.map((g) => ({ key: g.key, title: g.title, icon: g.icon, items: [] as string[], note: null as string | null }));
    const other: string[] = [];
    for (const item of unique) {
      const at = GROUPS.findIndex((g) => g.test.test(item));
      (at >= 0 ? out[at].items : other).push(item);
    }
    // The kitchen type reads as the heading note, not as one more line.
    const kitchen = out[0];
    const type = kitchen.items.find((i) => /^(private kitchen|kitchenette|shared kitchen)$/i.test(i));
    if (type) {
      const cooking = kitchen.items.some((i) => /^cooking allowed$/i.test(i));
      kitchen.note = cooking ? `${type}, cooking allowed` : type;
      kitchen.items = kitchen.items.filter((i) => i !== type && !/^cooking allowed$/i.test(i));
    }
    const bath = Array.from(new Set(bathItems.map(tidy).filter(Boolean)));
    const all = [
      ...out,
      { key: "bath", title: "Bathroom", icon: Bath, items: bath, note: null },
      { key: "other", title: "Also in the unit", icon: Sparkles, items: other, note: null }
    ];
    return all.filter((g) => g.items.length || g.note || (g.key === "bath" && (bathPrivate === "yes" || bathPrivate === "no")));
  }, [items, bathItems, bathPrivate]);

  const total = groups.reduce((n, g) => n + g.items.length, 0);
  if (!groups.length) return null;

  // Folded: whole groups until about FOLD_AT items are on show, never half a group.
  let budget = FOLD_AT;
  const shown = open || total <= FOLD_AT + 2
    ? groups
    : groups.filter((g, i) => {
        if (i === 0 || budget > 0) {
          budget -= g.items.length;
          return true;
        }
        return false;
      });
  const hidden = total - shown.reduce((n, g) => n + g.items.length, 0);

  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((v) => !v);
  };

  return (
    <View style={styles.wrap}>
      {shown.map((g, gi) => {
        const Icon = g.icon;
        return (
          <View key={g.key} style={[styles.group, gi > 0 && styles.groupLine]}>
            <View style={styles.head}>
              <View style={styles.headIcon}>
                <Icon color={colors.primary} size={14} />
              </View>
              <AppText variant="bodySmall" weight="bold">
                {g.title}
              </AppText>
              {g.key === "bath" && bathPrivate === "yes" ? (
                <View style={[styles.badge, styles.badgePrivate]}>
                  <Lock color={colors.success} size={11} />
                  <AppText variant="caption" weight="bold" tone="success">
                    Private
                  </AppText>
                </View>
              ) : g.key === "bath" && bathPrivate === "no" ? (
                <View style={[styles.badge, styles.badgeShared]}>
                  <Share2 color={colors.info} size={11} />
                  <AppText variant="caption" weight="bold" style={styles.sharedText}>
                    Shared
                  </AppText>
                </View>
              ) : null}
              <View style={styles.flex} />
              {g.items.length ? (
                <AppText variant="caption" tone="soft">
                  {g.items.length}
                </AppText>
              ) : null}
            </View>
            {g.note ? (
              <AppText variant="caption" weight="semiBold" tone="primary" style={styles.note}>
                {g.note}
              </AppText>
            ) : null}
            {g.items.length ? (
              <View style={styles.grid}>
                {g.items.map((item) => (
                  <View key={item} style={styles.cell}>
                    <Check color={colors.primary} size={13} strokeWidth={2.6} />
                    <AppText variant="bodySmall" style={styles.cellText}>
                      {item}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

      {hidden > 0 || open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Show fewer amenities" : `Show all ${total} amenities`}
          onPress={toggle}
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}
        >
          <AppText variant="caption" weight="bold" tone="primary">
            {open ? "Show less" : `Show all ${total} amenities`}
          </AppText>
          <ChevronDown color={colors.primary} size={15} style={open ? styles.flip : undefined} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    overflow: "hidden"
  },
  group: { paddingVertical: spacing[3], gap: spacing[2] },
  groupLine: { borderTopWidth: 1, borderTopColor: colors.border },
  head: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  headIcon: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  flex: { flex: 1 },
  note: { marginLeft: 32, marginTop: -4 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[2], paddingLeft: 32 },
  cell: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: 6, paddingRight: spacing[2] },
  cellText: { flex: 1, minWidth: 0 },
  badge: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2 },
  badgePrivate: { backgroundColor: "#ecfdf5" },
  badgeShared: { backgroundColor: "#eff6ff" },
  sharedText: { color: colors.info },
  more: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing[3]
  },
  pressed: { opacity: 0.7 },
  flip: { transform: [{ rotate: "180deg" }] }
});
