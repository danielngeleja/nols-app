import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SearchX, ArrowRight, ChevronRight, Clock, Search, X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import {
  LoadProblem,
  PageLoading,
  AppStack,
  AppText,
  FeaturedOperatorCarousel,
  GuestBottomNav,
  PropertyCard,
  SafeScreen,
  ScreenHeader,
  StateView,
  TripLine
} from "../components";
import { RootStackParamList } from "../navigation/types";
import { fetchPublicProperties, PublicPropertyCard } from "../properties";
import { colors, radius, shadows, spacing } from "../theme";
import { applyFeaturedTourFilters, FeaturedTourOperator, fetchAllFeaturedTourOperators } from "../tours";

type Props = NativeStackScreenProps<RootStackParamList, "Search">;

const RECENT_SEARCHES_KEY = "nolsaf:recentDestinationSearches";
const MAX_RECENT_SEARCHES = 5;

export function SearchScreen({ navigation, route }: Props) {
  const { status } = useAuth();
  const isAuthed = status === "authenticated";

  // Someone who comes with a place already chosen goes straight to its results.
  if (route.params?.filter === "places" || route.params?.destination) {
    return <PlacesSearch navigation={navigation} route={route} />;
  }

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={5}>
          <ScreenHeader title="Explore" onBack={() => navigation.goBack()} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search destinations"
            onPress={() => navigation.push("Search", { filter: "places" })}
            style={({ pressed }) => [styles.destinationSearch, pressed && styles.pressed]}
          >
            <Search color={colors.primary} size={20} />
            <AppText variant="bodySmall" tone="muted" numberOfLines={1} style={styles.flex}>City, town or national park</AppText>
            <View style={styles.destinationGo}><ArrowRight color={colors.white} size={19} /></View>
          </Pressable>
          <TripLine
            signedIn={isAuthed}
            onNights={() => navigation.navigate("VerifiedStays")}
            onMonths={() => navigation.navigate("LongStays")}
            onGroup={() => navigation.navigate(isAuthed ? "GroupStayRequest" : "Login")}
            onRide={() => navigation.navigate(isAuthed ? "MyRides" : "Login")}
            onTours={() => navigation.navigate("TourPackages")}
            onPay={() => navigation.navigate("Payments")}
          />
        </AppStack>
      </SafeScreen>
      {isAuthed ? null : <GuestBottomNav active="Search" />}
    </View>
  );
}

function PlacesSearch({ navigation, route }: Props) {
  const { status, user } = useAuth();
  const recentSearchesKey = `${RECENT_SEARCHES_KEY}:${status === "authenticated" && user ? user.id : "guest"}`;
  const initialDestination = route.params?.destination ?? "";
  const initialCity = route.params?.city;
  const initialPropertyType = route.params?.propertyType;
  const didRunInitialSearch = useRef(false);
  const [destination, setDestination] = useState(initialDestination);
  const [query, setQuery] = useState<string | null>(null);
  const [items, setItems] = useState<PublicPropertyCard[]>([]);
  const [operators, setOperators] = useState<FeaturedTourOperator[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [systemCommission, setSystemCommission] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    fetchSystemCommission().then(setSystemCommission).catch(() => setSystemCommission(0));
  }, []);

  useEffect(() => {
    fetchAllFeaturedTourOperators().then(setOperators).catch(() => setOperators([]));
  }, []);

  useEffect(() => {
    setRecentSearches([]);
    AsyncStorage.getItem(recentSearchesKey)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentSearches(parsed.filter((x) => typeof x === "string"));
      })
      .catch(() => {});
  }, [recentSearchesKey]);

  function rememberSearch(term: string) {
    setRecentSearches((prev) => {
      const next = [term, ...prev.filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
      AsyncStorage.setItem(recentSearchesKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function clearRecentSearches() {
    setRecentSearches([]);
    AsyncStorage.removeItem(recentSearchesKey).catch(() => {});
  }

  const tourResults = useMemo(
    () => (query ? applyFeaturedTourFilters(operators, { search: query }) : operators),
    [operators, query]
  );

  async function submitSearch(nextQuery = destination) {
    const q = nextQuery.trim();
    if (!q) {
      setSearched(false);
      setQuery(null);
      setItems([]);
      setError(null);
      return;
    }
    setSearched(true);
    setQuery(q);
    rememberSearch(q);
    setLoading(true);
    setError(null);
    try {
      const response = await fetchPublicProperties({
        q,
        city: initialCity,
        types: initialPropertyType,
        page: 1,
        pageSize: 12,
        sort: "newest"
      });
      setItems(response.items || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to search properties.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (didRunInitialSearch.current || !initialDestination) return;
    didRunInitialSearch.current = true;
    void submitSearch(initialDestination);
  }, [initialCity, initialDestination, initialPropertyType]);

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={5}>
          <ScreenHeader
            title="Browse destinations"
            subtitle="Verified stays and tours around any place in Tanzania."
            onBack={() => navigation.goBack()}
          />

          <View style={styles.searchBar}>
            <Search color={colors.softText} size={18} />
            <TextInput
              value={destination}
              onChangeText={setDestination}
              placeholder="City, town or national park"
              placeholderTextColor={colors.softText}
              returnKeyType="search"
              onSubmitEditing={() => submitSearch()}
              autoCorrect={false}
              style={styles.searchInput}
            />
            {destination ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setDestination("")} hitSlop={8} style={styles.searchClear}>
                <X color={colors.softText} size={14} strokeWidth={2.5} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search"
              onPress={() => submitSearch()}
              disabled={loading}
              style={({ pressed }) => [styles.searchGo, (!destination.trim() || loading) && styles.searchGoIdle, pressed && styles.pressed]}
            >
              {loading ? <ActivityIndicator color={colors.white} size="small" /> : <ArrowRight color={colors.white} size={18} strokeWidth={2.5} />}
            </Pressable>
          </View>

          {!searched && recentSearches.length > 0 ? (
            <AppStack gap={3}>
              <View style={styles.recentHeader}>
                <AppText variant="titleSm" weight="extraBold">
                  Recent searches
                </AppText>
                <Pressable accessibilityRole="button" onPress={clearRecentSearches} hitSlop={8}>
                  <AppText variant="caption" weight="extraBold" tone="primary">
                    Clear
                  </AppText>
                </Pressable>
              </View>
              <View style={styles.moreGroup}>
                {recentSearches.map((term, index) => (
                  <Pressable
                    key={term}
                    accessibilityRole="button"
                    onPress={() => {
                      setDestination(term);
                      void submitSearch(term);
                    }}
                    style={({ pressed }) => [styles.recentRowItem, index > 0 && styles.moreDivider, pressed && styles.moreRowPressed]}
                  >
                    <Clock color={colors.softText} size={16} />
                    <AppText variant="bodySmall" weight="semiBold" numberOfLines={1} style={styles.flex}>
                      {term}
                    </AppText>
                    <ChevronRight color={colors.softText} size={16} />
                  </Pressable>
                ))}
              </View>
            </AppStack>
          ) : null}

          {searched && query && !loading ? (
            <View style={styles.resultsHead}>
              <AppText variant="bodySmall" tone="muted" numberOfLines={1} style={styles.flex}>
                Results for <AppText variant="bodySmall" weight="extraBold">"{query}"</AppText>
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setDestination("");
                  void submitSearch("");
                }}
                hitSlop={8}
              >
                <AppText variant="caption" weight="extraBold" tone="primary">
                  New search
                </AppText>
              </Pressable>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.loadingBox}>
              <PageLoading label="Searching verified stays and tours" />
            </View>
          ) : error ? (
            <LoadProblem what="Your search" message={error} onRetry={submitSearch} />
          ) : searched && items.length === 0 && tourResults.length === 0 ? (
            <StateView
              Icon={SearchX} title="No matching results"
              message="Try a town, a park or a kind of stay."
            />
          ) : searched ? (
            <>
              {items.length > 0 ? (
                <AppStack gap={3}>
                  <View style={styles.recentHeader}>
                    <AppText variant="titleSm" weight="extraBold">
                      Stays
                    </AppText>
                    <AppText variant="caption" tone="soft">
                      {items.length} {items.length === 1 ? "stay" : "stays"}
                    </AppText>
                  </View>
                  {items.map((property) => (
                    <PropertyCard
                      key={property.id}
                      property={property}
                      systemCommission={systemCommission}
                      onPress={() => {
                        navigation.push("VerifiedStays", undefined);
                        navigation.push("PropertyDetail", { id: property.id, slug: property.slug, title: property.title });
                      }}
                    />
                  ))}
                </AppStack>
              ) : null}

              {tourResults.length > 0 ? (
                <AppStack gap={3}>
                  <View style={styles.recentHeader}>
                    <AppText variant="titleSm" weight="extraBold">
                      Tour packages
                    </AppText>
                    <AppText variant="caption" tone="soft">
                      {tourResults.length} {tourResults.length === 1 ? "operator" : "operators"}
                    </AppText>
                  </View>
                  <FeaturedOperatorCarousel
                    operators={tourResults}
                    onPressOperator={(op) => {
                      navigation.push("TourPackages", undefined);
                      navigation.push("TourOperator", { agentId: op.agentId, operatorKey: op.operatorKey, operatorName: op.operatorName });
                    }}
                  />
                </AppStack>
              ) : null}
            </>
          ) : null}
        </AppStack>
      </SafeScreen>

      {status === "authenticated" ? null : <GuestBottomNav active="Search" />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  screen: {
    paddingBottom: spacing[4]
  },
  destinationSearch: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingLeft: spacing[3],
    paddingRight: 5,
    borderWidth: 1,
    borderColor: colors.brand[200],
    borderRadius: radius.md,
    backgroundColor: colors.white
  },
  destinationGo: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.primary },
  moreGroup: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  moreRowPressed: {
    backgroundColor: colors.surface
  },
  moreDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.border
  },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    minHeight: 56,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingLeft: spacing[4],
    paddingRight: 6,
    ...shadows.card
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: 52,
    color: colors.ink,
    fontSize: 15
  },
  searchClear: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface
  },
  searchGo: {
    width: 44,
    height: 44,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },
  searchGoIdle: {
    opacity: 0.55
  },
  recentRowItem: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4]
  },
  resultsHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: 2
  },
  loadingBox: {
    alignItems: "center",
    gap: spacing[3],
    paddingVertical: spacing[8]
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }]
  }
});
