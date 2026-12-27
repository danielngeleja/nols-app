import { Building2, CarFront, Check, House, LayoutGrid, LucideIcon, ShieldCheck, WashingMachine, Waves, X } from "lucide-react-native";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import {
  countAdvancedFilters, DEFAULT_PROPERTY_FILTERS, fetchPublicProperties, filterSentence, PROPERTY_TYPES, PropertyFilters, STAY_EXTRAS, StayKind, stayQuery, withKind
} from "../properties";
import { colors, shadows, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { HomeSizePicker } from "./HomeSizePicker";
import { PriceRangeSlider } from "./PriceRangeSlider";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

const KINDS: Array<{ value: StayKind; label: string; Icon: LucideIcon }> = [
  { value: "", label: "Any stay", Icon: LayoutGrid },
  { value: "HOTELS", label: "Hotels", Icon: Building2 },
  { value: "HOMES", label: "Homes", Icon: House }
];
const EXTRA_ICONS: Record<string, LucideIcon> = { "Free parking": CarFront, Laundry: WashingMachine, Pool: Waves, "24h security": ShieldCheck };
/** Long enough that a drag or a run of taps asks once. */
const ASK_AFTER_MS = 280;

type PropertyFiltersSheetProps = {
  visible: boolean;
  value: PropertyFilters;
  region: string;
  regions: string[];
  /** What is typed in the search box, so the count is the one that will be shown. */
  query: string;
  priceMin: number;
  priceMax: number;
  priceCurrency?: string;
  /** Stays per type, to leave out types nobody has. Empty while unknown. */
  typeCounts: Record<string, number>;
  onApply: (filters: PropertyFilters, region: string) => void;
  onClose: () => void;
};

/**
 * Filters, said back as one sentence while they are chosen. Choosing homes opens
 * the bedrooms. How many places match, and how many homes of each size there are,
 * comes from the server for exactly what is chosen, so the button never guesses.
 */
export function PropertyFiltersSheet({ visible, value, region, regions, query, priceMin, priceMax, priceCurrency, typeCounts, onApply, onClose }: PropertyFiltersSheetProps) {
  const bottomInset = useSheetBottomInset(spacing[3]);
  const [draft, setDraft] = useState(value);
  const [place, setPlace] = useState(region);
  const [found, setFound] = useState<{ total: number; sizes?: Record<string, number> } | null>(null);
  const [asking, setAsking] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    if (!visible) return;
    setDraft(value);
    setPlace(region);
    setFound(null);
    // Only when it opens: what is chosen here must survive the page refreshing behind it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const turn = ++asked.current;
    setAsking(true);
    const timer = setTimeout(() => {
      fetchPublicProperties({ ...stayQuery(draft, place, query), sizes: 1, page: 1, pageSize: 1 })
        .then((answer) => { if (turn === asked.current) setFound({ total: answer.total ?? 0, sizes: answer.sizes }); })
        .catch(() => { if (turn === asked.current) setFound(null); })
        .finally(() => { if (turn === asked.current) setAsking(false); });
    }, ASK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, place, query, visible]);

  const homes = draft.kind === "HOMES";
  const known = Object.keys(typeCounts).length > 0;
  const types = PROPERTY_TYPES.filter((type) => type.kind === draft.kind && (!known || typeCounts[type.value] > 0 || draft.types.includes(type.value)));
  const nouns = homes ? ["home", "homes"] : ["stay", "stays"];
  const title = !found ? (asking ? "Counting" : `Show ${nouns[1]}`) : found.total === 0 ? `No ${nouns[1]} match` : `Show ${found.total} ${nouns[found.total === 1 ? 0 : 1]}`;
  const toggle = (list: string[], item: string) => list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  return (
    <SheetModal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Close filters" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: bottomInset }]}>
          <View style={styles.header}>
            <View style={styles.flex}>
              <AppText variant="caption" tone="muted">Looking for</AppText>
              <AppText accessibilityRole="header" accessibilityLiveRegion="polite" variant="titleSm" weight="bold" style={styles.sentence}>
                {filterSentence(draft, place)}
              </AppText>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
              <X color={colors.ink} size={19} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.body} contentContainerStyle={styles.bodyInner}>
            <Part title="Where">
              <Slide>
                {["", ...regions].map((name) => <Choice key={name} label={name || "Anywhere"} on={place === name} onPress={() => setPlace(name)} />)}
              </Slide>
            </Part>

            <Part title="What kind">
              <View style={styles.kinds}>
                {KINDS.map(({ value: kind, label, Icon }, index) => {
                  const on = draft.kind === kind;
                  return (
                    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setDraft((c) => withKind(c, kind))}
                      style={[styles.kind, index > 0 && styles.kindNext, on && styles.kindOn]}>
                      <Icon color={on ? colors.white : colors.primary} size={18} />
                      <AppText variant="bodySmall" weight="semiBold" tone={on ? "inverse" : "default"} numberOfLines={1}>{label}</AppText>
                    </Pressable>
                  );
                })}
              </View>
              {draft.kind && types.length > 1 ? (
                <Slide>
                  {types.map((type) => <Choice key={type.value} label={type.label} on={draft.types.includes(type.value)} onPress={() => setDraft((c) => ({ ...c, types: toggle(c.types, type.value) }))} />)}
                </Slide>
              ) : null}
            </Part>

            {homes ? (
              <Part title="Bedrooms">
                <HomeSizePicker value={draft.bedrooms} sizes={found?.sizes} onChange={(bedrooms) => setDraft((c) => ({ ...c, bedrooms }))} />
              </Part>
            ) : null}

            {priceMax > priceMin ? (
              <Part title="Price for a night">
                <PriceRangeSlider
                  min={priceMin}
                  max={priceMax}
                  valueMin={draft.minPrice ? Number(draft.minPrice) : priceMin}
                  valueMax={draft.maxPrice ? Number(draft.maxPrice) : priceMax}
                  currency={priceCurrency}
                  onChange={(lo, hi) => setDraft((c) => ({ ...c, minPrice: lo <= priceMin ? "" : String(lo), maxPrice: hi >= priceMax ? "" : String(hi) }))}
                />
              </Part>
            ) : null}

            <Part title="Must have" last>
              <View style={styles.extras}>
                {STAY_EXTRAS.map(({ tag, label }) => {
                  const on = draft.extras.includes(tag), Icon = EXTRA_ICONS[tag];
                  return (
                    <Pressable key={tag} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }}
                      onPress={() => setDraft((c) => ({ ...c, extras: toggle(c.extras, tag) }))} style={styles.extra}>
                      <View style={[styles.extraIcon, on && styles.extraIconOn]}>
                        <Icon color={on ? colors.white : colors.primary} size={19} />
                        {on ? <View style={styles.tick}><Check color={colors.primary} size={10} strokeWidth={3.5} /></View> : null}
                      </View>
                      <AppText variant="caption" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1}>{label}</AppText>
                    </Pressable>
                  );
                })}
              </View>
            </Part>
          </ScrollView>

          <View style={styles.footer}>
            {countAdvancedFilters(draft) || place ? (
              <Pressable accessibilityRole="button" onPress={() => { setDraft({ ...DEFAULT_PROPERTY_FILTERS, sort: draft.sort }); setPlace(""); }} style={styles.clear}>
                <AppText variant="bodySmall" weight="semiBold" tone="primary">Clear</AppText>
              </Pressable>
            ) : null}
            <AppButton title={title} disabled={found?.total === 0} onPress={() => onApply(draft, place)} style={styles.show} />
          </View>
        </View>
      </View>
    </SheetModal>
  );
}

function Part({ title, last, children }: { title: string; last?: boolean; children: ReactNode }) {
  return (
    <View style={[styles.part, last && styles.partLast]}>
      <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
      {children}
    </View>
  );
}

/** One line that slides, reaching both edges of the sheet. */
function Slide({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.slide} contentContainerStyle={styles.slideInner}>
      {children}
    </ScrollView>
  );
}

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.choice, on && styles.choiceOn]}>
      <AppText variant="bodySmall" weight={on ? "semiBold" : "medium"} tone={on ? "primary" : "muted"} numberOfLines={1}>{label}</AppText>
    </Pressable>
  );
}

const LINE = "#dcebe6";

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(1,42,38,0.45)" },
  sheet: { maxHeight: "92%", borderTopLeftRadius: 14, borderTopRightRadius: 14, backgroundColor: colors.white, paddingTop: spacing[3], paddingHorizontal: spacing[4], ...shadows.sheet },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3], paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  sentence: { color: colors.primaryDark },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginRight: -spacing[2], marginTop: -spacing[1] },
  body: { flexGrow: 0, marginHorizontal: -spacing[4] },
  bodyInner: { paddingHorizontal: spacing[4] },
  part: { gap: 8, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: "#edf3f1" },
  partLast: { borderBottomWidth: 0 },
  slide: { marginHorizontal: -spacing[4], flexGrow: 0 },
  slideInner: { gap: spacing[2], paddingHorizontal: spacing[4] },
  choice: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderColor: LINE, borderRadius: 8, backgroundColor: colors.white },
  choiceOn: { borderColor: colors.primary, backgroundColor: "#e3f3ed" },
  kinds: { flexDirection: "row", overflow: "hidden", borderWidth: 1, borderColor: "#a9cfc3", borderRadius: 8 },
  kind: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 6 },
  kindNext: { borderLeftWidth: 1, borderLeftColor: "#a9cfc3" },
  kindOn: { backgroundColor: colors.primary },
  extras: { flexDirection: "row" },
  extra: { flex: 1, minWidth: 0, alignItems: "center", gap: 5 },
  extraIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#e9f5f1" },
  extraIconOn: { backgroundColor: colors.primary },
  tick: { position: "absolute", top: -4, right: -4, width: 17, height: 17, alignItems: "center", justifyContent: "center", borderRadius: 9, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.white },
  footer: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingTop: spacing[3], borderTopWidth: 1, borderTopColor: LINE },
  clear: { minHeight: 52, justifyContent: "center", paddingHorizontal: spacing[3] },
  show: { flex: 1, borderRadius: 8 }
});
