/**
 * Tour operator profile.
 *
 * The job of this screen is to make someone far away feel the place before they read a word,
 * then give them every reason to trust the operator, then put the trips in their hand.
 * Order of the page, top to bottom:
 *
 *   1. Top       photos in their own rounded card (swipe, story bars, slow drift), then logo and name
 *   2. Trust     a trust line: up to four facts NoLSAF checked, as stops on one line
 *   3. Feel      the kinds of experiences they run, each with its icon
 *   4. Trips     one landscape; the car drives from trip to trip, with the prices as tabs under it
 *   5. Story     about (justified, folds behind a chevron) and the crew, as photos
 *   6. Facts     offer, places, fleet, specialties: plain rows, no boxes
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
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Users,
  Waves
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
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

import { LoadProblem, PageLoading, AppText, PhotoScrim, RemoteImage, SafeScreen } from "../components";
import { PhotoTour } from "../components/PhotoTour";
import { type TripChoice, TripDrive } from "../components/TripDrive";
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
import { tripScene } from "../tours/tripScene";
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
          <PageLoading label="Loading operator" />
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
          <LoadProblem what="This operator" message={error || "Operator not found."} onRetry={() => load()} />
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
  if (operator.registeredParks.length) credentials.push({ icon: ShieldCheck, strong: String(operator.registeredParks.length), soft: operator.registeredParks.length === 1 ? "permit" : "permits" });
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
          <View>
            <View style={styles.trustLine}>
              {trustNodes.length > 1 ? <View style={[styles.trustTrack, { left: `${50 / trustNodes.length}%`, right: `${50 / trustNodes.length}%` }]} /> : null}
              {trustNodes.map((c, i) => (
                <View key={`${c.strong}-${c.soft}`} style={styles.trustNode}>
                  <View style={[styles.trustDot, i === 0 && styles.trustDotOn]}>
                    <c.icon color={i === 0 ? colors.white : colors.primary} size={16} />
                  </View>
                  <AppText variant="body" weight="bold" numberOfLines={1} style={styles.trustValue}>
                    {c.strong}
                  </AppText>
                  <AppText variant="label" tone="muted" numberOfLines={1} style={styles.trustLabel}>
                    {c.soft}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={styles.sheet} onLayout={(e) => setSheetY(e.nativeEvent.layout.y)}>
          {/* 3. Feel: every kind they run; the one most trips belong to stands out */}
          {operator.tourismTypes.length ? (
            <View style={[styles.band, styles.section]}>
              <SectionHead title="Experiences" />
              <View style={styles.expGrid}>
                {operator.tourismTypes.map((t) => {
                  const TIcon = categoryIcon(t), top = t === topExperience;
                  return (
                    <View key={t} accessible accessibilityLabel={top ? `${t}, most of their trips` : t} style={styles.expItem}>
                      <TIcon color={colors.primary} size={19} strokeWidth={top ? 2.5 : 1.9} />
                      <AppText variant="bodySmall" weight={top ? "bold" : "medium"} tone={top ? "primary" : "default"} style={styles.flex}>{t.replace(/\s*&\s*/g, " and ")}</AppText>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 4. Trips */}
          <View style={[styles.band, styles.section]} onLayout={(e) => setTripsY(e.nativeEvent.layout.y)}>
            <SectionHead title="Choose your trip" meta="Price per person" />
            <TripDrive trips={operator.packages.map((pkg) => tripChoice(pkg, badges.get(pkg)))} onOpen={(index) => openPackage(operator.packages[index])} />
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
            <View style={[styles.band, styles.section]}>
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
            <View style={[styles.band, styles.section]}>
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
            <View style={styles.band}><OfferList count={offerCount} groups={offerGroups} /></View>
          ) : null}

          {parks.length || regions.length ? (
            <View style={styles.band}><RouteLine parks={parks} regions={regions} /></View>
          ) : null}

          {hasFleet ? (
            <View style={[styles.band, styles.section]}>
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
            <View style={styles.band}><KnownFor items={operator.specializations} /></View>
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
          onPress={() => pageRef.current?.scrollTo({ y: Math.max(0, sheetY + tripsY), animated: true })}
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



/**
 * One honest label per card when an operator has two or more trips, so choosing between them
 * takes a glance instead of a careful read. A label is only given to a clear winner.
 */
function tripBadges(packages: DiscoveryPackage[]): Map<DiscoveryPackage, string> {
  const out = new Map<DiscoveryPackage, string>();
  if (packages.length < 2) return out;
  const award = (label: string, score: (p: DiscoveryPackage) => number | null, lowWins: boolean) => {
    const scored = packages.map((p) => ({ p, s: score(p) })).filter((x): x is { p: DiscoveryPackage; s: number } => x.s != null);
    if (scored.length < 2) return;
    const best = lowWins ? Math.min(...scored.map((x) => x.s)) : Math.max(...scored.map((x) => x.s));
    const winners = scored.filter((x) => x.s === best);
    if (winners.length !== 1 || out.has(winners[0].p)) return;
    out.set(winners[0].p, label);
  };
  award("Lowest price", (p) => p.pricePerPerson, true);
  award("Most parks", (p) => routeStops(p.destination || "").length || null, false);
  award("Shortest", (p) => tripLength(p).days, true);
  award("Longest", (p) => tripLength(p).days, false);
  return out;
}

/** One trip, in the words the chooser needs. The day by day plan is behind it. */
function tripChoice(pkg: DiscoveryPackage, badge?: string): TripChoice {
  const { days, nights } = tripLength(pkg), { chips, others } = packedOf(pkg);
  const more = Math.max(0, chips.length - 3) + Math.max(0, others);
  return {
    title: tidyTourTitle(pkg.title), scene: tripScene(pkg), days, nights, length: tidyDuration(pkg.duration), price: formatTourPrice(pkg.pricePerPerson, pkg.currency), badge,
    packed: [chips.slice(0, 3).map((chip) => chip.label).join(", "), more ? `+${more} more` : ""].filter(Boolean).join(" ")
  };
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
      <SectionHead title="Where they take you" meta={`${stops.length} ${stops.length === 1 ? "area" : stops[0].name === "Places" ? "areas" : "circuits"}`} />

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

/** The same kind of vehicle is said once, with how many there are and every way it is used. */
function vehicleRows(fleet: DiscoveryOperator["fleet"]) {
  const rows = new Map<string, { type: string; count: number; seats: Set<number>; words: Set<string> }>();
  for (const { type, count, capacity, serviceMode, condition } of fleet) {
    const key = type.trim().toLowerCase(), row = rows.get(key) ?? { type, count: 0, seats: new Set<number>(), words: new Set<string>() };
    row.count += count ?? 1;
    if (capacity) row.seats.add(capacity);
    for (const word of [serviceMode, condition]) if (word?.trim()) row.words.add(word.trim());
    rows.set(key, row);
  }
  return [...rows.values()].map(({ type, count, seats, words }) => {
    const sizes = [...seats].sort((a, b) => a - b);
    const about = [sizes.length ? `${sizes.join(" or ")} seats` : "", ...words].filter(Boolean).join(", ");
    return { type, count, about: about.charAt(0).toUpperCase() + about.slice(1).toLowerCase() };
  });
}

/** What they drive, then what comes on every trip. */
function FleetPanel({ fleet, tools, fleetCount }: { fleet: DiscoveryOperator["fleet"]; tools: string[]; fleetCount: number }) {
  return (
    <View style={styles.section}>
      <SectionHead title="Fleet and equipment" meta={fleetCount ? `${fleetCount} ${fleetCount === 1 ? "vehicle" : "vehicles"}` : undefined} />
      {vehicleRows(fleet).map(({ type, count, about }) => (
        <View key={type} accessible accessibilityLabel={`${count} ${type}. ${about}`} style={styles.vehicle}>
          <Car color={colors.primary} size={24} strokeWidth={1.9} />
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold">{type}</AppText>
            {about ? <AppText variant="label" tone="muted">{about}</AppText> : null}
          </View>
          <AppText variant="titleSm" weight="extraBold" tone="primary">{count}</AppText>
        </View>
      ))}
      {tools.length ? <View style={styles.offers}><AppText variant="bodySmall" weight="bold">On board every trip</AppText><Ticks items={tools} /></View> : null}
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
    <View style={styles.knownPanel}>
      <Pressable
        disabled={!hasMore}
        accessibilityRole={hasMore ? "button" : undefined}
        accessibilityLabel={hasMore ? `Known for, ${countLabel}` : undefined}
        accessibilityState={hasMore ? { expanded } : undefined}
        accessibilityHint={hasMore ? (expanded ? "Shows fewer specialties" : "Shows all specialties") : undefined}
        onPress={() => setExpanded((open) => !open)}
        style={({ pressed }) => [styles.knownHead, pressed && styles.knownHeadPressed]}
      >
        <AppText variant="titleSm" weight="bold" style={[styles.flex, styles.sectionTitle]}>Known for</AppText>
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

/** What they do for the traveller: one quiet row per group, opened with a touch. */
function OfferList({ groups, count }: { groups: FactGroup[]; count: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const toggle = (i: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((now) => (now === i ? null : i));
  };
  return (
    <View style={styles.offers}>
      <SectionHead title="What they offer" meta={`${count} ${count === 1 ? "service" : "services"}`} />
      <View>
        {groups.map(({ title, icon: GIcon, items }, i) => {
          const on = open === i;
          return (
            <View key={title ?? i} style={i > 0 && styles.offerNext}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} accessibilityLabel={`${title}, ${items.length}`} onPress={() => toggle(i)} style={({ pressed }) => [styles.offer, pressed && styles.pressed]}>
                <GIcon color={colors.primary} size={20} />
                <AppText variant="bodySmall" weight="bold" style={styles.flex}>{title}</AppText>
                <AppText variant="bodySmall" weight="bold" tone="primary">{items.length}</AppText>
                <View style={on && styles.turned}><ChevronDown color={colors.primary} size={18} /></View>
              </Pressable>
              {on ? <Ticks items={items.map((fact) => fact.label)} /> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Short names, two beside each other, each with a tick. */
function Ticks({ items }: { items: string[] }) {
  return <View style={styles.ticks}>{items.map((item) => <View key={item} style={styles.tick}><Check color={colors.primary} size={15} strokeWidth={2.8} style={styles.tickMark} /><AppText variant="label" style={styles.flex}>{item}</AppText></View>)}</View>;
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const GAP = 10;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.white },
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
  head: { paddingHorizontal: spacing[4], paddingTop: spacing[1], paddingBottom: spacing[5], gap: spacing[3] },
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
  trustLine: { flexDirection: "row" },
  trustTrack: { position: "absolute", top: 17, height: 2, backgroundColor: colors.brand[100] },
  trustNode: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 2 },
  trustDot: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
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
  // Each part is its own white band from side to side; the gap between two is where one ends.
  sheet: { paddingTop: GAP, gap: GAP, backgroundColor: "#e3edea" },
  band: { paddingHorizontal: spacing[4], paddingVertical: spacing[5], backgroundColor: colors.white },
  bleed: { marginHorizontal: -spacing[4] },
  rail: { gap: spacing[2], paddingHorizontal: spacing[4] },
  section: { gap: spacing[3] },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[3] },
  sectionTitle: { letterSpacing: -0.3 },

  expGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[3] },
  expItem: { width: "50%", flexDirection: "row", alignItems: "center", gap: 9, paddingRight: spacing[2] },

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

  panel: { gap: spacing[3] },
  offers: { gap: spacing[2] },
  offer: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing[3] },
  offerNext: { borderTopWidth: 1, borderTopColor: colors.brand[50] },
  turned: { transform: [{ rotate: "180deg" }] },
  ticks: { flexDirection: "row", flexWrap: "wrap", rowGap: 9, paddingTop: 2, paddingBottom: spacing[3] },
  tick: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: 7, paddingRight: spacing[3] },
  tickMark: { marginTop: 2 },
  panelSummary: { flexShrink: 1, textAlign: "right" },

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

  vehicle: { flexDirection: "row", alignItems: "center", gap: spacing[3] },

  knownPanel: { gap: spacing[1] },
  knownHead: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: spacing[2] },
  knownHeadPressed: { backgroundColor: colors.brand[50], borderRadius: radius.sm },
  knownChevronOpen: { transform: [{ rotate: "180deg" }] },
  knownGrid: { flexDirection: "row", flexWrap: "wrap" },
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
