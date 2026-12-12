import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowDownUp, Check, House, KeyRound, Search, ShieldCheck, SlidersHorizontal, Wallet, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";

import { AppButton, AppText, PropertyCard, SafeScreen, ScreenHeader, StateView } from "../components";
import { SheetModal, useSheetBottomInset } from "../components/SheetModal";
import { useAuth } from "../auth";
import { RootStackParamList } from "../navigation/types";
import { fetchPublicProperties, PropertySearchParams, PublicPropertyCard } from "../properties";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStays">;
const PAGE_SIZE = 20;
type Filters = Pick<PropertySearchParams, "rentCurrency" | "minPrice" | "maxPrice" | "minBedrooms" | "leaseMonths" | "furnishing" | "noDeposit" | "inspectedOnly" | "types" | "sort">;

const homeTypes = [
  ["HOUSE", "House"], ["APARTMENT", "Apartment"], ["CONDO", "Condo"],
  ["VILLA", "Villa"], ["TOWNHOUSE", "Townhouse"], ["BUNGALOW", "Bungalow"],
] as const;
const furnishings = [["FURNISHED", "Furnished"], ["SEMI", "Partly furnished"], ["UNFURNISHED", "Unfurnished"]] as const;
const sorts = [["newest", "Newest"], ["price_asc", "Lowest rent"], ["price_desc", "Highest rent"]] as const;

function FilterOption({ label, accessibilityLabel, selected, onPress, segment = false }: {
  label: string;
  accessibilityLabel?: string;
  selected: boolean;
  onPress: () => void;
  segment?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected }} onPress={onPress}
      style={[styles.filterOption, segment && styles.segmentOption, selected && (segment ? styles.segmentSelected : styles.chipSelected)]}>
      <AppText variant="caption" weight={selected ? "bold" : "medium"} tone={selected ? "primary" : "default"} style={styles.optionLabel}>{label}</AppText>
    </Pressable>
  );
}

export function LongStaysScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [sheet, setSheet] = useState<"filters" | "sort" | null>(null);
  const sortLabel = sorts.find(([value]) => value === filters.sort)?.[1] ?? "Newest";
  const filterCount = [
    filters.rentCurrency || filters.minPrice !== undefined || filters.maxPrice !== undefined,
    filters.minBedrooms, filters.leaseMonths, filters.furnishing, filters.types, filters.noDeposit, filters.inspectedOnly,
  ].filter(Boolean).length;
  const activeFilters = [
    filters.rentCurrency,
    filters.minBedrooms ? `${filters.minBedrooms}+ bedrooms` : null,
    filters.leaseMonths ? `${filters.leaseMonths}-month lease` : null,
    furnishings.find(([value]) => value === filters.furnishing)?.[1],
    ...homeTypes.filter(([value]) => filters.types?.split(",").includes(value)).map(([, label]) => label),
    filters.noDeposit ? "No security deposit" : null,
  ].filter(Boolean).join(" · ");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  return (
    <SafeScreen scroll={false} contentStyle={styles.screen}>
      <ScreenHeader title="Long stays" onBack={() => navigation.goBack()} action={token ? (
        <Pressable accessibilityRole="button" style={styles.control} onPress={() => navigation.navigate("MyLongStays")}>
          <KeyRound size={15} color={colors.primary} />
          <AppText variant="bodySmall" tone="primary" weight="semiBold">My long stays</AppText>
        </Pressable>
      ) : undefined} />
      <View style={styles.discovery}>
        <View style={styles.intro}>
          <House size={20} color={colors.primary} />
          <AppText variant="titleSm" weight="bold">Find a home to rent</AppText>
        </View>
        <View style={styles.search}>
          <Search size={19} color={colors.primary} />
          <TextInput
            style={styles.input}
            accessibilityLabel="Search long stays by area or name"
            placeholder="Search by area or name"
            placeholderTextColor={colors.softText}
            value={draft}
            onChangeText={setDraft}
            returnKeyType="search"
            onSubmitEditing={() => setQuery(draft.trim())}
          />
          {draft ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}
            onPress={() => { setDraft(""); setQuery(""); }}><X size={17} color={colors.mutedText} /></Pressable> : null}
        </View>
      </View>
      <View style={styles.controls}>
        <Pressable accessibilityRole="button" style={[styles.control, filterCount > 0 && styles.chipSelected]}
          onPress={() => { Keyboard.dismiss(); setSheet("filters"); }}>
          <SlidersHorizontal size={15} color={colors.primary} />
          <AppText variant="bodySmall" weight="semiBold">Filters{filterCount ? ` (${filterCount})` : ""}</AppText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: !!filters.inspectedOnly }}
          style={[styles.control, filters.inspectedOnly && styles.chipSelected]}
          onPress={() => setFilters((current) => ({ ...current, inspectedOnly: current.inspectedOnly ? undefined : true }))}>
          <ShieldCheck size={16} color={colors.primary} />
          <AppText variant="bodySmall">Inspected</AppText>
        </Pressable>
      </View>
      {activeFilters ? <AppText variant="caption" tone="muted" numberOfLines={2}>{activeFilters}</AppText> : null}
      <LongStayResults
        key={JSON.stringify([query, filters])}
        query={query}
        filters={filters}
        sortLabel={sortLabel}
        onSort={() => { Keyboard.dismiss(); setSheet("sort"); }}
        onReset={query || filterCount ? () => { setDraft(""); setQuery(""); setFilters({}); } : undefined}
        onSelect={(property) => navigation.navigate("PropertyDetail", { id: property.id, slug: property.slug, title: property.title })}
      />
      {sheet ? <LongStayFiltersSheet mode={sheet} filters={filters} onClose={() => setSheet(null)}
        onApply={(next) => { Keyboard.dismiss(); setFilters(next); setSheet(null); }} /> : null}
    </SafeScreen>
  );
}

function LongStayResults({ query, filters, sortLabel, onSort, onReset, onSelect }: {
  query: string;
  filters: Filters;
  sortLabel: string;
  onSort: () => void;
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
        if (response.items.some((item) => item.rentalMode !== "LONG_STAY")) {
          throw new Error("Long stays aren’t available right now.");
        }
        setItems((previous) => {
          const byId = new Map(previous.map((item) => [item.id, item]));
          for (const item of response.items) byId.set(item.id, item);
          return [...byId.values()];
        });
        setHasMore(response.items.length > 0 && response.page * response.pageSize < response.total);
        setTotal(response.total);
      })
      .catch((failure: unknown) => {
        if (current) setError(failure instanceof Error ? failure.message : "Please try again.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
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
          <AppText accessibilityRole="header" variant="body" weight="bold" style={styles.flex}>
            {total === null ? "Monthly rentals" : `${total} ${total === 1 ? "home" : "homes"}`}
          </AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={`Sort by ${sortLabel}`} style={styles.control} onPress={onSort}>
            <ArrowDownUp size={14} color={colors.primary} />
            <AppText variant="bodySmall" weight="medium">{sortLabel}</AppText>
          </Pressable>
        </View>
      )}
      renderItem={({ item }) => <PropertyCard property={item} onPress={() => onSelect(item)} />}
      ListEmptyComponent={loading ? (
        <ActivityIndicator accessibilityLabel="Loading long stays" color={colors.primary} />
      ) : error ? (
        <StateView title="Could not load long stays" message={error} actionLabel="Try again" onAction={retry} />
      ) : (
        <StateView title="No long stays found"
          message={onReset ? "Try a different area or broaden your filters." : "Check back for new monthly rentals."}
          actionLabel={onReset ? "Clear search and filters" : undefined} onAction={onReset} />
      )}
      ListFooterComponent={items.length ? (
        loading ? <ActivityIndicator accessibilityLabel="Loading more long stays" color={colors.primary} />
          : error ? <View style={styles.footer}><AppText tone="muted">{error}</AppText><AppButton title="Try again" onPress={retry} /></View>
            : hasMore ? <AppButton title="Load more" onPress={loadNext} /> : null
      ) : null}
    />
  );
}

function LongStayFiltersSheet({ mode, filters, onClose, onApply }: {
  mode: "filters" | "sort";
  filters: Filters;
  onClose: () => void;
  onApply: (values: Filters) => void;
}) {
  const [draft, setDraft] = useState(filters);
  const [minimum, setMinimum] = useState(filters.minPrice?.toString() ?? "");
  const [maximum, setMaximum] = useState(filters.maxPrice?.toString() ?? "");
  const [error, setError] = useState("");
  const bottomInset = useSheetBottomInset(16);
  const sorting = mode === "sort";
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
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close filters" onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={styles.filterIcon}>
              {sorting ? <ArrowDownUp size={16} color={colors.primary} /> : <SlidersHorizontal size={16} color={colors.primary} />}
            </View>
            <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>{sorting ? "Sort homes" : "Filters"}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.sheetClose} onPress={onClose}>
              <X size={19} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sections}>
            {sorting ? <View style={styles.panel}>
              {sorts.map(([value, label]) => {
                const selected = (draft.sort ?? "newest") === value;
                return (
                  <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                    style={[styles.sortRow, selected && styles.sortSelected]}
                    onPress={() => { setDraft({ ...draft, sort: value }); setError(""); }}>
                    <AppText variant="bodySmall" weight={selected ? "bold" : "medium"} tone={selected ? "primary" : "default"}>{label}</AppText>
                    {selected ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </View> : null}
            {!sorting || needsCurrency ? (
              <View style={[styles.panel, styles.budgetPanel]}>
                <View style={styles.fieldHeading}>
                  <View style={styles.headingLabel}>
                    <Wallet size={15} color={colors.primary} />
                    <AppText variant="bodySmall" weight="bold">{sorting ? "Rent currency" : "Monthly rent"}</AppText>
                  </View>
                  <View style={[styles.segment, styles.currencySegment]} accessibilityLabel="Rent currency">
                    {!priceSort ? <FilterOption segment label="Any" accessibilityLabel="Any currency" selected={!draft.rentCurrency} onPress={() => chooseCurrency(undefined)} /> : null}
                    {(["TZS", "USD"] as const).map((value) => <FilterOption segment key={value} label={value} selected={draft.rentCurrency === value}
                      onPress={() => chooseCurrency(value)} />)}
                  </View>
                </View>
                {!sorting ? <View style={styles.fieldRow}>
                  <View style={styles.amountField}>
                    <AppText variant="caption" tone="muted">Minimum</AppText>
                    <TextInput accessibilityLabel="Minimum monthly rent" placeholder="Any amount" placeholderTextColor={colors.softText}
                      keyboardType="decimal-pad" value={minimum} onChangeText={setMinimum} maxLength={16} style={styles.amountInput} />
                  </View>
                  <View style={styles.amountField}>
                    <AppText variant="caption" tone="muted">Maximum</AppText>
                    <TextInput accessibilityLabel="Maximum monthly rent" placeholder="Any amount" placeholderTextColor={colors.softText}
                      keyboardType="decimal-pad" value={maximum} onChangeText={setMaximum} maxLength={16} style={styles.amountInput} />
                  </View>
                </View> : null}
              </View>
            ) : null}
            {!sorting ? <>
              <View style={styles.panel}>
                <View style={styles.headingLabel}>
                  <House size={16} color={colors.primary} />
                  <AppText variant="bodySmall" weight="bold">Home preferences</AppText>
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
                  <AppText variant="label" weight="semiBold">Bedrooms</AppText>
                  <View style={styles.segment}>
                    {[1, 2, 3, 4, 5].map((value) => <FilterOption segment key={value} label={`${value}+`} accessibilityLabel={`${value} or more bedrooms`}
                      selected={draft.minBedrooms === value} onPress={() => setDraft({ ...draft, minBedrooms: draft.minBedrooms === value ? undefined : value })} />)}
                  </View>
                </View>
                <View style={styles.field}>
                  <AppText variant="label" weight="semiBold">Lease length</AppText>
                  <View style={styles.segment}>
                    {[3, 6, 12, 24].map((value) => <FilterOption segment key={value} label={`${value} mo`} accessibilityLabel={`${value} months`}
                      selected={draft.leaseMonths === value} onPress={() => setDraft({ ...draft, leaseMonths: draft.leaseMonths === value ? undefined : value })} />)}
                  </View>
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
                  <AppText variant="label" weight="semiBold" style={styles.flex}>Inspected homes only</AppText>
                  <Switch accessibilityLabel="Inspected homes only" value={!!draft.inspectedOnly}
                    onValueChange={(value) => setDraft({ ...draft, inspectedOnly: value })}
                    trackColor={{ false: colors.border, true: colors.brand[300] }} />
                </View>
                <View style={[styles.toggleRow, styles.toggleDivider]}>
                  <Wallet size={16} color={colors.primary} />
                  <AppText variant="label" weight="semiBold" style={styles.flex}>No security deposit</AppText>
                  <Switch accessibilityLabel="No security deposit" value={!!draft.noDeposit}
                    onValueChange={(value) => setDraft({ ...draft, noDeposit: value })}
                    trackColor={{ false: colors.border, true: colors.brand[300] }} />
                </View>
              </View>
            </> : null}
          </ScrollView>
          <View style={[styles.sheetFooter, { paddingBottom: bottomInset }]}>
            {error ? <AppText accessibilityRole="alert" variant="bodySmall" tone="danger">{error}</AppText> : null}
            <View style={styles.sheetActions}>
              {!sorting ? <AppButton title="Reset" variant="ghost" onPress={() => {
                setDraft({}); setMinimum(""); setMaximum(""); setError("");
              }} /> : null}
              <View style={styles.flex}><AppButton title={sorting ? "Apply sort" : "Show homes"} onPress={apply} /></View>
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
  discovery: { backgroundColor: colors.brand[50], padding: 12, gap: 10, borderRadius: radius.lg },
  intro: { flexDirection: "row", alignItems: "center", gap: 8 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    minHeight: 48,
    paddingHorizontal: spacing[3],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card
  },
  input: { flex: 1, minWidth: 0, minHeight: 46, color: colors.ink, fontSize: 15, fontFamily: fonts.regular },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  control: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 42, gap: 6, paddingHorizontal: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  resultHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12, 28, 34, 0.42)" },
  sheet: { maxHeight: "90%", backgroundColor: colors.card, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: "hidden" },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.border },
  filterIcon: { width: 32, height: 32, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  sheetClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sections: { padding: 12, gap: 10, backgroundColor: colors.surface },
  panel: { gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  budgetPanel: { borderColor: colors.brand[100], backgroundColor: colors.brand[50] },
  fieldHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 },
  headingLabel: { flexDirection: "row", alignItems: "center", gap: 7 },
  field: { gap: 5 },
  fieldRow: { flexDirection: "row", gap: 6 },
  filterOption: { flex: 1, minWidth: 0, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, paddingVertical: 3, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  optionLabel: { textAlign: "center" },
  segment: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 2, gap: 2 },
  currencySegment: { minWidth: 132, backgroundColor: colors.card, borderColor: colors.brand[100] },
  segmentOption: { borderColor: "transparent", backgroundColor: "transparent" },
  segmentSelected: { borderColor: colors.brand[200], backgroundColor: colors.brand[100] },
  chipSelected: { backgroundColor: colors.brand[50], borderColor: colors.brand[200] },
  amountField: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.card, borderRadius: radius.sm, paddingTop: 6, paddingHorizontal: 9 },
  amountInput: { minHeight: 40, paddingHorizontal: 0, color: colors.ink, fontSize: 14, fontFamily: fonts.medium },
  togglePanel: { paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  toggleRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 },
  toggleDivider: { borderTopWidth: 1, borderColor: colors.border },
  sortRow: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 10, borderRadius: radius.sm },
  sortSelected: { backgroundColor: colors.brand[50] },
  sheetFooter: { gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border },
  sheetActions: { flexDirection: "row", gap: 10 },
  list: { flex: 1 },
  results: { gap: spacing[3], paddingBottom: spacing[4] },
  footer: { gap: spacing[2] }
});
