import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  BadgeCheck,
  Binoculars,
  Building2,
  Camera,
  Car,
  ChevronRight,
  Clock3,
  Compass,
  CreditCard,
  Globe,
  Images,
  Landmark,
  Languages,
  Lock,
  Mail,
  MapPin,
  Mountain,
  Package,
  Phone,
  Radio,
  ShieldCheck,
  ShieldPlus,
  Smartphone,
  Star,
  Users,
  Waves,
  Wifi,
  Wrench
} from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AppText, PhotoScrim, SafeScreen, StateView } from "../components";
import { PhotoTour } from "../components/PhotoTour";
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

/** Pick a tasteful icon for a tour category, used when a package has no photo. */
function categoryIcon(category: string): typeof Globe {
  const n = category.toLowerCase();
  if (/(beach|marine|ocean|island|snorkel|diving|sea|coast)/.test(n)) return Waves;
  if (/(mountain|hiking|trek|climb|kilimanjaro|meru)/.test(n)) return Mountain;
  if (/(cultural|heritage|history|museum|tribe)/.test(n)) return Landmark;
  if (/(city|urban|town|classic move|transfer)/.test(n)) return Building2;
  if (/(safari|wildlife|game|nature|park|serengeti)/.test(n)) return Compass;
  return Globe;
}

function toolIcon(tool: string): typeof Wrench {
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

const GALLERY_HEIGHT = 290;

export function TourOperatorScreen({ route, navigation }: Props) {
  const { agentId, operatorKey, operatorName } = route.params;
  const { width } = useWindowDimensions();
  const [operator, setOperator] = useState<DiscoveryOperator | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [autoSlide, setAutoSlide] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const galleryRef = useRef<ScrollView | null>(null);
  const [tour, setTour] = useState<{ index: number; viewer: boolean } | null>(null);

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
  const openTour = (url?: string) => {
    const at = url ? tourData.images.indexOf(url) : -1;
    setTour({ index: Math.max(0, at), viewer: at >= 0 });
  };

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

  // Auto slide the gallery while nothing is being touched.
  useEffect(() => {
    if (!autoSlide || !operator || operator.images.length <= 1) return;
    const timer = setInterval(() => {
      setPhotoIndex((cur) => {
        const next = (cur + 1) % operator.images.length;
        galleryRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, 6000);
    return () => clearInterval(timer);
  }, [autoSlide, operator, width]);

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

  const images = operator.images;
  const name = operator.operatorName || operatorName || "Tour operator";
  const location = tidyPlace(operator.location);
  const types = operator.tourismTypes;

  // Trust strip: only facts the operator actually filled in.
  const trust: Array<{ value: string; label: string }> = [];
  if (operator.yearsInOperation != null) trust.push({ value: `${operator.yearsInOperation}+`, label: operator.yearsInOperation === 1 ? "Year" : "Years" });
  if (operator.completedTrips > 0) trust.push({ value: String(operator.completedTrips), label: "Trips done" });
  if (operator.confidenceScore) trust.push({ value: `${Math.round(operator.confidenceScore)}%`, label: "Confidence" });
  if (operator.teamSize != null) trust.push({ value: String(operator.teamSize), label: "Team" });
  trust.push({ value: String(operator.packageCount), label: operator.packageCount === 1 ? "Package" : "Packages" });

  const openPackage = (pkg: DiscoveryPackage) =>
    navigation.navigate("TourPackageDetail", {
      agentId: operator.agentId,
      operatorKey: operator.operatorKey,
      packageId: pkg.id,
      operatorName: operator.operatorName
    });

  const longAbout = (operator.description || "").length > 240;
  const hasFleet = operator.vehiclePhotos.length > 0 || operator.fleet.length > 0 || operator.tools.length > 0;

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Gallery, full width */}
        <View style={styles.gallery}>
          {images.length > 0 ? (
            <ScrollView
              ref={galleryRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScrollBeginDrag={() => setAutoSlide(false)}
              onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            >
              {images.map((uri) => (
                <Pressable key={uri} accessibilityRole="imagebutton" accessibilityLabel="Open photo full screen" onPress={() => openTour(uri)}>
                  <Image source={{ uri }} style={{ width, height: GALLERY_HEIGHT }} resizeMode="cover" />
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.galleryFallback}>
              <Building2 color="rgba(255,255,255,0.18)" size={72} />
            </View>
          )}
          <PhotoScrim from={0.45} strength={0.55} />
          {tourData.images.length > 0 ? (
            <Pressable accessibilityRole="button" onPress={() => openTour()} style={styles.seeAll} hitSlop={6}>
              <Images color={colors.ink} size={14} />
              <AppText variant="caption" weight="bold">
                See all {tourData.images.length} photos
              </AppText>
            </Pressable>
          ) : null}
          <View style={styles.galleryTop}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()} style={styles.roundBtn} hitSlop={6}>
              <ArrowLeft color={colors.ink} size={20} />
            </Pressable>
            {images.length > 1 ? (
              <View style={styles.counter}>
                <Camera color={colors.white} size={12} />
                <AppText variant="caption" weight="bold" tone="inverse">
                  {photoIndex + 1}/{images.length}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.sheet}>
          {/* Identity */}
          <View style={styles.identity}>
            <View style={styles.logo}>
              {operator.logoUrl ? (
                <Image source={{ uri: operator.logoUrl }} style={styles.logoImg} resizeMode="contain" />
              ) : (
                <Building2 color={colors.primary} size={28} />
              )}
            </View>
            <View style={styles.identityText}>
              <AppText variant="title" weight="extraBold" numberOfLines={2}>
                {name}
              </AppText>
              <View style={styles.inlineRow}>
                <BadgeCheck color={colors.primary} size={14} />
                <AppText variant="caption" weight="bold" tone="primary">
                  Verified operator
                </AppText>
                {location ? (
                  <>
                    <View style={styles.dotSep} />
                    <MapPin color={colors.softText} size={13} />
                    <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.shrink}>
                      {location}
                    </AppText>
                  </>
                ) : null}
              </View>
            </View>
          </View>

          {types.length ? (
            <AppText variant="bodySmall" tone="muted">
              {types.slice(0, 3).join("  ·  ")}
              {types.length > 3 ? `  ·  +${types.length - 3} more` : ""}
            </AppText>
          ) : null}

          {/* Trust strip */}
          <View style={styles.trust}>
            {trust.slice(0, 4).map((t, i) => (
              <View key={t.label} style={[styles.trustCell, i > 0 && styles.trustCellSep]}>
                <AppText variant="titleSm" weight="extraBold" tone="primary" numberOfLines={1}>
                  {t.value}
                </AppText>
                <AppText variant="caption" tone="soft" numberOfLines={1}>
                  {t.label}
                </AppText>
              </View>
            ))}
          </View>

          {operator.languages ? (
            <View style={styles.inlineRow}>
              <Languages color={colors.softText} size={14} />
              <AppText variant="bodySmall" tone="muted" style={styles.shrink}>
                Guides speak {operator.languages}
              </AppText>
            </View>
          ) : null}

          {/* Packages first: this is what guests came for */}
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <AppText variant="titleSm" weight="extraBold">
                Choose your trip
              </AppText>
              <AppText variant="caption" tone="soft">
                {operator.packageCount} {operator.packageCount === 1 ? "package" : "packages"}
              </AppText>
            </View>
            {operator.packages.map((pkg, index) => (
              <PackageCard key={`${String(pkg.id ?? index)}-${pkg.title}`} pkg={pkg} onPress={() => openPackage(pkg)} />
            ))}
            <View style={styles.payLine}>
              <View style={styles.payIcons}>
                <CreditCard color={colors.primary} size={15} />
                <Smartphone color={colors.primary} size={15} />
                <Building2 color={colors.primary} size={15} />
              </View>
              <AppText variant="caption" tone="muted" style={styles.flex}>
                Book and pay in the app by card, mobile money or bank transfer.
              </AppText>
              <Lock color={colors.softText} size={13} />
            </View>
          </View>

          {/* About */}
          {operator.description ? (
            <View style={styles.section}>
              <AppText variant="titleSm" weight="extraBold">
                About {name}
              </AppText>
              <AppText variant="bodySmall" tone="muted" style={styles.bodyText} numberOfLines={aboutOpen || !longAbout ? undefined : 5}>
                {operator.description}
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

          {operator.services.length ? (
            <Section title="What they offer">
              <ChipGroup items={operator.services} />
            </Section>
          ) : null}

          {operator.operatingRegions.length || operator.registeredParks.length ? (
            <Section title="Where they operate">
              {operator.operatingRegions.length ? (
                <View style={styles.subBlock}>
                  <View style={styles.inlineRow}>
                    <MapPin color={colors.primary} size={14} />
                    <AppText variant="caption" weight="bold" tone="muted">
                      Regions ({operator.operatingRegions.length})
                    </AppText>
                  </View>
                  <ChipGroup items={operator.operatingRegions.map(tidyPlace)} />
                </View>
              ) : null}
              {operator.registeredParks.length ? (
                <View style={styles.subBlock}>
                  <View style={styles.inlineRow}>
                    <ShieldCheck color={colors.success} size={14} />
                    <AppText variant="caption" weight="bold" tone="muted">
                      Permitted parks ({operator.registeredParks.length})
                    </AppText>
                  </View>
                  <ChipGroup items={operator.registeredParks.map(tidyPlace)} strong />
                </View>
              ) : null}
            </Section>
          ) : null}

          {hasFleet ? (
            <Section title="Fleet and equipment">
              {operator.vehiclePhotos.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.vehicleRail} style={styles.bleed}>
                  {operator.vehiclePhotos.map((uri, index) => (
                    <Pressable key={`${uri}-${index}`} accessibilityRole="imagebutton" accessibilityLabel="Open fleet photo" onPress={() => openTour(uri)}>
                      <Image source={{ uri }} style={styles.vehiclePhoto} resizeMode="cover" />
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              {operator.fleet.length ? (
                <View style={styles.listCard}>
                  {operator.fleet.map((vehicle, index) => {
                    const meta = [
                      vehicle.count ? `${vehicle.count} available` : null,
                      vehicle.capacity ? `${vehicle.capacity} seats` : null,
                      vehicle.serviceMode,
                      vehicle.condition
                    ].filter(Boolean);
                    return (
                      <View key={`${vehicle.type}-${index}`} style={[styles.listItem, index > 0 && styles.listItemSep]}>
                        <View style={styles.listIcon}>
                          <Car color={colors.primary} size={16} />
                        </View>
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="bold">
                            {vehicle.type}
                          </AppText>
                          {meta.length ? (
                            <AppText variant="caption" tone="muted">
                              {meta.join("  ·  ")}
                            </AppText>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
              {operator.tools.length ? <ChipGroup items={operator.tools} iconFor={toolIcon} /> : null}
            </Section>
          ) : null}

          {operator.specializations.length ? (
            <Section title="Specializations">
              <ChipGroup items={operator.specializations} iconFor={() => Star} />
            </Section>
          ) : null}

          {operator.contactPhone || operator.contactEmail ? (
            <Section title="Contact">
              <View style={styles.listCard}>
                {operator.contactPhone ? (
                  <View style={styles.listItem}>
                    <Phone color={colors.softText} size={15} />
                    <AppText variant="bodySmall" tone="muted" style={styles.flex}>
                      {operator.contactPhone}
                    </AppText>
                  </View>
                ) : null}
                {operator.contactEmail ? (
                  <View style={[styles.listItem, operator.contactPhone ? styles.listItemSep : null]}>
                    <Mail color={colors.softText} size={15} />
                    <AppText variant="bodySmall" tone="muted" style={styles.flex} numberOfLines={1}>
                      {operator.contactEmail}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </Section>
          ) : null}
        </View>
      </ScrollView>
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
    </SafeAreaView>
  );
}

function PackageCard({ pkg, onPress }: { pkg: DiscoveryPackage; onPress: () => void }) {
  const Cat = categoryIcon(pkg.category || "");
  const photo = pkg.image;
  const duration = tidyDuration(pkg.duration);
  const price = formatTourPrice(pkg.pricePerPerson, pkg.currency);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.pkgCard, pressed && styles.pressed]}>
      <View style={styles.pkgPhoto}>
        {photo ? (
          <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={styles.pkgFallback}>
            <Cat color="rgba(255,255,255,0.2)" size={64} />
          </View>
        )}
        <PhotoScrim from={0.4} strength={0.7} />
        <View style={styles.pkgTags}>
          {pkg.category ? (
            <View style={styles.photoTag}>
              <Cat color={colors.white} size={12} />
              <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                {pkg.category}
              </AppText>
            </View>
          ) : null}
          {duration ? (
            <View style={styles.photoTag}>
              <Clock3 color={colors.white} size={12} />
              <AppText variant="caption" weight="bold" tone="inverse" numberOfLines={1}>
                {duration}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
      <View style={styles.pkgBody}>
        <AppText variant="body" weight="extraBold" numberOfLines={2}>
          {tidyTourTitle(pkg.title)}
        </AppText>
        {pkg.destination ? (
          <View style={styles.inlineRow}>
            <MapPin color={colors.softText} size={13} />
            <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.shrink}>
              {tidyPlace(pkg.destination)}
            </AppText>
          </View>
        ) : null}
        <View style={styles.pkgFoot}>
          <View style={styles.flex}>
            {price ? (
              <AppText variant="bodySmall" tone="soft" numberOfLines={1}>
                From{" "}
                <AppText variant="titleSm" weight="extraBold" tone="primary">
                  {price}
                </AppText>
                {" "}/ person
              </AppText>
            ) : (
              <AppText variant="bodySmall" weight="bold" tone="primary">
                Price on request
              </AppText>
            )}
            {pkg.groupSize ? (
              <View style={styles.inlineRow}>
                <Users color={colors.softText} size={12} />
                <AppText variant="caption" tone="soft">
                  {pkg.groupSize}
                </AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.viewBtn}>
            <AppText variant="caption" weight="extraBold" tone="inverse">
              View trip
            </AppText>
            <ChevronRight color={colors.white} size={14} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="titleSm" weight="extraBold">
        {title}
      </AppText>
      {children}
    </View>
  );
}

const CHIP_LIMIT = 8;

/** Wrapping chips that never truncate; long lists fold behind "Show all". */
function ChipGroup({ items, strong, iconFor }: { items: string[]; strong?: boolean; iconFor?: (item: string) => typeof Globe }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, CHIP_LIMIT);
  return (
    <View style={styles.chipWrap}>
      {shown.map((item) => {
        const Icon = iconFor ? iconFor(item) : strong ? ShieldCheck : null;
        return (
          <View key={item} style={styles.chip}>
            {Icon ? <Icon color={strong ? colors.success : colors.primary} size={13} /> : null}
            <AppText variant="caption" weight="semiBold" style={styles.chipText}>
              {item}
            </AppText>
          </View>
        );
      })}
      {items.length > CHIP_LIMIT ? (
        <Pressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} style={[styles.chip, styles.chipMore]} hitSlop={4}>
          <AppText variant="caption" weight="bold" tone="primary">
            {open ? "Show less" : `Show all ${items.length}`}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  pressed: { opacity: 0.88 },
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
  scroll: { paddingBottom: spacing[10] },

  // Gallery
  gallery: { height: GALLERY_HEIGHT, backgroundColor: colors.primaryDeep, overflow: "hidden" },
  galleryFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  galleryTop: {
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
  seeAll: {
    position: "absolute",
    right: spacing[4],
    bottom: spacing[8],
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.sm,
    backgroundColor: "rgba(255,255,255,0.94)",
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },
  counter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.sm,
    backgroundColor: "rgba(1,42,38,0.6)",
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },

  // Sheet
  sheet: {
    marginTop: -spacing[5],
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    gap: spacing[4]
  },
  identity: { flexDirection: "row", alignItems: "flex-end", gap: spacing[3] },
  logo: {
    width: 72,
    height: 72,
    marginTop: -spacing[10],
    borderRadius: radius.md,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  logoImg: { width: "90%", height: "90%" },
  identityText: { flex: 1, minWidth: 0, gap: 2 },
  inlineRow: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  dotSep: { width: 3, height: 3, borderRadius: radius.full, backgroundColor: colors.softText, marginHorizontal: 2 },

  trust: {
    flexDirection: "row",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingVertical: spacing[3]
  },
  trustCell: { flex: 1, minWidth: 0, alignItems: "center", gap: 1, paddingHorizontal: spacing[1] },
  trustCellSep: { borderLeftWidth: 1, borderLeftColor: colors.border },

  section: { gap: spacing[3], marginTop: spacing[2] },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  subBlock: { gap: spacing[2] },
  bodyText: { lineHeight: 21 },

  // Package cards
  pkgCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  pkgPhoto: { height: 176, backgroundColor: colors.primaryDeep },
  pkgFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  pkgTags: { position: "absolute", left: spacing[3], right: spacing[3], bottom: spacing[3], flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  photoTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.sm,
    backgroundColor: "rgba(1,42,38,0.55)",
    paddingHorizontal: spacing[2],
    paddingVertical: 4
  },
  pkgBody: { padding: spacing[3], gap: spacing[1] },
  pkgFoot: { flexDirection: "row", alignItems: "center", gap: spacing[3], marginTop: spacing[2] },
  viewBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    paddingLeft: spacing[3],
    paddingRight: spacing[2],
    paddingVertical: spacing[2]
  },
  payLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.sm,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  payIcons: { flexDirection: "row", gap: 6 },

  // Chips
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: 7
  },
  chipText: { color: colors.ink, flexShrink: 1 },
  chipMore: { borderColor: colors.brand[100], backgroundColor: colors.brand[50] },

  // Fleet and lists
  bleed: { marginHorizontal: -spacing[4] },
  vehicleRail: { gap: spacing[2], paddingHorizontal: spacing[4] },
  vehiclePhoto: { width: 232, height: 150, borderRadius: radius.md, backgroundColor: colors.brand[50] },
  listCard: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  listItem: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3] },
  listItemSep: { borderTopWidth: 1, borderTopColor: colors.border },
  listIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] }
});
