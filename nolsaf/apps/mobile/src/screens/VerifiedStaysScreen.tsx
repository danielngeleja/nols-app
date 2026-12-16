import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, ArrowUpDown, CalendarDays, ChevronDown, MapPin, Search, SearchX, ShieldCheck, SlidersHorizontal, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Dimensions, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import {
  AppStack,
  AppText,
  countAdvancedFilters,
  CurrencySelector,
  DEFAULT_PROPERTY_FILTERS,
  GuestBottomNav,
  OptionPickerSheet,
  PROPERTY_TYPES,
  PropertyFilters,
  PropertyFiltersSheet,
  PropertyRail,
  SORT_OPTIONS
} from "../components";
import { PendingBookingsCart } from "../components/PendingBookingsCart";
import { StaysConnectedNotice, StaysConnectionState, type StaysLoadIssue } from "../components/StaysConnectionState";
import { TANZANIA_REGIONS as REGIONS } from "../data/destinations";
import { type ApiError } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { fetchPropertiesAvailability, fetchPublicProperties, PublicPropertyCard, useSavedProperties } from "../properties";
import { colors, fonts, radius, spacing } from "../theme";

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

function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildDayOptions(count: number): Array<{ value: string; label: string }> {
  const today = new Date();
  return Array.from({ length: count }).map((_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
    return { value: toYmd(d), label };
  });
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
  const sidebarWidth = Math.min(340, Math.max(240, width * 0.34));
  const { status, token } = useAuth();
  const { savedIds, toggleSave } = useSavedProperties(token);
  const [items, setItems] = useState<PublicPropertyCard[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadIssue, setLoadIssue] = useState<StaysLoadIssue>("connection");
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [showConnected, setShowConnected] = useState(false);
  const searchRequest = useRef(0);
  const connectedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    searchRequest.current += 1;
    if (connectedTimer.current) clearTimeout(connectedTimer.current);
  }, []);

  const [query, setQuery] = useState("");
  const [region, setRegion] = useState(route.params?.region ?? "");
  const [availabilityDate, setAvailabilityDate] = useState("");
  const [picker, setPicker] = useState<StayPicker | null>(null);
  const [availabilityMap, setAvailabilityMap] = useState<Record<number, number | null>>({});
  const [filters, setFilters] = useState<PropertyFilters>(
    route.params?.propertyType ? { ...DEFAULT_PROPERTY_FILTERS, types: [route.params.propertyType] } : DEFAULT_PROPERTY_FILTERS
  );
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(0);
  const [pricePoints, setPricePoints] = useState<number[]>([]);
  const [priceCurrency, setPriceCurrency] = useState("");
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>({});
  const [systemCommission, setSystemCommission] = useState(0);

  useEffect(() => {
    fetchSystemCommission().then(setSystemCommission).catch(() => setSystemCommission(0));
  }, []);

  const runSearch = useCallback(
    async (override?: { q?: string; region?: string }, retry = false) => {
      const q = (override?.q ?? query).trim();
      const reg = override?.region ?? region;
      const requestId = ++searchRequest.current;
      if (connectedTimer.current) clearTimeout(connectedTimer.current);
      setShowConnected(false);
      setRetryFailed(false);
      if (retry) setRetrying(true);
      else {
        setLoading(true);
        setError(null);
        setRetrying(false);
      }
      try {
        const response = await fetchPublicProperties({
          q: q || undefined,
          region: reg || undefined,
          types: filters.types.length ? filters.types.join(",") : undefined,
          minPrice: filters.minPrice ? Number(filters.minPrice) : undefined,
          maxPrice: filters.maxPrice ? Number(filters.maxPrice) : undefined,
          page: 1,
          pageSize: 50,
          sort: filters.sort
        });
        if (requestId !== searchRequest.current) return;
        setItems(response.items || []);
        setTotal(response.total || 0);
        setError(null);
        if (retry) {
          setShowConnected(true);
          connectedTimer.current = setTimeout(() => setShowConnected(false), 4000);
        }
      } catch (e) {
        if (requestId !== searchRequest.current) return;
        setError(e instanceof Error ? e.message : "Failed to load verified stays.");
        setLoadIssue((e as ApiError)?.status === 0 ? "connection" : "service");
        setRetryFailed(retry);
        setItems([]);
        setTotal(0);
      } finally {
        if (requestId === searchRequest.current) {
          setLoading(false);
          setRetrying(false);
        }
      }
    },
    [query, region, filters]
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

  // When a day is chosen, fetch rooms left for the loaded properties and merge
  // it onto the cards. Cleared date removes the availability signal.
  useEffect(() => {
    if (!availabilityDate || items.length === 0) {
      setAvailabilityMap({});
      return;
    }
    let cancelled = false;
    fetchPropertiesAvailability(items.map((i) => i.id), availabilityDate)
      .then((res) => {
        if (cancelled) return;
        const map: Record<number, number | null> = {};
        res.items.forEach((it) => {
          map[it.id] = it.roomsAvailable;
        });
        setAvailabilityMap(map);
      })
      .catch(() => {
        if (!cancelled) setAvailabilityMap({});
      });
    return () => {
      cancelled = true;
    };
  }, [items, availabilityDate]);

  // Derive the price slider bounds and currency from the real data. Recompute
  // only while no price filter is active so the bounds stay stable while dragging.
  useEffect(() => {
    if (filters.minPrice || filters.maxPrice) return;
    const prices = items.map((i) => i.basePrice).filter((p): p is number => typeof p === "number" && p > 0);
    if (prices.length === 0) return;
    setPriceCurrency(items.find((i) => i.currency)?.currency || "TZS");
    setPriceMin(Math.min(...prices));
    setPriceMax(Math.max(...prices));
    setPricePoints(prices);
  }, [items, filters.minPrice, filters.maxPrice]);

  // Count stays per property type, so each type chip shows what is available.
  // Held stable while a type filter is active (it narrows the set).
  useEffect(() => {
    if (filters.types.length) return;
    const counts: Record<string, number> = {};
    items.forEach((i) => {
      const t = String(i.type || "").toUpperCase();
      if (t) counts[t] = (counts[t] || 0) + 1;
    });
    setTypeCounts(counts);
  }, [items, filters.types.length]);

  function openProperty(property: PublicPropertyCard) {
    navigation.navigate("PropertyDetail", { id: property.id, slug: property.slug, title: property.title });
  }

  function openPicker(next: StayPicker) {
    Keyboard.dismiss();
    setPicker(next);
  }

  function clearAll() {
    setQuery("");
    setRegion("");
    setAvailabilityDate("");
    setFilters(DEFAULT_PROPERTY_FILTERS);
  }

  const advancedCount = countAdvancedFilters(filters) - Number(filters.sort !== "newest");
  const sortLabel = SORT_OPTIONS.find((s) => s.value === filters.sort)?.label ?? "Newest";
  const dateOptions = [{ value: "", label: "Any date" }, ...buildDayOptions(7)];
  const dateLabel = dateOptions.find((option) => option.value === availabilityDate)?.label ?? (availabilityDate || "Any date");
  const hasFilters = Boolean(query.trim() || region || availabilityDate || advancedCount || filters.sort !== "newest");

  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  filters.types.forEach((t) => {
    const label = PROPERTY_TYPES.find((pt) => pt.value === t)?.label ?? t;
    activeChips.push({
      key: `type-${t}`,
      label,
      onRemove: () => setFilters((c) => ({ ...c, types: c.types.filter((x) => x !== t) }))
    });
  });
  if (filters.minPrice || filters.maxPrice) {
    const lo = filters.minPrice ? Number(filters.minPrice) : priceMin;
    const hi = filters.maxPrice ? Number(filters.maxPrice) : priceMax;
    const priceLabel = `${abbreviateAmount(lo)} to ${abbreviateAmount(hi)}${filters.maxPrice ? "" : "+"}${priceCurrency ? ` ${priceCurrency}` : ""}`;
    activeChips.push({
      key: "price",
      label: priceLabel,
      onRemove: () => setFilters((c) => ({ ...c, minPrice: "", maxPrice: "" }))
    });
  }
  if (filters.sort !== "newest") {
    activeChips.push({ key: "sort", label: sortLabel, onRemove: () => setFilters((c) => ({ ...c, sort: "newest" })) });
  }

  // Merge rooms left onto the cards when a day is selected.
  const decoratedItems = availabilityDate
    ? items.map((p) => (p.id in availabilityMap ? { ...p, roomsAvailable: availabilityMap[p.id] } : p))
    : items;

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

      <View style={styles.searchPanel}>
        <View style={styles.searchBar}>
          <Search color={colors.primary} size={18} />
          <TextInput
            accessibilityLabel="Search by city or stay name"
            placeholder="Search by city or stay name"
            placeholderTextColor={colors.softText}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            style={styles.searchInput}
          />
          {query ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")} hitSlop={8} style={styles.searchClear}>
              <X color={colors.mutedText} size={15} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.searchFields}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Region, ${region || "Anywhere"}`}
            onPress={() => openPicker("region")} style={styles.searchField}>
            <MapPin color={colors.primary} size={16} />
            <View style={styles.flex}>
              <AppText variant="caption" tone="muted">Region</AppText>
              <AppText variant="label" weight="semiBold" numberOfLines={1}>{region || "Anywhere"}</AppText>
            </View>
            <ChevronDown color={colors.primary} size={13} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Check rooms, ${dateLabel}`}
            onPress={() => openPicker("date")} style={[styles.searchField, styles.dateField]}>
            <CalendarDays color={colors.primary} size={16} />
            <View style={styles.flex}>
              <AppText variant="caption" tone="muted">Check rooms</AppText>
              <AppText variant="label" weight="semiBold" numberOfLines={1}>{dateLabel}</AppText>
            </View>
            <ChevronDown color={colors.primary} size={13} />
          </Pressable>
        </View>
      </View>

      <View style={styles.resultsBar}>
        <AppText accessibilityRole="header" variant="bodySmall" weight="bold" style={styles.resultsLabel}>
          {loading || error ? "Results" : `${total} ${total === 1 ? "stay" : "stays"}`}
        </AppText>
        <View style={styles.resultActions}>
          {hasFilters && activeChips.length === 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Reset search and filters" onPress={clearAll} style={styles.clearAllBtn}>
              <AppText variant="caption" weight="bold" tone="primary">Reset</AppText>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); setFiltersVisible(true); }}
            style={[styles.resultControl, advancedCount > 0 && styles.resultControlActive]}>
            <SlidersHorizontal color={colors.primary} size={15} />
            <AppText variant="caption" weight="bold" tone="primary">Filters{advancedCount ? ` (${advancedCount})` : ""}</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Sort, ${sortLabel}`}
            onPress={() => openPicker("sort")} style={styles.resultControl}>
            <ArrowUpDown color={colors.primary} size={15} />
            <AppText variant="caption" weight="semiBold" tone="primary">Sort</AppText>
          </Pressable>
        </View>
      </View>

      {showConnected ? <StaysConnectedNotice /> : null}

      {activeChips.length > 0 ? (
        <View style={styles.activeRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
            {activeChips.map((chip) => (
              <Pressable key={chip.key} accessibilityRole="button" accessibilityLabel={`Remove ${chip.label}`} onPress={chip.onRemove} style={styles.activeChip}>
                <AppText variant="caption" weight="semiBold" tone="primary">{chip.label}</AppText>
                <X color={colors.primary} size={13} />
              </Pressable>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityLabel="Reset search and filters" onPress={clearAll} style={styles.clearAllBtn}>
            <AppText variant="caption" weight="bold" tone="primary">Reset</AppText>
          </Pressable>
        </View>
      ) : null}

      {featured.length > 0 ? (
        <AppStack gap={2}>
          <AppText accessibilityRole="header" variant="bodySmall" weight="bold">Featured stays</AppText>
          <PropertyRail items={featured} onCardPress={openProperty} systemCommission={systemCommission}
            savedIds={savedIds} onToggleSave={status === "authenticated" ? (property) => toggleSave(property.id) : undefined} />
        </AppStack>
      ) : null}
    </AppStack>
  );

  const empty =
    loading ? (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
        <AppText variant="bodySmall" tone="muted">
          Loading verified stays...
        </AppText>
      </View>
    ) : error ? (
      <StaysConnectionState issue={loadIssue} retrying={retrying} retryFailed={retryFailed} onRetry={() => void runSearch(undefined, true)} />
    ) : (
      <View style={styles.empty}>
        <SearchX color={colors.softText} size={26} />
        <AppText variant="titleSm" weight="bold" style={styles.emptyCenter}>
          No stays found
        </AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.emptyCenter}>
          {hasFilters ? "Try another region, or clear the filters." : "Please check back soon."}
        </AppText>
        {hasFilters ? (
          <Pressable accessibilityRole="button" onPress={clearAll} hitSlop={8}>
            <AppText variant="bodySmall" weight="semiBold" tone="primary">
              Clear filters
            </AppText>
          </Pressable>
        ) : null}
      </View>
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
              <PropertyRail
                items={item}
                autoRotate={false}
                onCardPress={openProperty}
                systemCommission={systemCommission}
                savedIds={savedIds}
                onToggleSave={status === "authenticated" ? (property) => toggleSave(property.id) : undefined}
                compact={compact}
              />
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

      {picker ? (
        <OptionPickerSheet
          visible
          title={picker === "region" ? "Choose a region" : picker === "date" ? "Check rooms by date" : "Sort stays"}
          subtitle={picker === "date" ? "See room counts on the stay cards for the selected date." : undefined}
          options={picker === "region" ? REGION_OPTIONS : picker === "date" ? dateOptions : SORT_OPTIONS}
          value={picker === "region" ? region : picker === "date" ? availabilityDate : filters.sort}
          onSelect={(value) => {
            if (picker === "region") setRegion(value);
            else if (picker === "date") setAvailabilityDate(value);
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
        priceMin={priceMin}
        priceMax={priceMax}
        priceCurrency={priceCurrency}
        prices={pricePoints}
        typeCounts={typeCounts}
        // The live count is exact only over the whole set, before type or price narrowed it.
        stays={items.length >= total && !filters.types.length && !filters.minPrice && !filters.maxPrice ? items : undefined}
        onApply={(next) => {
          setFilters(next);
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
  searchPanel: { borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.md, backgroundColor: colors.card, overflow: "hidden" },
  searchBar: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], minHeight: 48 },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 14, fontFamily: fonts.regular, color: colors.ink },
  searchClear: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  searchFields: { flexDirection: "row", borderTopWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50] },
  searchField: { flex: 1, minWidth: 0, minHeight: 54, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  dateField: { borderLeftWidth: 1, borderColor: colors.brand[100] },
  resultsBar: { flexDirection: "row", alignItems: "center", gap: spacing[2], flexWrap: "wrap" },
  resultsLabel: { flex: 1, minWidth: 62 },
  resultActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  resultControl: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderColor: colors.border, backgroundColor: colors.card, borderWidth: 1, borderRadius: radius.sm },
  resultControlActive: { borderColor: colors.brand[200], backgroundColor: colors.brand[50] },
  activeRow: { flexDirection: "row", alignItems: "center", marginTop: -4 },
  chipRow: { gap: 6, alignItems: "center" },
  activeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  clearAllBtn: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[2]
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  loading: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3],
    padding: spacing[6]
  },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    paddingVertical: spacing[10]
  },
  emptyCenter: {
    textAlign: "center"
  }
});
