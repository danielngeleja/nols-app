import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, Building2, Car, ChevronRight, Clock, House, Search, TicketsPlane, UsersRound, Wallet, X } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { fetchSystemCommission } from "../bookings/checkoutApi";
import {
  AppStack,
  AppText,
  FeaturedOperatorCarousel,
  GuestBottomNav,
  PropertyCard,
  SafeScreen,
  ScreenHeader,
  StateView
} from "../components";
import { RootStackParamList } from "../navigation/types";
import { fetchPublicProperties, PublicPropertyCard } from "../properties";
import { colors, radius, shadows, spacing } from "../theme";
import { applyFeaturedTourFilters, FeaturedTourOperator, fetchAllFeaturedTourOperators } from "../tours";

type Props = NativeStackScreenProps<RootStackParamList, "Search">;

type IconType = typeof Building2;

const RECENT_SEARCHES_KEY = "nolsaf:recentDestinationSearches";
const MAX_RECENT_SEARCHES = 5;

const SERVICE_TONES = {
  stays: { accent: colors.primary, tint: colors.brand[50] },
  tours: { accent: "#9A5A13", tint: "#FFF7E8" },
  groups: { accent: "#4F5FA8", tint: "#F1F3FB" },
  rides: { accent: "#176B78", tint: "#EDF7F8" }
} as const;

export function SearchScreen({ navigation, route }: Props) {
  const { status } = useAuth();
  const isAuthed = status === "authenticated";

  if (route.params?.filter === "places") {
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
            <Search color={colors.primary} size={21} />
            <View style={styles.flex}>
              <AppText variant="bodySmall" weight="bold">Search destinations</AppText>
              <AppText variant="caption" tone="muted">City, town or national park</AppText>
            </View>
            <ChevronRight color={colors.primary} size={17} />
          </Pressable>

          <AppStack gap={1}>
            <AppText variant="titleSm" weight="bold" accessibilityRole="header">Stays</AppText>
            <View>
              <ExploreRow Icon={Building2} title="Verified stays" text="Hotels, lodges and apartments"
                {...SERVICE_TONES.stays} onPress={() => navigation.navigate("VerifiedStays")} />
              <ExploreRow Icon={House} title="Long stays" text="Homes with monthly rent"
                divider onPress={() => navigation.navigate("LongStays")} />
              <ExploreRow Icon={UsersRound} title="Group stays" text="Accommodation for group trips"
                {...SERVICE_TONES.groups} divider
                onPress={() => navigation.navigate(isAuthed ? "GroupStayRequest" : "Login")} />
            </View>
          </AppStack>

          <AppStack gap={1}>
            <AppText variant="titleSm" weight="bold" accessibilityRole="header">Travel services</AppText>
            <View>
              <ExploreRow Icon={TicketsPlane} title="Tour packages" text="Trips from local operators"
                {...SERVICE_TONES.tours} onPress={() => navigation.navigate("TourPackages")} />
              <ExploreRow Icon={Car} title="Rides" text="Airport transfers and local rides"
                {...SERVICE_TONES.rides} divider onPress={() => navigation.navigate(isAuthed ? "MyRides" : "Login")} />
              <ExploreRow Icon={Wallet} title="Payments" text="Payment methods and guidance"
                divider onPress={() => navigation.navigate("Payments")} />
            </View>
          </AppStack>
        </AppStack>
      </SafeScreen>
      {isAuthed ? null : <GuestBottomNav active="Search" />}
    </View>
  );
}

function ExploreRow({
  Icon,
  title,
  text,
  accent = colors.primary,
  tint = colors.brand[50],
  divider,
  onPress
}: {
  Icon: IconType;
  title: string;
  text: string;
  accent?: string;
  tint?: string;
  divider?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      onPress={onPress}
      style={({ pressed }) => [styles.exploreRow, divider && styles.exploreDivider, pressed && styles.exploreRowPressed]}
    >
      <View style={[styles.exploreIcon, { backgroundColor: tint }]}>
        <Icon color={accent} size={19} />
      </View>
      <View style={styles.flex}>
        <AppText variant="body" weight="semiBold">{title}</AppText>
        <AppText variant="caption" tone="muted">{text}</AppText>
      </View>
      <ChevronRight color={colors.softText} size={17} />
    </Pressable>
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
              <ActivityIndicator color={colors.primary} />
              <AppText variant="bodySmall" tone="muted">
                Searching verified stays and tours
              </AppText>
            </View>
          ) : error ? (
            <StateView title="Search failed" message={error} actionLabel="Try again" onAction={submitSearch} />
          ) : searched && items.length === 0 && tourResults.length === 0 ? (
            <StateView
              title="No matching results"
              message="Try Tanzania, Dar es Salaam, Arusha, Zanzibar, hotel, lodge, park or tour."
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
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    backgroundColor: colors.brand[50],
    borderRadius: radius.lg
  },
  exploreRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingVertical: spacing[2]
  },
  exploreDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  exploreRowPressed: { opacity: 0.7 },
  exploreIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center"
  },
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
