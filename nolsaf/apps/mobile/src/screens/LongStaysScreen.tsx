import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowDownUp, Check, House, Info, KeyRound, ShieldCheck, Wallet, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";

import { RentRangeField, LoadProblem, PageLoading, AppButton, AppText, PropertyCard, SafeScreen, ScreenHeader, StateView } from "../components";
import { LongStayBar } from "../components/LongStayBar";
import { LongStayGuide } from "../components/LongStayGuide";
import { type BarChoice, topRegions } from "../properties/longStayBar";
import { isMonthlyCard } from "../properties/monthlyHome";
import { SheetModal, useSheetBottomInset } from "../components/SheetModal";
import { useAuth } from "../auth";
import { RootStackParamList } from "../navigation/types";
import { fetchPublicProperties, PropertySearchParams, PublicPropertyCard } from "../properties";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStays">;
const PAGE_SIZE = 20;
type Filters = Pick<PropertySearchParams, "region" | "rentCurrency" | "minPrice" | "maxPrice" | "minBedrooms" | "leaseMonths" | "furnishing" | "noDeposit" | "inspectedOnly" | "types" | "sort">;

const homeTypes = [
  ["HOUSE", "House"], ["APARTMENT", "Apartment"], ["CONDO", "Condo"],
  ["VILLA", "Villa"], ["TOWNHOUSE", "Townhouse"], ["BUNGALOW", "Bungalow"],
] as const;
const furnishings = [["FURNISHED", "Furnished"], ["SEMI", "Partly furnished"], ["UNFURNISHED", "Unfurnished"]] as const;
const sorts = [["newest", "Newest"], ["price_asc", "Lowest rent"], ["price_desc", "Highest rent"]] as const;

function FilterOption({ label, accessibilityLabel, selected, onPress }: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected }} onPress={onPress}
      style={[styles.filterOption, selected && styles.chipSelected]}>
      <AppText variant="caption" weight={selected ? "bold" : "medium"} tone={selected ? "primary" : "default"} style={styles.optionLabel}>{label}</AppText>
    </Pressable>
  );
}

export function LongStaysScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [sheet, setSheet] = useState<"rent" | "more" | null>(null);
  const [guide, setGuide] = useState(false);
  const [places, setPlaces] = useState<string[]>([]);
  const extras = [
    ...homeTypes.filter(([value]) => filters.types?.split(",").includes(value)).map(([, label]) => label),
    furnishings.find(([value]) => value === filters.furnishing)?.[1],
    filters.inspectedOnly ? "Checked by NoLSAF" : null,
  ].filter(Boolean).join(", ");
  const filtered = Boolean(query || extras || filters.noDeposit || filters.region || filters.rentCurrency || filters.minBedrooms || filters.leaseMonths);

  function choose(next: Partial<BarChoice>) {
    if (next.text !== undefined) {
      setDraft(next.text);
      if (!next.text) setQuery("");
    }
    setFilters((current) => {
      const updated = { ...current };
      if ("region" in next) updated.region = next.region;
      if ("beds" in next) updated.minBedrooms = next.beds;
      if ("months" in next) updated.leaseMonths = next.months;
      if ("high" in next) {
        updated.minPrice = next.low;
        updated.maxPrice = next.high;
        // An order by rent compares one currency only, so it keeps the one it has.
        updated.rentCurrency = next.currency ?? (current.sort && current.sort !== "newest" ? current.rentCurrency : undefined);
      }
      // The same filters stay the same object, so typing a place does not search again before it is finished.
      return JSON.stringify(updated) === JSON.stringify(current) ? current : updated;
    });
  }

  useEffect(() => {
    const timer = setTimeout(() => setQuery(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  return (
    <SafeScreen scroll={false} contentStyle={styles.screen}>
      <ScreenHeader title="Long stays" onBack={() => navigation.goBack()} action={token ? (
        <Pressable accessibilityRole="button" accessibilityLabel="My long stays" hitSlop={6} style={styles.mine} onPress={() => navigation.navigate("MyLongStays")}>
          <KeyRound size={16} color={colors.primary} />
          <AppText variant="label" weight="semiBold" tone="primary" maxFontSizeMultiplier={1.2}>My long stays</AppText>
        </Pressable>
      ) : undefined} />
      <View>
        <LongStayBar
          choice={{ region: filters.region, text: draft, beds: filters.minBedrooms, months: filters.leaseMonths, low: filters.minPrice, high: filters.maxPrice, currency: filters.rentCurrency }}
          places={places} onChange={choose} onRange={() => { Keyboard.dismiss(); setSheet("rent"); }} />
        {extras ? <AppText variant="caption" tone="muted" numberOfLines={2} style={styles.extras}>{extras}</AppText> : null}
      </View>
      <LongStayResults
        key={JSON.stringify([query, filters])}
        query={query}
        filters={filters}
        sortLabel={sorts.find(([value]) => value === filters.sort)?.[1] ?? "Newest"}
        onSort={() => { Keyboard.dismiss(); setSheet("more"); }}
        onGuide={() => { Keyboard.dismiss(); setGuide(true); }}
        onNoDeposit={() => setFilters((current) => ({ ...current, noDeposit: current.noDeposit ? undefined : true }))}
        onPlaces={filtered ? undefined : setPlaces}
        onReset={filtered ? () => { setDraft(""); setQuery(""); setFilters({}); } : undefined}
        onSelect={(property) => navigation.navigate("PropertyDetail", { id: property.id, slug: property.slug, title: property.title, monthly: true })}
      />
      {guide ? <LongStayGuide onClose={() => setGuide(false)} /> : null}
      {sheet ? <LongStayFiltersSheet mode={sheet} filters={filters} onClose={() => setSheet(null)}
        onApply={(next) => { Keyboard.dismiss(); setFilters(next); setSheet(null); }} /> : null}
    </SafeScreen>
  );
}

function LongStayResults({ query, filters, sortLabel, onSort, onGuide, onNoDeposit, onPlaces, onReset, onSelect }: {
  query: string;
  filters: Filters;
  sortLabel: string;
  onSort: () => void;
  onGuide: () => void;
  onNoDeposit: () => void;
  /** The whole list came: these regions have homes. */
  onPlaces?: (regions: string[]) => void;
  onReset?: () => void;
  onSelect: (property: PublicPropertyCard) => void;
}) {
  const [items, setItems] = useState<PublicPropertyCard[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    fetchPublicProperties({ rental: "long-stay", q: query, ...filters, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (!current) return;
        setItems((previous) => {
          const byId = new Map(previous.map((item) => [item.id, item]));
          for (const item of response.items.filter(isMonthlyCard)) byId.set(item.id, item);
          return [...byId.values()];
        });
        setHasMore(response.items.length > 0 && response.page * response.pageSize < response.total);
        setTotal(response.total);
        if (page === 1) onPlaces?.(topRegions(response.items));
      })
      .catch((failure: unknown) => {
        if (current) setError(failure instanceof Error ? failure.message : "Please try again.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
    // A new search mounts this list again, so onPlaces always belongs to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters, page, attempt]);

  function loadNext() {
    setLoading(true);
    setPage(page + 1);
  }

  function retry() {
    setError(null);
    setLoading(true);
    setAttempt((current) => current + 1);
  }

  return (
    <FlatList
      data={items}
      style={styles.list}
      contentContainerStyle={styles.results}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(item) => String(item.id)}
      ListHeaderComponent={(
        <View style={styles.resultHeading}>
          <AppText accessibilityRole="header" variant="bodySmall" weight="semiBold" style={styles.flex}>
            {total === null ? "Looking for homes" : `${total} ${total === 1 ? "home" : "homes"}`}
          </AppText>
          <Pressable accessibilityRole="checkbox" accessibilityLabel="Only homes without a security deposit" accessibilityState={{ checked: Boolean(filters.noDeposit) }} style={styles.order} onPress={onNoDeposit}>
            <View style={[styles.tick, filters.noDeposit && styles.tickOn]}>{filters.noDeposit ? <Check size={13} color={colors.white} strokeWidth={3} /> : null}</View>
            <AppText variant="label" weight={filters.noDeposit ? "semiBold" : "regular"} tone={filters.noDeposit ? "primary" : "muted"}>No deposit</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="What these choices mean" hitSlop={6} style={styles.info} onPress={onGuide}>
            <Info size={18} color={colors.primary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`${sortLabel} first. Order and more choices`} style={styles.order} onPress={onSort}>
            <AppText variant="label" tone="muted">{sortLabel}</AppText>
            <ArrowDownUp size={15} color={colors.primary} />
          </Pressable>
        </View>
      )}
      renderItem={({ item }) => <PropertyCard property={item} onPress={() => onSelect(item)} />}
      ListEmptyComponent={loading ? (
        <PageLoading label="Loading long stays" />
      ) : error ? (
        <LoadProblem what="Long stays" message={error} onRetry={retry} />
      ) : (
        <StateView Icon={House} title="No long stays found"
          message={onReset ? "Try a different area or broaden your filters." : "Check back for new monthly rentals."}
          actionLabel={onReset ? "Clear search and filters" : undefined} onAction={onReset} />
      )}
      ListFooterComponent={items.length ? (
        loading ? <ActivityIndicator accessibilityLabel="Loading more long stays" color={colors.primary} />
          : error ? <LoadProblem slim what="More homes" onRetry={retry} />
            : hasMore ? <AppButton title="Load more" onPress={loadNext} /> : null
      ) : null}
    />
  );
}

function LongStayFiltersSheet({ mode, filters, onClose, onApply }: {
  mode: "rent" | "more";
  filters: Filters;
  onClose: () => void;
  onApply: (values: Filters) => void;
}) {
  const [draft, setDraft] = useState(filters);
  const [minimum, setMinimum] = useState(filters.minPrice?.toString() ?? "");
  const [maximum, setMaximum] = useState(filters.maxPrice?.toString() ?? "");
  const [error, setError] = useState("");
  const bottomInset = useSheetBottomInset(16);
  const rent = mode === "rent";
  const priceSort = draft.sort === "price_asc" || draft.sort === "price_desc";
  const needsCurrency = Boolean(minimum.trim() || maximum.trim() || priceSort);
  const selectedTypes = draft.types?.split(",") ?? [];

  function chooseCurrency(currency: Filters["rentCurrency"]) {
    if (currency === draft.rentCurrency) return;
    setDraft({ ...draft, rentCurrency: currency });
    if (draft.rentCurrency) {
      setMinimum("");
      setMaximum("");
    }
    setError("");
  }

  function apply() {
    const parseBudget = (value: string) => {
      const amount = value.trim().replace(/,/g, "");
      if (!amount) return undefined;
      const expression = draft.rentCurrency === "USD" ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
      const parsed = Number(amount);
      return expression.test(amount) && Number.isFinite(parsed) ? parsed : NaN;
    };
    if (needsCurrency && !draft.rentCurrency) {
      setError("Choose TZS or USD for your budget or rent sort.");
      return;
    }
    const minPrice = parseBudget(minimum);
    const maxPrice = parseBudget(maximum);
    if (Number.isNaN(minPrice) || Number.isNaN(maxPrice) || (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice)) {
      setError("Enter a valid rent range with the lower amount first.");
      return;
    }
    onApply({ ...draft, minPrice, maxPrice });
  }

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={styles.filterIcon}>
              {rent ? <Wallet size={16} color={colors.primary} /> : <ArrowDownUp size={16} color={colors.primary} />}
            </View>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>{rent ? "Monthly rent" : "Order and more"}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.sheetClose} onPress={onClose}>
              <X size={19} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sections}>
            {!rent ? <View style={styles.panel}>
              {sorts.map(([value, label]) => {
                const selected = (draft.sort ?? "newest") === value;
                return (
                  <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                    style={[styles.sortRow, selected && styles.sortSelected]}
                    onPress={() => { setDraft({ ...draft, sort: value, ...(value !== "newest" && !draft.rentCurrency ? { rentCurrency: "TZS" as const } : {}) }); setError(""); }}>
                    <AppText variant="bodySmall" weight={selected ? "bold" : "medium"} tone={selected ? "primary" : "default"}>{label}</AppText>
                    {selected ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </View> : null}
            {rent || priceSort ? (
              <View style={styles.panel}>
                <RentRangeField low={minimum} high={maximum} currency={draft.rentCurrency} needsCurrency={priceSort} currencyOnly={!rent}
                  onLow={(text) => { setMinimum(text); setError(""); }} onHigh={(text) => { setMaximum(text); setError(""); }} onCurrency={chooseCurrency} />
              </View>
            ) : null}
            {!rent ? <>
              <View style={styles.panel}>
                <View style={styles.headingLabel}>
                  <House size={16} color={colors.primary} />
                  <AppText variant="bodySmall" weight="bold">The home</AppText>
                </View>
                <View style={styles.field}>
                  <AppText variant="label" weight="semiBold">Home type</AppText>
                  {[homeTypes.slice(0, 3), homeTypes.slice(3)].map((row) => (
                    <View style={styles.fieldRow} key={row[0][0]}>
                      {row.map(([value, label]) => <FilterOption key={value} label={label} selected={selectedTypes.includes(value)} onPress={() => {
                        const next = selectedTypes.includes(value) ? selectedTypes.filter((type) => type !== value) : [...selectedTypes, value];
                        setDraft({ ...draft, types: next.join(",") || undefined });
                      }} />)}
                    </View>
                  ))}
                </View>
                <View style={styles.field}>
                  <AppText variant="label" weight="semiBold">Furnishing</AppText>
                  <View style={styles.fieldRow}>
                    {furnishings.map(([value, label]) => <FilterOption key={value} label={label} selected={draft.furnishing === value}
                      onPress={() => setDraft({ ...draft, furnishing: draft.furnishing === value ? undefined : value })} />)}
                  </View>
                </View>
              </View>
              <View style={styles.togglePanel}>
                <View style={styles.toggleRow}>
                  <ShieldCheck size={16} color={colors.primary} />
                  <AppText variant="label" weight="semiBold" style={styles.flex}>Only homes we checked</AppText>
                  <Switch accessibilityLabel="Only homes we checked" value={!!draft.inspectedOnly}
                    onValueChange={(value) => setDraft({ ...draft, inspectedOnly: value || undefined })}
                    trackColor={{ false: colors.border, true: colors.brand[300] }} />
                </View>
              </View>
            </> : null}
          </ScrollView>
          <View style={[styles.sheetFooter, { paddingBottom: bottomInset }]}>
            {error ? <AppText accessibilityRole="alert" variant="bodySmall" tone="danger">{error}</AppText> : null}
            <View style={styles.sheetActions}>
              <AppButton title="Clear" variant="ghost" onPress={() => {
                setError("");
                if (rent) {
                  setMinimum("");
                  setMaximum("");
                  setDraft({ ...draft, rentCurrency: priceSort ? draft.rentCurrency : undefined });
                } else setDraft({ ...draft, sort: undefined, types: undefined, furnishing: undefined, inspectedOnly: undefined, rentCurrency: minimum || maximum ? draft.rentCurrency : undefined });
              }} />
              <View style={styles.flex}><AppButton title="Show homes" onPress={apply} /></View>
            </View>
          </View>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: spacing[3] },
  flex: { flex: 1, minWidth: 0 },
  mine: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm },
  extras: { marginTop: spacing[1] },
  order: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6 },
  resultHeading: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  info: { width: 32, height: 40, marginHorizontal: -spacing[2], alignItems: "center", justifyContent: "center" },
  tick: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.brand[400], alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { maxHeight: "90%", backgroundColor: colors.card, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: "hidden" },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.border },
  filterIcon: { width: 32, height: 32, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  sheetClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sections: { padding: 12, gap: 10, backgroundColor: colors.surface },
  panel: { gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  headingLabel: { flexDirection: "row", alignItems: "center", gap: 7 },
  field: { gap: 5 },
  fieldRow: { flexDirection: "row", gap: 6 },
  filterOption: { flex: 1, minWidth: 0, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, paddingVertical: 3, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  optionLabel: { textAlign: "center" },
  chipSelected: { backgroundColor: colors.brand[50], borderColor: colors.brand[200] },
  togglePanel: { paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  toggleRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 },
  sortRow: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 10, borderRadius: radius.sm },
  sortSelected: { backgroundColor: colors.brand[50] },
  sheetFooter: { gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border },
  sheetActions: { flexDirection: "row", gap: 10 },
  list: { flex: 1 },
  results: { gap: spacing[3], paddingBottom: spacing[4] }
});
