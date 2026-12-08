import {
  AirVent,
  Armchair,
  Bath,
  BedDouble,
  Bell,
  Car,
  Cctv,
  Check,
  ChevronRight,
  Coffee,
  CookingPot,
  DoorClosed,
  Droplets,
  Fan,
  Fence,
  Flame,
  Gauge,
  Home,
  Laptop,
  Lock,
  LucideIcon,
  MapPinned,
  Microwave,
  PanelTop,
  Refrigerator,
  Share2,
  ShieldCheck,
  Sofa,
  Sparkles,
  Sun,
  Tv,
  Utensils,
  WashingMachine,
  Waves,
  Wifi,
  X,
  Zap
} from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { colors, radius, shadows, spacing } from "../theme";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

/**
 * Everything inside a room or unit, said in one look: eight icon tiles for what guests ask
 * about most, and "See all" for the full list in a sheet, under the headings a guest reads in.
 *
 * Owners of apartments and houses tick kitchen, spaces, water and power, security and more, and
 * all of it lands in one flat list. The sheet sorts it into groups and shows it in full (nothing
 * is cut); the card stays the same calm height for a room with 8 amenities or 40.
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

/** What guests ask about first, in that order. The bathroom tile is added from bathPrivate. */
const KEYS: Array<{ label: string; icon: LucideIcon; test: RegExp }> = [
  { label: "Free Wi-Fi", icon: Wifi, test: /(wi.?fi|internet|fibre|fiber)/i },
  { label: "Air con", icon: AirVent, test: /air ?con/i },
  { label: "Flat TV", icon: Tv, test: /(\btv\b|television|flat screen)/i },
  { label: "Hot water", icon: Droplets, test: /(water heater|hot water|hot shower)/i },
  { label: "Kitchen", icon: CookingPot, test: /^(private kitchen|kitchenette|shared kitchen|kitchen)$/i },
  { label: "Parking", icon: Car, test: /parking/i },
  { label: "Pool", icon: Waves, test: /(pool|swimming)/i },
  { label: "Safe", icon: Lock, test: /\bsafe\b/i },
  { label: "Fridge", icon: Refrigerator, test: /(fridge|refrigerat)/i },
  { label: "Coffee maker", icon: Coffee, test: /(coffee|kettle)/i },
  { label: "Washer", icon: WashingMachine, test: /washing machine/i },
  { label: "Fan", icon: Fan, test: /\bfan\b/i },
  { label: "Desk", icon: Laptop, test: /\bdesk\b/i },
  { label: "Mosquito net", icon: ShieldCheck, test: /mosquito/i }
];

const TILE_MAX = 8;

const HOME_FEATURE_ICONS: Array<[RegExp, LucideIcon]> = [
  [/\b(stove|oven)\b/i, Flame],
  [/microwave/i, Microwave],
  [/freezer/i, Refrigerator],
  [/sink|borehole|running water|water tank/i, Droplets],
  [/\bmeter\b/i, Gauge],
  [/dining table|dishes|cutlery/i, Utensils],
  [/cupboard|wardrobe/i, DoorClosed],
  [/curtain|blinds/i, PanelTop],
  [/\b(bed|beds|mattress|mattresses)\b/i, BedDouble],
  [/sofa|couch/i, Armchair],
  [/\bfans?\b/i, Fan],
  [/solar/i, Sun],
  [/luku|generator|electricity|power/i, Zap],
  [/cctv|camera/i, Cctv],
  [/gated|fence|burglar bars/i, Fence],
  [/alarm/i, Bell],
  [/parking|garage/i, Car]
];

function tidy(label: string) {
  const s = String(label || "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export function RoomAmenities({
  items,
  bathItems = [],
  bathPrivate = "",
  presentation = "room"
}: {
  items: string[];
  bathItems?: string[];
  /** "yes" for a private bathroom, "no" for shared. */
  bathPrivate?: string;
  presentation?: "room" | "home";
}) {
  const [sheet, setSheet] = useState(false);
  const bottomInset = useSheetBottomInset(spacing[4]);
  const home = presentation === "home";
  const { width, fontScale } = useWindowDimensions();
  const twoColumns = width >= 360 && fontScale <= 1.25;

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
      { key: "other", title: home ? "Other features" : "Also in the unit", icon: Sparkles, items: other, note: null }
    ];
    return all.filter((g) => g.items.length || g.note || (g.key === "bath" && (bathPrivate === "yes" || bathPrivate === "no")));
  }, [items, bathItems, bathPrivate, home]);

  // The tiles: the bathroom (when its kind is known) after Wi-Fi and air con, then the rest in order.
  const tiles = useMemo(() => {
    if (home) return [];
    const everything = [...items.map(tidy), ...bathItems.map(tidy)].filter(Boolean);
    const found = KEYS.filter((k) => everything.some((i) => k.test.test(i))).map((k) => ({ label: k.label, icon: k.icon, badge: null as string | null }));
    if (bathPrivate === "yes" || bathPrivate === "no") {
      found.splice(Math.min(2, found.length), 0, { label: "Bathroom", icon: Bath, badge: bathPrivate === "yes" ? "Private" : "Shared" });
    }
    // A room with few of the usual amenities still shows a full row: its own first items, ticked.
    for (const label of everything) {
      if (found.length >= 4) break;
      if (!KEYS.some((k) => k.test.test(label)) && !found.some((f) => f.label === label)) found.push({ label, icon: Check, badge: null });
    }
    return found.slice(0, TILE_MAX);
  }, [items, bathItems, bathPrivate, home]);

  const total = groups.reduce((n, g) => n + g.items.length, 0);
  if (!groups.length) return null;

  return (
    <View style={home ? undefined : styles.wrap}>
      {tiles.length ? (
        <View style={styles.tiles}>
          {tiles.map((t) => {
            const TIcon = t.icon;
            return (
              <View key={t.label} style={styles.tile} accessible accessibilityLabel={t.badge ? `${t.badge} bathroom` : t.label}>
                <View style={styles.tileIcon}>
                  <TIcon color={colors.primary} size={18} strokeWidth={2} />
                  {t.badge ? (
                    <View style={[styles.tileBadge, t.badge === "Shared" && styles.tileBadgeShared]}>
                      <AppText variant="caption" weight="bold" style={[styles.tileBadgeText, t.badge === "Shared" && styles.sharedText]}>
                        {t.badge}
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <AppText variant="caption" numberOfLines={2} style={styles.tileText}>
                  {t.label}
                </AppText>
              </View>
            );
          })}
        </View>
      ) : null}

      {home || total > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={home ? "Home features" : `See all ${total} amenities`}
          onPress={() => setSheet(true)}
          style={({ pressed }) => [styles.more, home && styles.homeLink, pressed && styles.pressed]}
        >
          {home ? (
            <View style={styles.homeLinkLabel}>
              <View style={styles.homeHeadIcon}><Home color={colors.primary} size={17} /></View>
              <AppText variant="bodySmall" weight="bold" style={styles.flex}>Home features</AppText>
            </View>
          ) : (
            <AppText variant="caption" weight="bold" tone="primary">
              See all {total} {total === 1 ? "amenity" : "amenities"}
            </AppText>
          )}
          {home ? <ChevronRight size={17} color={colors.primary} /> : null}
        </Pressable>
      ) : null}

      <SheetModal visible={sheet} onRequestClose={() => setSheet(false)}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={() => setSheet(false)} accessibilityLabel="Close" />
          <View style={[styles.sheet, home && styles.homeSheet, { paddingBottom: bottomInset }]}>
            <View style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>
            <View style={styles.sheetHead}>
              {home ? <View style={styles.homeTitleIcon}><Home color={colors.primary} size={21} /></View> : null}
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold" accessibilityRole={home ? "header" : undefined}>
                  {home ? "Home features" : "Everything in this room"}
                </AppText>
                {home ? null : (
                  <AppText variant="caption" tone="soft">
                    {total} {total === 1 ? "amenity" : "amenities"}
                  </AppText>
                )}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setSheet(false)} style={styles.close} hitSlop={8}>
                <X color={colors.ink} size={18} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={home ? styles.homeGroups : undefined}>
              {groups.map((g, gi) => {
                const Icon = g.icon;
                return (
                  <View key={g.key} style={[styles.group, home ? styles.homeGroup : gi > 0 && styles.groupLine]}>
                    <View style={[styles.head, home && styles.homeGroupHead]}>
                      <View style={home ? styles.homeHeadIcon : styles.headIcon}>
                        <Icon color={colors.primary} size={home ? 17 : 14} />
                      </View>
                      <AppText variant={home ? "body" : "bodySmall"} weight="bold" style={home ? styles.flex : undefined}>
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
                      {home ? null : <View style={styles.flex} />}
                      {!home && g.items.length ? (
                        <AppText variant="caption" tone="soft">
                          {g.items.length}
                        </AppText>
                      ) : null}
                    </View>
                    {g.note ? (
                      <AppText variant="caption" weight="semiBold" tone="primary" style={home ? styles.homeNote : styles.note}>
                        {g.note}
                      </AppText>
                    ) : null}
                    {g.items.length ? (
                      home ? <HomeFeatureGrid items={g.items} GroupIcon={Icon} twoColumns={twoColumns} /> : <View style={styles.grid}>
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
            </ScrollView>
          </View>
        </View>
      </SheetModal>
    </View>
  );
}

function HomeFeatureGrid({ items, GroupIcon, twoColumns }: { items: string[]; GroupIcon: LucideIcon; twoColumns: boolean }) {
  return (
    <View style={styles.homeGrid}>
      {items.map((item) => {
        const Icon = HOME_FEATURE_ICONS.find(([pattern]) => pattern.test(item))?.[1]
          ?? KEYS.find(({ test }) => test.test(item))?.icon
          ?? GroupIcon;
        return (
          <View key={item} style={[styles.homeCell, twoColumns && styles.homeCellHalf]}>
            <View style={styles.homeItemIcon}><Icon size={15} color={colors.primary} /></View>
            <AppText variant="bodySmall" style={styles.cellText}>{item}</AppText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  homeLink: { minHeight: 48, flexDirection: "row", justifyContent: "space-between", marginHorizontal: 0, paddingHorizontal: spacing[3] },
  homeLinkLabel: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  homeSheet: { maxHeight: "91%", backgroundColor: colors.surface, paddingHorizontal: spacing[4] },
  homeTitleIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.brand[100], alignItems: "center", justifyContent: "center" },
  homeGroups: { gap: spacing[3], paddingTop: spacing[2], paddingBottom: spacing[3] },
  homeGroup: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing[3] },
  homeGroupHead: { paddingBottom: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border },
  homeHeadIcon: { width: 32, height: 32, borderRadius: radius.sm, backgroundColor: colors.brand[100], alignItems: "center", justifyContent: "center" },
  homeNote: { alignSelf: "flex-start", backgroundColor: colors.brand[50], borderRadius: radius.sm, paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  homeGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[2] },
  homeCell: { width: "100%", flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 32, paddingRight: spacing[2] },
  homeCellHalf: { width: "50%" },
  homeItemIcon: { width: 26, height: 26, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  wrap: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingTop: spacing[3],
    overflow: "hidden"
  },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },

  // Card: icon tiles, four to a row
  tiles: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[3], paddingBottom: spacing[3] },
  tile: { width: "25%", alignItems: "center", gap: 5, paddingHorizontal: 2 },
  tileIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border
  },
  tileBadge: { position: "absolute", top: -7, right: -12, borderRadius: radius.full, backgroundColor: "#dcfce7", paddingHorizontal: 5, paddingVertical: 1 },
  tileBadgeShared: { backgroundColor: "#eff6ff" },
  tileBadgeText: { fontSize: 9, lineHeight: 12, color: colors.success },
  tileText: { textAlign: "center" },
  more: {
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: -spacing[3],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: spacing[3]
  },

  // Sheet: the full list in groups
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2,6,23,0.42)" },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.white,
    paddingTop: spacing[2],
    paddingHorizontal: spacing[5],
    maxHeight: "82%",
    ...shadows.sheet
  },
  handleWrap: { alignItems: "center", paddingVertical: spacing[2] },
  handle: { width: 40, height: 4, borderRadius: radius.full, backgroundColor: colors.border },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], marginBottom: spacing[2] },
  close: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface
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
  note: { marginLeft: 32, marginTop: -4 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[2], paddingLeft: 32 },
  cell: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: 6, paddingRight: spacing[2] },
  cellText: { flex: 1, minWidth: 0 },
  badge: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2 },
  badgePrivate: { backgroundColor: "#ecfdf5" },
  badgeShared: { backgroundColor: "#eff6ff" },
  sharedText: { color: colors.info }
});
