import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AppStack, AppText, colors, SafeScreen, spacing, StateView } from "@nolsaf/native-ui";
import { Calendar, ChevronRight, History, ListChecks, Route, Star } from "lucide-react-native";
import { useCallback, useEffect, useState, type ReactElement } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { DriverBottomNav } from "../components/DriverBottomNav";
import { formatTripWhen, TripCard } from "../components/TripCard";
import { fetchTrips } from "../driver/driverApi";
import { TripListItem } from "../driver/types";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Trips">;

const QUICK_LINKS: Array<{
  key: "ScheduledTrips" | "History" | "Reminders" | "Rating";
  label: string;
  icon: (color: string) => ReactElement;
}> = [
  { key: "ScheduledTrips", label: "Scheduled trips", icon: (c) => <Calendar color={c} size={20} /> },
  { key: "History", label: "History", icon: (c) => <History color={c} size={20} /> },
  { key: "Reminders", label: "Reminders", icon: (c) => <ListChecks color={c} size={20} /> },
  { key: "Rating", label: "Rating", icon: (c) => <Star color={c} size={20} /> }
];

export function TripsScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [trips, setTrips] = useState<TripListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!token) {
        setError("Please sign in to view your trips.");
        setLoading(false);
        return;
      }
      if (mode === "refresh") setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const response = await fetchTrips(token);
        setTrips(response.trips || []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load your trips.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SafeScreen scroll={false} padded={false} contentStyle={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        <View style={styles.pageHeading}>
          <AppText variant="title" weight="bold">Trips</AppText>
          <AppText variant="caption" tone="muted">Your work and upcoming journeys</AppText>
        </View>

        <Pressable accessibilityRole="button" onPress={() => navigation.navigate("ScheduledTrips")} style={styles.scheduledLink}>
          <View style={styles.scheduledIcon}><Calendar color={colors.primary} size={21} /></View>
          <View style={styles.scheduledText}>
            <AppText variant="bodySmall" weight="bold">Scheduled trips</AppText>
            <AppText variant="caption" tone="muted">Browse available trips and track your bids</AppText>
          </View>
          <ChevronRight color={colors.primary} size={19} />
        </Pressable>

        <View style={styles.quickLinksRow}>
          {QUICK_LINKS.filter((link) => link.key !== "ScheduledTrips").map((link) => (
            <Pressable
              key={link.key}
              accessibilityRole="button"
              onPress={() => navigation.navigate(link.key)}
              style={styles.quickLink}
            >
              {link.icon(colors.primary)}
              <AppText variant="caption" weight="bold">{link.label}</AppText>
            </Pressable>
          ))}
        </View>

        <AppStack gap={3}>
          <AppText variant="titleSm" weight="bold">
            Active trips
          </AppText>

          {loading ? (
            <StateView title="Loading your trips" message="Fetching trips that need your attention." />
          ) : error ? (
            <StateView title="Could not load trips" message={error} actionLabel="Try again" onAction={() => load()} />
          ) : trips.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}><Route color={colors.primary} size={23} /></View>
              <AppText variant="bodySmall" weight="bold">No active trips</AppText>
              <AppText variant="caption" tone="muted" style={styles.emptyCopy}>New assignments will appear here. Check scheduled trips for trips open to bid on.</AppText>
            </View>
          ) : (
            <AppStack gap={2}>
              {trips.map((trip) => (
                <TripCard
                  key={trip.id}
                  status={trip.status}
                  pickup={trip.pickup}
                  dropoff={trip.dropoff}
                  when={formatTripWhen(trip.pickupTime || trip.scheduledDate || trip.date)}
                  tripCode={trip.tripCode}
                  amount={trip.amount}
                  currency={trip.currency}
                  onPress={() => navigation.navigate("TripDetail", { tripId: trip.id })}
                />
              ))}
            </AppStack>
          )}
        </AppStack>
      </ScrollView>
      <DriverBottomNav active="Trips" />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  scrollContent: {
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    paddingBottom: spacing[8]
  },
  pageHeading: { gap: 2, paddingBottom: spacing[2] },
  scheduledLink: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, backgroundColor: colors.brand[50], borderWidth: 1, borderColor: colors.brand[100], borderRadius: 14 },
  scheduledIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: colors.white },
  scheduledText: { flex: 1, minWidth: 0, gap: 2 },
  quickLinksRow: {
    flexDirection: "row",
    gap: spacing[2]
  },
  quickLink: { flex: 1, minWidth: 0, alignItems: "center", gap: 7, paddingVertical: 13, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  emptyState: { alignItems: "center", gap: 7, paddingVertical: 30, paddingHorizontal: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  emptyIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.brand[50], marginBottom: 3 },
  emptyCopy: { textAlign: "center", lineHeight: 20 }
});
