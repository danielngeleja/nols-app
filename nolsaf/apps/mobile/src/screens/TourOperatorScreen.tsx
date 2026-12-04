/**
 * Tour operator profile.
 *
 * The job of this screen is to make someone far away feel the place before they read a word,
 * then give them every reason to trust the operator, then put the trips in their hand.
 * Order of the page, top to bottom:
 *
 *   1. Hero      full bleed photo story (slow drift, story bars), identity over the photo
 *   2. Proof     one rail of credentials: verified, parks permitted, team, years, languages, rating
 *   3. Feel      the kinds of experiences they run, as a rail of icon tiles
 *   4. Trips     immersive trip cards: photo, title and route on the photo, price and what is included
 *   5. Story     about (justified, folds behind a chevron) and the crew, as photos
 *   6. Facts     offer, places, fleet, specialties: all in one FactPanel pattern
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
  Camera,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Compass,
  CreditCard,
  Globe,
  Images,
  Landmark,
  Languages,
  Lock,
  MapPin,
  Mountain,
  Package,
  Radio,
  ShieldCheck,
  ShieldPlus,
  Smartphone,
  Star,
  Tag,
  Users,
  Waves,
  Wifi,
  Wrench
} from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/** Icon for a piece of equipment or a service promise. */
function toolIcon(tool: string): Icon {
  const n = tool.toLowerCase();
  if (/(guide|driver|professional|certified)/.test(n)) return BadgeCheck;
  if (/(first.?aid|emergency|evacuation|safety)/.test(n)) return ShieldPlus;
  if (/(radio|communication)/.test(n)) return Radio;
  if (/(gps|tracking|satellite)/.test(n)) return MapPin;
  if (/(binocular)/.test(n)) return Binoculars;
  if (/(camp|tent|equipment|gear)/.test(n)) return Package;
  if (/(translation|language)/.test(n)) return Languages;
  if (/(photo|camera|film)/.test(n)) return Camera;
  if (/(wifi|internet)/.test(n)) return Wifi;
  if (/(vehicle|car|seat)/.test(n)) return Car;
  return Wrench;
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
  const heroHeight = Math.round(Math.min(Math.max(height * 0.6, 420), 560));

  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [autoSlide, setAutoSlide] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [tour, setTour] = useState<{ index: number; viewer: boolean } | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [overHero, setOverHero] = useState(true);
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
        galleryRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [autoSlide, heroImages.length, width]);

  // Slow drift on the photo in view: the difference between a picture and a place.
  useEffect(() => {
    drift.stopAnimation();
    drift.setValue(0);
    if (reduceMotion) return;
    Animated.timing(drift, { toValue: 1, duration: SLIDE_MS + 1500, easing: Easing.linear, useNativeDriver: true }).start();
  }, [photoIndex, reduceMotion, drift]);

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
  if (operator.languages) credentials.push({ icon: Languages, strong: operator.languages, soft: "guides speak" });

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

  // Hero motion: drift on the photo, parallax and stretch on the frame.
  const driftScale = drift.interpolate({ inputRange: [0, 1], outputRange: [1.02, 1.12] });
  const driftX = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -14] });
  const heroTranslate = scrollY.interpolate({ inputRange: [-heroHeight, 0, heroHeight], outputRange: [-heroHeight / 2, 0, heroHeight * 0.45], extrapolateRight: "clamp" });
  const heroStretch = scrollY.interpolate({ inputRange: [-heroHeight, 0], outputRange: [2, 1], extrapolateRight: "clamp" });
  const heroTextFade = scrollY.interpolate({ inputRange: [0, heroHeight * 0.45], outputRange: [1, 0], extrapolate: "clamp" });
  const barFade = scrollY.interpolate({ inputRange: [heroHeight - insets.top - 120, heroHeight - insets.top - 64], outputRange: [0, 1], extrapolate: "clamp" });

  const storyCount = heroImages.length;
  const showStory = storyCount > 1 && storyCount <= STORY_MAX;

  return (
    <View style={styles.root}>
      <StatusBar style={overHero ? "light" : "dark"} animated />

      <Animated.ScrollView
        ref={pageRef as never}
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: 112 + insets.bottom }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onPageScroll}
      >
        {/* 1. Hero */}
        <Animated.View style={[styles.hero, { height: heroHeight, transform: [{ translateY: heroTranslate }, { scale: heroStretch }] }]}>
          {heroImages.length ? (
            <ScrollView
              ref={galleryRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScrollBeginDrag={() => setAutoSlide(false)}
              onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            >
              {heroImages.map((uri, i) => (
                <Pressable key={uri} accessibilityRole="imagebutton" accessibilityLabel="Open photo full screen" onPress={() => openTour(uri)}>
                  <RemoteImage
                    uri={uri}
                    style={{ width, height: heroHeight }}
                    placeholderColor={colors.primaryDeep}
                    imageStyle={i === photoIndex ? { transform: [{ scale: driftScale }, { translateX: driftX }] } : undefined}
                    fallback={<Mountain color="rgba(255,255,255,0.16)" size={72} />}
                  />
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.heroFallback}>
              <Mountain color="rgba(255,255,255,0.16)" size={84} />
            </View>
          )}
          <PhotoScrim from={0.38} strength={0.92} />
        </Animated.View>

        {/* Identity sits on the photo, so the place and the name arrive together */}
        <Animated.View pointerEvents="box-none" style={[styles.heroText, { top: heroHeight - 168, opacity: heroTextFade }]}>
          {showStory ? (
            <View style={styles.story}>
              {heroImages.map((u, i) => (
                <View key={u} style={[styles.storyBar, i <= photoIndex && styles.storyBarOn, i === photoIndex && styles.storyBarNow]} />
              ))}
            </View>
          ) : null}
          <View style={styles.identity}>
            <RemoteImage
              uri={operator.logoUrl}
              style={styles.logo}
              resizeMode="contain"
              placeholderColor={colors.white}
              fallback={
                <AppText variant="titleSm" weight="extraBold" tone="primary">
                  {initialsOf(name)}
                </AppText>
              }
            />
            <View style={styles.flex}>
              <AppText variant="headline" weight="extraBold" tone="inverse" numberOfLines={2} style={styles.heroName}>
                {name}
              </AppText>
              <View style={styles.inlineRow}>
                <View style={styles.verifiedPill}>
                  <BadgeCheck color={colors.brand[200]} size={13} />
                  <AppText variant="caption" weight="bold" style={styles.verifiedText}>
                    Verified
                  </AppText>
                </View>
                {location ? (
                  <View style={[styles.inlineRow, styles.shrink]}>
                    <MapPin color="rgba(255,255,255,0.75)" size={13} />
                    <AppText variant="caption" weight="semiBold" numberOfLines={1} style={[styles.heroMeta, styles.shrink]}>
                      {location}
                    </AppText>
                  </View>
                ) : null}
                {rated ? (
                  <View style={styles.inlineRow}>
                    <Star color="#fcd34d" fill="#fcd34d" size={12} />
                    <AppText variant="caption" weight="bold" style={styles.heroMeta}>
                      {(operator.averageRating as number).toFixed(1)}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        </Animated.View>

        <View style={styles.sheet}>
          {/* 2. Proof */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.rail}>
            {credentials.map((c) => (
              <View key={`${c.strong}-${c.soft}`} style={styles.credential}>
                <View style={[styles.credIcon, c.tone === "gold" ? styles.credIconGold : c.tone === "primary" ? styles.credIconPrimary : null]}>
                  <c.icon color={c.tone === "gold" ? "#b45309" : c.tone === "primary" ? colors.white : colors.primary} size={15} fill={c.tone === "gold" ? "#f59e0b" : "none"} />
                </View>
                <View style={styles.shrink}>
                  <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
                    {c.strong}
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    {c.soft}
                  </AppText>
                </View>
              </View>
            ))}
          </ScrollView>

          {/* 3. Feel */}
          {operator.tourismTypes.length ? (
            <View style={styles.section}>
              <SectionHead title="Experiences" meta={`${operator.tourismTypes.length} kinds`} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.rail}>
                {operator.tourismTypes.map((t) => {
                  const TIcon = categoryIcon(t);
                  return (
                    <View key={t} style={styles.experience}>
                      <View style={styles.experienceIcon}>
                        <TIcon color={colors.primary} size={22} strokeWidth={1.8} />
                      </View>
                      <AppText variant="caption" weight="semiBold" numberOfLines={2} style={styles.center}>
                        {t}
                      </AppText>
                    </View>
                  );
                })}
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
            <FactPanel
              icon={MapPin}
              title="Where they take you"
              summary={[
                parks.length ? `${parks.length} ${parks.length === 1 ? "park permit" : "park permits"}` : null,
                regions.length ? `${regions.length} ${regions.length === 1 ? "region" : "regions"}` : null
              ]
                .filter(Boolean)
                .join("  ·  ")}
              groups={[
                { title: "Permitted parks", icon: ShieldCheck, tone: "success" as const, items: parks.map((label) => ({ label })) },
                { title: "Regions", icon: MapPin, items: regions.map((label) => ({ label })) }
              ].filter((g) => g.items.length)}
            />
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
                <FactPanel
                  icon={Car}
                  title="Fleet and equipment"
                  summary={[
                    fleetCount ? `${fleetCount} ${fleetCount === 1 ? "vehicle" : "vehicles"}` : null,
                    operator.tools.length ? `${operator.tools.length} on board` : null
                  ]
                    .filter(Boolean)
                    .join("  ·  ")}
                  groups={[
                    {
                      title: "Vehicles",
                      icon: Car,
                      items: operator.fleet.map((v) => ({
                        label: v.type,
                        sub: [v.capacity ? `${v.capacity} seats` : null, v.count ? `${v.count} in fleet` : null, v.serviceMode, v.condition].filter(Boolean).join("  ·  ") || null
                      }))
                    },
                    { title: "On board", icon: Wrench, items: operator.tools.map((t) => ({ label: t, icon: toolIcon(t) })) }
                  ].filter((g) => g.items.length)}
                />
              ) : null}
            </View>
          ) : null}

          {operator.specializations.length ? (
            <FactPanel
              icon={Star}
              title="Known for"
              summary={`${operator.specializations.length} ${operator.specializations.length === 1 ? "specialty" : "specialties"}`}
              groups={[{ icon: Star, items: operator.specializations.map((label) => ({ label })) }]}
            />
          ) : null}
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
            {name}
          </AppText>
        </Animated.View>
        {tourData.images.length ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`See all ${tourData.images.length} photos`} onPress={() => openTour()} style={styles.photosBtn} hitSlop={6}>
            <Images color={colors.ink} size={15} />
            <AppText variant="caption" weight="bold">
              {tourData.images.length}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {/* Sticky: the lowest price and the way to the trips, always in reach */}
      <View style={[styles.cta, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
        <View style={styles.flex}>
          {lowest ? (
            <>
              <AppText variant="caption" tone="soft">
                Trips from
              </AppText>
              <AppText variant="titleSm" weight="extraBold" tone="primary" numberOfLines={1}>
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
          onPress={() => pageRef.current?.scrollTo({ y: Math.max(0, tripsY + heroHeight - spacing[10] - insets.top), animated: true })}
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

const PACKED_SHOWN = 3;

/**
 * A teaser, not the whole trip: enough to choose (place, length, what is covered, price),
 * and a clear door to the rest (the day by day plan) behind the tap.
 */
function TripCard({ pkg, badge, onPress }: { pkg: DiscoveryPackage; badge?: TripBadge; onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number) => Animated.spring(scale, { toValue: to, useNativeDriver: true, speed: 30, bounciness: to < 1 ? 0 : 6 }).start();
  const Cat = categoryIcon(pkg.category || "");
  const title = tidyTourTitle(pkg.title);
  const duration = tidyDuration(pkg.duration);
  const { days } = tripLength(pkg);
  const stops = routeStops(pkg.destination || "");
  const packed = packedOf(pkg);
  const shownChips = packed.chips.slice(0, PACKED_SHOWN);
  const moreCount = packed.chips.length - shownChips.length + Math.max(0, packed.others);
  const price = formatTourPrice(pkg.pricePerPerson, pkg.currency);
  const perDay = pkg.pricePerPerson && days && days > 1 ? formatTourPrice(Math.round(pkg.pricePerPerson / days), pkg.currency) : null;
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
        <View style={styles.tripPhoto}>
          <RemoteImage uri={pkg.image} style={StyleSheet.absoluteFill} placeholderColor={colors.primaryDeep} fallback={<Cat color="rgba(255,255,255,0.18)" size={56} />} />
          <PhotoScrim from={0.35} strength={0.88} />
          <View style={styles.tripTop}>
            {badge && BadgeIcon ? (
              <View style={styles.tripBadge}>
                <BadgeIcon color={colors.primary} size={12} strokeWidth={2.4} />
                <AppText variant="caption" weight="extraBold" tone="primary">
                  {badge.label}
                </AppText>
              </View>
            ) : (
              <View />
            )}
            {duration ? (
              <View style={styles.photoTag}>
                <Clock3 color={colors.white} size={12} />
                <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                  {duration}
                </AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.tripOnPhoto}>
            <AppText variant="titleSm" weight="extraBold" tone="inverse" numberOfLines={2} style={styles.tripTitle}>
              {title}
            </AppText>
            {stops.length > 1 ? (
              <View style={styles.tripRoute}>
                {stops.map((stop, i) => (
                  <View key={`${stop}-${i}`} style={styles.tripRouteStop}>
                    {i > 0 ? <ChevronRight color="rgba(255,255,255,0.55)" size={11} strokeWidth={2.6} /> : null}
                    <AppText variant="caption" weight="semiBold" numberOfLines={1} style={styles.tripRouteText}>
                      {stop}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.tripBody}>
          {shownChips.length ? (
            <View style={styles.packed}>
              {shownChips.map((chip) => (
                <View key={chip.key} style={styles.packedChip}>
                  <Check color={colors.success} size={12} strokeWidth={3} />
                  <AppText variant="caption" weight="semiBold" numberOfLines={1} style={styles.shrink}>
                    {chip.label}
                  </AppText>
                </View>
              ))}
              {moreCount > 0 ? (
                <AppText variant="caption" weight="bold" tone="soft">
                  +{moreCount}
                </AppText>
              ) : null}
            </View>
          ) : null}

          <View style={styles.tripPrice}>
            <View style={styles.flex}>
              {price ? (
                <>
                  <AppText variant="body" weight="extraBold" tone="primary" numberOfLines={1}>
                    {price}
                    <AppText variant="caption" tone="soft">
                      {"  "}per person
                    </AppText>
                  </AppText>
                  <AppText variant="caption" tone="soft" numberOfLines={1}>
                    {[perDay ? `about ${perDay} a day` : null, packed.parkFees ? "park fees included" : null, pkg.groupSize].filter(Boolean).join("  ·  ")}
                  </AppText>
                </>
              ) : (
                <AppText variant="bodySmall" weight="bold" tone="primary">
                  Price on request
                </AppText>
              )}
            </View>
            <View style={styles.tripDoor}>
              <AppText variant="caption" weight="extraBold" tone="inverse">
                {planDays > 1 ? "See the days" : "See trip"}
              </AppText>
              <ChevronRight color={colors.white} size={14} strokeWidth={2.6} />
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function SectionHead({ title, meta }: { title: string; meta?: string }) {
  return (
    <View style={styles.sectionHead}>
      <AppText variant="title" weight="extraBold" style={styles.sectionTitle}>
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

const FACT_LIMIT = 6;

/**
 * The one way this page lists facts: a white panel, a header that says what and how many,
 * named groups, and a two column grid where every item sits on the same line as its neighbour.
 * Long groups fold; a single chevron opens and closes the whole panel.
 */
function FactPanel({ icon: HeadIcon, title, summary, groups }: { icon: Icon; title: string; summary?: string; groups: FactGroup[] }) {
  const [open, setOpen] = useState(false);
  const turn = useRef(new Animated.Value(0)).current;
  const hiddenTotal = groups.reduce((n, g) => n + Math.max(0, g.items.length - FACT_LIMIT), 0);
  const foldable = hiddenTotal > 0;
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    Animated.timing(turn, { toValue: open ? 0 : 1, duration: 220, useNativeDriver: true }).start();
    setOpen((v) => !v);
  };
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] });
  const chevron = (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <ChevronDown color={colors.primary} size={18} />
    </Animated.View>
  );

  return (
    <View style={styles.panel}>
      <Pressable
        disabled={!foldable}
        onPress={toggle}
        accessibilityRole={foldable ? "button" : undefined}
        accessibilityState={foldable ? { expanded: open } : undefined}
        style={styles.panelHead}
      >
        <View style={styles.panelIcon}>
          <HeadIcon color={colors.primary} size={18} strokeWidth={2} />
        </View>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="extraBold">
            {title}
          </AppText>
          {summary ? (
            <AppText variant="caption" tone="soft">
              {summary}
            </AppText>
          ) : null}
        </View>
        {foldable ? <View style={styles.chevronBtn}>{chevron}</View> : null}
      </Pressable>

      {groups.map((group, gi) => {
        const shown = open ? group.items : group.items.slice(0, FACT_LIMIT);
        return (
          <View key={group.title ?? gi} style={styles.panelGroup}>
            {group.title && groups.length > 1 ? (
              <View style={styles.groupHead}>
                <AppText variant="caption" weight="bold" tone="soft" style={styles.groupTitle}>
                  {group.title}
                </AppText>
                <View style={styles.groupRule} />
                <AppText variant="caption" weight="bold" tone="soft">
                  {group.items.length}
                </AppText>
              </View>
            ) : null}
            <View style={styles.factGrid}>
              {shown.map((fact) => {
                const FIcon = fact.icon ?? group.icon;
                return (
                  <View key={fact.label} style={styles.fact}>
                    <View style={[styles.factIcon, group.tone === "success" && styles.factIconSuccess]}>
                      <FIcon color={group.tone === "success" ? colors.success : colors.primary} size={12} strokeWidth={2.2} />
                    </View>
                    <View style={styles.shrink}>
                      <AppText variant="bodySmall" weight="semiBold" numberOfLines={2}>
                        {fact.label}
                      </AppText>
                      {fact.sub ? (
                        <AppText variant="caption" tone="muted" numberOfLines={2}>
                          {fact.sub}
                        </AppText>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}

      {foldable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? `Show less of ${title}` : `Show all of ${title}`}
          onPress={toggle}
          style={({ pressed }) => [styles.panelFoot, pressed && styles.pressed]}
        >
          {!open ? (
            <AppText variant="caption" weight="bold" tone="primary">
              +{hiddenTotal}
            </AppText>
          ) : null}
          {chevron}
        </Pressable>
      ) : null}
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

  // 1. Hero
  hero: { backgroundColor: colors.primaryDeep, overflow: "hidden" },
  heroFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  heroText: { position: "absolute", left: spacing[4], right: spacing[4], gap: spacing[3] },
  story: { flexDirection: "row", gap: 4 },
  storyBar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.28)" },
  storyBarOn: { backgroundColor: "rgba(255,255,255,0.6)" },
  storyBarNow: { backgroundColor: colors.white },
  identity: { flexDirection: "row", alignItems: "flex-end", gap: spacing[3] },
  logo: {
    width: 64,
    height: 64,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.9)",
    alignItems: "center",
    justifyContent: "center",
    ...shadows.card
  },
  heroName: { letterSpacing: -0.4, textShadowColor: "rgba(0,0,0,0.25)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 },
  heroMeta: { color: "rgba(255,255,255,0.85)" },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.full,
    backgroundColor: "rgba(2,102,94,0.55)",
    borderWidth: 1,
    borderColor: "rgba(164,215,208,0.35)",
    paddingHorizontal: spacing[2],
    paddingVertical: 3
  },
  verifiedText: { color: colors.brand[100] },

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
  photosBtn: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.full,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: spacing[3],
    marginLeft: "auto",
    ...shadows.card
  },

  // Sheet
  sheet: {
    marginTop: -spacing[4],
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    gap: spacing[6]
  },
  bleed: { marginHorizontal: -spacing[4] },
  rail: { gap: spacing[2], paddingHorizontal: spacing[4] },
  section: { gap: spacing[3] },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[3] },
  sectionTitle: { letterSpacing: -0.3 },

  // 2. Proof
  credential: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    maxWidth: 220,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: spacing[2],
    paddingRight: spacing[3],
    paddingVertical: spacing[2]
  },
  credIcon: { width: 32, height: 32, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  credIconPrimary: { backgroundColor: colors.primary },
  credIconGold: { backgroundColor: "#fef3c7" },

  // 3. Feel
  experience: { width: 88, alignItems: "center", gap: spacing[2] },
  experienceIcon: {
    width: 60,
    height: 60,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },

  // 4. Trips
  trip: { borderRadius: radius.lg, backgroundColor: colors.white, overflow: "hidden", ...shadows.card },
  tripPhoto: { height: 196, backgroundColor: colors.primaryDeep },
  tripTop: { position: "absolute", top: spacing[3], left: spacing[3], right: spacing[3], flexDirection: "row", justifyContent: "space-between", gap: spacing[2] },
  tripBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2] + 2,
    paddingVertical: 5,
    ...shadows.card
  },
  tripTitle: { letterSpacing: -0.2 },
  photoTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.full,
    backgroundColor: "rgba(1,42,38,0.55)",
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },
  tripOnPhoto: { position: "absolute", left: spacing[4], right: spacing[4], bottom: spacing[3], gap: 6 },
  tripRoute: { flexDirection: "row", alignItems: "center", flexWrap: "nowrap", overflow: "hidden" },
  tripRouteStop: { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1, minWidth: 0, marginRight: 3 },
  tripRouteText: { color: "rgba(255,255,255,0.88)", flexShrink: 1 },
  tripBody: { paddingHorizontal: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[3], gap: spacing[3] },

  // What's packed: one line, ticks and words
  packed: { flexDirection: "row", alignItems: "center", gap: spacing[3], overflow: "hidden" },
  packedChip: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 },

  // Price and the door to the rest
  tripPrice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  },
  tripDoor: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    paddingLeft: spacing[3],
    paddingRight: spacing[2],
    paddingVertical: 8
  },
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

  // 6. Fact panels
  panel: {
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[4]
  },
  panelHead: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  panelIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  panelGroup: { gap: spacing[3] },
  groupHead: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  groupTitle: { textTransform: "uppercase", letterSpacing: 0.8 },
  groupRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  factGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[3] },
  fact: { width: "50%", flexDirection: "row", alignItems: "flex-start", gap: spacing[2], paddingRight: spacing[2] },
  factIcon: { width: 20, height: 20, marginTop: 1, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  factIconSuccess: { backgroundColor: "#dcfce7" },
  panelFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginHorizontal: -spacing[4],
    marginBottom: -spacing[4],
    paddingVertical: spacing[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border
  },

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
