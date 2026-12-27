import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { UsersRound, Banknote, BedDouble, Calendar, ChevronRight, Clock3, MapPin, Plus, Send, Sparkles, Tag, Users } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppCard, AppStack, AppText, AuthSteps, SafeScreen, ScreenHeader, StateView, StatusBadge } from "../components";
import { ACCOMMODATION_TYPE_OPTIONS, fetchMyGroupBookings, GROUP_TYPE_OPTIONS, GroupBookingListItem } from "../groupStays";
import { groupStayStatus } from "../groupStays/expiry";
import { RootStackParamList } from "../navigation/types";
import { colors, radius, shadows, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyGroupStays">;

/** Four groups so the switch reads on one line: still open, confirmed, and finished either way. */
type FilterKey = "current" | "open" | "confirmed" | "past";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "open", label: "Open" },
  { key: "confirmed", label: "Confirmed" },
  { key: "past", label: "Past" }
];

const ROAD = ["Ask", "Offers", "Deposit", "Stay"];
const ROAD_ICONS = [Send, Tag, Banknote, BedDouble];

const OPEN = ["PENDING", "AWAITING_DEPOSIT"];
const CONFIRMED = ["CONFIRMED", "PROCESSING"];
const PAST = ["COMPLETED", "CANCELED", "CANCELLED", "EXPIRED"];

function labelFor(options: { value: string; label: string }[], value: string) {
  return options.find((o) => o.value === value)?.label || value;
}

function toBadgeStatus(status: string): "pending" | "approved" | "completed" | "cancelled" | "awaiting" {
  const s = status.toUpperCase();
  if (s === "AWAITING_DEPOSIT") return "awaiting";
  if (s === "CONFIRMED" || s === "PROCESSING") return "approved";
  if (s === "COMPLETED") return "completed";
  if (s === "CANCELED" || s === "CANCELLED" || s === "EXPIRED") return "cancelled";
  return "pending";
}

function badgeLabel(status: string): string | undefined {
  const s = status.toUpperCase();
  if (s === "AWAITING_DEPOSIT") return "Deposit due";
  if (s === "EXPIRED") return "Expired";
  return undefined;
}

function matchesFilter(status: string, filter: FilterKey) {
  const s = status.toUpperCase();
  if (filter === "open") return OPEN.includes(s);
  if (filter === "confirmed") return CONFIRMED.includes(s);
  if (filter === "past") return PAST.includes(s);
  return OPEN.includes(s) || CONFIRMED.includes(s);
}

function formatDates(checkIn?: string | null, checkOut?: string | null, useDates?: boolean) {
  if (!useDates || !checkIn || !checkOut) return "Dates flexible";
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
  };
  return `${fmt(checkIn)} → ${fmt(checkOut)}`;
}

function formatAmount(amount?: number | null, currency?: string | null) {
  if (!amount) return null;
  return `${Number(amount).toLocaleString()} ${currency || "TZS"}`;
}

function formatDueCountdown(ms: number): string {
  if (ms <= 0) return "Offer expired";
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `Expires in ${hours}h ${minutes}m`;
  return `Expires in ${minutes}m`;
}

const placeOf = (booking: GroupBookingListItem) => [booking.toRegion, booking.toDistrict].filter(Boolean).join(", ") || "Your group stay";
const offersOf = (booking: GroupBookingListItem) => booking.isOpenForClaims && !booking.confirmedPropertyId ? booking.recommendedPropertyIds?.length || 0 : 0;

/** The group stay to read first: one that needs the traveller, then one still open, then one confirmed. */
function leadingStay(rows: Array<{ booking: GroupBookingListItem; status: string }>, now: number) {
  const due = rows.find(({ booking, status }) => status === "AWAITING_DEPOSIT" && !booking.depositPaid);
  if (due) {
    const until = due.booking.depositDueAt ? new Date(due.booking.depositDueAt).getTime() - now : null;
    return { booking: due.booking, at: 2, words: "Pay the deposit to keep your offer", note: until == null ? null : formatDueCountdown(until), act: true };
  }
  const choose = rows.find(({ booking, status }) => status === "PENDING" && offersOf(booking) > 0);
  if (choose) {
    const offers = offersOf(choose.booking);
    return { booking: choose.booking, at: 1, words: `${offers} ${offers === 1 ? "offer is" : "offers are"} ready. Choose one`, note: null, act: true };
  }
  const waiting = rows.find(({ status }) => OPEN.includes(status));
  if (waiting) return { booking: waiting.booking, at: 1, words: "We are gathering your offers", note: null, act: false };
  const confirmed = rows.find(({ status }) => CONFIRMED.includes(status));
  return confirmed ? { booking: confirmed.booking, at: ROAD.length, words: "Confirmed", note: formatDates(confirmed.booking.checkIn, confirmed.booking.checkOut, confirmed.booking.useDates), act: false } : null;
}

export function MyGroupStaysScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [items, setItems] = useState<GroupBookingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("current");
  const [now, setNow] = useState(() => Date.now());
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async (page = 1) => {
    if (!token) {
      setError("Please sign in to view your group stay requests.");
      setLoading(false);
      return;
    }
    if (page === 1) {
      setLoading(true);
      setError(null);
      setNextPage(null);
    } else {
      setLoadingMore(true);
    }
    setMoreError(false);
    try {
      const response = await fetchMyGroupBookings(token, { page, pageSize: 20 });
      const data = response.data || [];
      setItems((previous) => page === 1 ? data : [...new Map([...previous, ...data].map((item) => [item.id, item])).values()]);
      setNextPage(response.pagination?.hasNextPage ? page + 1 : null);
      setNow(Date.now());
    } catch (e) {
      if (page === 1) setError(e instanceof Error ? e.message : "Failed to load your group stay requests.");
      else setMoreError(true);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const classified = useMemo(() => items.map((booking) => ({ booking, status: groupStayStatus(booking, now) })), [items, now]);

  const counts = useMemo(() => {
    const of = (list: string[]) => classified.filter(({ status }) => list.includes(status)).length;
    return {
      current: of([...OPEN, ...CONFIRMED]),
      open: of(OPEN),
      confirmed: of(CONFIRMED),
      past: of(PAST)
    };
  }, [classified]);

  const lead = useMemo(() => leadingStay(classified, now), [classified, now]);

  const visibleItems = classified.filter(({ status }) => matchesFilter(status, filter));

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <AppStack gap={5}>
          <ScreenHeader
            title="My group stays"
            onBack={() => navigation.goBack()}
            action={items.length ? (
              <Pressable accessibilityRole="button" accessibilityLabel="New group stay" onPress={() => navigation.navigate("GroupStayRequest")} style={({ pressed }) => [styles.newRequest, pressed && styles.cardPressed]}>
                <Plus color={colors.white} size={18} strokeWidth={2.4} />
                <AppText variant="bodySmall" weight="semiBold" tone="inverse">New</AppText>
              </Pressable>
            ) : undefined}
          />

          {loading || error ? null : (
            <View style={styles.road}>
              {lead ? (
                <Pressable accessibilityRole="button" onPress={() => navigation.navigate("GroupStayDetail", { id: lead.booking.id, ref: lead.booking.groupStayReference })} style={({ pressed }) => [styles.lead, pressed && styles.cardPressed]}>
                  <View style={styles.flex}>
                    <AppText variant="body" weight="bold" numberOfLines={1}>{placeOf(lead.booking)}</AppText>
                    <AppText variant="label" weight="semiBold" tone={lead.act ? "warning" : "primary"}>{lead.note ? `${lead.words} · ${lead.note}` : lead.words}</AppText>
                  </View>
                  <ChevronRight color={lead.act ? colors.warning : colors.primary} size={20} />
                </Pressable>
              ) : (
                <AppText variant="bodySmall" weight="semiBold" style={styles.leadNone}>How a group stay goes</AppText>
              )}
              <AuthSteps icons={ROAD_ICONS} names={ROAD} at={lead?.at ?? 0} label={lead ? `${placeOf(lead.booking)}. ${lead.words}` : "Ask, offers, deposit, stay"} />
            </View>
          )}

          {!loading && !error && items.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <AppText variant="titleSm" weight="extraBold">
                  Your requests
                </AppText>
                <AppText variant="caption" tone="soft">
                  {counts[filter]} {counts[filter] === 1 ? "request" : "requests"}
                </AppText>
              </View>

              <View style={styles.segment}>
                {FILTERS.map((f) => {
                  const active = filter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setFilter(f.key)}
                      style={[styles.segmentItem, active && styles.segmentItemActive]}
                    >
                      <AppText variant="caption" weight={active ? "extraBold" : "semiBold"} tone={active ? "primary" : "soft"} numberOfLines={1}>
                        {f.label}
                      </AppText>
                      <AppText variant="caption" weight="bold" tone={active ? "primary" : "soft"} style={styles.segmentCount}>
                        {counts[f.key]}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.loading}>
              <PageLoading label="Loading your group stay requests" />
            </View>
          ) : error ? (
            <LoadProblem what="Your group stays" message={error} onRetry={load} />
          ) : items.length === 0 ? (
            <StateView
              Icon={UsersRound} title="No group stays yet"
              message="Tell us about your group and we bring you offers."
              actionLabel="Request a group stay"
              onAction={() => navigation.navigate("GroupStayRequest")}
            />
          ) : visibleItems.length === 0 ? (
            <StateView
              Icon={UsersRound} title={filter === "current" ? "No current group stays" : "No group stays in this view"}
              message={filter === "current" ? "Expired and closed requests are in Past." : undefined}
              actionLabel={filter === "current" && counts.past ? "View past requests" : undefined}
              onAction={filter === "current" && counts.past ? () => setFilter("past") : undefined}
            />
          ) : (
            <AppStack gap={3}>
              {visibleItems.map(({ booking, status }) => {
                const archived = PAST.includes(status);
                const offerCount = booking.recommendedPropertyIds?.length || 0;
                const hasOffers = status === "PENDING" && Boolean(booking.isOpenForClaims) && offerCount > 0 && !booking.confirmedPropertyId;
                const amount = formatAmount(booking.totalAmount, booking.currency);
                const isAwaitingDeposit = status === "AWAITING_DEPOSIT" && !booking.depositPaid;
                const depositLabel = formatAmount(booking.depositAmount, booking.currency);
                const depositDueAt = booking.depositDueAt ? new Date(booking.depositDueAt).getTime() : null;
                const msUntilDepositDue = depositDueAt ? depositDueAt - now : null;
                return (
                  <Pressable
                    key={booking.id}
                    accessibilityRole="button"
                    onPress={() => navigation.navigate("GroupStayDetail", { id: booking.id, ref: booking.groupStayReference })}
                    style={({ pressed }) => [pressed && styles.cardPressed]}
                  >
                    <AppCard>
                      <AppStack gap={3}>
                        <View style={styles.headerRow}>
                          <View style={styles.destinationRow}>
                            <View style={styles.destinationIconWrap}>
                              <MapPin color={colors.primary} size={16} />
                            </View>
                            <AppText variant="bodySmall" weight="bold" style={styles.flex} numberOfLines={1}>
                              {[booking.toRegion, booking.toDistrict].filter(Boolean).join(", ") || "Destination pending"}
                            </AppText>
                          </View>
                          <StatusBadge status={toBadgeStatus(status)} label={badgeLabel(status)} />
                        </View>

                        <View style={styles.metaRow}>
                          <Users color={colors.softText} size={14} />
                          <AppText variant="caption" tone="soft" style={styles.flex} numberOfLines={1}>
                            {labelFor(GROUP_TYPE_OPTIONS, booking.groupType)} · {labelFor(ACCOMMODATION_TYPE_OPTIONS, booking.accommodationType)} ·{" "}
                            {booking.headcount} {booking.headcount === 1 ? "person" : "people"}
                          </AppText>
                        </View>
                        <View style={styles.metaRow}>
                          <Calendar color={colors.softText} size={14} />
                          <AppText variant="caption" tone="soft">
                            {formatDates(booking.checkIn, booking.checkOut, booking.useDates)}
                          </AppText>
                        </View>

                        {hasOffers ? (
                          <View style={styles.offerBanner}>
                            <View style={styles.offerBannerIconWrap}>
                              <Sparkles color={colors.primary} size={16} />
                            </View>
                            <View style={styles.flex}>
                              <AppText variant="caption" weight="extraBold" tone="primary">
                                {offerCount} {offerCount === 1 ? "offer" : "offers"} ready to review
                              </AppText>
                              <AppText variant="caption" tone="muted">
                                Property owners responded to your request. Compare and choose one.
                              </AppText>
                            </View>
                            <ChevronRight color={colors.primary} size={16} />
                          </View>
                        ) : null}
                        {isAwaitingDeposit ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => {
                              const time = Date.now();
                              if (groupStayStatus(booking, time) !== "AWAITING_DEPOSIT") {
                                setNow(time);
                                return;
                              }
                              navigation.navigate("GroupStayDeposit", { id: booking.id, ref: booking.groupStayReference });
                            }}
                            style={styles.depositBanner}
                          >
                            <View style={styles.depositBannerIconWrap}>
                              <Banknote color="#b45309" size={16} />
                            </View>
                            <View style={styles.flex}>
                              <AppText variant="caption" weight="extraBold" style={styles.depositText}>
                                {depositLabel ? `Pay ${depositLabel} deposit to confirm` : "Deposit required to confirm"}
                              </AppText>
                              <AppText variant="caption" tone="muted">
                                Pay this deposit now to secure your offer with this property.
                              </AppText>
                              {msUntilDepositDue != null ? (
                                <View style={styles.dueRow}>
                                  <Clock3 color={msUntilDepositDue < 3 * 60 * 60 * 1000 ? colors.danger : "#b45309"} size={12} />
                                  <AppText variant="caption" weight="bold" tone={msUntilDepositDue < 3 * 60 * 60 * 1000 ? "danger" : "warning"}>
                                    {formatDueCountdown(msUntilDepositDue)}
                                  </AppText>
                                </View>
                              ) : null}
                            </View>
                            <ChevronRight color="#b45309" size={16} />
                          </Pressable>
                        ) : null}
                        {booking.adminNotes ? (
                          <AppText variant="caption" tone="muted" numberOfLines={2}>
                            Note from NoLSAF: {booking.adminNotes}
                          </AppText>
                        ) : null}

                        <View style={styles.cardFooter}>
                          {archived ? (
                            <AppText variant="caption" tone="muted">
                              {status === "EXPIRED" ? "Payment window ended" : status === "COMPLETED" ? "Trip completed" : "Request closed"}
                            </AppText>
                          ) : amount ? (
                            <AppText variant="bodySmall" weight="extraBold" tone="primary">
                              {amount}
                            </AppText>
                          ) : hasOffers ? (
                            <AppText variant="caption" weight="bold" tone="primary">
                              Offers waiting for you
                            </AppText>
                          ) : (
                            <AppText variant="caption" tone="muted">
                              Estimate pending
                            </AppText>
                          )}
                          <View style={styles.viewDetails}>
                            <AppText variant="caption" weight="bold" tone="primary">
                              View details
                            </AppText>
                            <ChevronRight color={colors.primary} size={16} />
                          </View>
                        </View>
                      </AppStack>
                    </AppCard>
                  </Pressable>
                );
              })}
            </AppStack>
          )}
          {!loading && !error && nextPage !== null ? (
            <AppButton title={moreError ? "Retry loading more requests" : "Load more requests"} variant="secondary"
              loading={loadingMore} onPress={() => void load(nextPage)} />
          ) : null}
        </AppStack>
      </SafeScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  screen: { gap: spacing[5] },
  flex: { flex: 1, minWidth: 0 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], justifyContent: "space-between" },
  destinationRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], flex: 1, minWidth: 0 },
  destinationIconWrap: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  metaRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  },
  viewDetails: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  cardPressed: { opacity: 0.7 },
  loading: { alignItems: "center", gap: spacing[2], paddingVertical: spacing[8] },
  section: {
    gap: spacing[3]
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing[2],
    paddingHorizontal: 2
  },
  segment: {
    flexDirection: "row",
    borderRadius: radius.lg,
    backgroundColor: colors.brand[50],
    padding: 4,
    gap: 4
  },
  segmentItem: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderRadius: radius.md,
    paddingVertical: spacing[2],
    paddingHorizontal: 2
  },
  segmentItemActive: {
    backgroundColor: colors.white,
    ...shadows.card
  },
  segmentCount: {
    opacity: 0.8
  },
  newRequest: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.primary },
  road: { gap: spacing[4], paddingVertical: spacing[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.white },
  lead: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4] },
  leadNone: { paddingHorizontal: spacing[4] },
  offerBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[100],
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  offerBannerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white
  },
  depositBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#fde68a",
    backgroundColor: "#fffbeb",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3]
  },
  depositBannerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white
  },
  depositText: {
    color: "#b45309"
  },
  dueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    marginTop: spacing[1]
  }
});
