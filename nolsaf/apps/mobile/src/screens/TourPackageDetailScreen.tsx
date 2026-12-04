/**
 * Tour package (the trip page).
 *
 * The top of this page is where a traveller decides, so it answers in the order they ask:
 *
 *   1. Hero       the place, the trip name, who runs it
 *   2. Decide     three numbers: how long, how many of us, what a day costs
 *   3. Journey    the route with nights at each stop, then how you sleep, eat and travel
 *   4. Included   the headline inclusions as icons; tap to jump to the full list
 *   5. Story      about the trip, justified, folds behind a chevron
 *
 * Below that: the day by day plan, the full price cover, notes, and the operator.
 */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import {
  ArrowLeft,
  BadgeCheck,
  BedDouble,
  Building2,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  Compass,
  Gauge,
  Globe,
  Info,
  Landmark,
  MapPin,
  Mountain,
  UtensilsCrossed,
  Wallet,
  Waves
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  LayoutAnimation,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AppText, BottomActionBar, NolsafTrustCard, PhotoScrim, RemoteImage, SafeScreen, ScreenHeader, StateView, TourItinerary } from "../components";
import { groupInclusions, mergeInclusions, packedOf, routeNights, tripLength } from "../components/tripInsights";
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

/** Operator text arrives with hard line breaks mid-sentence; keep real paragraphs only. */
function cleanParagraphs(raw: string | null | undefined) {
  return String(raw || "")
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** "2 to 7 guests" -> { big: "2 to 7", small: "guests" }. */
function splitGroup(groupSize: string | null, minPax: number | null, maxPax: number | null) {
  if (minPax && maxPax) return { big: minPax === maxPax ? String(minPax) : `${minPax} to ${maxPax}`, small: "guests" };
  if (maxPax) return { big: `Up to ${maxPax}`, small: "guests" };
  const text = String(groupSize || "").trim();
  if (!text) return null;
  const m = text.match(/^(.*?\d[\d\s\w-]*?)\s+(guests?|people|persons?|pax|travellers?)$/i);
  return m ? { big: m[1], small: "guests" } : { big: text, small: "group" };
}

const PACKED_SHOWN = 4;
const COVER_SHOWN = 6;
/** Not-included items are things to budget for, so they read amber, never red. */
const EXTRA_INK = "#b45309";
const EXTRA_LINE = "#fcd34d";

export function TourPackageDetailScreen({ route, navigation }: Props) {
  const { agentId, operatorKey, packageId, operatorName } = route.params;
  const { token } = useAuth();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const heroHeight = Math.round(Math.min(Math.max(height * 0.5, 340), 460));

  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [pkg, setPkg] = useState<DiscoveryPackage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [overHero, setOverHero] = useState(true);
  const [coverY, setCoverY] = useState(0);
  const [coverOpen, setCoverOpen] = useState(false);

  const pageRef = useRef<ScrollView | null>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const drift = useRef(new Animated.Value(0)).current;
  const aboutTurn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => sub.remove();
  }, []);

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

  // A slow drift on the photo, back and forth: the place feels alive, never busy.
  useEffect(() => {
    if (reduceMotion || !pkg?.image) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 9000, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 9000, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, pkg?.image, drift]);

  const onPageScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
        listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          const over = e.nativeEvent.contentOffset.y < heroHeight - insets.top - 64;
          setOverHero((prev) => (prev === over ? prev : over));
        }
      }),
    [scrollY, heroHeight, insets.top]
  );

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
  const title = tidyTourTitle(pkg.title);
  const duration = tidyDuration(pkg.duration);
  const opName = operator.operatorName || operatorName || "Tour operator";
  const stops = routeStops(pkg.destination, pkg.meetingPoint);
  const { days, nights } = tripLength(pkg);
  const perStop = routeNights(pkg, stops, nights);
  const packed = packedOf(pkg);
  const shownChips = packed.chips.slice(0, PACKED_SHOWN);
  const moreCount = packed.chips.length - shownChips.length + Math.max(0, packed.others);
  const perDay = pkg.pricePerPerson && days && days > 1 ? formatTourPrice(Math.round(pkg.pricePerPerson / days), pkg.currency) : null;
  const group = splitGroup(pkg.groupSize, pkg.minPax, pkg.maxPax);
  const about = cleanParagraphs(pkg.description);
  const longAbout = about.length > 260;
  const start = tidyPlace(pkg.meetingPoint);
  const included = mergeInclusions(pkg.included);
  const extras = mergeInclusions(pkg.excluded);
  const coverGroups = groupInclusions(included);
  // Folded: the first COVER_SHOWN inclusions, still under their headings.
  let budget = coverOpen ? Infinity : COVER_SHOWN;
  const shownGroups = coverGroups
    .map((g) => {
      const items = g.items.slice(0, Math.max(0, budget));
      budget -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length);
  const hiddenIncluded = included.length - shownGroups.reduce((n, g) => n + g.items.length, 0);
  const toggleCover = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCoverOpen((v) => !v);
  };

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

  const toggleAbout = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    Animated.timing(aboutTurn, { toValue: aboutOpen ? 0 : 1, duration: 220, useNativeDriver: true }).start();
    setAboutOpen((v) => !v);
  };
  const aboutRotate = aboutTurn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
  const jumpToCover = () => pageRef.current?.scrollTo({ y: Math.max(0, coverY + heroHeight - insets.top - spacing[10]), animated: true });

  // How the days are lived: sleep, eat, travel. Only what the operator filled in.
  const living: Array<{ Icon: typeof Globe; label: string; value: string }> = [];
  if (pkg.accommodation) living.push({ Icon: BedDouble, label: "Sleep", value: pkg.accommodation });
  if (pkg.mealPlan) living.push({ Icon: UtensilsCrossed, label: "Eat", value: pkg.mealPlan });
  if (pkg.mode) living.push({ Icon: Car, label: "Travel", value: pkg.mode });

  // The three numbers that decide.
  const decide: Array<{ big: string; small: string }> = [];
  if (days) decide.push({ big: `${days} ${days === 1 ? "day" : "days"}`, small: nights ? `${nights} ${nights === 1 ? "night" : "nights"}` : "day trip" });
  else if (duration) decide.push({ big: duration, small: "length" });
  if (group) decide.push(group);
  if (perDay) decide.push({ big: perDay, small: "a day each" });
  else if (price) decide.push({ big: price, small: "per person" });

  // Hero motion: drift on the photo, parallax and stretch on the frame.
  const driftScale = drift.interpolate({ inputRange: [0, 1], outputRange: [1.04, 1.12] });
  const driftX = drift.interpolate({ inputRange: [0, 1], outputRange: [6, -10] });
  const heroTranslate = scrollY.interpolate({ inputRange: [-heroHeight, 0, heroHeight], outputRange: [-heroHeight / 2, 0, heroHeight * 0.45], extrapolateRight: "clamp" });
  const heroStretch = scrollY.interpolate({ inputRange: [-heroHeight, 0], outputRange: [2, 1], extrapolateRight: "clamp" });
  const heroTextFade = scrollY.interpolate({ inputRange: [0, heroHeight * 0.4], outputRange: [1, 0], extrapolate: "clamp" });
  const barFade = scrollY.interpolate({ inputRange: [heroHeight - insets.top - 120, heroHeight - insets.top - 64], outputRange: [0, 1], extrapolate: "clamp" });
  const tone = pkg.difficulty ? difficultyTone(pkg.difficulty) : null;

  return (
    <SafeAreaView style={styles.root} edges={["left", "right"]}>
      <StatusBar style={overHero ? "light" : "dark"} animated />

      <Animated.ScrollView
        ref={pageRef as never}
        style={styles.flex}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onPageScroll}
      >
        {/* 1. Hero: the place, the name, who runs it */}
        <Animated.View style={[styles.hero, { height: heroHeight, transform: [{ translateY: heroTranslate }, { scale: heroStretch }] }]}>
          <RemoteImage
            uri={pkg.image}
            style={StyleSheet.absoluteFill}
            placeholderColor={colors.primaryDeep}
            imageStyle={{ transform: [{ scale: driftScale }, { translateX: driftX }] }}
            fallback={<Cat color="rgba(255,255,255,0.14)" size={120} />}
          />
          <PhotoScrim from={0.3} strength={0.94} />
        </Animated.View>

        <Animated.View pointerEvents="box-none" style={[styles.heroText, { top: heroHeight - 196, opacity: heroTextFade }]}>
          <View style={styles.heroTags}>
            {pkg.category ? (
              <View style={styles.heroTag}>
                <Cat color={colors.white} size={12} />
                <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                  {pkg.category}
                </AppText>
              </View>
            ) : null}
            {duration ? (
              <View style={styles.heroTag}>
                <Clock3 color={colors.white} size={12} />
                <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                  {duration}
                </AppText>
              </View>
            ) : null}
          </View>
          <AppText variant="headline" weight="extraBold" tone="inverse" numberOfLines={3} style={styles.heroTitle}>
            {title}
          </AppText>
          <Pressable accessibilityRole="button" accessibilityLabel={`Run by ${opName}, see the operator`} onPress={openOperator} style={styles.byRow} hitSlop={6}>
            <View style={styles.byLogo}>
              <RemoteImage
                uri={operator.logoUrl}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
                placeholderColor={colors.white}
                fallback={<Building2 color={colors.primary} size={12} />}
              />
            </View>
            <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={[styles.byText, styles.shrink]}>
              {opName}
            </AppText>
            <BadgeCheck color={colors.brand[200]} size={15} />
            <ChevronRight color="rgba(255,255,255,0.6)" size={14} />
          </Pressable>
        </Animated.View>

        <View style={styles.sheet}>
          {/* 2. Decide: three numbers */}
          {decide.length ? (
            <View style={styles.decide}>
              {decide.map((d, i) => (
                <View key={`${d.small}-${i}`} style={[styles.decideCell, i > 0 && styles.decideCellSep]}>
                  <AppText variant="body" weight="extraBold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={i === decide.length - 1 && perDay ? styles.decideMoney : null}>
                    {d.big}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    {d.small}
                  </AppText>
                </View>
              ))}
            </View>
          ) : null}

          {/* 3. Journey */}
          {stops.length > 1 || living.length ? (
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <AppText variant="titleSm" weight="extraBold">
                  Your journey
                </AppText>
                {start ? (
                  <View style={styles.inlineRow}>
                    <MapPin color={colors.softText} size={12} />
                    <AppText variant="caption" tone="soft" numberOfLines={1}>
                      Starts in {start}
                    </AppText>
                  </View>
                ) : null}
              </View>

              {stops.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={stops.length > 4} contentContainerStyle={styles.routeScroll}>
                  {stops.map((stop, i) => {
                    const n = perStop?.[i] ?? 0;
                    const first = i === 0;
                    const lastStop = i === stops.length - 1;
                    const note = perStop ? (n ? `${n} ${n === 1 ? "night" : "nights"}` : first ? "Start" : "Day visit") : first ? "Start" : null;
                    return (
                      <View key={`${stop}-${i}`} style={[styles.routeStop, stops.length > 4 && styles.routeStopFixed]}>
                        <View style={styles.routeTrack}>
                          <View style={[styles.routeLine, first && styles.routeLineHidden]} />
                          <View style={[styles.routeDot, (first || lastStop) && styles.routeDotEnd, n > 0 && styles.routeDotStay]} />
                          <View style={[styles.routeLine, lastStop && styles.routeLineHidden]} />
                        </View>
                        <AppText variant="caption" weight="bold" numberOfLines={2} style={styles.routeName}>
                          {stop}
                        </AppText>
                        {note ? (
                          <AppText variant="caption" tone={n > 0 ? "primary" : "soft"} weight={n > 0 ? "bold" : undefined} numberOfLines={1} style={styles.center}>
                            {note}
                          </AppText>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              ) : null}

              {living.length ? (
                <View style={[styles.living, stops.length > 1 && styles.livingSep]}>
                  {living.map((l) => (
                    <View key={l.label} style={styles.livingRow}>
                      <View style={styles.livingIcon}>
                        <l.Icon color={colors.primary} size={15} />
                      </View>
                      <AppText variant="caption" tone="soft" style={styles.livingLabel}>
                        {l.label}
                      </AppText>
                      <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>
                        {l.value}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* 4. Included at a glance; the full list is further down */}
          {shownChips.length ? (
            <Pressable accessibilityRole="button" accessibilityLabel="See everything the price covers" onPress={jumpToCover} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
              <View style={styles.cardHead}>
                <AppText variant="titleSm" weight="extraBold">
                  Included
                </AppText>
                <View style={styles.inlineRow}>
                  {packed.parkFees ? (
                    <AppText variant="caption" weight="bold" tone="success">
                      Park fees in the price
                    </AppText>
                  ) : null}
                  <ChevronDown color={colors.softText} size={16} />
                </View>
              </View>
              <View style={styles.packed}>
                {shownChips.map((chip) => (
                  <View key={chip.key} style={styles.packedItem}>
                    <View style={styles.packedIcon}>
                      <chip.icon color={colors.primary} size={17} strokeWidth={2} />
                      <View style={styles.packedTick}>
                        <Check color={colors.white} size={8} strokeWidth={4} />
                      </View>
                    </View>
                    <AppText variant="caption" weight="semiBold" numberOfLines={1} style={styles.center}>
                      {chip.label}
                    </AppText>
                  </View>
                ))}
                {moreCount > 0 ? (
                  <View style={styles.packedItem}>
                    <View style={[styles.packedIcon, styles.packedMore]}>
                      <AppText variant="caption" weight="extraBold" tone="primary">
                        +{moreCount}
                      </AppText>
                    </View>
                    <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.center}>
                      more
                    </AppText>
                  </View>
                ) : null}
              </View>
            </Pressable>
          ) : null}

          {/* 5. Story */}
          {about ? (
            <View style={styles.section}>
              <AppText variant="titleSm" weight="extraBold">
                About this trip
              </AppText>
              <Pressable disabled={!longAbout} onPress={toggleAbout}>
                <AppText variant="bodySmall" tone="muted" style={styles.aboutText} numberOfLines={aboutOpen || !longAbout ? undefined : 5}>
                  {about}
                </AppText>
              </Pressable>
              {longAbout ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={aboutOpen ? "Show less" : "Show the full story"}
                  onPress={toggleAbout}
                  hitSlop={8}
                  style={({ pressed }) => [styles.chevronBtn, pressed && styles.pressed]}
                >
                  <Animated.View style={{ transform: [{ rotate: aboutRotate }] }}>
                    <ChevronDown color={colors.primary} size={18} />
                  </Animated.View>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Time based day by day plan */}
          {pkg.itinerary.length ? <TourItinerary days={pkg.itinerary} /> : null}

          {/* What the price covers */}
          {pkg.included.length || pkg.excluded.length ? (
            <View style={styles.section} onLayout={(e) => setCoverY(e.nativeEvent.layout.y)}>
              <AppText variant="titleSm" weight="extraBold">
                What the price covers
              </AppText>
              <View style={styles.coverCard}>
                {/* The deal in one look */}
                <View style={styles.balance}>
                  <View style={styles.balanceLabels}>
                    {included.length ? (
                      <View style={styles.inlineRow}>
                        <View style={[styles.balanceDot, { backgroundColor: colors.success }]} />
                        <AppText variant="caption" weight="extraBold">
                          {included.length} included
                        </AppText>
                      </View>
                    ) : (
                      <View />
                    )}
                    {extras.length ? (
                      <View style={styles.inlineRow}>
                        <View style={[styles.balanceDot, { backgroundColor: EXTRA_INK }]} />
                        <AppText variant="caption" weight="bold" tone="muted">
                          {extras.length} to plan for yourself
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.balanceBar}>
                    {included.length ? <View style={[styles.balanceSeg, { flex: included.length, backgroundColor: colors.success }]} /> : null}
                    {extras.length ? <View style={[styles.balanceSeg, { flex: extras.length, backgroundColor: EXTRA_LINE }]} /> : null}
                  </View>
                </View>

                {/* Included, under the headings travellers think in */}
                {shownGroups.map((group) => (
                  <View key={group.title} style={styles.coverGroup}>
                    <View style={styles.coverGroupHead}>
                      <View style={styles.coverGroupIcon}>
                        <group.icon color={colors.primary} size={13} />
                      </View>
                      <AppText variant="caption" weight="extraBold" tone="soft" style={styles.kicker}>
                        {group.title}
                      </AppText>
                    </View>
                    {group.items.map((item) => (
                      <View key={`in-${item}`} style={styles.listRow}>
                        <Check color={colors.success} size={15} strokeWidth={2.6} style={styles.listTick} />
                        <AppText variant="bodySmall" style={styles.flex}>
                          {item}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ))}
                {hiddenIncluded > 0 || coverOpen ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={coverOpen ? "Show fewer" : `Show ${hiddenIncluded} more included`}
                    onPress={toggleCover}
                    style={({ pressed }) => [styles.coverMore, pressed && styles.pressed]}
                  >
                    {!coverOpen ? (
                      <AppText variant="caption" weight="bold" tone="primary">
                        +{hiddenIncluded}
                      </AppText>
                    ) : null}
                    {coverOpen ? <ChevronUp color={colors.primary} size={16} /> : <ChevronDown color={colors.primary} size={16} />}
                  </Pressable>
                ) : null}

                {/* Not in the price: practical help, not a warning */}
                {extras.length ? (
                  <View style={styles.extras}>
                    <View style={styles.inlineRow}>
                      <Wallet color={EXTRA_INK} size={15} />
                      <AppText variant="bodySmall" weight="extraBold" style={{ color: EXTRA_INK }}>
                        Plan for these yourself
                      </AppText>
                    </View>
                    <View style={styles.extrasGrid}>
                      {extras.map((item) => (
                        <View key={`out-${item}`} style={styles.extraItem}>
                          <View style={styles.extraDot} />
                          <AppText variant="caption" weight="semiBold" style={styles.flex}>
                            {item}
                          </AppText>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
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

          {/* Where NoLSAF stands on this trip, right above Book this trip. An older API sends no
              score; then the plain operator card below stands in. */}
          {pkg.trust ? (
            <NolsafTrustCard
              trust={pkg.trust}
              operator={{
                name: opName,
                onPress: openOperator,
                logo: (
                  <View style={styles.trustLogo}>
                    <RemoteImage
                      uri={operator.logoUrl}
                      style={StyleSheet.absoluteFill}
                      resizeMode="contain"
                      placeholderColor={colors.brand[50]}
                      fallback={<Building2 color={colors.primary} size={12} />}
                    />
                  </View>
                )
              }}
            />
          ) : (
          <Pressable accessibilityRole="button" onPress={openOperator} style={({ pressed }) => [styles.opCard, pressed && styles.pressed]}>
            <View style={styles.opLogo}>
              <RemoteImage
                uri={operator.logoUrl}
                style={styles.opLogoImg}
                resizeMode="contain"
                placeholderColor="transparent"
                fallback={<Building2 color={colors.primary} size={22} />}
              />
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
          )}
        </View>
      </Animated.ScrollView>

      {/* Top bar: floats on the photo, turns solid once the photo has scrolled away */}
      <View pointerEvents="box-none" style={[styles.topBar, { paddingTop: insets.top + spacing[2] }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.topBarSolid, { opacity: barFade }]} />
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.roundBtn} hitSlop={6}>
          <ArrowLeft color={colors.ink} size={20} />
        </Pressable>
        <Animated.View style={[styles.topTitle, { opacity: barFade }]} pointerEvents="none">
          <AppText variant="body" weight="extraBold" numberOfLines={1}>
            {title}
          </AppText>
        </Animated.View>
        {pkg.difficulty && tone ? (
          <View style={[styles.diffBadge, { backgroundColor: tone.bg }]}>
            <Gauge color={tone.color} size={12} />
            <AppText variant="caption" weight="bold" style={{ color: tone.color }}>
              {pkg.difficulty}
            </AppText>
          </View>
        ) : null}
      </View>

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
  center: { textAlign: "center" },
  pressed: { opacity: 0.85 },
  loadingCenter: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingTop: spacing[5] },
  scroll: { paddingBottom: spacing[8] },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 },

  // 1. Hero
  hero: { backgroundColor: colors.primaryDeep, overflow: "hidden" },
  heroText: { position: "absolute", left: spacing[4], right: spacing[4], gap: spacing[2] },
  heroTags: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  heroTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.full,
    backgroundColor: "rgba(1,42,38,0.55)",
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },
  heroTitle: { letterSpacing: -0.4, textShadowColor: "rgba(0,0,0,0.25)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 },
  byRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0, alignSelf: "flex-start", maxWidth: "100%" },
  byLogo: { width: 22, height: 22, borderRadius: 6, overflow: "hidden", backgroundColor: colors.white },
  byText: { color: "rgba(255,255,255,0.92)" },

  // Top bar
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[2]
  },
  topBarSolid: { backgroundColor: colors.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  topTitle: { flex: 1, minWidth: 0 },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.95)",
    ...shadows.card
  },
  diffBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 5, marginLeft: "auto" },

  // Content sheet overlapping the photo
  sheet: {
    marginTop: -spacing[4],
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    gap: spacing[5]
  },

  // 2. Decide
  decide: {
    flexDirection: "row",
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing[3],
    ...shadows.card
  },
  decideCell: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: spacing[2], gap: 2 },
  decideCellSep: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  decideMoney: { color: colors.primary },

  // Cards
  card: { borderRadius: radius.lg, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, padding: spacing[4], gap: spacing[4] },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },

  // 3. Journey
  routeScroll: { flexGrow: 1 },
  routeStop: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  routeStopFixed: { flex: 0, width: 84 },
  routeTrack: { flexDirection: "row", alignItems: "center", alignSelf: "stretch", height: 14 },
  routeLine: { flex: 1, height: 2, backgroundColor: colors.brand[200] },
  routeLineHidden: { backgroundColor: "transparent" },
  routeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand[300] },
  routeDotStay: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  routeDotEnd: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.white, borderWidth: 3, borderColor: colors.primary },
  routeName: { textAlign: "center", paddingHorizontal: 2 },
  living: { gap: spacing[2] },
  livingSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[3] },
  livingRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  livingIcon: { width: 30, height: 30, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  livingLabel: { width: 44 },

  // 4. Included
  packed: { flexDirection: "row" },
  packedItem: { flex: 1, minWidth: 0, alignItems: "center", gap: 6, paddingHorizontal: 2 },
  packedIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  packedTick: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.white
  },
  packedMore: { backgroundColor: colors.white, borderWidth: 1, borderStyle: "dashed", borderColor: colors.brand[200] },

  // 5. Story
  section: { gap: spacing[2] },
  bodyText: { lineHeight: 21 },
  aboutText: { lineHeight: 22, textAlign: "justify" },
  chevronBtn: {
    alignSelf: "center",
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },

  coverCard: {
    gap: spacing[4],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4]
  },
  kicker: { textTransform: "uppercase", letterSpacing: 0.8 },
  balance: { gap: spacing[2] },
  balanceLabels: { flexDirection: "row", justifyContent: "space-between", gap: spacing[3] },
  balanceDot: { width: 8, height: 8, borderRadius: 4 },
  balanceBar: { flexDirection: "row", gap: 3, height: 6 },
  balanceSeg: { borderRadius: 3 },
  coverGroup: { gap: spacing[2] },
  coverGroupHead: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  coverGroupIcon: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  listRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing[2], minWidth: 0, paddingLeft: 4 },
  listTick: { marginTop: 2 },
  coverMore: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    alignSelf: "center",
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: 6
  },
  extras: { gap: spacing[3], borderRadius: radius.md, backgroundColor: "#fffbeb", padding: spacing[3] },
  extrasGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[2] },
  extraItem: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: 6, paddingRight: spacing[2] },
  extraDot: { width: 6, height: 6, borderRadius: 3, marginTop: 6, backgroundColor: EXTRA_LINE },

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
  trustLogo: { width: 22, height: 22, borderRadius: 6, overflow: "hidden", borderWidth: 1, borderColor: colors.border },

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
