import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronDown, ArrowLeft, SearchX, ShieldCheck } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dimensions, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import {
  StayTabs,
  StaySearchLine,
  StateView,
  LoadProblem,
  PageLoading,
  AppStack,
  AppText,
  CurrencySelector,
  GuestBottomNav,
  OptionPickerSheet,
  PropertyFiltersSheet,
  PropertyRail
} from "../components";
import { PendingBookingsCart } from "../components/PendingBookingsCart";
import { CalendarRangeSheet } from "../components/CalendarRangeSheet";
import { NewHere } from "../components/near/NewHere";
import { SectionLine } from "../components/SectionLine";
import { TANZANIA_REGIONS as REGIONS } from "../data/destinations";
import { RootStackParamList } from "../navigation/types";
import {
  applyStayWords, countAdvancedFilters, DEFAULT_PROPERTY_FILTERS, fetchPropertiesAvailability, fetchPublicProperties, filterSentence, kindOfType,
  PropertyFilters, PublicPropertyCard, readStayWords, SORT_OPTIONS, stayQuery, tabOf, useSavedProperties, withTab
} from "../properties";
import { stayNote } from "../properties/cardWords";
import { barDay, barNights } from "../properties/stayBar";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "VerifiedStays">;

const FEATURED_COUNT = 8;
const COLUMNS_PER_ROW = 5;

function chunk<T>(list: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) {
    rows.push(list.slice(i, i + size));
  }
  return rows;
}

const REGION_OPTIONS = [{ value: "", label: "Anywhere" }, ...REGIONS.map((region) => ({ value: region, label: region }))];
type StayPicker = "region" | "date" | "sort";

function abbreviateAmount(n: number): string {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1_000) return `${Number((n / 1_000).toFixed(n % 1000 ? 1 : 0))}k`;
  return String(Math.round(n));
}

export function VerifiedStaysScreen({ navigation, route }: Props) {
  const isFocused = useIsFocused();
  const { width, fontScale } = useWindowDimensions();
  const screen = Dimensions.get("screen");
  const landscape = screen.width > screen.height && width >= 560;
  const compact = landscape || screen.height < 700 || fontScale >= 1.35;
  const edge = landscape || compact ? spacing[3] : spacing[4];
  const sidebarWidth = Math.min(340, Math.max(240, width * 0.34));
  const { status, token } = useAuth();
  const { savedIds, toggleSave } = useSavedProperties(token);
  const [items, setItems] = useState<PublicPropertyCard[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [region, setRegion] = useState(route.params?.region ?? "");
  const [dates, setDates] = useState<{ checkIn: string; checkOut: string } | null>(null);
  /** The dates the results were already narrowed to, when a size was asked for with them. */
  const [checkedFor, setCheckedFor] = useState<typeof dates>(null);
  const [picker, setPicker] = useState<StayPicker | null>(null);
  const [rooms, setRooms] = useState<Record<number, { left: number | null; total: number | null }>>({});
  const [filters, setFilters] = useState<PropertyFilters>(
    route.params?.propertyType ? { ...DEFAULT_PROPERTY_FILTERS, kind: kindOfType(route.params.propertyType), types: [route.params.propertyType] } : DEFAULT_PROPERTY_FILTERS
  );
  const [filtersVisible, setFiltersVisible] = useState(false);
  /** The line is open for typing. */
  const [searching, setSearching] = useState(false);
  const newest = useRef(0);
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(0);
  const [priceCurrency, setPriceCurrency] = useState("");
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>({});
  const [systemCommission, setSystemCommission] = useState(0);

  useEffect(() => {
    fetchSystemCommission().then(setSystemCommission).catch(() => setSystemCommission(0));
  }, []);

  // Dates search again only when a size is asked for, chosen or typed.
  const sized = Boolean(filters.bedrooms) || readStayWords(query, REGIONS) != null;
  const sizedDates = sized ? dates : null;

  const runSearch = useCallback(
    async () => {
      // "3 bedroom in Dar es Salaam" is searched the way it is meant while it is still being typed.
      const words = readStayWords(query, REGIONS);
      const asked = words ? applyStayWords(words, filters, region) : { filters, region, query };
      const turn = ++newest.current;
      // With a size chosen, free rooms of another size would mislead, so the list itself leaves the full ones out.
      const narrowed = asked.filters.kind === "HOMES" && asked.filters.bedrooms ? sizedDates : null;
      setLoading(true);
      setError(null);
      try {
        const response = await fetchPublicProperties({
          ...stayQuery(asked.filters, asked.region, asked.query),
          ...narrowed,
          page: 1,
          pageSize: 50
        });
        if (turn !== newest.current) return;
        setItems(response.items || []);
        setTotal(response.total || 0);
        setCheckedFor(narrowed);
      } catch (e) {
        if (turn !== newest.current) return;
        setError(e instanceof Error ? e.message : "Failed to load verified stays.");
        setItems([]);
        setTotal(0);
      } finally {
        if (turn === newest.current) setLoading(false);
      }
    },
    [query, region, filters, sizedDates]
  );

  // Auto search whenever filters change. Typing is debounced; the initial mount
  // and region taps run immediately.
  useEffect(() => {
    const delay = query.trim() ? 350 : 0;
    const handle = setTimeout(() => {
      void runSearch();
    }, delay);
    return () => clearTimeout(handle);
  }, [runSearch, query]);

  // With dates chosen, ask what is free for every night and show it on the cards.
  useEffect(() => {
    setRooms({});
    const ids = items.filter((item) => item.matchedBedrooms == null).map((item) => item.id);
    if (!dates || !ids.length) return;
    let cancelled = false;
    fetchPropertiesAvailability(ids, dates.checkIn, dates.checkOut)
      .then((res) => {
        if (!cancelled) setRooms(Object.fromEntries(res.items.map((item) => [item.id, { left: item.roomsAvailable, total: item.totalRooms }])));
      })
      .catch(() => {
        // The cards then say nothing about these dates.
      });
    return () => { cancelled = true; };
  }, [items, dates]);

  // Derive the price slider bounds and currency from the real data. Recompute
  // only while no price filter is active so the bounds stay stable while dragging.
  useEffect(() => {
    if (filters.minPrice || filters.maxPrice || filters.bedrooms || filters.extras.length || query.trim()) return;
    const prices = items.map((i) => i.basePrice).filter((p): p is number => typeof p === "number" && p > 0);
    if (prices.length === 0) return;
    setPriceCurrency(items.find((i) => i.currency)?.currency || "TZS");
    setPriceMin(Math.min(...prices));
    setPriceMax(Math.max(...prices));
    // Read when new results arrive; the filters are the ones those results came from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Which types exist at all, so the filters leave out the ones nobody has.
  // Only the whole unfiltered list can say that.
  useEffect(() => {
    if (countAdvancedFilters(filters) || region || query.trim() || !items.length || items.length < total) return;
    const counts: Record<string, number> = {};
    items.forEach((i) => {
      const t = String(i.type || "").toUpperCase();
      if (t) counts[t] = (counts[t] || 0) + 1;
    });
    setTypeCounts(counts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  function openProperty(property: PublicPropertyCard) {
    navigation.navigate("PropertyDetail", { id: property.id, slug: property.slug, title: property.title, ...dates });
  }

  function openPicker(next: StayPicker) {
    Keyboard.dismiss();
    setPicker(next);
  }

  function openFilters() {
    Keyboard.dismiss();
    takeTypedWords();
    setFiltersVisible(true);
  }

  function finishSearch() {
    Keyboard.dismiss();
    takeTypedWords();
    setSearching(false);
  }

  /** Turns what was typed into choices: "3 bedroom in Arusha" becomes that size and that region. */
  function takeTypedWords() {
    const words = readStayWords(query, REGIONS);
    if (!words) return;
    const next = applyStayWords(words, filters, region);
    setFilters(next.filters);
    setRegion(next.region);
    setQuery(next.query);
  }

  function clearAll() {
    setSearching(false);
    setQuery("");
    setRegion("");
    setDates(null);
    setFilters(DEFAULT_PROPERTY_FILTERS);
  }

  const advancedCount = countAdvancedFilters(filters);
  const sortLabel = SORT_OPTIONS.find((s) => s.value === filters.sort)?.label ?? "Newest";
  const dateLabel = dates ? `${barDay(dates.checkIn)} to ${barDay(dates.checkOut)}` : "Any date";
  const hasFilters = Boolean(query.trim() || region || dates || advancedCount || filters.sort !== "newest");

  const looking = filterSentence(filters, region);
  const priceLabel = filters.minPrice || filters.maxPrice
    ? `${abbreviateAmount(filters.minPrice ? Number(filters.minPrice) : priceMin)} to ${abbreviateAmount(filters.maxPrice ? Number(filters.maxPrice) : priceMax)}${filters.maxPrice ? "" : "+"}${priceCurrency ? ` ${priceCurrency}` : ""}`
    : "";

  // With dates chosen, each card says what is free for them.
  const nights = dates ? barNights(dates.checkIn, dates.checkOut) : 0;
  const decoratedItems = !dates ? items : items.map((p) => {
    if (p.matchedBedrooms != null) return checkedFor === dates ? { ...p, stayNote: stayNote(1, 1, nights) } : p;
    const answer = rooms[p.id];
    return answer ? { ...p, stayNote: stayNote(answer.left, answer.total, nights) } : p;
  });

  // Motion lives only in a small featured strip, and only on the calm All view.
  const featured = !compact && !hasFilters && decoratedItems.length > 4 ? decoratedItems.slice(0, FEATURED_COUNT) : [];

  // The full inventory is laid out as compact rows of up to five tiles. Each row
  // slides by hand only (no auto rotation) to keep things calm and save space.
  const rows = chunk(decoratedItems, COLUMNS_PER_ROW);

  const header = (
    <AppStack gap={3}>
      <View style={styles.topRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <ArrowLeft color={colors.ink} size={19} />
        </Pressable>
        <View style={styles.headerTitle}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">Stays</AppText>
          <View style={styles.verification}>
            <ShieldCheck size={13} color={colors.primary} />
            <AppText variant="caption" tone="muted" style={styles.verificationText}>Checked by NoLSAF</AppText>
          </View>
        </View>
        <View style={styles.headerActions}>
          <CurrencySelector inline />
          {status === "authenticated" && isFocused ? <PendingBookingsCart inline /> : null}
        </View>
      </View>

      <StaySearchLine
        open={searching}
        onOpen={() => setSearching(true)}
        onDone={finishSearch}
        query={query}
        onQuery={setQuery}
        title={query.trim() ? `“${query.trim()}”` : `${looking}${region ? "" : ", anywhere"}`}
        detail={[query.trim() && (region || advancedCount) ? looking : "", dateLabel, priceLabel].filter(Boolean).join(" · ")}
        region={region}
        date={dateLabel}
        onRegion={() => openPicker("region")}
        onDate={() => openPicker("date")}
        filterCount={advancedCount}
        onFilters={openFilters}
      />

      <StayTabs value={tabOf(filters)} onChange={(tab) => setFilters((now) => withTab(now, tab))} edge={edge} />

      <NewHere dates={dates} />

      <View style={styles.resultsBar}>
        <AppText accessibilityRole="header" accessibilityLiveRegion="polite" variant="label" tone="muted" style={styles.resultsLabel}>
          {loading && items.length ? "Searching" : loading || error ? "" : `${total} ${total === 1 ? "stay" : "stays"}`}
        </AppText>
        {hasFilters ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search and filters" onPress={clearAll} style={styles.word}>
            <AppText variant="label" weight="semiBold" tone="primary">Clear</AppText>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`Sort, ${sortLabel}`} onPress={() => openPicker("sort")} style={styles.word}>
          <AppText variant="label" weight="semiBold" tone="primary">{sortLabel}</AppText>
          <ChevronDown color={colors.primary} size={15} />
        </Pressable>
      </View>

      {featured.length > 0 ? (
        <AppStack gap={2}>
          <AppText accessibilityRole="header" variant="bodySmall" weight="bold">Featured stays</AppText>
          <PropertyRail edge={edge} items={featured} onCardPress={openProperty} systemCommission={systemCommission}
            savedIds={savedIds} onToggleSave={status === "authenticated" ? (property) => toggleSave(property.id) : undefined} />
          <View style={styles.between}><SectionLine title="All stays" edge={edge} /></View>
        </AppStack>
      ) : null}
    </AppStack>
  );

  const empty =
    loading ? (
      <View style={styles.loading}>
        <PageLoading label="Loading verified stays" />
      </View>
    ) : error ? (
      <LoadProblem what="Stays" message={error} onRetry={() => runSearch()} />
    ) : (
      <StateView
        Icon={SearchX}
        title="No stays found"
        message={hasFilters ? "Try another place, or clear the search." : "Please check back soon."}
        actionLabel={hasFilters ? "Clear search" : undefined}
        onAction={hasFilters ? clearAll : undefined}
      />
    );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
        <View style={[styles.layout, landscape && styles.layoutLandscape]}>
          {landscape ? (
            <ScrollView
              style={[styles.sidebar, { width: sidebarWidth }]}
              contentContainerStyle={styles.sidebarContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {header}
            </ScrollView>
          ) : null}
          <FlatList
            data={rows}
            keyExtractor={(row, index) => `row-${row[0]?.id ?? index}`}
            style={styles.resultsList}
            contentContainerStyle={[styles.content, compact && styles.contentCompact, landscape && styles.resultsContent]}
            ListHeaderComponent={landscape ? null : header}
            ListHeaderComponentStyle={[styles.headerSpacing, compact && styles.headerSpacingCompact]}
            renderItem={({ item }) => (
              // The last results stay in place while the next ones load, but do not pass for them.
              <View needsOffscreenAlphaCompositing style={loading && styles.waiting} pointerEvents={loading ? "none" : "auto"}>
              <PropertyRail
                edge={edge}
                items={item}
                autoRotate={false}
                onCardPress={openProperty}
                systemCommission={systemCommission}
                savedIds={savedIds}
                onToggleSave={status === "authenticated" ? (property) => toggleSave(property.id) : undefined}
                compact={compact}
              />
              </View>
            )}
            ItemSeparatorComponent={() => <View style={styles.rowSeparator} />}
            ListEmptyComponent={empty}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            removeClippedSubviews
          />
        </View>
      </SafeAreaView>

      {status === "authenticated" ? null : <GuestBottomNav active="Search" compact={compact} />}

      <CalendarRangeSheet visible={picker === "date"} title="Your dates" checkIn={dates?.checkIn ?? ""} checkOut={dates?.checkOut ?? ""}
        onClose={() => setPicker(null)}
        onClear={() => { setDates(null); setPicker(null); }}
        onApply={(checkIn, checkOut) => { setDates({ checkIn, checkOut }); setPicker(null); }} />

      {picker && picker !== "date" ? (
        <OptionPickerSheet
          visible
          title={picker === "region" ? "Choose a region" : "Sort stays"}
          options={picker === "region" ? REGION_OPTIONS : SORT_OPTIONS}
          value={picker === "region" ? region : filters.sort}
          onSelect={(value) => {
            if (picker === "region") setRegion(value);
            else {
              const sort = SORT_OPTIONS.find((option) => option.value === value);
              if (sort) setFilters((current) => ({ ...current, sort: sort.value }));
            }
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}

      <PropertyFiltersSheet
        visible={filtersVisible}
        value={filters}
        region={region}
        regions={REGIONS}
        query={query}
        priceMin={priceMin}
        priceMax={priceMax}
        priceCurrency={priceCurrency}
        typeCounts={typeCounts}
        onApply={(next, nextRegion) => {
          setFilters(next);
          setRegion(nextRegion);
          setFiltersVisible(false);
        }}
        onClose={() => setFiltersVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  safe: {
    flex: 1
  },
  layout: {
    flex: 1,
    minWidth: 0
  },
  layoutLandscape: {
    flexDirection: "row"
  },
  sidebar: {
    flexGrow: 0,
    flexShrink: 0,
    borderRightWidth: 1,
    borderRightColor: colors.border
  },
  sidebarContent: {
    padding: spacing[3],
    paddingBottom: spacing[6]
  },
  resultsList: {
    flex: 1,
    minWidth: 0
  },
  content: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    paddingBottom: spacing[8]
  },
  contentCompact: {
    paddingHorizontal: spacing[3],
    paddingTop: spacing[3],
    paddingBottom: spacing[6]
  },
  resultsContent: {
    paddingTop: spacing[3]
  },
  headerSpacing: {
    marginBottom: spacing[4]
  },
  headerSpacingCompact: {
    marginBottom: spacing[3]
  },
  between: { marginTop: spacing[3] },
  waiting: { opacity: 0.3 },
  rowSeparator: {
    height: spacing[5]
  },
  topRow: {
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2],
    alignItems: "center"
  },
  headerTitle: { flex: 1, minWidth: 88 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6, marginLeft: "auto" },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  verification: { flexDirection: "row", alignItems: "center", gap: 4 },
  verificationText: { flexShrink: 1, fontSize: 11, lineHeight: 15 },
  resultsBar: { flexDirection: "row", alignItems: "center", gap: spacing[3], marginVertical: -6 },
  resultsLabel: { flex: 1, minWidth: 62 },
  word: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 3 },
  loading: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3],
    padding: spacing[6]
  }
});
