import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowLeft, BadgeCheck, ChevronRight, Compass, MapPin, Search, ShieldCheck, SlidersHorizontal, Star, TicketsPlane, TrendingUp, X } from "lucide-react-native";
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
  tidyDuration,
  tidyPlace,
  tidyTourTitle,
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

/** One operator in the vertical browse list: photo first, then what you can book and from how much. */
function OperatorListCard({ item, onPress }: { item: FeaturedTourOperator; onPress: () => void }) {
  const photo = photoUrl(item.images[0] || item.image);
  const price = formatTourPrice(item.lowestPricePerPerson, item.currency);
  const where = tidyPlace(item.where || item.location);
  const titles = item.packageTitles.slice(0, 2);
  const more = item.packageTitles.length - titles.length;
  const rating = item.averageRating && item.totalRatings > 0 ? item.averageRating : null;
  const facts = [
    `${item.packageCount} ${item.packageCount === 1 ? "trip" : "trips"}`,
    item.leadDuration ? `from ${tidyDuration(item.leadDuration)}` : null,
    item.completedTrips > 0 ? `${item.completedTrips} done` : null
  ].filter(Boolean) as string[];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.operatorName}`}
      onPress={onPress}
      style={({ pressed }) => [styles.opCard, pressed && styles.opPressed]}
    >
      <View style={styles.opPhoto}>
        <RemoteImage
          uri={photo}
          style={styles.opFill}
          placeholderColor={colors.primaryDeep}
          fallback={<TicketsPlane color="rgba(255,255,255,0.3)" size={44} />}
        />
        <PhotoScrim from={0.35} strength={0.85} />
        <View style={styles.opPhotoTop}>
          <View style={styles.opTag}>
            <BadgeCheck color={colors.primary} size={12} />
            <AppText variant="caption" weight="bold" style={styles.opTagInk}>
              Verified
            </AppText>
          </View>
          {rating ? (
            <View style={styles.opTag}>
              <Star color="#d97706" fill="#f59e0b" size={11} />
              <AppText variant="caption" weight="bold" style={styles.opTagInk}>
                {rating.toFixed(1)}
                <AppText variant="caption" tone="soft">
                  {" "}({item.totalRatings})
                </AppText>
              </AppText>
            </View>
          ) : item.confidenceScore ? (
            <View style={styles.opTag}>
              <TrendingUp color={colors.primary} size={12} />
              <AppText variant="caption" weight="bold" style={styles.opTagInk}>
                {Math.round(item.confidenceScore)}% confidence
              </AppText>
            </View>
          ) : null}
        </View>
        <View style={styles.opPhotoBottom}>
          <AppText variant="title" weight="extraBold" tone="inverse" numberOfLines={1}>
            {item.operatorName}
          </AppText>
          {where ? (
            <View style={styles.inlineRow}>
              <MapPin color={colors.brand[100]} size={12} />
              <AppText variant="caption" weight="semiBold" style={styles.opWhere} numberOfLines={1}>
                {where}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.opBody}>
        {titles.length ? (
          <View style={styles.opTrips}>
            {titles.map((t, i) => (
              <View key={t} style={[styles.opTripRow, i > 0 && styles.opTripLine]}>
                <View style={styles.opTripIcon}>
                  <Compass color={colors.primary} size={13} />
                </View>
                <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} style={styles.shrink}>
                  {tidyTourTitle(t)}
                </AppText>
              </View>
            ))}
            {more > 0 ? (
              <AppText variant="caption" weight="semiBold" tone="primary" style={styles.moreLine}>
                +{more} more {more === 1 ? "trip" : "trips"}
              </AppText>
            ) : null}
          </View>
        ) : null}

        <View style={styles.opFoot}>
          <View style={styles.flex}>
            {price ? (
              <>
                <AppText variant="caption" tone="soft">
                  From
                </AppText>
                <AppText variant="caption" tone="soft" numberOfLines={1}>
                  <AppText variant="titleSm" weight="extraBold" tone="primary">
                    {price}
                  </AppText>
                  {" "}/ person
                </AppText>
              </>
            ) : (
              <AppText variant="bodySmall" weight="bold" tone="primary">
                Price on request
              </AppText>
            )}
            <AppText variant="caption" tone="soft" numberOfLines={1}>
              {facts.join(" · ")}
            </AppText>
          </View>
          <View style={styles.opBtn}>
            <AppText variant="caption" weight="extraBold" tone="inverse">
              View trips
            </AppText>
            <ChevronRight color={colors.white} size={14} />
          </View>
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
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  opPressed: { opacity: 0.96, transform: [{ scale: 0.985 }] },
  opPhoto: { height: 184, backgroundColor: colors.primaryDeep },
  opFill: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  opPhotoTop: { position: "absolute", top: spacing[3], left: spacing[3], right: spacing[3], flexDirection: "row", justifyContent: "space-between", gap: spacing[2] },
  opTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: 4
  },
  opTagInk: { color: colors.ink },
  opPhotoBottom: { position: "absolute", left: spacing[3], right: spacing[3], bottom: spacing[3], gap: 2 },
  opWhere: { color: colors.brand[100], flexShrink: 1 },
  opBody: { padding: spacing[3], gap: spacing[3] },
  opTrips: {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  opTripRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingVertical: spacing[2] },
  opTripLine: { borderTopWidth: 1, borderTopColor: colors.border },
  opTripIcon: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  moreLine: { paddingBottom: spacing[2], paddingLeft: 32 },
  opFoot: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  opBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    paddingLeft: spacing[4],
    paddingRight: spacing[3],
    paddingVertical: spacing[2] + 2
  },
  center: { alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingHorizontal: spacing[4], paddingTop: spacing[5] }
});
