import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Bus,
  Calculator,
  Calendar,
  ChevronDown,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Car,
  FileText,
  Landmark,
  Minus,
  Mountain,
  Plane,
  Plus,
  Globe,
  MapPin,
  Printer,
  RefreshCw,
  ReceiptText,
  Share2,
  ShieldCheck,
  Sparkles,
  Umbrella,
  Users
} from "lucide-react-native";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import {
  AppButton,
  AppCard,
  AppInput,
  AppStack,
  AppText,
  CalendarRangeSheet,
  CustomerBottomNav,
  OptionPickerSheet,
  SafeScreen,
  ScreenHeader
} from "../components";
import { getErrorMessage } from "../lib/apiClient";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import {
  createNolScopeEstimate,
  fetchNolScopeActivities,
  fetchNolScopeDestinations,
  NolScopeActivity,
  NolScopeDestination,
  NolScopeDestinationInput,
  NolScopeEstimateResult
} from "../nolscope/api";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "CostCalculator">;
type Tier = "budget" | "standard" | "luxury";

const NATIONALITIES = [
  { code: "XX", label: "Other" },
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "IT", label: "Italy" },
  { code: "ES", label: "Spain" },
  { code: "NL", label: "Netherlands" },
  { code: "SE", label: "Sweden" },
  { code: "NO", label: "Norway" },
  { code: "DK", label: "Denmark" },
  { code: "CH", label: "Switzerland" },
  { code: "AT", label: "Austria" },
  { code: "BE", label: "Belgium" },
  { code: "PT", label: "Portugal" },
  { code: "PL", label: "Poland" },
  { code: "CZ", label: "Czech Republic" },
  { code: "AU", label: "Australia" },
  { code: "NZ", label: "New Zealand" },
  { code: "CA", label: "Canada" },
  { code: "JP", label: "Japan" },
  { code: "KR", label: "South Korea" },
  { code: "CN", label: "China" },
  { code: "IN", label: "India" },
  { code: "ZA", label: "South Africa" },
  { code: "NG", label: "Nigeria" },
  { code: "KE", label: "Kenya" },
  { code: "UG", label: "Uganda" },
  { code: "RW", label: "Rwanda" },
  { code: "TZ", label: "Tanzania" },
  { code: "IL", label: "Israel" },
  { code: "SA", label: "Saudi Arabia" },
  { code: "AE", label: "UAE" },
  { code: "BR", label: "Brazil" },
  { code: "AR", label: "Argentina" },
  { code: "MX", label: "Mexico" }
];

const TIERS: Array<{ key: Tier; label: string; hint: string }> = [
  { key: "budget", label: "Budget", hint: "Guesthouses, practical routing, essential comfort" },
  { key: "standard", label: "Standard", hint: "Mid-range stays, smoother transfers, balanced comfort" },
  { key: "luxury", label: "Luxury", hint: "Premium lodges, private comfort, elevated logistics" }
];

const TRANSPORT_OPTIONS = [
  { key: "any", label: "Best available", hint: "NoLScope chooses the sensible route mix.", Icon: Sparkles },
  { key: "shared-taxi", label: "Shared / public", hint: "Lower cost, less privacy, more fixed schedules.", Icon: Users },
  { key: "private-car", label: "Private vehicle", hint: "Flexible timing and direct transfers.", Icon: Car },
  { key: "bus", label: "Bus / ferry", hint: "Budget intercity movement where practical.", Icon: Bus },
  { key: "flight", label: "Charter / flight", hint: "Fastest option for long-distance legs.", Icon: Plane }
];

const QUICK_NATIONALITIES = ["TZ", "KE", "UG", "RW", "US", "GB"];

const fmtUSD = (value: number | null | undefined) =>
  `$${Number(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

const SPLIT_SHADES = ["#02665e", "#2f8f86", "#5fb3aa", "#9ccfc8", "#cfe6e3"];

const todayIso = () => new Date().toISOString().slice(0, 10);

/** The five steps, matching the web estimator's step bar. */
const STEPS = [
  { label: "Trip basics", Icon: Globe },
  { label: "Destinations", Icon: MapPin },
  { label: "Activities", Icon: Sparkles },
  { label: "Style", Icon: Mountain },
  { label: "Estimate", Icon: Calculator }
];

/** Printable report for a saved estimate, served by the web app. */
function estimateReportUrl(reference: string) {
  return `${webOrigin()}/public/nolscope/report/${encodeURIComponent(reference)}`;
}

export function CostCalculatorScreen({ navigation }: Props) {
  const [step, setStep] = useState(0);
  const [nationality, setNationality] = useState("TZ");
  const [nationalityOpen, setNationalityOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [startDate, setStartDate] = useState(todayIso());
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [destinationQuery, setDestinationQuery] = useState("");
  const [destinations, setDestinations] = useState<NolScopeDestination[]>([]);
  const [selectedDestinations, setSelectedDestinations] = useState<NolScopeDestinationInput[]>([]);
  const [activities, setActivities] = useState<NolScopeActivity[]>([]);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [tier, setTier] = useState<Tier>("standard");
  const [transportPreference, setTransportPreference] = useState("any");
  const [result, setResult] = useState<NolScopeEstimateResult | null>(null);
  const [loadingDests, setLoadingDests] = useState(false);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showSmallCosts, setShowSmallCosts] = useState(false);
  const [showReport, setShowReport] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoadingDests(true);
    fetchNolScopeDestinations()
      .then((items) => {
        if (mounted) setDestinations(items);
      })
      .catch((err) => {
        if (mounted) setError(getErrorMessage(err, "Could not load NoLScope destinations."));
      })
      .finally(() => {
        if (mounted) setLoadingDests(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!selectedDestinations.length) {
      setActivities([]);
      setSelectedActivities([]);
      return;
    }

    setLoadingActivities(true);
    Promise.all(selectedDestinations.map((item) => fetchNolScopeActivities(item.code).catch((): NolScopeActivity[] => [])))
      .then((groups) => {
        if (!mounted) return;
        const seen = new Map<string, NolScopeActivity>();
        groups.flat().forEach((item) => {
          const existing = seen.get(item.code);
          if (existing) {
            existing.destinationCodes = [...new Set([...(existing.destinationCodes ?? []), ...(item.destinationCodes ?? [])])];
          } else {
            seen.set(item.code, item);
          }
        });
        setActivities([...seen.values()]);
        setSelectedActivities((current) => current.filter((code) => seen.has(code)));
      })
      .finally(() => {
        if (mounted) setLoadingActivities(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedDestinations]);

  const totalDays = selectedDestinations.reduce((sum, item) => sum + item.days, 0);
  const adultCount = adults;
  const childCount = children;

  const destinationNames = useMemo(() => {
    const map = new Map(destinations.map((item) => [item.code, item.name]));
    return selectedDestinations.map((item) => map.get(item.code) ?? item.code);
  }, [destinations, selectedDestinations]);

  const selectedDestinationDetails = useMemo(() => {
    const map = new Map(destinations.map((item) => [item.code, item]));
    return selectedDestinations.map((item) => ({ ...item, destination: map.get(item.code) }));
  }, [destinations, selectedDestinations]);

  const activitiesByDestination = useMemo(() => {
    return selectedDestinationDetails.map((entry) => {
      const destinationActivities = activities.filter((activity) =>
        (activity.destinationCodes ?? (activity.destinationCode ? [activity.destinationCode] : [])).some(
          (code) => code.toUpperCase() === entry.code.toUpperCase()
        )
      );
      return { ...entry, activities: destinationActivities };
    });
  }, [activities, selectedDestinationDetails]);

  const filteredDestinations = useMemo(() => {
    const query = destinationQuery.trim().toLowerCase();
    const selectedCodes = new Set(selectedDestinations.map((item) => item.code));
    const list = destinations.filter((item) => !selectedCodes.has(item.code)).slice(0, 18);
    if (!query) return list;
    return list.filter((item) =>
      [item.name, item.country, item.destinationType, item.description ?? ""].some((value) =>
        String(value).toLowerCase().includes(query)
      )
    );
  }, [destinationQuery, destinations, selectedDestinations]);

  const canGoNext =
    step === 0
      ? Boolean(nationality && startDate && adultCount >= 1)
      : step === 1
        ? selectedDestinations.length > 0 && selectedDestinations.every((item) => item.days >= 1)
        : true;

  const selectedDestinationName = destinationNames[0] ?? "";
  const selectedNationality = NATIONALITIES.find((item) => item.code === nationality) ?? NATIONALITIES[0];
  const nationalityOptions = useMemo(
    () =>
      NATIONALITIES.map((item) => ({
        value: item.code,
        label: item.label,
        description: item.code === "XX" ? "Default NoLScope visitor rate" : `Visa nationality code ${item.code}`
      })),
    []
  );

  const toggleDestination = (destination: NolScopeDestination) => {
    setSelectedDestinations((current) => {
      const exists = current.some((item) => item.code === destination.code);
      if (exists) return current.filter((item) => item.code !== destination.code);
      return [...current, { code: destination.code, days: Math.max(1, Number(destination.avgStayDays ?? 2) || 2) }];
    });
  };

  const updateDestinationDays = (code: string, next: number) => {
    setSelectedDestinations((current) =>
      current.map((item) => (item.code === code ? { ...item, days: Math.max(1, Math.min(30, next)) } : item))
    );
  };

  // Picked activities, each counted once even when listed at two places.
  const pickedActivities = useMemo(() => activities.filter((activity) => selectedActivities.includes(activity.code)), [activities, selectedActivities]);
  const pickedTotal = pickedActivities.reduce((sum, activity) => sum + activityGroupPrice(activity, adultCount), 0);
  // "Day 1 to 2" for each place, in the order the traveller set the trip.
  const dayRanges = useMemo(() => {
    let day = 1;
    return selectedDestinations.map((item) => {
      const from = day;
      const to = day + Math.max(1, item.days) - 1;
      day = to + 1;
      return from === to ? `Day ${from}` : `Day ${from} to ${to}`;
    });
  }, [selectedDestinations]);

  const toggleActivity = (code: string) => {
    setSelectedActivities((current) => (current.includes(code) ? current.filter((item) => item !== code) : [...current, code]));
  };

  const runEstimate = useCallback(async () => {
    setError("");
    setSubmitting(true);
    setResult(null);
    setStep(4);
    try {
      const estimate = await createNolScopeEstimate({
        nationality,
        destinations: selectedDestinations,
        startDate,
        travelers: { adults: adultCount, children: childCount },
        transportPreference,
        activities: selectedActivities,
        tier
      });
      setResult(estimate);
    } catch (err) {
      setError(getErrorMessage(err, "Could not prepare this NoLScope cost calculation."));
      setStep(3);
    } finally {
      setSubmitting(false);
    }
  }, [adultCount, childCount, nationality, selectedActivities, selectedDestinations, startDate, tier, transportPreference]);

  const next = () => {
    if (step === 3) {
      runEstimate();
      return;
    }
    setStep((current) => Math.min(4, current + 1));
  };

  const restart = () => {
    setStep(0);
    setResult(null);
    setSelectedActivities([]);
    setSelectedDestinations([]);
    setTier("standard");
    setTransportPreference("any");
    setError("");
  };

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={5}>
          <ScreenHeader centered title="Cost calculator" subtitle="Clear trip cost before you commit, from verified NoLScope travel data." />

          <StepIndicator step={step} onJump={(index) => setStep(index)} />

          {error ? (
            <View style={styles.errorBox}>
              <AppText variant="caption" weight="semiBold" tone="danger">
                {error}
              </AppText>
            </View>
          ) : null}

          {step === 0 ? (
            <AppCard>
              <AppStack gap={4}>
                <SectionTitle icon={<Calendar color={colors.primary} size={20} />} title="Trip basics" />
                <View style={styles.labelBlock}>
                  <AppText variant="label" weight="semiBold" tone="muted">
                    Start date <AppText variant="label" weight="bold" tone="danger">*</AppText>
                  </AppText>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setDatePickerOpen(true)} style={styles.dateSelect}>
                  <View style={styles.nationalityIcon}>
                    <Calendar color={colors.primary} size={20} />
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="bodySmall" weight="bold">
                      {formatPrettyDate(startDate)}
                    </AppText>
                    <AppText variant="caption" tone="soft">
                      Travel start date
                    </AppText>
                  </View>
                  <View style={styles.selectCue}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      Pick
                    </AppText>
                    <ChevronDown color={colors.primary} size={17} />
                  </View>
                </Pressable>
                <View style={styles.twoColumns}>
                  <CounterField label="Adults" sub="16 and over" required value={adults} min={1} max={20} onChange={setAdults} />
                  <CounterField label="Children" sub="Under 16" value={children} min={0} max={10} onChange={setChildren} />
                </View>
                <View style={styles.labelBlock}>
                  <AppText variant="label" weight="semiBold" tone="muted">
                    Nationality <AppText variant="label" weight="bold" tone="danger">*</AppText>
                  </AppText>
                  <AppText variant="caption" tone="soft">
                    Used for visa and visitor-rate calculations.
                  </AppText>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setNationalityOpen(true)} style={styles.nationalitySelect}>
                  <View style={styles.nationalityIcon}>
                    <Globe color={colors.primary} size={20} />
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      Select nationality
                    </AppText>
                    <AppText variant="bodySmall" weight="bold">
                      {selectedNationality.label}
                    </AppText>
                    <AppText variant="caption" tone="soft">
                      {selectedNationality.code === "XX" ? "Default visitor rate" : `Nationality code ${selectedNationality.code}`}
                    </AppText>
                  </View>
                  <View style={styles.selectCue}>
                    <AppText variant="caption" weight="bold" tone="primary">
                      Change
                    </AppText>
                    <ChevronDown color={colors.primary} size={17} />
                  </View>
                </Pressable>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickStrip}
                  style={styles.quickStripScroll}
                >
                  {QUICK_NATIONALITIES.map((code) => {
                    const item = NATIONALITIES.find((candidate) => candidate.code === code);
                    if (!item) return null;
                    return (
                      <ChoicePill
                        key={item.code}
                        active={nationality === item.code}
                        label={item.label}
                        onPress={() => setNationality(item.code)}
                      />
                    );
                  })}
                </ScrollView>
              </AppStack>
            </AppCard>
          ) : null}

          {step === 1 ? (
            <AppCard>
              <AppStack gap={4}>
                <SectionTitle icon={<MapPin color={colors.primary} size={20} />} title="Destinations" />
                <AppText variant="bodySmall" tone="muted">
                  Build your route, then adjust how many days you want in each place.
                </AppText>
                {selectedDestinationDetails.length ? (
                  <View style={styles.routePanel}>
                    <View style={styles.routeHeader}>
                      <View style={styles.flex}>
                        <AppText variant="caption" weight="bold" tone="primary">
                          SELECTED ROUTE
                        </AppText>
                        <AppText variant="caption" tone="soft">
                          Places move here after you add them.
                        </AppText>
                      </View>
                      <View style={styles.routeSummaryPill}>
                        <MapPin color={colors.primary} size={13} />
                        <AppText variant="caption" weight="bold" tone="primary">
                          {selectedDestinationDetails.length} place{selectedDestinationDetails.length === 1 ? "" : "s"}
                        </AppText>
                        <View style={styles.summaryDivider} />
                        <Calendar color={colors.primary} size={13} />
                        <AppText variant="caption" weight="bold" tone="primary">
                          {totalDays} day{totalDays === 1 ? "" : "s"}
                        </AppText>
                      </View>
                    </View>
                    <View style={styles.routeList}>
                      {selectedDestinationDetails.map((item, index) => (
                        <View key={item.code} style={styles.routeItem}>
                          <View style={styles.routePlaceRow}>
                            <View style={styles.routeIndex}>
                              <AppText variant="caption" weight="bold" tone="inverse">
                                {index + 1}
                              </AppText>
                            </View>
                            <View style={styles.flex}>
                              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                                {item.destination?.name ?? item.code}
                              </AppText>
                              <AppText variant="caption" tone="soft" numberOfLines={1}>
                                {[item.destination?.country, item.destination?.destinationType ? cleanType(item.destination.destinationType) : ""]
                                  .filter(Boolean)
                                  .join(" - ")}
                              </AppText>
                            </View>
                          </View>
                          <View style={styles.durationPanel}>
                            <View style={styles.durationText}>
                              <AppText variant="caption" weight="bold" tone="primary">
                                Stay duration
                              </AppText>
                              <AppText variant="caption" tone="soft" numberOfLines={1}>
                                {item.destination?.avgStayDays
                                  ? `Recommended ${item.destination.avgStayDays} day${item.destination.avgStayDays === 1 ? "" : "s"}`
                                  : "Adjust days for this place"}
                              </AppText>
                            </View>
                            <View style={styles.durationStepper}>
                              <SmallButton label="-" onPress={() => updateDestinationDays(item.code, item.days - 1)} />
                              <View style={styles.durationValue}>
                                <AppText variant="bodySmall" weight="extraBold" tone="primary">
                                  {item.days}
                                </AppText>
                                <AppText variant="caption" weight="bold" tone="primary">
                                  days
                                </AppText>
                              </View>
                              <SmallButton label="+" onPress={() => updateDestinationDays(item.code, item.days + 1)} />
                            </View>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : (
                  <View style={styles.emptyRoute}>
                    <MapPin color={colors.primary} size={18} />
                    <AppText variant="caption" tone="muted" style={styles.flex}>
                      Add at least one destination to continue.
                    </AppText>
                  </View>
                )}
                <AppInput
                  label="Find a place"
                  value={destinationQuery}
                  onChangeText={setDestinationQuery}
                  placeholder="Search destination, region or type"
                />
                {loadingDests ? (
                  <LoadingRow label="Loading NoLScope destinations..." />
                ) : filteredDestinations.length === 0 ? (
                  <AppText variant="bodySmall" tone="soft">
                    {destinationQuery.trim() ? "No destinations match that search." : "All visible destinations are already in your selected route."}
                  </AppText>
                ) : (
                  filteredDestinations.map((item) => {
                    const selected = selectedDestinations.find((dest) => dest.code === item.code);
                    return (
                      <Pressable key={item.code} onPress={() => toggleDestination(item)} style={[styles.destinationOption, selected && styles.destinationOptionActive]}>
                        <View style={[styles.placeMark, selected && styles.placeMarkActive]}>
                          {selected ? <CheckCircle2 color={colors.white} size={16} /> : <MapPin color={colors.primary} size={16} />}
                        </View>
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                            {item.name}
                          </AppText>
                          <AppText variant="caption" tone="soft" numberOfLines={1}>
                            {[item.country, cleanType(item.destinationType)].filter(Boolean).join(" - ")}
                          </AppText>
                          {item.avgStayDays ? (
                            <DurationBadge label={`Typical ${item.avgStayDays} day${item.avgStayDays === 1 ? "" : "s"}`} />
                          ) : null}
                        </View>
                        <View style={[styles.addPill, selected && styles.addPillActive]}>
                          <AppText variant="caption" weight="bold" tone={selected ? "primary" : "soft"}>
                            {selected ? "Added" : "Add"}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </AppStack>
            </AppCard>
          ) : null}

          {step === 2 ? (
            <AppCard>
              <AppStack gap={3}>
                <View style={styles.actHead}>
                  <AppText variant="bodySmall" weight="bold" style={styles.flex}>
                    What will you do there?
                  </AppText>
                  <AppText variant="caption" tone="soft">
                    Optional
                  </AppText>
                </View>

                {/* What the picks add, worked out the way the estimate does: per person for each adult */}
                <View style={styles.actTotal}>
                  <View style={styles.flex}>
                    <AppText variant="caption" tone="soft">
                      {pickedActivities.length
                        ? `${pickedActivities.length} ${pickedActivities.length === 1 ? "activity" : "activities"} · ${adultCount} ${adultCount === 1 ? "adult" : "adults"}`
                        : "Tick what you plan to do"}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      Season can move the final price a little.
                    </AppText>
                  </View>
                  <AppText variant="bodySmall" weight="bold" tone={pickedActivities.length ? "primary" : "soft"}>
                    {pickedActivities.length ? `+ about ${fmtUSD(pickedTotal)}` : "$0"}
                  </AppText>
                </View>

                {loadingActivities ? (
                  <LoadingRow label="Loading destination activities..." />
                ) : activities.length ? (
                  <View style={styles.route}>
                    <View style={styles.routeLine} />
                    {activitiesByDestination.map((group, index) => {
                      const range = dayRanges[index];
                      const picked = group.activities.filter((activity) => selectedActivities.includes(activity.code)).length;
                      return (
                        <View key={group.code} style={styles.stop}>
                          <View style={[styles.stopPin, picked > 0 && styles.stopPinOn]} />
                          <View style={styles.stopHead}>
                            <AppText variant="caption" weight="bold" numberOfLines={1} style={styles.flex}>
                              {group.destination?.name ?? group.code}
                            </AppText>
                            {range ? (
                              <AppText variant="caption" tone="soft">
                                {range}
                              </AppText>
                            ) : null}
                          </View>
                          {group.activities.length ? (
                            group.activities.map((activity) => (
                              <ActivityOption
                                key={`${group.code}-${activity.code}`}
                                activity={activity}
                                adults={adultCount}
                                active={selectedActivities.includes(activity.code)}
                                onPress={() => toggleActivity(activity.code)}
                              />
                            ))
                          ) : (
                            <AppText variant="caption" tone="soft">
                              No activities listed here yet
                            </AppText>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <AppText variant="caption" tone="soft">
                    No activities are listed for these places yet. You can go on without them.
                  </AppText>
                )}
              </AppStack>
            </AppCard>
          ) : null}

          {step === 3 ? (
            <AppCard>
              <AppStack gap={3}>
                <AppText variant="bodySmall" weight="bold">
                  How do you like to travel?
                </AppText>

                <AppText variant="caption" tone="soft">
                  Comfort level
                </AppText>
                <View style={styles.tierSeg}>
                  {TIERS.map((item) => {
                    const on = tier === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => setTier(item.key)}
                        style={[styles.tierSegItem, on && styles.tierSegOn]}
                      >
                        <AppText variant="caption" weight={on ? "bold" : "medium"} tone={on ? "primary" : "soft"}>
                          {item.label}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.tierNote}>
                  <BedDouble color={colors.primary} size={14} />
                  <AppText variant="caption" tone="muted" style={styles.flex}>
                    {TIERS.find((item) => item.key === tier)?.hint}
                  </AppText>
                </View>

                <AppText variant="caption" tone="soft" style={styles.moveLabel}>
                  Getting between places
                </AppText>
                <View style={styles.moveList}>
                  {TRANSPORT_OPTIONS.map((item, index) => {
                    const on = transportPreference === item.key;
                    const Icon = item.Icon;
                    return (
                      <Pressable
                        key={item.key}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => setTransportPreference(item.key)}
                        style={({ pressed }) => [styles.moveRow, index > 0 && styles.moveDivider, on && styles.moveRowOn, pressed && styles.pressed]}
                      >
                        <View style={[styles.radio, on && styles.radioOn]} />
                        <View style={styles.moveIcon}>
                          <Icon color={colors.primary} size={14} />
                        </View>
                        <View style={styles.flex}>
                          <AppText variant="caption" weight="bold" numberOfLines={1}>
                            {item.label}
                          </AppText>
                          <AppText variant="caption" tone="soft" numberOfLines={1}>
                            {item.hint}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {/* A last look at the trip before the estimate runs */}
                <AppText variant="caption" tone="muted" style={styles.recap}>
                  {[
                    `${adultCount} ${adultCount === 1 ? "adult" : "adults"}`,
                    childCount ? `${childCount} ${childCount === 1 ? "child" : "children"}` : null,
                    `${selectedDestinations.length} ${selectedDestinations.length === 1 ? "place" : "places"}`,
                    `${totalDays} ${totalDays === 1 ? "day" : "days"}`,
                    selectedActivities.length ? `${selectedActivities.length} ${selectedActivities.length === 1 ? "activity" : "activities"}` : null,
                    TIERS.find((item) => item.key === tier)?.label
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </AppText>
              </AppStack>
            </AppCard>
          ) : null}

          {step === 4 && submitting && !result ? (
            <CalculatingPanel />
          ) : null}

          {step === 4 && result ? (
            <AppStack gap={3}>
              {(() => {
                const total = Math.max(1, Number(result.totalAvg) || 0);
                const main = [
                  { key: "accommodation", label: "Accommodation", amount: Number(result.breakdown.accommodation.total) || 0, Icon: BedDouble },
                  { key: "parks", label: "Park fees", amount: Number(result.breakdown.parkFees.total) || 0, Icon: Landmark },
                  { key: "activities", label: "Activities", amount: Number(result.breakdown.activities.total) || 0, Icon: Sparkles },
                  { key: "transport", label: "Transport", amount: Number(result.breakdown.transport.total) || 0, Icon: Car }
                ].sort((a, b) => b.amount - a.amount);
                const small = [
                  { key: "visa", label: "Visa fees", amount: Number(result.breakdown.visa.total) || 0 },
                  { key: "insurance", label: "Insurance", amount: Number(result.breakdown.travelInsurance.total) || 0 },
                  { key: "tips", label: "Tips", amount: Number(result.breakdown.tips.total) || 0 },
                  { key: "service", label: "Service charge", amount: Number(result.breakdown.serviceCharge.total) || 0 }
                ].filter((item) => item.amount > 0);
                const smallTotal = small.reduce((sum, item) => sum + item.amount, 0);
                const rows = [...main, ...(smallTotal > 0 ? [{ key: "other", label: small.map((item) => item.label.replace(" fees", "").replace(" charge", "")).join(", "), amount: smallTotal, Icon: CircleDollarSign }] : [])];
                const pct = (amount: number) => `${Math.round((amount / total) * 100)}%`;
                const confidence = Math.round((result.confidence ?? 0) * 100);
                const trustLine = [
                  confidence ? `${confidence}% confidence` : null,
                  result.dataFreshness?.lastUpdatedAt ? `rates updated ${formatFreshDate(result.dataFreshness.lastUpdatedAt)}` : null,
                  result.estimateId ? `EST-${result.estimateId}` : null
                ].filter(Boolean).join(" · ");
                return (
                  <>
                    {/* How much, and where it goes */}
                    <View style={styles.estCard}>
                      <View style={styles.estTop}>
                        <AppText variant="caption" tone="soft" style={styles.flex}>
                          Your trip cost
                        </AppText>
                        <View style={styles.estPill}>
                          <ShieldCheck color={colors.success} size={11} />
                          <AppText variant="caption" weight="bold" tone="success">
                            Verified
                          </AppText>
                        </View>
                      </View>
                      <AppText variant="title" weight="extraBold" tone="primary">
                        {fmtUSD(result.totalAvg)}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        Likely between {fmtUSD(result.totalMin)} and {fmtUSD(result.totalMax)}
                      </AppText>
                      <View style={styles.estFacts}>
                        <AppText variant="caption" tone="muted">
                          <AppText variant="caption" weight="bold">{result.travelers.total}</AppText> {result.travelers.total === 1 ? "traveller" : "travellers"}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          <AppText variant="caption" weight="bold">{result.totalDays}</AppText> {result.totalDays === 1 ? "day" : "days"}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          <AppText variant="caption" weight="bold">{fmtUSD(result.perAdultAvg)}</AppText> per adult
                        </AppText>
                      </View>
                      <View style={styles.splitBar}>
                        {rows.map((row, index) =>
                          row.amount > 0 ? <View key={row.key} style={{ flex: row.amount, backgroundColor: SPLIT_SHADES[index % SPLIT_SHADES.length] }} /> : null
                        )}
                      </View>
                    </View>

                    <View style={styles.estList}>
                      {rows.map((row, index) => {
                        const other = row.key === "other";
                        const Icon = row.Icon;
                        return (
                          <Fragment key={row.key}>
                            <Pressable
                              disabled={!other}
                              accessibilityRole={other ? "button" : undefined}
                              accessibilityState={other ? { expanded: showSmallCosts } : undefined}
                              onPress={() => setShowSmallCosts((v) => !v)}
                              style={[styles.estRow, index > 0 && styles.estDivider]}
                            >
                              <View style={[styles.estSwatch, { backgroundColor: SPLIT_SHADES[index % SPLIT_SHADES.length] }]} />
                              <Icon color={colors.primary} size={14} />
                              <AppText variant="caption" numberOfLines={1} style={styles.flex}>
                                {row.label}
                              </AppText>
                              <AppText variant="caption" tone="soft" style={styles.estPct}>
                                {pct(row.amount)}
                              </AppText>
                              <AppText variant="caption" weight="bold" style={styles.estAmt}>
                                {fmtUSD(row.amount)}
                              </AppText>
                              {other ? <ChevronDown color={colors.softText} size={14} style={showSmallCosts ? styles.flipUp : undefined} /> : null}
                            </Pressable>
                            {other && showSmallCosts
                              ? small.map((item) => (
                                  <View key={item.key} style={styles.estSubRow}>
                                    <AppText variant="caption" tone="muted" style={styles.flex}>
                                      {item.label}
                                    </AppText>
                                    <AppText variant="caption" tone="muted">
                                      {fmtUSD(item.amount)}
                                    </AppText>
                                  </View>
                                ))
                              : null}
                          </Fragment>
                        );
                      })}
                    </View>

                    <View style={styles.estTrust}>
                      <ShieldCheck color={colors.primary} size={13} />
                      <AppText variant="caption" tone="muted" style={styles.flex}>
                        {trustLine || "From official and operator-verified rates"}
                      </AppText>
                      {result.reference ? (
                        <Pressable accessibilityRole="button" onPress={() => setShowReport((v) => !v)} hitSlop={6}>
                          <AppText variant="caption" weight="bold" tone="primary">
                            {showReport ? "Hide report" : "Report ›"}
                          </AppText>
                        </Pressable>
                      ) : null}
                    </View>

                    {result.reference && showReport ? <EstimateReportCard reference={result.reference} /> : null}

                    <View style={styles.estActions}>
                      <AppButton
                        title="Find stays on this route"
                        compact
                        style={styles.flex}
                        onPress={() => navigation.navigate("Search", { destination: selectedDestinationName, filter: "stays" })}
                      />
                      <Pressable accessibilityRole="button" accessibilityLabel="New calculation" onPress={restart} style={({ pressed }) => [styles.estRestart, pressed && styles.pressed]}>
                        <RefreshCw color={colors.primary} size={16} />
                      </Pressable>
                    </View>
                    <View style={styles.estLinks}>
                      <Pressable accessibilityRole="button" onPress={() => navigation.navigate("TourPackages")} hitSlop={6}>
                        <AppText variant="caption" weight="semiBold" tone="primary">Tours</AppText>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => navigation.navigate("GroupStayRequest")} hitSlop={6}>
                        <AppText variant="caption" weight="semiBold" tone="primary">Group stay</AppText>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => navigation.navigate("MyRides")} hitSlop={6}>
                        <AppText variant="caption" weight="semiBold" tone="primary">Rides</AppText>
                      </Pressable>
                    </View>
                  </>
                );
              })()}
            </AppStack>
          ) : null}

          {step < 4 ? (
            <View style={styles.actions}>
              {step > 0 ? (
                <AppButton title="Back" variant="ghost" icon={<ArrowLeft color={colors.primary} size={18} />} onPress={() => setStep((current) => Math.max(0, current - 1))} />
              ) : null}
              <AppButton
                title={step === 3 ? "Calculate cost" : "Continue"}
                loading={submitting}
                disabled={!canGoNext || loadingDests}
                icon={<ArrowRight color={colors.white} size={18} />}
                onPress={next}
              />
            </View>
          ) : null}

          <AppText variant="caption" tone="soft" style={styles.footerNote}>
            NoLScope provides verified travel cost calculations from official and operator-confirmed sources. Booking and payment continue through NoLSAF booking flows.
          </AppText>
        </AppStack>
      </SafeScreen>

      <OptionPickerSheet
        visible={nationalityOpen}
        title="Select nationality"
        subtitle="Matches the NoLScope web estimator nationality list."
        options={nationalityOptions}
        value={nationality}
        onSelect={setNationality}
        onClose={() => setNationalityOpen(false)}
      />
      <CalendarRangeSheet
        visible={datePickerOpen}
        checkIn={startDate}
        checkOut={startDate}
        mode="single"
        title="Select start date"
        onClose={() => setDatePickerOpen(false)}
        onApply={(date) => {
          setStartDate(date);
          setDatePickerOpen(false);
        }}
      />

      <CustomerBottomNav active="CostCalculator" />
    </View>
  );
}

function cleanType(value: string) {
  return value.replace(/-/g, " ").replace(/\b\w/g, (match) => match.toUpperCase());
}

function formatPrettyDate(value: string) {
  if (!value) return "Select date";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function formatFreshDate(value: string | null | undefined) {
  if (!value) return "Verified source";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Verified source";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <View style={styles.rowStart}>
      {icon}
      <AppText variant="titleSm" weight="bold">
        {title}
      </AppText>
    </View>
  );
}

function TrustFact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.trustFact}>
      <AppText variant="caption" weight="bold" tone="warning">
        {label}
      </AppText>
      <AppText variant="bodySmall" weight="extraBold">
        {value}
      </AppText>
    </View>
  );
}

function ServiceCard({
  title,
  subtitle,
  Icon,
  onPress
}: {
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ color?: string; size?: number }>;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.serviceCard}>
      <View style={styles.serviceIcon}>
        <Icon color={colors.white} size={20} />
      </View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="extraBold" numberOfLines={1}>
          {title}
        </AppText>
        <AppText variant="caption" tone="muted" numberOfLines={2}>
          {subtitle}
        </AppText>
      </View>
      <View style={styles.serviceArrow}>
        <ArrowRight color={colors.primary} size={16} />
      </View>
    </Pressable>
  );
}

function LoadingRow({ label }: { label: string }) {
  return (
    <View style={styles.loadingRow}>
      <ActivityIndicator color={colors.primary} />
      <AppText variant="bodySmall" tone="muted">
        {label}
      </AppText>
    </View>
  );
}

/** One connected strip like the web estimator: finished steps tick and can be reopened. */
function StepIndicator({ step, onJump }: { step: number; onJump: (index: number) => void }) {
  const current = STEPS[Math.min(step, STEPS.length - 1)];
  return (
    <View style={styles.stepBlock}>
      <View style={styles.stepStrip}>
        {STEPS.map(({ label, Icon }, index) => {
          const done = index < step;
          const active = index === step;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={done ? `Back to ${label}` : `Step ${index + 1}, ${label}`}
              accessibilityState={{ selected: active, disabled: !done }}
              disabled={!done}
              onPress={() => onJump(index)}
              style={[styles.stepSegment, done && styles.stepSegmentDone, active && styles.stepSegmentActive]}
            >
              <View style={[styles.stepIcon, done && styles.stepIconDone, active && styles.stepIconActive]}>
                {done ? <CheckCircle2 color={colors.white} size={16} /> : <Icon color={active ? colors.white : colors.softText} size={16} />}
              </View>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="caption" weight="bold" tone="primary">
        Step {Math.min(step, STEPS.length - 1) + 1} of {STEPS.length} · {current.label}
      </AppText>
    </View>
  );
}

function CounterField({
  label,
  sub,
  required,
  value,
  min,
  max,
  onChange
}: {
  label: string;
  sub: string;
  required?: boolean;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  return (
    <View style={styles.counterField}>
      <View style={styles.counterText}>
        <AppText variant="label" weight="semiBold" tone="muted">
          {label} {required ? <AppText variant="label" weight="bold" tone="danger">*</AppText> : null}
        </AppText>
        <AppText variant="caption" tone="soft">
          {sub}
        </AppText>
      </View>
      <View style={styles.counterControls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Fewer ${label.toLowerCase()}`}
          disabled={value <= min}
          onPress={() => onChange(Math.max(min, value - 1))}
          style={({ pressed }) => [styles.counterButton, value <= min && styles.counterButtonDisabled, pressed && styles.counterButtonPressed]}
        >
          <Minus color={value <= min ? colors.softText : colors.primary} size={18} />
        </Pressable>
        <AppText variant="titleSm" weight="extraBold" style={styles.counterValue}>
          {value}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More ${label.toLowerCase()}`}
          disabled={value >= max}
          onPress={() => onChange(Math.min(max, value + 1))}
          style={({ pressed }) => [styles.counterButton, value >= max && styles.counterButtonDisabled, pressed && styles.counterButtonPressed]}
        >
          <Plus color={value >= max ? colors.softText : colors.primary} size={18} />
        </Pressable>
      </View>
    </View>
  );
}

/** Print or share the saved estimate through its web report (same document the web estimator prints). */
function EstimateReportCard({ reference }: { reference: string }) {
  const url = estimateReportUrl(reference);
  const openReport = () => {
    // The system browser, so its print dialog can print or save the document as a PDF.
    Linking.openURL(`${url}?print=1`).catch(() => Alert.alert("NoLScope", "Could not open the printable estimate right now."));
  };
  const shareReport = () => {
    Share.share({ message: `My NoLScope trip estimate: ${url}`, url }).catch(() => undefined);
  };
  return (
    <AppCard>
      <AppStack gap={3}>
        <SectionTitle icon={<FileText color={colors.primary} size={20} />} title="Keep this estimate" />
        <AppText variant="bodySmall" tone="muted">
          The full itemised document, park by park and leg by leg. Print the PDF or send the link.
        </AppText>
        <View style={styles.reportActions}>
          <View style={styles.flex}>
            <AppButton title="Print PDF" icon={<Printer color={colors.white} size={18} />} onPress={openReport} />
          </View>
          <View style={styles.flex}>
            <AppButton title="Share link" variant="secondary" icon={<Share2 color={colors.primary} size={18} />} onPress={shareReport} />
          </View>
        </View>
      </AppStack>
    </AppCard>
  );
}

function ChoicePill({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.choicePill, active && styles.choicePillActive]}>
      <AppText variant="caption" weight="semiBold" tone={active ? "primary" : "muted"} numberOfLines={2}>
        {label}
      </AppText>
    </Pressable>
  );
}

function OptionCard({ title, subtitle, active, onPress }: { title: string; subtitle: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.optionCard, active && styles.activeCard]}>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">
          {title}
        </AppText>
        <AppText variant="caption" tone="soft">
          {subtitle}
        </AppText>
      </View>
      {active ? <CheckCircle2 color={colors.primary} size={20} /> : null}
    </Pressable>
  );
}

function TravelStyleCard({ title, subtitle, active, onPress }: { title: string; subtitle: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.travelStyleCard, active && styles.travelStyleCardActive]}>
      <View style={styles.travelStyleTop}>
        <View style={[styles.travelStyleMark, active && styles.travelStyleMarkActive]}>
          {active ? <CheckCircle2 color={colors.white} size={16} /> : <ShieldCheck color={colors.primary} size={16} />}
        </View>
        {active ? (
          <View style={styles.activeChoicePill}>
            <AppText variant="caption" weight="extraBold" tone="primary">
              SELECTED
            </AppText>
          </View>
        ) : null}
      </View>
      <AppText variant="bodySmall" weight="extraBold">
        {title}
      </AppText>
      <AppText variant="caption" tone="muted" numberOfLines={3}>
        {subtitle}
      </AppText>
    </Pressable>
  );
}

function TransportPreferenceCard({
  title,
  subtitle,
  Icon,
  active,
  onPress
}: {
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ color?: string; size?: number }>;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.transportCard, active && styles.transportCardActive]}>
      <View style={[styles.transportRadio, active && styles.transportRadioActive]}>
        {active ? <CheckCircle2 color={colors.white} size={15} /> : <Icon color={colors.primary} size={16} />}
      </View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">
          {title}
        </AppText>
        <AppText variant="caption" tone="soft" numberOfLines={2}>
          {subtitle}
        </AppText>
      </View>
    </Pressable>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.smallButton}>
      <AppText variant="bodySmall" weight="bold" tone="primary">
        {label}
      </AppText>
    </Pressable>
  );
}

function DurationBadge({ label }: { label: string }) {
  return (
    <View style={styles.durationBadge}>
      <Calendar color={colors.primary} size={12} />
      <AppText variant="caption" weight="bold" tone="primary" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

/** Priced per person unless the activity says per vehicle or per group (same rule as the estimate). */
function activityPerPerson(activity: NolScopeActivity) {
  return activity.priceUnit !== "per-vehicle" && activity.priceUnit !== "per-group";
}

/** What one activity adds for the group: per person times adults, or the flat price. */
function activityGroupPrice(activity: NolScopeActivity, adults: number) {
  const price = Number(activity.basePrice) || 0;
  return activityPerPerson(activity) ? price * Math.max(1, adults) : price;
}

function ActivityOption({
  activity,
  adults,
  active,
  onPress
}: {
  activity: NolScopeActivity;
  adults: number;
  active: boolean;
  onPress: () => void;
}) {
  const price = Number(activity.basePrice) || 0;
  const perPerson = activityPerPerson(activity);
  const unit = price ? (perPerson ? `${fmtUSD(price)} each` : activity.priceUnit === "per-vehicle" ? "per vehicle" : "per group") : null;
  const sub = [activity.category ? cleanType(activity.category) : null, perPerson && adults > 1 ? unit : !perPerson ? unit : null].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.actRow, active && styles.actRowOn, pressed && styles.pressed]}
    >
      <View style={[styles.actToggle, active && styles.actToggleOn]}>
        {active ? <Check color={colors.white} size={13} strokeWidth={3} /> : <Plus color={colors.primary} size={13} strokeWidth={2.5} />}
      </View>
      <View style={styles.flex}>
        <AppText variant="caption" weight="bold" numberOfLines={2}>
          {activity.name}
        </AppText>
        {sub ? (
          <AppText variant="caption" tone="soft" numberOfLines={1}>
            {sub}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" weight="bold" tone={active ? "primary" : "default"}>
        {price ? fmtUSD(activityGroupPrice(activity, adults)) : "Included"}
      </AppText>
    </Pressable>
  );
}

function CalculatingPanel() {
  return (
    <AppCard tone="brand">
      <AppStack gap={4}>
        <View style={styles.calculatingIcon}>
          <Calculator color={colors.white} size={26} />
        </View>
        <AppText variant="title" weight="extraBold" tone="inverse" style={styles.centerText}>
          Calculating verified cost
        </AppText>
        <AppText variant="bodySmall" tone="inverse" style={[styles.centerText, styles.calculatingCopy]}>
          NoLScope is matching your route, travel style, activities, accommodation assumptions and official rate data.
        </AppText>
        <View style={styles.calculationSteps}>
          <CalculationStep label="Checking destination route" />
          <CalculationStep label="Applying activity and park rates" />
          <CalculationStep label="Preparing final cost basis" />
        </View>
      </AppStack>
    </AppCard>
  );
}

function CalculationStep({ label }: { label: string }) {
  return (
    <View style={styles.calculationStep}>
      <View style={styles.calculationDot} />
      <AppText variant="caption" weight="semiBold" tone="inverse" style={styles.calculationStepText}>
        {label}
      </AppText>
    </View>
  );
}

function ResultStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.resultStat}>
      <AppText variant="caption" tone="inverse" style={styles.resultStatLabel}>
        {label}
      </AppText>
      <AppText variant="bodySmall" weight="extraBold" tone="inverse">
        {value}
      </AppText>
    </View>
  );
}

function BreakdownTile({
  label,
  amount,
  Icon,
  featured
}: {
  label: string;
  amount: number;
  Icon: React.ComponentType<{ color?: string; size?: number }>;
  featured?: boolean;
}) {
  return (
    <View style={[styles.breakdownTile, featured && styles.breakdownTileFeatured]}>
      <View style={[styles.breakdownIcon, featured && styles.breakdownIconFeatured]}>
        <Icon color={featured ? colors.white : colors.primary} size={18} />
      </View>
      <View style={styles.flex}>
        <AppText variant="caption" weight="bold" tone={featured ? "primary" : "muted"} numberOfLines={1}>
          {label}
        </AppText>
        <AppText variant="bodySmall" weight="extraBold">
        {fmtUSD(amount)}
      </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actHead: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  actTotal: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  route: { position: "relative", paddingLeft: 22, gap: spacing[3] },
  routeLine: { position: "absolute", left: 7, top: 8, bottom: 8, width: 2, borderRadius: 1, backgroundColor: colors.brand[100] },
  stop: { position: "relative", gap: 6 },
  stopPin: {
    position: "absolute",
    left: -22,
    top: 1,
    width: 16,
    height: 16,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.white
  },
  stopPinOn: { backgroundColor: colors.primary },
  stopHead: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 18 },
  actRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2],
    paddingVertical: 7
  },
  actRowOn: { borderColor: colors.primary, backgroundColor: colors.brand[50] },
  actToggle: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white
  },
  actToggleOn: { backgroundColor: colors.primary },
  pressed: { opacity: 0.8 },
  estCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing[3],
    gap: spacing[1]
  },
  estTop: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  estPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#e9f7ef",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2
  },
  estFacts: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing[3], rowGap: 2 },
  splitBar: {
    flexDirection: "row",
    height: 8,
    borderRadius: 999,
    overflow: "hidden",
    gap: 2,
    marginTop: spacing[2]
  },
  estList: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: "hidden"
  },
  estRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  estDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  estSwatch: { width: 8, height: 8, borderRadius: 2 },
  estPct: { width: 34, textAlign: "right" },
  estAmt: { width: 60, textAlign: "right" },
  flipUp: { transform: [{ rotate: "180deg" }] },
  estSubRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 40,
    paddingRight: spacing[3],
    paddingBottom: spacing[1]
  },
  estTrust: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  estActions: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  estRestart: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white
  },
  estLinks: { flexDirection: "row", justifyContent: "center", gap: spacing[4] },
  tierSeg: { flexDirection: "row", borderRadius: radius.md, backgroundColor: colors.brand[50], padding: 3, gap: 3, marginTop: -spacing[1] },
  tierSegItem: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, paddingVertical: 7 },
  tierSegOn: { backgroundColor: colors.white, ...shadows.card },
  tierNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  moveLabel: { marginTop: spacing[1], marginBottom: -spacing[1] },
  moveList: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, overflow: "hidden" },
  moveRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  moveDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  moveRowOn: { backgroundColor: colors.brand[50] },
  radio: { width: 16, height: 16, borderRadius: radius.full, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white },
  radioOn: { borderWidth: 5, borderColor: colors.primary },
  moveIcon: { width: 26, height: 26, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  recap: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2] },
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  screen: {
    paddingBottom: spacing[4]
  },
  rowStart: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  centerText: {
    textAlign: "center"
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  twoColumns: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[3],
    minWidth: 0
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  labelBlock: {
    gap: spacing[1]
  },
  nationalitySelect: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  dateSelect: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  nationalityIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  selectCue: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1]
  },
  quickStripScroll: {
    marginHorizontal: -spacing[1]
  },
  quickStrip: {
    flexDirection: "row",
    gap: spacing[2],
    paddingHorizontal: spacing[1],
    paddingRight: spacing[5]
  },
  choicePill: {
    maxWidth: "100%",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  choicePillActive: {
    borderColor: colors.primary,
    backgroundColor: colors.brand[50]
  },
  stepBlock: {
    gap: spacing[2]
  },
  stepStrip: {
    flexDirection: "row",
    gap: 6,
    padding: 6,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  stepSegment: {
    flex: 1,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md
  },
  stepSegmentDone: {
    backgroundColor: colors.brand[50]
  },
  stepSegmentActive: {
    backgroundColor: colors.primary
  },
  stepIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9"
  },
  stepIconDone: {
    backgroundColor: colors.primary
  },
  stepIconActive: {
    backgroundColor: "rgba(255,255,255,0.2)"
  },
  counterField: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 150,
    minWidth: 0,
    gap: spacing[2],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  counterText: {
    gap: 2
  },
  counterControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  counterButton: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50]
  },
  counterButtonDisabled: {
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  counterButtonPressed: {
    backgroundColor: colors.brand[100]
  },
  counterValue: {
    minWidth: 32,
    textAlign: "center"
  },
  reportActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  routePanel: {
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    borderRadius: radius.lg,
    padding: spacing[3],
    gap: spacing[3]
  },
  routeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  routeSummaryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    flexShrink: 0
  },
  summaryDivider: {
    width: 1,
    height: 14,
    backgroundColor: colors.brand[100],
    marginHorizontal: spacing[1]
  },
  routeList: {
    gap: spacing[2]
  },
  routeItem: {
    minWidth: 0,
    gap: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[3]
  },
  routePlaceRow: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  routeIndex: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },
  durationPanel: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[2]
  },
  durationText: {
    flex: 1,
    minWidth: 0,
    gap: 1
  },
  durationStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    backgroundColor: colors.white,
    padding: spacing[1],
    flexShrink: 0
  },
  durationValue: {
    minWidth: 42,
    alignItems: "center",
    justifyContent: "center"
  },
  emptyRoute: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    padding: spacing[3]
  },
  destinationOption: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing[3]
  },
  destinationOptionActive: {
    borderColor: colors.brand[200],
    backgroundColor: colors.brand[50]
  },
  activeCard: {
    borderColor: colors.primary,
    backgroundColor: colors.brand[50]
  },
  placeMark: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  placeMarkActive: {
    backgroundColor: colors.primary
  },
  addPill: {
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  addPillActive: {
    backgroundColor: colors.white,
    borderColor: colors.brand[100]
  },
  dayControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: radius.md,
    backgroundColor: colors.white,
    padding: spacing[2]
  },
  smallButton: {
    width: 38,
    height: 34,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  durationBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[200],
    paddingHorizontal: spacing[2],
    paddingVertical: 3,
    marginTop: spacing[1]
  },
  activityGroups: {
    gap: spacing[4]
  },
  activityGroup: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadows.card
  },
  activityGroupHeader: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    backgroundColor: colors.primaryDeep,
    borderBottomWidth: 1,
    borderBottomColor: colors.primary,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[4]
  },
  activityGroupIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)"
  },
  activityGroupMeta: {
    color: "rgba(255,255,255,0.72)"
  },
  activityGroupHelp: {
    color: "rgba(255,255,255,0.62)",
    marginTop: spacing[1]
  },
  activityList: {
    padding: spacing[2],
    gap: spacing[2]
  },
  activityOption: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3],
    borderLeftWidth: 4,
    borderLeftColor: colors.border
  },
  activityOptionActive: {
    borderColor: colors.primary,
    borderLeftColor: colors.primary,
    backgroundColor: colors.brand[50]
  },
  activityCheck: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  activityCheckActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  activityPrice: {
    flexShrink: 0,
    alignItems: "center",
    gap: 1,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  activityPriceActive: {
    backgroundColor: colors.white,
    borderColor: colors.primary
  },
  selectedMiniBadge: {
    alignSelf: "flex-start",
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[2],
    paddingVertical: 2,
    marginBottom: spacing[1]
  },
  noActivities: {
    padding: spacing[3]
  },
  profileSection: {
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  profileSectionHeader: {
    gap: spacing[1]
  },
  styleGrid: {
    gap: spacing[3]
  },
  travelStyleCard: {
    minWidth: 0,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderColor: colors.border,
    borderLeftColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing[3],
    gap: spacing[2]
  },
  travelStyleCardActive: {
    borderColor: colors.primary,
    borderLeftColor: colors.primary,
    backgroundColor: colors.brand[50]
  },
  travelStyleTop: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  travelStyleMark: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  travelStyleMarkActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  activeChoicePill: {
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100],
    paddingHorizontal: spacing[2],
    paddingVertical: 2
  },
  transportList: {
    gap: spacing[2]
  },
  transportCard: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing[3]
  },
  transportCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.brand[50]
  },
  transportRadio: {
    width: 30,
    height: 30,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white
  },
  transportRadioActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary
  },
  optionCard: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    padding: spacing[3]
  },
  errorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
    padding: spacing[3]
  },
  calculatingIcon: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)"
  },
  calculatingCopy: {
    color: "rgba(255,255,255,0.78)"
  },
  calculationSteps: {
    gap: spacing[2],
    borderRadius: radius.lg,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    padding: spacing[3]
  },
  calculationStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  calculationDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: colors.brand[300]
  },
  calculationStepText: {
    color: "rgba(255,255,255,0.78)"
  },
  resultHero: {
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.xl,
    backgroundColor: colors.primaryDeep,
    borderWidth: 1,
    borderColor: colors.primaryDark,
    padding: spacing[5],
    overflow: "hidden",
    ...shadows.card
  },
  resultHeroIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)"
  },
  resultEyebrow: {
    letterSpacing: 0
  },
  resultTotal: {
    textAlign: "center"
  },
  resultRange: {
    color: "rgba(255,255,255,0.72)",
    textAlign: "center"
  },
  resultStats: {
    alignSelf: "stretch",
    flexDirection: "row",
    gap: spacing[2]
  },
  resultStat: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    padding: spacing[3]
  },
  resultStatLabel: {
    color: "rgba(255,255,255,0.65)"
  },
  breakdownGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[3]
  },
  breakdownTile: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 145,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing[3]
  },
  breakdownTileFeatured: {
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50]
  },
  breakdownIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  breakdownIconFeatured: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  trustFacts: {
    flexDirection: "row",
    gap: spacing[3],
    minWidth: 0
  },
  trustFact: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: "#fde68a",
    padding: spacing[3],
    gap: spacing[1]
  },
  serviceRail: {
    gap: spacing[3],
    paddingRight: spacing[4]
  },
  serviceCard: {
    width: 220,
    minHeight: 128,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    padding: spacing[3],
    gap: spacing[3],
    ...shadows.card
  },
  serviceIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary
  },
  serviceArrow: {
    position: "absolute",
    right: spacing[3],
    top: spacing[3],
    width: 30,
    height: 30,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  actions: {
    gap: spacing[3]
  },
  footerNote: {
    textAlign: "center"
  }
});
