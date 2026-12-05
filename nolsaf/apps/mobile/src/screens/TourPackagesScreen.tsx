import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, Search, ShieldCheck, SlidersHorizontal, TicketsPlane, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View
} from "react-native";
import { AnimatedCounter, AppText, countTourFilters, PhotoScrim, RemoteImage, SafeScreen, StateView, TourFiltersSheet } from "../components";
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
import { colors, radius, shadows, spacing } from "../theme";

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
      const [ops, cats, ts] = await Promise.all([fetchAllFeaturedTourOperators(), fetchTourCategories(), fetchTourismSites()]);
      setOperators(ops);
      setCategories(cats);
      setSites(ts);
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

  // Collapse the hero as the (tall) operator card is scrolled, expand on scroll up.
  const scrollY = useRef(new Animated.Value(0)).current;
  const heroMaxHeight = scrollY.interpolate({ inputRange: [0, 150], outputRange: [200, 0], extrapolate: "clamp" });
  const heroOpacity = scrollY.interpolate({ inputRange: [0, 95], outputRange: [1, 0], extrapolate: "clamp" });
  const heroTranslateY = scrollY.interpolate({ inputRange: [0, 150], outputRange: [0, -16], extrapolate: "clamp" });

  return (
    <View style={styles.root}>
      <SafeScreen scroll={false} padded={false} contentStyle={styles.flex}>
        <Animated.View
          style={[styles.headerWrap, { maxHeight: heroMaxHeight, opacity: heroOpacity, transform: [{ translateY: heroTranslateY }] }]}
        >
          <TourHero onBack={() => navigation.goBack()} count={operators.length} loading={loading} />
        </Animated.View>

        {/* Search + filters control */}
        <View style={styles.controls}>
          <View style={styles.searchBox}>
            <Search color={colors.softText} size={18} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search package or operator"
              placeholderTextColor={colors.softText}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {search ? (
              <Pressable accessibilityRole="button" onPress={() => setSearch("")} hitSlop={8}>
                <X color={colors.softText} size={16} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setFiltersOpen(true)}
            style={[styles.filterButton, advancedCount > 0 && styles.filterButtonOn]}
          >
            <SlidersHorizontal color={advancedCount > 0 ? colors.white : colors.primary} size={18} />
            {advancedCount > 0 ? (
              <View style={styles.filterBadge}>
                <AppText variant="caption" weight="bold" tone="inverse">
                  {advancedCount}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        </View>

        {/* Category chips */}
        {!loading && !error ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
            style={styles.chipsScroll}
          >
            {["All", ...categories].map((c) => {
              const on = category === c;
              return (
                <Pressable
                  key={c}
                  accessibilityRole="button"
                  onPress={() => setCategory(c)}
                  style={({ pressed }) => [styles.catChip, on && styles.catChipOn, pressed && !on && styles.catChipPressed]}
                >
                  <AppText variant="bodySmall" weight={on ? "bold" : "semiBold"} tone={on ? "inverse" : "muted"}>
                    {c}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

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
            <ActivityIndicator color={colors.primary} />
            <AppText variant="bodySmall" tone="muted">
              Loading tour operators...
            </AppText>
          </View>
        ) : error ? (
          <View style={styles.stateWrap}>
            <StateView title="Could not load operators" message={error} actionLabel="Try again" onAction={() => load()} />
          </View>
        ) : (
          <Animated.ScrollView
            style={styles.list}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false })}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} colors={[colors.primary]} />
            }
          >
            {filtered.length === 0 ? (
              <View style={styles.stateWrap}>
                {operators.length === 0 ? (
                  <StateView
                    title="Tour packages onboarding"
                    message="We are onboarding verified tour operators and packages. Check back soon, or explore stays in the meantime."
                    actionLabel="Browse stays"
                    onAction={() => navigation.navigate("VerifiedStays")}
                  />
                ) : (
                  <StateView
                    title="No approved package found yet"
                    message="We could not find an approved package matching your search or filters. Try another destination, park, site, or category."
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
          </Animated.ScrollView>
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

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "N"
  );
}

/**
 * One operator in the browse list, as a photo card: the small NTS pill and how many trips on
 * top, one white bar at the bottom with who they are and the lowest price. Everything else is
 * on the operator page, one tap away.
 */
function OperatorListCard({ item, onPress }: { item: FeaturedTourOperator; onPress: () => void }) {
  const photo = photoUrl(item.images[0] || item.image);
  const price = formatTourPrice(item.lowestPricePerPerson, item.currency);
  const where = tidyPlace(item.where || item.location);
  const nts = item.trustScore;
  const range = item.dayRange ? (item.dayRange.min === item.dayRange.max ? `${item.dayRange.min} ${item.dayRange.min === 1 ? "day" : "days"}` : `${item.dayRange.min} to ${item.dayRange.max} days`) : null;
  const facts = [`${item.packageCount} ${item.packageCount === 1 ? "trip" : "trips"}`, range].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.operatorName}${price ? `, trips from ${price}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.opCard, pressed && styles.opPressed]}
    >
      <RemoteImage
        uri={photo}
        style={styles.opFill}
        placeholderColor={colors.primaryDeep}
        fallback={<TicketsPlane color="rgba(255,255,255,0.3)" size={40} />}
      />
      <PhotoScrim from={0.5} strength={0.35} />

      <View style={styles.opTop}>
        {nts != null ? (
          <View style={styles.ntsPill} accessible accessibilityLabel={`NoLSAF Trust Score ${nts}`}>
            <View style={[styles.ntsDot, { backgroundColor: ntsTone(nts) }]}>
              <AppText variant="caption" weight="bold" tone="inverse" style={styles.ntsNum}>
                {nts}
              </AppText>
            </View>
            <AppText variant="caption" weight="bold" style={[styles.opInk, styles.ntsWord]}>
              NTS
            </AppText>
          </View>
        ) : (
          <View />
        )}
        <View style={styles.opFacts}>
          <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1} style={styles.opFactsText}>
            {facts}
          </AppText>
        </View>
      </View>

      <View style={styles.opBar}>
        <RemoteImage
          uri={item.logoUrl}
          style={styles.opLogo}
          resizeMode="contain"
          placeholderColor={colors.white}
          fallback={
            <AppText variant="caption" weight="extraBold" tone="primary">
              {initialsOf(item.operatorName)}
            </AppText>
          }
        />
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
            {item.operatorName}
          </AppText>
          {where ? (
            <AppText variant="caption" tone="soft" numberOfLines={1}>
              {where}
            </AppText>
          ) : null}
        </View>
        <View style={styles.opPrice}>
          {price ? (
            <>
              <AppText variant="caption" tone="soft" style={styles.opFrom}>
                from
              </AppText>
              <AppText variant="bodySmall" weight="extraBold" tone="primary" numberOfLines={1}>
                {price}
              </AppText>
            </>
          ) : (
            <AppText variant="caption" weight="bold" tone="primary">
              On request
            </AppText>
          )}
        </View>
      </View>
    </Pressable>
  );
}

function TourHero({ onBack, count, loading }: { onBack: () => void; count: number; loading: boolean }) {
  return (
    <View style={styles.hero}>
      <View style={styles.heroTop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.heroBack} hitSlop={6}>
          <ArrowLeft color={colors.white} size={20} />
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="title" weight="extraBold" tone="inverse" numberOfLines={1}>
            Tour Packages
          </AppText>
          <AppText variant="caption" style={styles.heroSub} numberOfLines={2}>
            Safari, beach, cultural and city packages from approved operators.
          </AppText>
        </View>
      </View>

      <View style={styles.heroCount}>
        {loading && count === 0 ? (
          <AppText variant="bodySmall" weight="semiBold" style={styles.heroSub}>
            Finding operators
          </AppText>
        ) : (
          <>
            <ShieldCheck color={colors.brand[200]} size={16} />
            <AnimatedCounter value={count} variant="titleSm" weight="extraBold" tone="inverse" />
            <AppText variant="bodySmall" weight="semiBold" style={styles.heroSub}>
              {count === 1 ? "verified operator" : "verified operators"}
            </AppText>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  headerWrap: { paddingHorizontal: spacing[4], paddingTop: spacing[4], overflow: "hidden" },
  hero: {
    gap: spacing[4],
    borderRadius: radius.md,
    backgroundColor: colors.primaryDeep,
    padding: spacing[4]
  },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  heroBack: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)"
  },
  heroSub: { color: colors.brand[200] },
  heroCount: { flexDirection: "row", alignItems: "center", gap: 6 },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingTop: spacing[3] },
  searchBox: {
    flex: 1,
    minWidth: 0,
    height: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[4],
    ...shadows.card
  },
  searchInput: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 15, padding: 0 },
  filterButton: {
    width: 50,
    height: 50,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    ...shadows.card
  },
  filterButtonOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.warning,
    paddingHorizontal: 4
  },
  chipsScroll: { flexGrow: 0, flexShrink: 0, marginTop: spacing[4] },
  chipsRow: { paddingHorizontal: spacing[4], paddingVertical: spacing[1], gap: spacing[2] },
  catChip: {
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2]
  },
  catChipOn: { backgroundColor: colors.primary, borderColor: colors.primary, ...shadows.card },
  catChipPressed: { backgroundColor: colors.brand[50], borderColor: colors.brand[100] },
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
  pressed: { opacity: 0.9 },
  shrink: { flexShrink: 1, minWidth: 0 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  opCard: {
    height: 200,
    borderRadius: radius.lg,
    backgroundColor: colors.primaryDeep,
    overflow: "hidden",
    ...shadows.card
  },
  opPressed: { opacity: 0.96, transform: [{ scale: 0.985 }] },
  opFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  opTop: { position: "absolute", top: spacing[2] + 2, left: spacing[2] + 2, right: spacing[2] + 2, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  opInk: { color: colors.ink },
  ntsPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingLeft: 2,
    paddingRight: 6,
    paddingVertical: 2
  },
  ntsDot: { minWidth: 18, height: 18, borderRadius: radius.full, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  ntsNum: { fontSize: 9.5, lineHeight: 12 },
  ntsWord: { fontSize: 9.5, lineHeight: 12, letterSpacing: 0.3 },
  opFacts: { flexShrink: 1, borderRadius: radius.full, backgroundColor: "rgba(1,42,38,0.55)", paddingHorizontal: spacing[2], paddingVertical: 3 },
  opFactsText: { fontSize: 10.5, lineHeight: 14 },
  opBar: {
    position: "absolute",
    left: spacing[2],
    right: spacing[2],
    bottom: spacing[2],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2] + 2,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: spacing[2]
  },
  opLogo: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  opPrice: { alignItems: "flex-end", maxWidth: 120 },
  opFrom: { fontSize: 10, lineHeight: 13 },
  center: { alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingHorizontal: spacing[4], paddingTop: spacing[5] }
});
