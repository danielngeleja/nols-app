import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  BadgeCheck,
  BedDouble,
  Building2,
  Car,
  Check,
  ChevronRight,
  Clock3,
  Compass,
  Gauge,
  Globe,
  Info,
  Landmark,
  MapPin,
  Mountain,
  Users,
  Utensils,
  Waves,
  X
} from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AppText, BottomActionBar, PhotoScrim, RouteLine, SafeScreen, ScreenHeader, StateView, TourItinerary } from "../components";
import { RootStackParamList } from "../navigation/types";
import {
  DiscoveryOperator,
  DiscoveryPackage,
  fetchTourOperator,
  formatTourPrice,
  routeStops,
  tidyDuration,
  tidyPlace,
  tidyTourTitle
} from "../tours";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TourPackageDetail">;

function categoryIcon(category: string): typeof Globe {
  const n = (category || "").toLowerCase();
  if (/(beach|marine|ocean|island|snorkel|diving|sea|coast)/.test(n)) return Waves;
  if (/(mountain|hiking|trek|climb|kilimanjaro|meru)/.test(n)) return Mountain;
  if (/(cultural|heritage|history|museum|tribe)/.test(n)) return Landmark;
  if (/(city|urban|town|classic move|transfer)/.test(n)) return Building2;
  if (/(safari|wildlife|game|nature|park|serengeti)/.test(n)) return Compass;
  return Globe;
}

function difficultyTone(difficulty: string): { bg: string; color: string } {
  const n = difficulty.toLowerCase();
  if (n === "easy") return { bg: "#e9f7ef", color: colors.success };
  if (n === "moderate") return { bg: colors.warningSurface, color: colors.warning };
  if (n === "challenging") return { bg: "#fdecec", color: colors.danger };
  return { bg: colors.brand[50], color: colors.primary };
}

const HERO_HEIGHT = 300;

export function TourPackageDetailScreen({ route, navigation }: Props) {
  const { agentId, operatorKey, packageId, operatorName } = route.params;
  const { token } = useAuth();
  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [pkg, setPkg] = useState<DiscoveryPackage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const op = await fetchTourOperator(operatorKey || agentId);
      if (!op) throw new Error("This package is no longer available.");
      // Only fall back to the first package when none was asked for; a missing package
      // must not silently show a different trip.
      const wanted = packageId != null && String(packageId) !== "";
      const found = wanted ? op.packages.find((p) => String(p.id ?? "") === String(packageId)) ?? null : op.packages[0] ?? null;
      if (!found) throw new Error("This package is no longer available.");
      setOperator(op);
      setPkg(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load package.");
    } finally {
      setLoading(false);
    }
  }, [agentId, operatorKey, packageId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <SafeScreen>
        <View style={styles.loadingCenter}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="bodySmall" tone="muted">
            Loading package...
          </AppText>
        </View>
      </SafeScreen>
    );
  }

  if (error || !operator || !pkg) {
    return (
      <SafeScreen>
        <ScreenHeader onBack={() => navigation.goBack()} title="Package" />
        <View style={styles.stateWrap}>
          <StateView title="Could not load package" message={error || "Package not found."} actionLabel="Try again" onAction={() => load()} />
        </View>
      </SafeScreen>
    );
  }

  const Cat = categoryIcon(pkg.category);
  const price = formatTourPrice(pkg.pricePerPerson, pkg.currency);
  // Only a real destination photo; otherwise the category artwork.
  const photo = pkg.image;
  const title = tidyTourTitle(pkg.title);
  const duration = tidyDuration(pkg.duration);
  const stops = routeStops(pkg.destination, pkg.meetingPoint);
  const openOperator = () =>
    navigation.navigate("TourOperator", { agentId: operator.agentId, operatorKey: operator.operatorKey, operatorName: operator.operatorName });

  const openBooking = () => {
    if (!token) {
      navigation.navigate("Login");
      return;
    }
    navigation.navigate("TourBookingReview", {
      agentId: operator.agentId,
      operatorKey: operator.operatorKey,
      packageId: pkg.id ?? packageId ?? "",
      packageName: pkg.title,
      operatorName: operator.operatorName
    });
  };

  const facts: Array<{ Icon: typeof Globe; label: string; value: string }> = [];
  if (duration) facts.push({ Icon: Clock3, label: "Duration", value: duration });
  if (pkg.groupSize) facts.push({ Icon: Users, label: "Group size", value: pkg.groupSize });
  if (pkg.accommodation) facts.push({ Icon: BedDouble, label: "Stay", value: pkg.accommodation });
  if (pkg.mealPlan) facts.push({ Icon: Utensils, label: "Meals", value: pkg.mealPlan });
  if (pkg.mode) facts.push({ Icon: Car, label: "Travel", value: pkg.mode });
  if (pkg.meetingPoint) facts.push({ Icon: MapPin, label: "Starts in", value: tidyPlace(pkg.meetingPoint) });

  const longAbout = (pkg.description || "").length > 260;

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero photo */}
        <View style={styles.hero}>
          {photo ? (
            <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <View style={styles.heroFallback}>
              <Cat color="rgba(255,255,255,0.14)" size={140} />
            </View>
          )}
          <PhotoScrim />
          <View style={styles.heroTop}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.roundBtn} hitSlop={6}>
              <ArrowLeft color={colors.ink} size={20} />
            </Pressable>
            {pkg.difficulty ? (
              <View style={[styles.diffBadge, { backgroundColor: difficultyTone(pkg.difficulty).bg }]}>
                <Gauge color={difficultyTone(pkg.difficulty).color} size={12} />
                <AppText variant="caption" weight="bold" style={{ color: difficultyTone(pkg.difficulty).color }}>
                  {pkg.difficulty}
                </AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.heroBottom}>
            <View style={styles.heroTag}>
              <Cat color={colors.white} size={12} />
              <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                {pkg.category}
              </AppText>
            </View>
            {duration ? (
              <View style={styles.heroTag}>
                <Clock3 color={colors.white} size={12} />
                <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                  {duration}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.sheet}>
          {/* Title and who runs it */}
          <View style={styles.titleBlock}>
            <AppText variant="title" weight="extraBold">
              {title}
            </AppText>
            <Pressable accessibilityRole="button" onPress={openOperator} style={styles.byRow} hitSlop={4}>
              <AppText variant="bodySmall" tone="muted">
                by
              </AppText>
              <AppText variant="bodySmall" weight="bold" tone="primary" numberOfLines={1} style={styles.shrink}>
                {operator.operatorName || operatorName}
              </AppText>
              <BadgeCheck color={colors.primary} size={15} />
            </Pressable>
            {stops.length > 1 ? (
              <View style={styles.routeBox}>
                <RouteLine stops={stops} />
              </View>
            ) : pkg.destination ? (
              <View style={styles.byRow}>
                <MapPin color={colors.softText} size={14} />
                <AppText variant="bodySmall" tone="muted" style={styles.shrink}>
                  {tidyPlace(pkg.destination)}
                </AppText>
              </View>
            ) : null}
          </View>

          {/* Key facts, one card with hairline rows */}
          {facts.length ? (
            <View style={styles.facts}>
              {facts.map((f, i) => (
                <View key={f.label} style={[styles.fact, i % 2 === 1 && styles.factRight, i >= 2 && styles.factLower]}>
                  <f.Icon color={colors.primary} size={16} />
                  <View style={styles.flex}>
                    <AppText variant="caption" tone="soft">
                      {f.label}
                    </AppText>
                    <AppText variant="bodySmall" weight="semiBold">
                      {f.value}
                    </AppText>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {/* About */}
          {pkg.description ? (
            <View style={styles.section}>
              <AppText variant="titleSm" weight="extraBold">
                About this trip
              </AppText>
              <AppText variant="bodySmall" tone="muted" style={styles.bodyText} numberOfLines={aboutOpen || !longAbout ? undefined : 5}>
                {pkg.description}
              </AppText>
              {longAbout ? (
                <Pressable accessibilityRole="button" onPress={() => setAboutOpen((v) => !v)} hitSlop={8}>
                  <AppText variant="caption" weight="bold" tone="primary">
                    {aboutOpen ? "Show less" : "Read more"}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Time based day by day plan */}
          {pkg.itinerary.length ? <TourItinerary days={pkg.itinerary} /> : null}

          {/* What the price covers */}
          {pkg.included.length || pkg.excluded.length ? (
            <View style={styles.section}>
              <AppText variant="titleSm" weight="extraBold">
                What the price covers
              </AppText>
              <View style={styles.coverCard}>
                {pkg.included.map((item) => (
                  <View key={`in-${item}`} style={styles.listRow}>
                    <View style={[styles.listMark, styles.listMarkIn]}>
                      <Check color={colors.success} size={12} />
                    </View>
                    <AppText variant="bodySmall" style={styles.flex}>
                      {item}
                    </AppText>
                  </View>
                ))}
                {pkg.included.length && pkg.excluded.length ? <View style={styles.hairline} /> : null}
                {pkg.excluded.map((item) => (
                  <View key={`out-${item}`} style={styles.listRow}>
                    <View style={[styles.listMark, styles.listMarkOut]}>
                      <X color={colors.danger} size={12} />
                    </View>
                    <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                      {item}
                    </AppText>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {pkg.notes ? (
            <View style={styles.note}>
              <Info color={colors.primary} size={16} />
              <View style={styles.flex}>
                <AppText variant="caption" weight="bold" tone="primary">
                  Note from the operator
                </AppText>
                <AppText variant="bodySmall" tone="muted" style={styles.bodyText}>
                  {pkg.notes}
                </AppText>
              </View>
            </View>
          ) : null}

          {/* Operator */}
          <Pressable accessibilityRole="button" onPress={openOperator} style={({ pressed }) => [styles.opCard, pressed && styles.pressed]}>
            <View style={styles.opLogo}>
              {operator.logoUrl ? (
                <Image source={{ uri: operator.logoUrl }} style={styles.opLogoImg} resizeMode="contain" />
              ) : (
                <Building2 color={colors.primary} size={22} />
              )}
            </View>
            <View style={styles.flex}>
              <AppText variant="caption" tone="soft">
                Run by a verified operator
              </AppText>
              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                {operator.operatorName || operatorName}
              </AppText>
              <AppText variant="caption" tone="primary" weight="semiBold">
                {operator.packageCount} {operator.packageCount === 1 ? "package" : "packages"}, see the operator
              </AppText>
            </View>
            <ChevronRight color={colors.softText} size={18} />
          </Pressable>
        </View>
      </ScrollView>

      {/* Price stays in reach while reading */}
      <BottomActionBar>
        <View style={styles.bar}>
          <View style={styles.flex}>
            {price ? (
              <>
                <AppText variant="caption" tone="soft">
                  From
                </AppText>
                <AppText variant="titleSm" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {price}
                  <AppText variant="caption" tone="soft">
                    {"  "}per person
                  </AppText>
                </AppText>
              </>
            ) : (
              <AppText variant="bodySmall" weight="bold">
                Price on request
              </AppText>
            )}
          </View>
          <Pressable accessibilityRole="button" onPress={openBooking} style={({ pressed }) => [styles.bookBtn, pressed && styles.pressed]}>
            <AppText variant="bodySmall" weight="extraBold" tone="inverse">
              Book this trip
            </AppText>
          </Pressable>
        </View>
      </BottomActionBar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  pressed: { opacity: 0.85 },
  loadingCenter: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingTop: spacing[5] },
  scroll: { paddingBottom: spacing[8] },

  // Hero
  hero: { height: HERO_HEIGHT, backgroundColor: colors.primaryDeep, overflow: "hidden" },
  heroFallback: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryDeep },
  heroTop: {
    position: "absolute",
    top: spacing[3],
    left: spacing[4],
    right: spacing[4],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.94)"
  },
  diffBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.sm, paddingHorizontal: spacing[2], paddingVertical: 4 },
  heroBottom: { position: "absolute", left: spacing[4], right: spacing[4], bottom: spacing[8], flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  heroTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.sm,
    backgroundColor: "rgba(1,42,38,0.55)",
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },

  // Content sheet overlapping the photo
  sheet: {
    marginTop: -spacing[5],
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[5],
    gap: spacing[6]
  },
  titleBlock: { gap: spacing[2] },
  byRow: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  routeBox: {
    borderRadius: radius.sm,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    marginTop: spacing[1]
  },

  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden"
  },
  fact: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: spacing[2], padding: spacing[3] },
  factRight: { borderLeftWidth: 1, borderLeftColor: colors.border },
  factLower: { borderTopWidth: 1, borderTopColor: colors.border },

  section: { gap: spacing[2] },
  bodyText: { lineHeight: 21 },

  coverCard: {
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  listRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], minWidth: 0 },
  listMark: { width: 20, height: 20, borderRadius: radius.full, alignItems: "center", justifyContent: "center", marginTop: 1 },
  listMarkIn: { backgroundColor: "#e9f7ef" },
  listMarkOut: { backgroundColor: "#fdecec" },
  hairline: { height: 1, backgroundColor: colors.border, marginVertical: spacing[1] },

  note: {
    flexDirection: "row",
    gap: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    padding: spacing[4]
  },

  opCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  opLogo: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    overflow: "hidden"
  },
  opLogoImg: { width: "88%", height: "88%" },

  bar: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  bookBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    paddingHorizontal: spacing[5],
    ...shadows.card
  }
});
