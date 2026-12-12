import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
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
  Ship,
  ShieldCheck,
  Sparkles,
  Umbrella,
  Users,
  X
} from "lucide-react-native";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  { key: "any", label: "Lowest available fares", hint: "Compares recorded fares for each leg.", Icon: Sparkles },
  { key: "shared-taxi", label: "Shared / public", hint: "Lower cost, less privacy, more fixed schedules.", Icon: Users },
  { key: "private-car", label: "Private vehicle", hint: "Flexible timing and direct transfers.", Icon: Car },
  { key: "bus", label: "Bus", hint: "Intercity bus fares where available.", Icon: Bus },
  { key: "ferry", label: "Ferry", hint: "Boat fares on routes with ferry service.", Icon: Ship },
  { key: "flight", label: "Flight", hint: "Air fares where available.", Icon: Plane }
];

const MAX_DESTINATIONS = 10;
const MAX_ACTIVITIES = 50;
const NEXT_LABELS = ["Build route", "Choose activities", "Set travel style", "Calculate cost"];

const fmtUSD = (value: number | null | undefined) =>
  `$${Number(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

const SPLIT_SHADES = ["#02665e", "#2f8f86", "#5fb3aa", "#9ccfc8", "#cfe6e3"];

const todayIso = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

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
  const [destinationError, setDestinationError] = useState("");
  const [destinationAttempt, setDestinationAttempt] = useState(0);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const [activityAttempt, setActivityAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [showSmallCosts, setShowSmallCosts] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const activityDestinationKey = selectedDestinations.map((item) => item.code).sort().join(",");

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  useEffect(() => {
    let mounted = true;
    setLoadingDests(true);
    setDestinationError("");
    fetchNolScopeDestinations()
      .then((items) => {
        if (mounted) setDestinations(items);
      })
      .catch((err) => {
        if (mounted) setDestinationError(getErrorMessage(err, "Could not load destinations."));
      })
      .finally(() => {
        if (mounted) setLoadingDests(false);
      });
    return () => {
      mounted = false;
    };
  }, [destinationAttempt]);

  useEffect(() => {
    let mounted = true;
    setActivityError(false);
    if (!activityDestinationKey) {
      setActivities([]);
      setSelectedActivities([]);
      setLoadingActivities(false);
      return;
    }
    setLoadingActivities(true);
    const codes = activityDestinationKey.split(",");
    Promise.allSettled(codes.map((code) => fetchNolScopeActivities(code)))
      .then((groups) => {
        if (!mounted) return;
        const incomplete = groups.some((group) => group.status === "rejected");
        const seen = new Map<string, NolScopeActivity>();
        for (const group of groups) {
          if (group.status !== "fulfilled") continue;
          for (const item of group.value) {
            const existing = seen.get(item.code);
            const destinationCodes = [...new Set([...(existing?.destinationCodes ?? []), ...(item.destinationCodes ?? [])])];
            seen.set(item.code, { ...item, destinationCodes });
          }
        }
        setActivities([...seen.values()]);
        setActivityError(incomplete);
        if (!incomplete) setSelectedActivities((current) => current.filter((code) => seen.has(code)));
      })
      .finally(() => {
        if (mounted) setLoadingActivities(false);
      });
    return () => {
      mounted = false;
    };
  }, [activityDestinationKey, activityAttempt]);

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
    const list = destinations.filter((item) => !selectedCodes.has(item.code));
    if (!query) return list;
    return list.filter((item) =>
      [item.name, item.code, item.country, cleanType(item.destinationType), item.description ?? ""].some((value) =>
        String(value).toLowerCase().includes(query)
      )
    );
  }, [destinationQuery, destinations, selectedDestinations]);

  const canGoNext =
    step === 0
      ? Boolean(nationality && startDate >= todayIso() && adultCount >= 1)
      : step === 1
        ? selectedDestinations.length > 0 && selectedDestinations.every((item) => item.days >= 1)
        : step === 2 ? !loadingActivities : true;

  const selectedDestinationName = destinationNames[0] ?? "";
  const selectedNationality = NATIONALITIES.find((item) => item.code === nationality) ?? NATIONALITIES[0];
  const nationalityOptions = useMemo(
    () =>
      NATIONALITIES.map((item) => ({
        value: item.code,
        label: item.label,
        description: item.code === "XX" ? "Default visitor rate" : undefined
      })),
    []
  );

  const addDestination = (destination: NolScopeDestination) => {
    setSelectedDestinations((current) => {
      if (current.length >= MAX_DESTINATIONS || current.some((item) => item.code === destination.code)) return current;
      return [...current, { code: destination.code, days: Math.min(30, Math.max(1, Math.round(Number(destination.avgStayDays)) || 2)) }];
    });
    setDestinationQuery("");
  };

  const moveDestination = (code: string, direction: -1 | 1) => {
    setSelectedDestinations((current) => {
      const index = current.findIndex((item) => item.code === code);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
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
    setSelectedActivities((current) => {
      if (current.includes(code)) return current.filter((item) => item !== code);
      return current.length < MAX_ACTIVITIES ? [...current, code] : current;
    });
  };

  const runEstimate = useCallback(async () => {
    if (startDate < todayIso()) {
      setError("Choose a new start date to continue.");
      setStep(0);
      return;
    }
    setError("");
    setSubmitting(true);
    setResult(null);
    setShowSmallCosts(false);
    setShowReport(false);
    setStep(4);
    try {
      const estimate = await createNolScopeEstimate({
        nationality,
        destinations: selectedDestinations,
        startDate,
        travelers: { adults: adultCount, children: childCount },
        transportPreference,
        activities: pickedActivities.map((activity) => activity.code),
        tier
      });
      setResult(estimate);
    } catch (err) {
      setError(getErrorMessage(err, "Could not prepare this NoLScope cost calculation."));
      setStep(3);
    } finally {
      setSubmitting(false);
    }
  }, [adultCount, childCount, nationality, pickedActivities, selectedDestinations, startDate, tier, transportPreference]);

  const next = () => {
    setError("");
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
    setDestinationQuery("");
    setShowSmallCosts(false);
    setShowReport(false);
    setError("");
  };

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen} scrollRef={scrollRef}>
        <AppStack gap={3}>
          <ScreenHeader title="Cost calculator" subtitle="NoLScope" onBack={submitting ? undefined : () => step > 0 ? setStep(step - 1) : navigation.goBack()} />

          <StepIndicator step={step} locked={submitting} onJump={(index) => { setError(""); setStep(index); }} />

          {error ? (
            <View style={styles.errorBox}>
              <AppText variant="caption" weight="semiBold" tone="danger">
                {error}
              </AppText>
            </View>
          ) : null}

          {step === 0 ? (
            <View style={styles.formPanel}>
              <SectionTitle icon={<Calendar color={colors.primary} size={18} />} title="Trip basics" />
              <View style={styles.formRows}>
                <TripPickerRow label="Start date" value={formatPrettyDate(startDate)} Icon={Calendar} onPress={() => setDatePickerOpen(true)} />
                <TripPickerRow label="Nationality" value={selectedNationality.label} Icon={Globe} onPress={() => setNationalityOpen(true)} />
              </View>
              {startDate < todayIso() ? <AppText variant="caption" tone="danger">Choose today or a later date.</AppText> : null}
              <AppText variant="caption" tone="muted">Nationality helps calculate visa and park fees.</AppText>
              <View style={styles.partyGroup}>
                <View style={styles.partyHeading}>
                  <Users color={colors.primary} size={16} />
                  <AppText variant="bodySmall" weight="bold" style={styles.flex}>Travellers</AppText>
                  <AppText variant="caption" tone="primary" weight="bold">{adultCount + childCount} total</AppText>
                </View>
                <CounterField label="Adults" sub="16 and over" required value={adults} min={1} max={20} onChange={setAdults} />
                <CounterField label="Children" sub="Under 16" value={children} min={0} max={10} onChange={setChildren} />
              </View>
            </View>
          ) : null}

          {step === 1 ? (
            <AppStack gap={3}>
              <View style={styles.formPanel}>
                <SectionTitle icon={<MapPin color={colors.primary} size={18} />} title="Build your route" />
                {selectedDestinationDetails.length ? (
                  <>
                    <View style={styles.routeSummary}>
                      <AppText variant="label" weight="bold" style={styles.flex}>Your stops</AppText>
                      <AppText variant="caption" tone="primary" weight="bold">
                        {selectedDestinationDetails.length} {selectedDestinationDetails.length === 1 ? "stop" : "stops"} · {totalDays} {totalDays === 1 ? "day" : "days"}
                      </AppText>
                    </View>
                    <View style={styles.routeList}>
                      {selectedDestinationDetails.map((item, index) => {
                        const name = item.destination?.name ?? item.code;
                        return (
                          <View key={item.code} style={styles.routeItem}>
                            <View style={styles.routePlaceRow}>
                              <View style={styles.routeIndex}><AppText variant="caption" weight="bold" tone="primary">{index + 1}</AppText></View>
                              <View style={styles.flex}>
                                <AppText variant="bodySmall" weight="bold">{name}</AppText>
                                <AppText variant="caption" tone="muted">{dayRanges[index]}</AppText>
                              </View>
                              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} style={styles.routeAction}
                                onPress={() => setSelectedDestinations((current) => current.filter((stop) => stop.code !== item.code))}>
                                <X color={colors.mutedText} size={17} />
                              </Pressable>
                            </View>
                            <View style={styles.routeControls}>
                              {selectedDestinationDetails.length > 1 ? (
                                <View style={styles.reorderControls}>
                                  <Pressable accessibilityRole="button" accessibilityLabel={`Move ${name} earlier`} disabled={index === 0}
                                    style={[styles.routeAction, index === 0 && styles.routeActionDisabled]} onPress={() => moveDestination(item.code, -1)}>
                                    <ArrowUp size={16} color={colors.primary} />
                                  </Pressable>
                                  <Pressable accessibilityRole="button" accessibilityLabel={`Move ${name} later`} disabled={index === selectedDestinationDetails.length - 1}
                                    style={[styles.routeAction, index === selectedDestinationDetails.length - 1 && styles.routeActionDisabled]}
                                    onPress={() => moveDestination(item.code, 1)}>
                                    <ArrowDown size={16} color={colors.primary} />
                                  </Pressable>
                                </View>
                              ) : <View style={styles.flex} />}
                              <Stepper label={`days at ${name}`} value={item.days} min={1} max={30}
                                onChange={(days) => updateDestinationDays(item.code, days)} days />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </>
                ) : (
                  <AppText variant="bodySmall" tone="muted">Add your first destination. NoLScope prices transport in the order you visit.</AppText>
                )}
              </View>

              <View style={styles.formPanel}>
                <AppInput
                  label="Add a destination"
                  value={destinationQuery}
                  onChangeText={setDestinationQuery}
                  placeholder="Search by place, region or type"
                />
                {selectedDestinations.length >= MAX_DESTINATIONS ? (
                  <AppText variant="caption" tone="muted">Your route has reached the {MAX_DESTINATIONS}-stop limit.</AppText>
                ) : loadingDests ? (
                  <LoadingRow label="Loading destinations…" />
                ) : destinationError ? (
                  <AppStack gap={2}>
                    <AppText variant="caption" tone="danger">{destinationError}</AppText>
                    <AppButton title="Retry" variant="secondary" compact onPress={() => setDestinationAttempt((attempt) => attempt + 1)} />
                  </AppStack>
                ) : filteredDestinations.length === 0 ? (
                  <AppText variant="caption" tone="muted">
                    {destinationQuery.trim() ? "No destinations match that search." : "All listed destinations are in your route."}
                  </AppText>
                ) : (
                  <View style={styles.formRows}>
                    {filteredDestinations.map((item) => (
                      <Pressable key={item.code} accessibilityRole="button" accessibilityLabel={`Add ${item.name}`}
                        onPress={() => addDestination(item)} style={({ pressed }) => [styles.destinationResult, pressed && styles.pressed]}>
                        <MapPin color={colors.primary} size={16} />
                        <View style={styles.flex}>
                          <AppText variant="bodySmall" weight="semiBold">{item.name}</AppText>
                          <AppText variant="caption" tone="muted">
                            {[item.country, item.avgStayDays ? `Typical stay · ${item.avgStayDays} ${item.avgStayDays === 1 ? "day" : "days"}` : cleanType(item.destinationType)].filter(Boolean).join(" · ")}
                          </AppText>
                        </View>
                        <Plus color={colors.primary} size={18} />
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            </AppStack>
          ) : null}

          {step === 2 ? (
            <View style={styles.formPanel}>
              <AppStack gap={3}>
                <View style={styles.actHead}>
                  <View style={styles.flex}><SectionTitle icon={<Sparkles color={colors.primary} size={18} />} title="Activities" /></View>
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
                        : "Choose activities by stop"}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      Base prices before seasonal adjustments
                    </AppText>
                  </View>
                  <AppText variant="bodySmall" weight="bold" tone={pickedActivities.length ? "primary" : "soft"}>
                    {pickedActivities.length ? fmtUSD(pickedTotal) : "USD 0"}
                  </AppText>
                </View>

                {activityError ? (
                  <View style={styles.notice}>
                    <AppText variant="caption" tone="muted" style={styles.flex}>
                      Some activities couldn’t load. Retry or continue with the choices shown.
                    </AppText>
                    <AppButton title="Retry" variant="secondary" compact onPress={() => setActivityAttempt((attempt) => attempt + 1)} />
                  </View>
                ) : null}
                {selectedActivities.length >= MAX_ACTIVITIES ? (
                  <AppText variant="caption" tone="muted">You can select up to {MAX_ACTIVITIES} activities.</AppText>
                ) : null}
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
                                disabled={selectedActivities.length >= MAX_ACTIVITIES && !selectedActivities.includes(activity.code)}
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
                      {activityError ? "No activity options loaded." : "No activities are listed for this route yet."}
                  </AppText>
                )}
              </AppStack>
            </View>
          ) : null}

          {step === 3 ? (
            <View style={styles.formPanel}>
              <AppStack gap={3}>
                <SectionTitle icon={<Mountain color={colors.primary} size={18} />} title="Travel style" />

                <AppText variant="label" weight="bold">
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

                <AppText variant="label" weight="bold" style={styles.moveLabel}>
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
                          <AppText variant="caption" tone="muted">
                            {item.hint}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
                {transportPreference !== "any" ? (
                  <AppText variant="caption" tone="muted">If that mode has no fare for a leg, NoLScope uses the lowest recorded fare available.</AppText>
                ) : null}

                <View style={styles.recap}>
                  <AppText variant="label" weight="bold">Trip summary</AppText>
                  <AppText variant="caption" tone="muted">{destinationNames.join(" → ")}</AppText>
                  <AppText variant="caption" tone="muted">
                    {formatPrettyDate(startDate)} · {totalDays} {totalDays === 1 ? "day" : "days"} · {adultCount + childCount} {adultCount + childCount === 1 ? "traveller" : "travellers"} · {pickedActivities.length} {pickedActivities.length === 1 ? "activity" : "activities"}
                  </AppText>
                </View>
              </AppStack>
            </View>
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
                const rows = [...main, ...(smallTotal > 0 ? [{ key: "other", label: "Other costs", amount: smallTotal, Icon: CircleDollarSign }] : [])];
                const missingLegs = (result.breakdown.transport.detail ?? []).filter((leg) => leg.status === "no-data");
                const stopName = (code: string) => selectedDestinationDetails.find((item) => item.code === code)?.destination?.name ?? code;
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
                          Trip estimate · USD
                        </AppText>
                        <View style={styles.estPill}>
                          <ShieldCheck color={colors.success} size={11} />
                          <AppText variant="caption" weight="bold" tone="success">
                            NoLScope
                          </AppText>
                        </View>
                      </View>
                      <AppText variant="headline" weight="extraBold" tone="primary">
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

                    {missingLegs.length ? (
                      <View style={styles.notice}>
                        <Car size={17} color={colors.warning} />
                        <View style={styles.flex}>
                          <AppText variant="caption" weight="bold" tone="warning">Some transport fares are unavailable</AppText>
                          <AppText variant="caption" tone="muted">The estimate excludes {missingLegs.map((leg) => `${stopName(leg.from)} to ${stopName(leg.to)}`).join(", ")}.</AppText>
                        </View>
                      </View>
                    ) : null}
                    <View style={styles.estList}>
                      <View style={styles.breakdownHeader}><AppText variant="label" weight="bold">Cost breakdown</AppText></View>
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
                              style={[styles.estRow, styles.estDivider]}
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
                              {other ? <ChevronDown color={colors.softText} size={14} style={showSmallCosts ? styles.flipUp : undefined} /> : <View style={styles.disclosureSpace} />}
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
                        {trustLine || "Based on available NoLScope rates"}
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
                        title={selectedDestinationName ? `Find stays in ${selectedDestinationName}` : "Find stays"}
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

        </AppStack>
      </SafeScreen>

      {step < 4 ? (
        <View style={styles.wizardFooter}>
          {step > 0 ? <AppButton title="Back" compact variant="secondary" onPress={() => { setError(""); setStep(step - 1); }} /> : null}
          <AppButton
            title={NEXT_LABELS[step]}
            style={styles.flex}
            compact
            disabled={!canGoNext}
            icon={<ArrowRight color={colors.white} size={16} />}
            onPress={next}
          />
        </View>
      ) : null}

      <OptionPickerSheet
        visible={nationalityOpen}
        title="Select nationality"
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
        minimumDate={todayIso()}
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
function StepIndicator({ step, locked, onJump }: { step: number; locked: boolean; onJump: (index: number) => void }) {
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
              accessibilityState={{ selected: active, disabled: !done || locked }}
              disabled={!done || locked}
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
        {current.label} · {Math.min(step, STEPS.length - 1) + 1} of {STEPS.length}
      </AppText>
    </View>
  );
}

function TripPickerRow({ label, value, Icon, onPress }: {
  label: string;
  value: string;
  Icon: typeof Calendar;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}, required`}
      onPress={onPress} style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}>
      <View style={styles.formIcon}><Icon size={17} color={colors.primary} /></View>
      <View style={styles.flex}>
        <AppText variant="caption" weight="semiBold" tone="muted">
          {label} <AppText variant="caption" weight="bold" tone="danger">*</AppText>
        </AppText>
        <AppText variant="bodySmall" weight="bold">{value}</AppText>
      </View>
      <ChevronDown size={16} color={colors.primary} />
    </Pressable>
  );
}

type StepperProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  days?: boolean;
};

function Stepper({ label, value, min, max, onChange, days }: StepperProps) {
  return (
    <View style={styles.counterControls}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} disabled={value <= min}
        onPress={() => onChange(value - 1)} style={[styles.counterButton, value <= min && styles.routeActionDisabled]}>
        <Minus color={colors.primary} size={16} />
      </Pressable>
      <AppText variant="label" weight="bold" style={styles.counterValue}>{value}{days ? (value === 1 ? " day" : " days") : ""}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${label}`} disabled={value >= max}
        onPress={() => onChange(value + 1)} style={[styles.counterButton, value >= max && styles.routeActionDisabled]}>
        <Plus color={colors.primary} size={16} />
      </Pressable>
    </View>
  );
}

function CounterField({ sub, required, ...counter }: StepperProps & { sub: string; required?: boolean }) {
  return (
    <View style={styles.counterField}>
      <View style={styles.flex}>
        <AppText variant="label" weight="bold">
          {counter.label} {required ? <AppText variant="caption" weight="bold" tone="danger">*</AppText> : null}
        </AppText>
        <AppText variant="caption" tone="muted">{sub}</AppText>
      </View>
      <Stepper {...counter} />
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
  disabled,
  onPress
}: {
  activity: NolScopeActivity;
  adults: number;
  active: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const price = Number(activity.basePrice) || 0;
  const perPerson = activityPerPerson(activity);
  const unit = price ? (perPerson ? `${fmtUSD(price)} each` : activity.priceUnit === "per-vehicle" ? "per vehicle" : "per group") : null;
  const sub = [activity.category ? cleanType(activity.category) : null, perPerson && adults > 1 ? unit : !perPerson ? unit : null].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: active, disabled }}
      disabled={disabled}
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
        {price ? fmtUSD(activityGroupPrice(activity, adults)) : "No listed charge"}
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
    backgroundColor: colors.brand[50],
    borderWidth: 1,
    borderColor: colors.brand[100],
    borderRadius: radius.md,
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
  breakdownHeader: { paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  disclosureSpace: { width: 14 },
  estDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  estSwatch: { width: 8, height: 8, borderRadius: 2 },
  estPct: { width: 34, textAlign: "right" },
  estAmt: { minWidth: 66, textAlign: "right", fontVariant: ["tabular-nums"] },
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
  tierSegItem: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, minHeight: 44, paddingVertical: 4 },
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
  recap: { borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.sm, backgroundColor: colors.brand[50], padding: spacing[2], gap: spacing[1] },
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
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  formPanel: { padding: spacing[3], gap: spacing[3], borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  formRows: { overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  pickerRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[2], minHeight: 60, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  formIcon: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  partyGroup: { borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[100], overflow: "hidden" },
  partyHeading: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[2], backgroundColor: colors.brand[50] },
  wizardFooter: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  notice: { flexDirection: "row", alignItems: "center", gap: spacing[2], borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.surface, padding: spacing[2] },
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
  counterField: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[2], minHeight: 58, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  counterControls: { flexDirection: "row", alignItems: "center", gap: 4 },
  counterButton: { width: 44, height: 44, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  counterValue: { minWidth: 32, textAlign: "center", fontVariant: ["tabular-nums"] },
  reportActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  routeSummary: { flexDirection: "row", alignItems: "center", gap: spacing[2], backgroundColor: colors.brand[50], borderRadius: radius.sm, padding: spacing[2] },
  routeList: { gap: spacing[2] },
  routeItem: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing[2], paddingVertical: 4 },
  routePlaceRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 44 },
  routeIndex: { width: 25, height: 25, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  routeControls: { flexDirection: "row", alignItems: "center", gap: spacing[1], justifyContent: "space-between", flexWrap: "wrap" },
  reorderControls: { flexDirection: "row", alignItems: "center" },
  routeAction: { minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" },
  routeActionDisabled: { opacity: 0.36 },
  destinationResult: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 54, padding: spacing[2], borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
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
