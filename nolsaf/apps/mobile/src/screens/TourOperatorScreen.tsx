/**
 * Tour operator profile.
 *
 * The job of this screen is to make someone far away feel the place before they read a word,
 * then give them every reason to trust the operator, then put the trips in their hand.
 * Order of the page, top to bottom:
 *
 *   1. Top       photos in their own rounded card (swipe, story bars, slow drift), then logo and name
 *   2. Trust     a trust line: up to four facts NoLSAF checked, as stops on one line
 *   3. Feel      the kinds of experiences they run, as slim chips in two sliding rows
 *   4. Trips     slim trip rows: day tile, title, sliding route line, included icons, price
 *   5. Story     about (justified, folds behind a chevron) and the crew, as photos
 *   6. Facts     offer, places, fleet, specialties: one FactPanel (split bar, then a row per group)
 *                (header with count, named groups, two column grid, one chevron to unfold)
 *
 * A sticky bar keeps the lowest price and a way to the trips in reach the whole time.
 * Every remote photo goes through RemoteImage, so a broken upload never shows an empty box.
 */
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import {
  ArrowLeft,
  BadgeCheck,
  BedDouble,
  Binoculars,
  Building2,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Compass,
  CreditCard,
  Globe,
  Heart,
  Images,
  Landmark,
  Languages,
  Lock,
  MapPin,
  Mountain,
  Package,
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Users,
  Waves
} from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, PhotoScrim, RemoteImage, SafeScreen, StateView } from "../components";
import { PhotoTour } from "../components/PhotoTour";
import { packedOf, tripLength } from "../components/tripInsights";
import { RootStackParamList } from "../navigation/types";
import {
  DiscoveryOperator,
  DiscoveryPackage,
  fetchTourOperator,
  formatTourPrice,
  tidyDuration,
  tidyPlace,
  tidyTourTitle
} from "../tours";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "TourOperator">;
type Icon = typeof Globe;

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

/** Icon for a kind of trip, read from its name. */
function categoryIcon(category: string): Icon {
  const n = category.toLowerCase();
  if (/(beach|marine|ocean|island|snorkel|diving|sea|coast)/.test(n)) return Waves;
  if (/(mountain|hiking|trek|climb|kilimanjaro|meru)/.test(n)) return Mountain;
  if (/(cultural|heritage|history|museum|tribe)/.test(n)) return Landmark;
  if (/(city|urban|town|classic move|transfer)/.test(n)) return Building2;
  if (/(safari|wildlife|game|nature|park|serengeti)/.test(n)) return Binoculars;
  return Compass;
}

/** "AB" from "Acme Bush Safaris", for a logo that did not load. */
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

/** "Tarangire, Serengeti, Ngorongoro" as route stops. */
function routeStops(destination: string) {
  return destination
    .split(/\s*(?:,|->|→|>|\/|\band\b|&)\s*/i)
    .map((s) => tidyPlace(s).replace(/\s+(National Park|Conservation Area|Game Reserve)$/i, "").trim())
    .filter(Boolean)
    .slice(0, 5);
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

/** "MARA", "Mara" and "Mara / Serengeti" are one place: keep the fullest name, in tidy case. */
function uniquePlaces(list: string[]) {
  const byKey = new Map<string, string>();
  for (const raw of list) {
    const label = tidyPlace(raw);
    const key = label.split("/")[0].trim().toLowerCase();
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || label.length > prev.length) byKey.set(key, label);
  }
  return [...byKey.values()];
}

/** Services sorted into what a traveller asks about, in the order they ask it. */
const OFFER_GROUPS: Array<{ title: string; icon: Icon; test: RegExp }> = [
  { title: "Getting around", icon: Car, test: /(transfer|pick.?up|drop.?off|airport|road|flight|charter|vehicle|car hire|rental|shuttle|transport)/i },
  { title: "Where you stay", icon: BedDouble, test: /(accommodation|lodge|camp|hotel|stay|booking|reservation)/i },
  { title: "On the trip", icon: Binoculars, test: /(safari|tour|walk|balloon|cultur|game|trek|climb|hik|beach|excursion|photo|bird|boat|snorkel|div|meal|food|picnic)/i },
  { title: "Care and support", icon: ShieldCheck, test: /(support|emergency|meet|greet|guide|insurance|visa|concierge|assist|medical|first.?aid|24\s*\/\s*7|translat)/i }
];

function groupOffers(services: string[]): FactGroup[] {
  const groups = OFFER_GROUPS.map((g) => ({ title: g.title, icon: g.icon, items: [] as Fact[] }));
  const more: Fact[] = [];
  for (const label of services) {
    const at = OFFER_GROUPS.findIndex((g) => g.test.test(label));
    (at >= 0 ? groups[at].items : more).push({ label });
  }
  return [...groups, { title: "More", icon: Check, items: more }].filter((g) => g.items.length);
}

const SLIDE_MS = 6500;
const STORY_MAX = 8;

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function TourOperatorScreen({ route, navigation }: Props) {
  const { agentId, operatorKey, operatorName } = route.params;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // The photos sit in their own rounded card, inside the page margins.
  const cardW = width - spacing[4] * 2;
  const photoH = Math.round(Math.min(Math.max(height * 0.26, 190), 240));

  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [autoSlide, setAutoSlide] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [tour, setTour] = useState<{ index: number; viewer: boolean } | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [sheetY, setSheetY] = useState(0);
  const [tripsY, setTripsY] = useState(0);

  const galleryRef = useRef<ScrollView | null>(null);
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
      if (!op) throw new Error("This operator has no approved packages right now.");
      setOperator(op);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load operator.");
    } finally {
      setLoading(false);
    }
  }, [agentId, operatorKey]);

  useEffect(() => {
    void load();
  }, [load]);

  // One flat list for the photo tour, plus sections that point into it.
  const tourData = useMemo(() => {
    const sections = operator?.photoSections ?? [];
    const images: string[] = [];
    const grouped = sections.map((section) => ({
      title: section.title,
      imageIndexes: section.images.map((url) => images.push(url) - 1)
    }));
    return { images, sections: grouped };
  }, [operator]);

  // Hero opens on a photo no trip card uses, so the page never shows the same picture twice in a row.
  const heroImages = useMemo(() => {
    const all = operator?.images ?? [];
    const covers = new Set((operator?.packages ?? []).map((p) => p.image).filter(Boolean));
    return [...all.filter((u) => !covers.has(u)), ...all.filter((u) => covers.has(u))];
  }, [operator]);

  // Auto slide while nothing is being touched.
  useEffect(() => {
    if (!autoSlide || heroImages.length <= 1) return;
    const timer = setInterval(() => {
      setPhotoIndex((cur) => {
        const next = (cur + 1) % heroImages.length;
        galleryRef.current?.scrollTo({ x: next * cardW, animated: true });
        return next;
      });
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [autoSlide, heroImages.length, cardW]);

  // Slow drift on the photo in view: the difference between a picture and a place.
  useEffect(() => {
    drift.stopAnimation();
    drift.setValue(0);
    if (reduceMotion) return;
    Animated.timing(drift, { toValue: 1, duration: SLIDE_MS + 1500, easing: Easing.linear, useNativeDriver: true }).start();
  }, [photoIndex, reduceMotion, drift]);

  const onPageScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }), [scrollY]);

  if (loading) {
    return (
      <SafeScreen>
        <View style={styles.loadingCenter}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="bodySmall" tone="muted">
            Loading operator...
          </AppText>
        </View>
      </SafeScreen>
    );
  }

  if (error || !operator) {
    return (
      <SafeScreen>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.plainBack}>
          <ArrowLeft color={colors.ink} size={20} />
        </Pressable>
        <View style={styles.stateWrap}>
          <StateView title="Could not load operator" message={error || "Operator not found."} actionLabel="Try again" onAction={() => load()} />
        </View>
      </SafeScreen>
    );
  }

  const name = operator.operatorName || operatorName || "Tour operator";
  const location = tidyPlace(operator.location);
  const rated = operator.totalRatings > 0 && operator.averageRating != null;
  const crew = operator.photoSections.find((s) => s.key === "team")?.images ?? [];
  const hasFleet = operator.vehiclePhotos.length > 0 || operator.fleet.length > 0 || operator.tools.length > 0;
  const about = cleanParagraphs(operator.description);
  const longAbout = about.length > 240;
  const lowest = formatTourPrice(operator.lowestPricePerPerson, operator.currency);
  const parks = uniquePlaces(operator.registeredParks);
  const regions = uniquePlaces(operator.operatingRegions);
  const fleetCount = operator.fleet.reduce((n, v) => n + (v.count ?? 1), 0);
  // Services arrive merged with experiences and specialties, which have their own sections here.
  const shownElsewhere = new Set([...operator.tourismTypes, ...operator.specializations].map((s) => s.trim().toLowerCase()));
  const offerGroups = groupOffers(operator.services.filter((s) => !shownElsewhere.has(s.trim().toLowerCase())));
  const offerCount = offerGroups.reduce((n, g) => n + g.items.length, 0);
  const badges = tripBadges(operator.packages);

  const toggleAbout = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    Animated.timing(aboutTurn, { toValue: aboutOpen ? 0 : 1, duration: 220, useNativeDriver: true }).start();
    setAboutOpen((v) => !v);
  };
  const aboutRotate = aboutTurn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });

  // Proof, only from what the operator actually filled in.
  const credentials: Array<{ icon: Icon; strong: string; soft: string; tone?: "primary" | "gold" }> = [
    { icon: BadgeCheck, strong: "Verified", soft: "by NoLSAF", tone: "primary" }
  ];
  if (rated) credentials.push({ icon: Star, strong: (operator.averageRating as number).toFixed(1), soft: `${operator.totalRatings} ${operator.totalRatings === 1 ? "review" : "reviews"}`, tone: "gold" });
  if (operator.registeredParks.length) credentials.push({ icon: ShieldCheck, strong: String(operator.registeredParks.length), soft: operator.registeredParks.length === 1 ? "park permit" : "park permits" });
  if (operator.completedTrips > 0) credentials.push({ icon: Compass, strong: String(operator.completedTrips), soft: "trips done" });
  if (operator.teamSize != null && operator.teamSize > 0) credentials.push({ icon: Users, strong: String(operator.teamSize), soft: "on the team" });
  if (operator.yearsInOperation != null && operator.yearsInOperation > 0) credentials.push({ icon: Clock3, strong: `${operator.yearsInOperation}+`, soft: operator.yearsInOperation === 1 ? "year running" : "years running" });
  if (operator.languages) {
    const spoken = operator.languages.split(/\s*(?:,|\/|&|\band\b)\s*/i).filter(Boolean).length;
    credentials.push({ icon: Languages, strong: String(spoken || 1), soft: spoken === 1 ? "language" : "languages" });
  }
  // The trust line holds four stops at most: Verified first, then the strongest facts.
  const trustNodes = credentials.slice(0, 4);

  // The kind most of their trips belong to, only when one clearly leads.
  const expCounts = operator.tourismTypes.map((t) => {
    const icon = categoryIcon(t);
    return icon === Compass ? 0 : operator.packages.filter((p) => categoryIcon(p.category || "") === icon).length;
  });
  const expBest = Math.max(0, ...expCounts);
  const topExperience = expBest > 0 && expCounts.filter((n) => n === expBest).length === 1 ? operator.tourismTypes[expCounts.indexOf(expBest)] : null;

  const openTour = (url?: string) => {
    const at = url ? tourData.images.indexOf(url) : -1;
    setTour({ index: Math.max(0, at), viewer: at >= 0 });
  };
  const openPackage = (pkg: DiscoveryPackage) =>
    navigation.navigate("TourPackageDetail", {
      agentId: operator.agentId,
      operatorKey: operator.operatorKey,
      packageId: pkg.id,
      operatorName: operator.operatorName
    });

  // A slow drift on the photo in view; the name shows in the top bar once it scrolls away.
  const driftScale = drift.interpolate({ inputRange: [0, 1], outputRange: [1.02, 1.12] });
  const driftX = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -14] });
  const barFade = scrollY.interpolate({ inputRange: [photoH + 40, photoH + 100], outputRange: [0, 1], extrapolate: "clamp" });

  const storyCount = heroImages.length;
  const showStory = storyCount > 1 && storyCount <= STORY_MAX;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" animated />

      {/* Top bar: back, and the operator name once the identity row has scrolled away */}
      <View style={styles.topBar}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.topBarSolid, { opacity: barFade }]} />
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.roundBtn} hitSlop={6}>
          <ArrowLeft color={colors.ink} size={20} />
        </Pressable>
        <Animated.View style={[styles.topTitle, { opacity: barFade }]} pointerEvents="none">
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
            {name}
          </AppText>
        </Animated.View>
      </View>

      <Animated.ScrollView
        ref={pageRef as never}
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: 112 + insets.bottom }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onPageScroll}
      >
        <View style={styles.head}>
          {/* 1. The photos in their own card: swipe, or tap to open the photo tour */}
          <View style={[styles.photoCard, { height: photoH }]}>
            {heroImages.length ? (
              <ScrollView
                ref={galleryRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onScrollBeginDrag={() => setAutoSlide(false)}
                onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / cardW))}
              >
                {heroImages.map((uri, i) => (
                  <Pressable key={uri} accessibilityRole="imagebutton" accessibilityLabel="Open photo full screen" onPress={() => openTour(uri)}>
                    <RemoteImage
                      uri={uri}
                      style={{ width: cardW, height: photoH }}
                      placeholderColor={colors.primaryDeep}
                      imageStyle={i === photoIndex ? { transform: [{ scale: driftScale }, { translateX: driftX }] } : undefined}
                      fallback={<Mountain color="rgba(255,255,255,0.16)" size={56} />}
                    />
                  </Pressable>
                ))}
              </ScrollView>
            ) : (
              <View style={styles.heroFallback}>
                <Mountain color="rgba(255,255,255,0.16)" size={64} />
              </View>
            )}
            <PhotoScrim from={0.6} strength={0.5} />
            {showStory ? (
              <View style={styles.story} pointerEvents="none">
                {heroImages.map((u, i) => (
                  <View key={u} style={[styles.storyBar, i <= photoIndex && styles.storyBarOn, i === photoIndex && styles.storyBarNow]} />
                ))}
              </View>
            ) : null}
            <View style={styles.photoPills} pointerEvents="box-none">
              {location ? (
                <View style={[styles.photoPill, styles.shrink]}>
                  <MapPin color={colors.primary} size={12} />
                  <AppText variant="caption" weight="bold" tone="primary" numberOfLines={1} style={styles.shrink}>
                    {location.split(/\s*[,/]\s*/)[0]}
                  </AppText>
                </View>
              ) : (
                <View />
              )}
              {tourData.images.length ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`See all ${tourData.images.length} photos`} onPress={() => openTour()} style={styles.photoCount} hitSlop={6}>
                  <Images color={colors.white} size={12} />
                  <AppText variant="caption" weight="bold" tone="inverse">
                    {tourData.images.length} photos
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Who they are */}
          <View style={styles.identity}>
            <RemoteImage
              uri={operator.logoUrl}
              style={styles.logo}
              resizeMode="contain"
              placeholderColor={colors.white}
              fallback={
                <AppText variant="bodySmall" weight="extraBold" tone="primary">
                  {initialsOf(name)}
                </AppText>
              }
            />
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="bold" numberOfLines={2} style={styles.heroName}>
                {name}
              </AppText>
              <AppText variant="caption" tone="soft" numberOfLines={1}>
                {[operator.tourismTypes[0] ? `${operator.tourismTypes[0]} operator` : "Tour operator", location].filter(Boolean).join(" · ")}
              </AppText>
            </View>
          </View>

          {/* 2. Trust line: what NoLSAF checked, as stops on one line */}
          <View style={styles.trust}>
            <View style={styles.trustHead}>
              <ShieldCheck color={colors.primary} size={14} />
              <AppText variant="caption" weight="bold" tone="muted" style={styles.flex}>
                Why you can trust them
              </AppText>
              <View style={styles.trustTag}>
                <AppText variant="caption" weight="semiBold" tone="primary">
                  Checked by NoLSAF
                </AppText>
              </View>
            </View>
            <View style={styles.trustLine}>
              {trustNodes.length > 1 ? <View style={[styles.trustTrack, { left: `${50 / trustNodes.length}%`, right: `${50 / trustNodes.length}%` }]} /> : null}
              {trustNodes.map((c, i) => (
                <View key={`${c.strong}-${c.soft}`} style={styles.trustNode}>
                  <View style={[styles.trustDot, i === 0 && styles.trustDotOn]}>
                    <c.icon color={i === 0 ? colors.white : colors.primary} size={15} />
                  </View>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.trustValue}>
                    {c.strong}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.trustLabel}>
                    {c.soft}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={styles.sheet} onLayout={(e) => setSheetY(e.nativeEvent.layout.y)}>
          {/* 3. Feel: every kind they run, two rows that slide */}
          {operator.tourismTypes.length ? (
            <View style={styles.section}>
              <SectionHead title="Experiences" meta={`${operator.tourismTypes.length} ${operator.tourismTypes.length === 1 ? "kind" : "kinds"}`} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.rail}>
                <View style={styles.expGrid}>
                  {[0, 1].map((row) => (
                    <View key={row} style={styles.expRow}>
                      {operator.tourismTypes
                        .filter((_, i) => (operator.tourismTypes.length > 3 ? i % 2 === row : row === 0))
                        .map((t) => {
                          const TIcon = categoryIcon(t);
                          const top = t === topExperience;
                          return (
                            <View key={t} style={[styles.expChip, top && styles.expChipTop]}>
                              <View style={[styles.expIcon, top && styles.expIconTop]}>
                                <TIcon color={top ? colors.white : colors.primary} size={13} />
                              </View>
                              <AppText variant="caption" weight="semiBold" numberOfLines={1}>
                                {t.replace(/\s*&\s*/g, " and ")}
                              </AppText>
                              {top ? (
                                <AppText variant="caption" weight="semiBold" tone="primary">
                                  Most trips
                                </AppText>
                              ) : null}
                            </View>
                          );
                        })}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          ) : null}

          {/* 4. Trips */}
          <View style={styles.section} onLayout={(e) => setTripsY(e.nativeEvent.layout.y)}>
            <SectionHead title="Choose your trip" meta={`${operator.packageCount} ${operator.packageCount === 1 ? "trip" : "trips"}`} />
            {operator.packages.map((pkg, index) => (
              <TripCard key={`${String(pkg.id ?? index)}-${pkg.title}`} pkg={pkg} badge={badges.get(pkg)} onPress={() => openPackage(pkg)} />
            ))}
            <View style={styles.payLine}>
              <View style={styles.payIcons}>
                <Smartphone color={colors.primary} size={15} />
                <CreditCard color={colors.primary} size={15} />
                <Building2 color={colors.primary} size={15} />
              </View>
              <AppText variant="caption" tone="muted" style={styles.flex}>
                Pay in the app by mobile money, card or bank. Your payment is held by NoLSAF.
              </AppText>
              <Lock color={colors.softText} size={13} />
            </View>
          </View>

          {/* 5. People */}
          {/* 5. Story */}
          {about ? (
            <View style={styles.section}>
              <SectionHead title={`About ${name}`} />
              <Pressable disabled={!longAbout} onPress={toggleAbout} accessibilityHint={longAbout ? "Shows the full story" : undefined}>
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

          {crew.length ? (
            <View style={styles.section}>
              <SectionHead title="Meet the crew" meta={operator.teamSize ? `${operator.teamSize} people` : undefined} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.rail}>
                {crew.map((uri, i) => (
                  <Pressable key={`${uri}-${i}`} accessibilityRole="imagebutton" accessibilityLabel="Open team photo" onPress={() => openTour(uri)}>
                    <RemoteImage uri={uri} style={styles.crewPhoto} fallback={<Users color={colors.brand[300]} size={28} />} />
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {/* 6. What is covered, where, and with what: one panel pattern so the page reads as a set */}
          {offerGroups.length ? (
            <FactPanel icon={Package} title="What they offer" summary={`${offerCount} ${offerCount === 1 ? "service" : "services"}`} groups={offerGroups} />
          ) : null}

          {parks.length || regions.length ? (
            <RouteLine parks={parks} regions={regions} />
          ) : null}

          {hasFleet ? (
            <View style={styles.section}>
              {operator.vehiclePhotos.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.rail}>
                  {operator.vehiclePhotos.map((uri, i) => (
                    <Pressable key={`${uri}-${i}`} accessibilityRole="imagebutton" accessibilityLabel="Open fleet photo" onPress={() => openTour(uri)}>
                      <RemoteImage uri={uri} style={styles.vehiclePhoto} fallback={<Car color={colors.brand[300]} size={28} />} />
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              {operator.fleet.length || operator.tools.length ? (
                <FleetPanel fleet={operator.fleet} tools={operator.tools} fleetCount={fleetCount} />
              ) : null}
            </View>
          ) : null}

          {operator.specializations.length ? (
            <KnownFor items={operator.specializations} />
          ) : null}
        </View>
      </Animated.ScrollView>

      {/* Sticky: the lowest price and the way to the trips, always in reach */}
      <View style={[styles.cta, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
        <View style={styles.flex}>
          {lowest ? (
            <>
              <AppText variant="caption" tone="soft">
                Trips from
              </AppText>
              <AppText variant="body" weight="extraBold" tone="primary" numberOfLines={1}>
                {lowest}
                <AppText variant="caption" tone="soft">
                  {"  "}per person
                </AppText>
              </AppText>
            </>
          ) : (
            <AppText variant="bodySmall" weight="bold">
              {operator.packageCount} {operator.packageCount === 1 ? "trip" : "trips"} to choose from
            </AppText>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => pageRef.current?.scrollTo({ y: Math.max(0, sheetY + tripsY - spacing[3]), animated: true })}
          style={({ pressed }) => [styles.ctaBtn, pressed && styles.pressed]}
        >
          <AppText variant="bodySmall" weight="extraBold" tone="inverse">
            See trips
          </AppText>
          <ChevronRight color={colors.white} size={16} />
        </Pressable>
      </View>

      {tour ? (
        <PhotoTour
          images={tourData.images}
          sections={tourData.sections}
          initialIndex={tour.index}
          startInViewer={tour.viewer}
          title={name}
          onClose={() => setTour(null)}
        />
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Trip card: answers the five questions before the tap                */
/*   what will I see, how does it flow, what am I paying for,          */
/*   is it worth it, is it for us                                      */
/* ------------------------------------------------------------------ */

type TripBadge = { label: string; icon: Icon };

/**
 * One honest label per card when an operator has two or more trips, so choosing between them
 * takes a glance instead of a careful read. A label is only given to a clear winner.
 */
function tripBadges(packages: DiscoveryPackage[]): Map<DiscoveryPackage, TripBadge> {
  const out = new Map<DiscoveryPackage, TripBadge>();
  if (packages.length < 2) return out;
  const award = (label: string, icon: Icon, score: (p: DiscoveryPackage) => number | null, lowWins: boolean) => {
    const scored = packages.map((p) => ({ p, s: score(p) })).filter((x): x is { p: DiscoveryPackage; s: number } => x.s != null);
    if (scored.length < 2) return;
    const best = lowWins ? Math.min(...scored.map((x) => x.s)) : Math.max(...scored.map((x) => x.s));
    const winners = scored.filter((x) => x.s === best);
    if (winners.length !== 1 || out.has(winners[0].p)) return;
    out.set(winners[0].p, { label, icon });
  };
  award("Lowest price", Tag, (p) => p.pricePerPerson, true);
  award("Most parks", Binoculars, (p) => routeStops(p.destination || "").length || null, false);
  award("Shortest", Clock3, (p) => tripLength(p).days, true);
  award("Longest", Compass, (p) => tripLength(p).days, false);
  return out;
}

const ICONS_SHOWN = 4;

/**
 * A slim row, not a photo poster: the length on a solid tile, the name, the route as a line of
 * stops (it slides sideways when the stops do not fit), what is included as icons, and the price.
 * Enough to compare trips at a glance; the day by day plan is behind the tap.
 */
function TripCard({ pkg, badge, onPress }: { pkg: DiscoveryPackage; badge?: TripBadge; onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number) => Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 30, bounciness: to < 1 ? 0 : 6 }).start();
  const Cat = categoryIcon(pkg.category || "");
  const title = tidyTourTitle(pkg.title);
  const duration = tidyDuration(pkg.duration);
  const { days, nights } = tripLength(pkg);
  const stops = routeStops(pkg.destination || "");
  const packed = packedOf(pkg);
  const shownIcons = packed.chips.slice(0, ICONS_SHOWN);
  const moreCount = packed.chips.length - shownIcons.length + Math.max(0, packed.others);
  const price = formatTourPrice(pkg.pricePerPerson, pkg.currency);
  const planDays = pkg.itinerary.length;
  const BadgeIcon = badge?.icon;

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, duration, price ? `from ${price} per person` : null, badge?.label].filter(Boolean).join(", ")}
        onPress={onPress}
        onPressIn={() => press(0.98)}
        onPressOut={() => press(1)}
        style={styles.trip}
      >
        <View style={styles.tripHead}>
          <View style={styles.dayTile}>
            {days ? (
              <>
                <AppText variant="titleSm" weight="extraBold" tone="inverse" style={styles.dayNum}>
                  {days}
                </AppText>
                <AppText variant="caption" tone="inverse" style={styles.dayWord}>
                  {days === 1 ? "day" : "days"}
                </AppText>
                {nights ? (
                  <AppText variant="caption" tone="inverse" style={styles.nightWord}>
                    {nights} {nights === 1 ? "night" : "nights"}
                  </AppText>
                ) : null}
              </>
            ) : (
              <Cat color={colors.white} size={20} />
            )}
          </View>
          <View style={styles.flex}>
            {badge && BadgeIcon ? (
              <View style={styles.tripBadge}>
                <BadgeIcon color={colors.primary} size={11} strokeWidth={2.4} />
                <AppText variant="caption" weight="bold" tone="primary">
                  {badge.label}
                </AppText>
              </View>
            ) : null}
            <AppText variant="bodySmall" weight="bold" numberOfLines={2}>
              {title}
            </AppText>
            {!days && duration ? (
              <AppText variant="caption" tone="soft" numberOfLines={1}>
                {duration}
              </AppText>
            ) : null}
          </View>
        </View>

        {stops.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.route} style={styles.routeScroll}>
            {stops.map((stop, i) => (
              <View key={`${stop}-${i}`} style={[styles.routeLeg, i === stops.length - 1 && styles.routeLegLast]}>
                <View style={styles.routeTrack}>
                  <View style={[styles.routeDot, (i === 0 || i === stops.length - 1) && styles.routeDotEnd]} />
                  {i < stops.length - 1 ? <View style={styles.routeLine} /> : null}
                </View>
                <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.routeName}>
                  {stop}
                </AppText>
              </View>
            ))}
          </ScrollView>
        ) : null}

        {shownIcons.length ? (
          <View style={styles.packed}>
            {shownIcons.map((chip) => {
              const ChipIcon = chip.icon;
              return (
                <View key={chip.key} style={styles.packedIcon} accessibilityLabel={chip.label}>
                  <ChipIcon color={colors.primary} size={13} />
                </View>
              );
            })}
            <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.shrink}>
              {moreCount > 0 ? `+${moreCount} more included` : shownIcons.map((c) => c.label).join(", ")}
            </AppText>
          </View>
        ) : null}

        <View style={styles.tripPrice}>
          <View style={styles.flex}>
            {price ? (
              <>
                <AppText variant="caption" tone="soft">
                  From
                </AppText>
                <AppText variant="bodySmall" weight="extraBold" tone="primary" numberOfLines={1}>
                  {price}
                  <AppText variant="caption" tone="soft">
                    {" "}/ person
                  </AppText>
                </AppText>
              </>
            ) : (
              <AppText variant="bodySmall" weight="bold" tone="primary">
                Price on request
              </AppText>
            )}
          </View>
          <View style={styles.tripDoor}>
            <AppText variant="caption" weight="bold" tone="primary">
              {planDays > 1 ? "See the days" : "See trip"}
            </AppText>
            <ChevronRight color={colors.primary} size={14} strokeWidth={2.4} />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function SectionHead({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={styles.sectionHead}>
      <AppText variant="titleSm" weight="bold" style={styles.sectionTitle}>
        {title}
      </AppText>
      {meta ? (
        <AppText variant="caption" tone="soft">
          {meta}
        </AppText>
      ) : null}
    </View>
  );
}

type Fact = { label: string; sub?: string | null; icon?: Icon };
type FactGroup = { title?: string; icon: Icon; tone?: "success"; items: Fact[] };

/** Tanzania's travel circuits, in the order travellers usually meet them. First match wins. */
const CIRCUITS: Array<{ name: string; icon: Icon; test: RegExp }> = [
  { name: "Northern circuit", icon: Mountain, test: /(arusha|kilimanjaro|manyara|mara|serengeti|ngorongoro|tarangire|natron|eyasi|mkomazi|simiyu|karatu|moshi|mto wa mbu|lake natron)/i },
  { name: "Zanzibar and Pemba", icon: Waves, test: /(zanzibar|unguja|pemba|stone town|nungwi|mjini)/i },
  { name: "Coast", icon: Waves, test: /(\bdar\b|pwani|coast|bagamoyo|saadani|\btanga\b|mafia|lindi|mtwara|kilwa)/i },
  { name: "Southern circuit", icon: Binoculars, test: /(morogoro|iringa|mbeya|njombe|ruvuma|songwe|mikumi|nyerere|selous|ruaha|udzungwa|kitulo)/i },
  { name: "Western and lakes", icon: Compass, test: /(kigoma|katavi|gombe|mahale|rukwa|tabora|mwanza|kagera|geita|shinyanga|rubondo|saanane|burigi|dodoma|singida|victoria|tanganyika)/i }
];

/** "Serengeti National Park" reads as "Serengeti" here: the green pill already says it is a park. */
function shortPark(name: string) {
  return name.replace(/\s+(National Park|Conservation Area|Game Reserve|Marine Park|Marine Reserve|Forest Reserve|Nature Reserve)$/i, "").trim() || name;
}

type Stop = { name: string; icon: Icon; parks: string[]; regions: string[] };

function circuitsOf(parks: string[], regions: string[]): Stop[] {
  const stops: Stop[] = CIRCUITS.map((c) => ({ name: c.name, icon: c.icon, parks: [], regions: [] }));
  const other: Stop = { name: "Other places", icon: MapPin, parks: [], regions: [] };
  const place = (label: string, key: "parks" | "regions") => {
    const at = CIRCUITS.findIndex((c) => c.test.test(label));
    (at >= 0 ? stops[at] : other)[key].push(key === "parks" ? shortPark(label) : label);
  };
  parks.forEach((p) => place(p, "parks"));
  regions.forEach((r) => place(r, "regions"));
  const used = [...stops, other].filter((s) => s.parks.length || s.regions.length);
  if (used.length === 1 && used[0] === other) other.name = "Places";
  return used;
}

/**
 * Where they take you, as one route line: each circuit is a stop, its permitted parks hang
 * under it as green pills, and its regions follow as one soft line.
 */
function RouteLine({ parks, regions }: { parks: string[]; regions: string[] }) {
  const stops = circuitsOf(parks, regions);
  if (!stops.length) return null;
  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <MapPin color={colors.primary} size={16} strokeWidth={2.2} />
        <AppText variant="body" weight="bold" numberOfLines={1} style={styles.flex}>
          Where they take you
        </AppText>
        <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.panelSummary}>
          {stops.length} {stops.length === 1 ? "area" : stops[0].name === "Places" ? "areas" : "circuits"}
        </AppText>
      </View>

      <View>
        {stops.map((stop, i) => {
          const SIcon = stop.icon;
          const first = i === 0;
          const last = i === stops.length - 1;
          return (
            <View key={stop.name} style={[styles.stop, last && styles.stopLast]}>
              {!last ? <View style={styles.stopLine} /> : null}
              <View style={[styles.stopDot, first && styles.stopDotOn]}>
                <SIcon color={first ? colors.white : colors.primary} size={14} strokeWidth={2.2} />
              </View>
              <View style={styles.flex}>
                <View style={styles.stopHead}>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.shrink}>
                    {stop.name}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    {[
                      stop.parks.length ? `${stop.parks.length} ${stop.parks.length === 1 ? "park" : "parks"}` : null,
                      stop.regions.length ? `${stop.regions.length} ${stop.regions.length === 1 ? "region" : "regions"}` : null
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </AppText>
                </View>
                {stop.parks.length ? (
                  <View style={styles.parkPills}>
                    {stop.parks.map((p) => (
                      <View key={p} style={styles.parkPill}>
                        <ShieldCheck color={colors.success} size={12} strokeWidth={2.2} />
                        <AppText variant="caption" weight="semiBold" numberOfLines={1} style={styles.shrink}>
                          {p}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
                {stop.regions.length ? (
                  <AppText variant="caption" tone="soft" style={styles.stopRegions}>
                    {stop.regions.join(" · ")}
                  </AppText>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>

      {parks.length ? (
        <View style={styles.routeNote}>
          <ShieldCheck color={colors.success} size={13} strokeWidth={2.2} />
          <AppText variant="caption" tone="soft" style={styles.shrink}>
            Green parks are permits NoLSAF checked
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Fleet and equipment: each vehicle is a small card with divided cells (seats, how many, use),
 * then what comes on every trip as a ticked checklist.
 */
function FleetPanel({ fleet, tools, fleetCount }: { fleet: DiscoveryOperator["fleet"]; tools: string[]; fleetCount: number }) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <Car color={colors.primary} size={16} strokeWidth={2.2} />
        <AppText variant="body" weight="bold" numberOfLines={1} style={styles.flex}>
          Fleet and equipment
        </AppText>
        <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.panelSummary}>
          {[fleetCount ? `${fleetCount} ${fleetCount === 1 ? "vehicle" : "vehicles"}` : null, tools.length ? `${tools.length} on board` : null].filter(Boolean).join(" · ")}
        </AppText>
      </View>

      {fleet.map((v, i) => {
        const cells = [
          v.capacity ? { big: String(v.capacity), small: "seats" } : null,
          v.count ? { big: String(v.count), small: "in fleet" } : null,
          v.serviceMode ? { big: v.serviceMode, small: "use" } : null,
          v.condition ? { big: v.condition, small: "condition" } : null
        ]
          .filter((c): c is { big: string; small: string } => Boolean(c))
          .slice(0, 3);
        return (
          <View key={`${v.type}-${i}`} style={styles.vehicle}>
            <View style={styles.vehicleTop}>
              <View style={styles.vehicleIcon}>
                <Car color={colors.white} size={16} strokeWidth={2.2} />
              </View>
              <AppText variant="bodySmall" weight="bold" numberOfLines={2} style={styles.flex}>
                {v.type}
              </AppText>
            </View>
            {cells.length ? (
              <View style={styles.vehicleCells}>
                {cells.map((c, ci) => (
                  <View key={c.small} style={[styles.vehicleCell, ci > 0 && styles.vehicleCellSep]}>
                    <AppText variant="bodySmall" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {c.big}
                    </AppText>
                    <AppText variant="caption" tone="soft" numberOfLines={1}>
                      {c.small}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

      {tools.length ? (
        <View style={styles.boardWrap}>
          <AppText variant="caption" weight="bold" tone="soft">
            On board every trip
          </AppText>
          <View style={styles.board}>
            {tools.map((t) => (
              <View key={t} style={styles.boardItem}>
                <CheckCircle2 color={colors.success} size={14} strokeWidth={2.2} />
                <AppText variant="caption" weight="semiBold" numberOfLines={2} style={styles.shrink}>
                  {t}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function KnownFor({ items }: { items: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const specialties = [...new Set(items.map((label) => label.replace(/\s*&\s*/g, " and ").trim()).filter(Boolean))];
  const hasMore = specialties.length > 4;
  const visible = expanded ? specialties : specialties.slice(0, 4);
  const columns = width < 340 || fontScale >= 1.3 ? 1 : 2;
  const countLabel = `${specialties.length} ${specialties.length === 1 ? "specialty" : "specialties"}`;
  if (!specialties.length) return null;

  return (
    <View style={[styles.panel, styles.knownPanel]}>
      <Pressable
        disabled={!hasMore}
        accessibilityRole={hasMore ? "button" : undefined}
        accessibilityLabel={hasMore ? `Known for, ${countLabel}` : undefined}
        accessibilityState={hasMore ? { expanded } : undefined}
        accessibilityHint={hasMore ? (expanded ? "Shows fewer specialties" : "Shows all specialties") : undefined}
        onPress={() => setExpanded((open) => !open)}
        style={({ pressed }) => [styles.knownHead, pressed && styles.knownHeadPressed]}
      >
        <Star color={colors.primary} size={16} strokeWidth={2.2} />
        <AppText variant="bodySmall" weight="bold" style={styles.flex}>Known for</AppText>
        <AppText variant="caption" tone="muted" style={styles.panelSummary}>{countLabel}</AppText>
        {hasMore ? <ChevronDown color={colors.primary} size={16} style={expanded ? styles.knownChevronOpen : undefined} /> : null}
      </Pressable>
      <View style={styles.knownGrid}>
        {visible.map((label) => {
          const lower = label.toLowerCase();
          const SpecialtyIcon = /honeymoon|romance|couples/.test(lower) ? Heart
            : /group|family/.test(lower) ? Users
            : /budget/.test(lower) ? Tag
            : categoryIcon(label);
          return (
            <View key={label} style={[styles.knownEntry, { width: columns === 1 || visible.length === 1 ? "100%" : "50%" }]}>
              <View style={styles.knownIcon}><SpecialtyIcon color={colors.primary} size={15} /></View>
              <AppText variant="caption" weight="semiBold" style={styles.flex}>{label}</AppText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const CHIP_LIMIT = 8;
const SPLIT_COLORS = [colors.primary, colors.brand[300], colors.brand[700], colors.brand[200], colors.brand[500]];

/**
 * The one way this page lists facts: a white panel with what and how many, a thin bar that
 * shows how the groups split, then one slim row per group with a preview of what is inside.
 * Tap a row to open its items as chips; long groups end in a "+N more" chip.
 */
function FactPanel({ icon: HeadIcon, title, summary, groups }: { icon: Icon; title: string; summary?: string; groups: FactGroup[] }) {
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [full, setFull] = useState<Record<number, boolean>>({});
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const split = groups.length > 1 && total > 0;
  const colorOf = (g: FactGroup, i: number) => (g.title === "More" ? colors.border : SPLIT_COLORS[i % SPLIT_COLORS.length]);
  const animate = () => LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
  const toggle = (i: number) => {
    animate();
    setOpen((o) => ({ ...o, [i]: !o[i] }));
  };
  const showAll = (i: number) => {
    animate();
    setFull((f) => ({ ...f, [i]: true }));
  };

  const chips = (group: FactGroup, i: number) => {
    const shown = full[i] ? group.items : group.items.slice(0, CHIP_LIMIT);
    const rest = group.items.length - shown.length;
    return (
      <View style={styles.chipWrap}>
        {shown.map((fact) => {
          const FIcon = fact.icon;
          return (
            <View key={fact.label} style={styles.factChip}>
              {FIcon ? <FIcon color={group.tone === "success" ? colors.success : colors.primary} size={12} strokeWidth={2.2} /> : null}
              <View style={styles.shrink}>
                <AppText variant="caption" weight="semiBold" numberOfLines={2}>
                  {fact.label}
                </AppText>
                {fact.sub ? (
                  <AppText variant="caption" tone="soft" numberOfLines={2}>
                    {fact.sub}
                  </AppText>
                ) : null}
              </View>
            </View>
          );
        })}
        {rest > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Show ${rest} more`} onPress={() => showAll(i)} style={({ pressed }) => [styles.factChip, pressed && styles.pressed]} hitSlop={4}>
            <AppText variant="caption" weight="bold" tone="primary">
              +{rest} more
            </AppText>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <HeadIcon color={colors.primary} size={16} strokeWidth={2.2} />
        <AppText variant="body" weight="bold" numberOfLines={1} style={styles.flex}>
          {title}
        </AppText>
        {summary ? (
          <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.panelSummary}>
            {summary}
          </AppText>
        ) : null}
      </View>

      {split ? (
        <View style={styles.splitWrap}>
          <View style={styles.splitBar}>
            {groups.map((g, i) => (
              <View key={g.title ?? i} style={{ flex: g.items.length, backgroundColor: colorOf(g, i) }} />
            ))}
          </View>
          <View style={styles.legend}>
            {groups.map((g, i) => (
              <View key={g.title ?? i} style={styles.legendItem}>
                <View style={[styles.legendSwatch, { backgroundColor: colorOf(g, i) }]} />
                <AppText variant="caption" tone="soft">
                  {g.title} {g.items.length}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {groups.length === 1 && !groups[0].title ? (
        chips(groups[0], 0)
      ) : (
        <View>
          {groups.map((group, i) => {
            const GIcon = group.icon;
            const isOpen = Boolean(open[i]);
            const success = group.tone === "success";
            return (
              <View key={group.title ?? i} style={styles.groupRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${group.title}, ${group.items.length}`}
                  onPress={() => toggle(i)}
                  style={({ pressed }) => [styles.groupHead, pressed && styles.pressed]}
                >
                  <View style={[styles.groupIcon, success && styles.groupIconSuccess]}>
                    <GIcon color={success ? colors.success : colors.primary} size={15} strokeWidth={2.2} />
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                      {group.title}
                    </AppText>
                    <AppText variant="caption" tone="soft" numberOfLines={1}>
                      {group.items
                        .slice(0, 3)
                        .map((f) => f.label)
                        .join(", ")}
                    </AppText>
                  </View>
                  <View style={styles.groupCount}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      {group.items.length}
                    </AppText>
                  </View>
                  <View style={isOpen ? styles.chevronUp : null}>
                    <ChevronDown color={colors.softText} size={16} />
                  </View>
                </Pressable>
                {isOpen ? <View style={styles.groupBody}>{chips(group, i)}</View> : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  center: { textAlign: "center" },
  pressed: { opacity: 0.9 },
  loadingCenter: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  plainBack: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  stateWrap: { paddingTop: spacing[5] },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },

  // 1. Top: photo card, identity, trust line
  head: { paddingHorizontal: spacing[4], paddingTop: spacing[1], gap: spacing[3] },
  photoCard: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.primaryDeep },
  heroFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  story: { position: "absolute", top: spacing[3], left: spacing[3], right: spacing[3], flexDirection: "row", gap: 4 },
  storyBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.35)" },
  storyBarOn: { backgroundColor: "rgba(255,255,255,0.7)" },
  storyBarNow: { backgroundColor: colors.white },
  photoPills: {
    position: "absolute",
    left: spacing[3],
    right: spacing[3],
    bottom: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  photoPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: 4
  },
  photoCount: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.full,
    backgroundColor: "rgba(1,42,38,0.6)",
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: 4
  },
  identity: { flexDirection: "row", alignItems: "center", gap: spacing[3], marginTop: spacing[1] },
  logo: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  heroName: { letterSpacing: -0.2 },

  // Trust line
  trust: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingTop: spacing[3],
    paddingBottom: spacing[3],
    gap: spacing[3]
  },
  trustHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  trustTag: { borderRadius: radius.full, backgroundColor: colors.brand[50], paddingHorizontal: spacing[2], paddingVertical: 2 },
  trustLine: { flexDirection: "row" },
  trustTrack: { position: "absolute", top: 16, height: 2, backgroundColor: colors.brand[200] },
  trustNode: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 2 },
  trustDot: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary
  },
  trustDotOn: { backgroundColor: colors.primary },
  trustValue: { marginTop: 6, textAlign: "center" },
  trustLabel: { textAlign: "center" },

  // Top bar: stays put above the page; turns solid with the name once it scrolls away
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    paddingBottom: spacing[2]
  },
  topBarSolid: { backgroundColor: colors.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  topTitle: { flex: 1, minWidth: 0 },
  roundBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },

  // The rest of the page
  sheet: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[5],
    gap: spacing[6]
  },
  bleed: { marginHorizontal: -spacing[4] },
  rail: { gap: spacing[2], paddingHorizontal: spacing[4] },
  section: { gap: spacing[3] },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[3] },
  sectionTitle: { letterSpacing: -0.3 },

  // 3. Feel: chips in two sliding rows
  expGrid: { gap: spacing[2] },
  expRow: { flexDirection: "row", gap: spacing[2] },
  expChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingLeft: 4,
    paddingRight: spacing[3],
    paddingVertical: 4
  },
  expChipTop: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  expIcon: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  expIconTop: { backgroundColor: colors.primary },

  // 4. Trips: slim rows, no photo
  trip: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    gap: spacing[3]
  },
  tripHead: { flexDirection: "row", gap: spacing[3], alignItems: "flex-start" },
  dayTile: {
    width: 52,
    minHeight: 58,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6
  },
  dayNum: { lineHeight: 22 },
  dayWord: { opacity: 0.9, lineHeight: 14 },
  nightWord: { opacity: 0.7, fontSize: 10, lineHeight: 13 },
  tripBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    borderRadius: radius.full,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[2],
    paddingVertical: 2,
    marginBottom: 4
  },
  routeScroll: { flexGrow: 0 },
  // flexGrow lets the legs stretch to the full width when they fit; past that the row slides.
  route: { flexGrow: 1, paddingRight: spacing[1] },
  routeLeg: { flexGrow: 1, minWidth: 84, gap: 4 },
  routeLegLast: { flexGrow: 0, minWidth: 0 },
  routeTrack: { flexDirection: "row", alignItems: "center" },
  routeDot: { width: 9, height: 9, borderRadius: radius.full, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  routeDotEnd: { backgroundColor: colors.primary },
  routeLine: { flex: 1, height: 2, backgroundColor: colors.brand[200], marginHorizontal: 3 },
  routeName: { paddingRight: spacing[2] },

  // What is included: icons first, the count after
  packed: { flexDirection: "row", alignItems: "center", gap: 6 },
  packedIcon: {
    width: 26,
    height: 26,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },

  // Price and the door to the rest
  tripPrice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  },
  tripDoor: { flexDirection: "row", alignItems: "center", gap: 2 },
  payLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  payIcons: { flexDirection: "row", gap: 6 },

  // 5. People
  crewPhoto: { width: 136, height: 176, borderRadius: radius.lg },
  vehiclePhoto: { width: 232, height: 150, borderRadius: radius.lg },
  // Story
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

  // 6. Fact panels: split bar, then one row per group
  panel: {
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[3]
  },
  panelHead: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  panelSummary: { flexShrink: 1, textAlign: "right" },
  splitWrap: { gap: spacing[2] },
  splitBar: { flexDirection: "row", height: 8, borderRadius: radius.full, overflow: "hidden", gap: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing[3], rowGap: 4 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendSwatch: { width: 8, height: 8, borderRadius: 2 },
  groupRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  groupHead: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3] },
  groupIcon: { width: 30, height: 30, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  groupIconSuccess: { backgroundColor: "#dcfce7" },
  groupCount: { borderRadius: radius.full, backgroundColor: colors.brand[50], paddingHorizontal: spacing[2], paddingVertical: 2 },
  chevronUp: { transform: [{ rotate: "180deg" }] },
  groupBody: { paddingLeft: 30 + spacing[3], paddingBottom: spacing[3] },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  factChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },

  // Where they take you: circuits as stops on one line
  stop: { flexDirection: "row", gap: spacing[3], paddingBottom: spacing[4] },
  stopLast: { paddingBottom: 0 },
  stopLine: { position: "absolute", left: 13, top: 28, bottom: 0, width: 2, backgroundColor: colors.brand[100] },
  stopDot: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary
  },
  stopDotOn: { backgroundColor: colors.primary },
  stopHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2], minHeight: 28 },
  parkPills: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 4 },
  parkPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "#c9f0d8",
    backgroundColor: "#ecfdf3",
    paddingLeft: 6,
    paddingRight: spacing[2],
    paddingVertical: 3
  },
  stopRegions: { marginTop: 6, lineHeight: 17 },
  routeNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border
  },

  // Fleet: vehicle cards with divided cells, then a ticked checklist
  vehicle: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  vehicleTop: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[3] },
  vehicleIcon: { width: 30, height: 30, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  vehicleCells: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  vehicleCell: { flex: 1, minWidth: 0, alignItems: "center", paddingVertical: spacing[2], paddingHorizontal: spacing[1] },
  vehicleCellSep: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  boardWrap: { gap: spacing[2] },
  board: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[2], borderRadius: radius.md, backgroundColor: colors.surface, padding: spacing[3] },
  boardItem: { width: "50%", flexDirection: "row", alignItems: "center", gap: 6, paddingRight: spacing[2] },

  knownPanel: { padding: spacing[3], gap: spacing[1] },
  knownHead: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: spacing[2], paddingHorizontal: spacing[1] },
  knownHeadPressed: { backgroundColor: colors.brand[50], borderRadius: radius.sm },
  knownChevronOpen: { transform: [{ rotate: "180deg" }] },
  knownGrid: { flexDirection: "row", flexWrap: "wrap", backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing[1] },
  knownEntry: { flexDirection: "row", alignItems: "center", minHeight: 39, padding: spacing[1], gap: 6 },
  knownIcon: { width: 25, height: 25, alignItems: "center", justifyContent: "center", borderRadius: radius.xs, backgroundColor: colors.brand[50] },

  // Sticky price bar
  cta: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    backgroundColor: colors.white,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[3],
    ...shadows.sheet
  },
  ctaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    paddingLeft: spacing[5],
    paddingRight: spacing[4],
    paddingVertical: spacing[3]
  }
});
