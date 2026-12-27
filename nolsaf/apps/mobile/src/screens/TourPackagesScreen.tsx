import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { MapPinned, SearchX, ArrowLeft, MapPin, Search, ShieldCheck, SlidersHorizontal, TicketsPlane, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View
} from "react-native";
import { LoadProblem, PageLoading, AppText, countTourFilters, RemoteImage, SafeScreen, StateView, TourFiltersSheet, TourKinds } from "../components";
import { RootStackParamList } from "../navigation/types";
import {
  applyFeaturedTourFilters,
  FeaturedTourOperator,
  fetchAllFeaturedTourOperators,
  fetchTourCategories,
  fetchTourismSites,
  formatTourPrice,
  photoUrl,
  tidyPlace,
  TourismSite,
  TourSortKey
} from "../tours";
import { colors, fonts, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TourPackages">;

export function TourPackagesScreen({ navigation }: Props) {
  const [operators, setOperators] = useState<FeaturedTourOperator[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [sites, setSites] = useState<TourismSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [site, setSite] = useState("All");
  const [sort, setSort] = useState<TourSortKey>("recommended");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const load = useCallback(async (mode: "initial" | "refresh" = "initial") => {
    if (mode === "refresh") setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      // Operators alone decide whether the page loaded; kinds and places fill in when they arrive.
      const ops = await fetchAllFeaturedTourOperators();
      setOperators(ops);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load tour operators.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    void fetchTourCategories().then((items) => { if (active) setCategories(items); }).catch(() => undefined);
    void fetchTourismSites().then((items) => { if (active) setSites(items); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const filtered = useMemo(
    () => applyFeaturedTourFilters(operators, { search, category, site, sort }),
    [operators, search, category, site, sort]
  );

  const hasLookup = Boolean(search.trim()) || category !== "All" || site !== "All";
  const advancedCount = countTourFilters({ category, site, sort });

  const clearAll = () => {
    setSearch("");
    setCategory("All");
    setSite("All");
    setSort("recommended");
  };

  // Only the kinds someone can really book, so no choice opens an empty page.
  const kinds = useMemo(
    () => categories.filter((kind) => kind !== "All" && (kind === category || applyFeaturedTourFilters(operators, { category: kind }).length > 0)),
    [categories, category, operators]
  );
  const count = operators.length;

  return (
    <View style={styles.root}>
      <SafeScreen scroll={false} padded={false} contentStyle={styles.flex}>
        <View style={styles.top}>
          <View style={styles.titleRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
              <ArrowLeft color={colors.ink} size={22} />
            </Pressable>
            <AppText variant="title" weight="bold" accessibilityRole="header" numberOfLines={1} style={styles.flex}>Tours</AppText>
            {count ? (
              <View style={styles.checked}>
                <ShieldCheck color={colors.primary} size={16} />
                <AppText variant="label" weight="semiBold" tone="primary">{`${count} checked ${count === 1 ? "operator" : "operators"}`}</AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.searchBox}>
            <Search color={colors.primary} size={19} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              accessibilityLabel="Search tours or operators"
              placeholder="Park, island or operator"
              placeholderTextColor={colors.mutedText}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
            />
            {search ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear the words" onPress={() => setSearch("")} style={styles.clear}>
                <X color={colors.mutedText} size={17} />
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={advancedCount ? `Filters, ${advancedCount} on` : "Filters"} onPress={() => setFiltersOpen(true)}
              style={({ pressed }) => [styles.filterButton, pressed && styles.pressed]}>
              {advancedCount ? <AppText variant="bodySmall" weight="bold" tone="inverse">{advancedCount}</AppText> : null}
              <SlidersHorizontal color={colors.white} size={18} />
            </Pressable>
          </View>
        </View>

        {!loading && !error && kinds.length ? <TourKinds kinds={kinds} chosen={category} onChoose={setCategory} /> : null}

        {/* Active filter summary */}
        {hasLookup || sort !== "recommended" ? (
          <View style={styles.activeRow}>
            <AppText variant="caption" tone="muted" style={styles.flex} numberOfLines={1}>
              {filtered.length} {filtered.length === 1 ? "operator" : "operators"}
            </AppText>
            <Pressable accessibilityRole="button" onPress={clearAll} hitSlop={8}>
              <AppText variant="caption" weight="bold" tone="primary">
                Clear all
              </AppText>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.center}>
            <PageLoading label="Loading tour operators" />
          </View>
        ) : error ? (
          <View style={styles.stateWrap}>
            <LoadProblem what="Tour operators" message={error} onRetry={() => load()} />
          </View>
        ) : (
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} colors={[colors.primary]} />
            }
          >
            {filtered.length === 0 ? (
              <View style={styles.stateWrap}>
                {operators.length === 0 ? (
                  <StateView
                    Icon={MapPinned} title="Tours are on their way"
                    message="Checked tour operators are joining now."
                    actionLabel="Find a stay"
                    onAction={() => navigation.navigate("VerifiedStays")}
                  />
                ) : (
                  <StateView
                    Icon={SearchX} title="No tours found"
                    message="Try another place, park or kind of tour."
                    actionLabel="Clear all"
                    onAction={clearAll}
                  />
                )}
              </View>
            ) : (
              <View style={styles.listWrap}>
                {filtered.map((op) => (
                  <OperatorListCard
                    key={op.key}
                    item={op}
                    onPress={() => navigation.navigate("TourOperator", { agentId: op.agentId, operatorKey: op.operatorKey, operatorName: op.operatorName })}
                  />
                ))}
              </View>
            )}
          </ScrollView>
        )}
      </SafeScreen>

      {/* Advanced filters sheet, classified and slide up, matching Verified Stays */}
      <TourFiltersSheet
        visible={filtersOpen}
        value={{ category, site, sort }}
        categories={categories}
        sites={sites}
        getCount={(draft) => applyFeaturedTourFilters(operators, { search, ...draft }).length}
        onApply={(next) => {
          setCategory(next.category);
          setSite(next.site);
          setSort(next.sort);
          setFiltersOpen(false);
        }}
        onClose={() => setFiltersOpen(false)}
      />
    </View>
  );
}

/** NTS colour: the same red, amber, green rule as the trust card on the trip page. */
function ntsTone(score: number) {
  if (score < 40) return colors.danger;
  if (score < 60) return colors.warning;
  return colors.primary;
}

function OperatorListCard({ item, onPress }: { item: FeaturedTourOperator; onPress: () => void }) {
  const photo = photoUrl(item.images[0] || item.image);
  const price = formatTourPrice(item.lowestPricePerPerson, item.currency);
  const where = tidyPlace(item.where || item.location);
  const { dayRange, packageCount, trustScore } = item;
  const days = dayRange
    ? dayRange.min === dayRange.max
      ? `${dayRange.min} ${dayRange.min === 1 ? "day" : "days"}`
      : `${dayRange.min} to ${dayRange.max} days`
    : null;
  const facts = [`${packageCount} ${packageCount === 1 ? "trip" : "trips"}`, days].filter(Boolean).join(" · ");
  const accessibilityLabel = [
    `Open ${item.operatorName}`,
    where,
    facts,
    price ? `From ${price} per person` : "Price on request",
    trustScore != null ? `NoLSAF Trust Score ${trustScore}` : null,
  ].filter(Boolean).join(", ");

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({ pressed }) => [styles.opCard, pressed && styles.opPressed]}>
      <View style={styles.opRow}>
        <AppText variant="bodySmall" weight="bold" numberOfLines={2} style={styles.flex}>{item.operatorName}</AppText>
        {trustScore != null ? (
          <View style={styles.opRow}>
            <ShieldCheck color={ntsTone(trustScore)} size={14} />
            <AppText variant="caption" weight="semiBold" style={{ color: ntsTone(trustScore) }}>{trustScore} NTS</AppText>
          </View>
        ) : null}
      </View>
      <RemoteImage uri={photo} style={styles.opPhoto} fallback={<TicketsPlane color={colors.primary} size={30} />} />
      {where ? (
        <View style={styles.opRow}>
          <MapPin color={colors.softText} size={14} />
          <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.flex}>{where}</AppText>
        </View>
      ) : null}
      <AppText variant="caption" tone="muted">{facts}</AppText>
      {price ? (
        <View style={styles.opPriceRow}>
          <AppText variant="body" weight="bold" tone="primary">
            <AppText variant="caption" tone="muted">From </AppText>
            {price}
          </AppText>
          <AppText variant="caption" tone="soft">per person</AppText>
        </View>
      ) : <AppText variant="caption" weight="semiBold" tone="muted">Price on request</AppText>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  top: { gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[2] },
  titleRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[1] },
  back: { width: 40, height: 44, marginLeft: -9, alignItems: "center", justifyContent: "center" },
  checked: { flexDirection: "row", alignItems: "center", gap: 5 },
  searchBox: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingLeft: spacing[3], paddingRight: 5, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  searchInput: { flex: 1, minWidth: 0, minHeight: 52, paddingVertical: 0, color: colors.ink, fontFamily: fonts.regular, fontSize: 15 },
  clear: { width: 34, height: 44, alignItems: "center", justifyContent: "center" },
  filterButton: { minWidth: 42, height: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: colors.primary },
  pressed: { opacity: 0.6 },
  activeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3]
  },
  list: { flex: 1 },
  scrollContent: { paddingTop: spacing[4], paddingBottom: spacing[10], flexGrow: 1 },
  listWrap: { paddingHorizontal: spacing[4], gap: spacing[4] },
  opCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: spacing[3],
    gap: spacing[2],
    ...shadows.card
  },
  opPressed: { backgroundColor: colors.brand[50], borderColor: colors.brand[200] },
  opPhoto: { width: "100%", aspectRatio: 1, borderRadius: radius.md },
  opRow: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  opPriceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: spacing[2] },
  center: { alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingHorizontal: spacing[4], paddingTop: spacing[5] }
});
