import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarDays } from "lucide-react-native";
import { useCallback, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

import { AppText, LoadProblem, PageLoading, SafeScreen, ScreenHeader, StateView } from "../components";
import { EventCard } from "../components/EventCard";
import { ProgrammeTicket } from "../components/ProgrammeTicket";
import { eventDays, type EventListItem, fetchEvents, programmeOf, todayEat, toGo } from "../events";
import { RootStackParamList } from "../navigation/types";
import { colors, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "Events">;

/** Every event still to come, in order, on one road: the day stands on the road and its card hangs from it. */
export function EventsScreen({ navigation }: Props) {
  const [events, setEvents] = useState<EventListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Pulled down by hand; coming back to the page looks again without a sign. */
  const [pulled, setPulled] = useState(false);
  const today = todayEat();

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setEvents(await fetchEvents());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
      setPulled(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const open = (event: EventListItem) => navigation.navigate("Event", { slug: event.slug, name: event.name });

  return (
    <SafeScreen scroll={false} padded={false}>
      <FlatList
        data={events ?? []}
        keyExtractor={(event) => event.slug}
        contentContainerStyle={styles.list}
        refreshing={pulled}
        onRefresh={() => { setPulled(true); void load(); }}
        ListHeaderComponent={<View style={styles.head}><ScreenHeader title="Events" subtitle="Your bed near the day" onBack={() => navigation.goBack()} /></View>}
        ListEmptyComponent={error ? <LoadProblem what="Events" message={error} onRetry={load} retrying={busy} />
          : events === null ? <PageLoading label="Loading events" />
          : <StateView Icon={CalendarDays} title="No events yet" message="New ones will show here." actionLabel="See stays" onAction={() => navigation.navigate("VerifiedStays")} />}
        renderItem={({ item, index }) => {
          const programme = programmeOf(item), left = toGo(item, today);
          return (
            <View>
              {index > 0 ? <View style={styles.road} /> : null}
              <View accessibilityRole="header" style={styles.when}>
                <View style={[styles.dot, programme && styles.dotFull]} />
                <AppText variant="bodySmall" weight="bold" numberOfLines={1} style={styles.flex}>{eventDays(item)}</AppText>
                {left && !programme ? <AppText variant="label" weight="semiBold" tone="primary" numberOfLines={1}>{left}</AppText> : null}
              </View>
              <View style={[styles.road, styles.short]} />
              {programme ? <ProgrammeTicket event={item} programme={programme} today={today} onPress={() => open(item)} /> : <EventCard event={item} onPress={() => open(item)} />}
            </View>
          );
        }}
      />
    </SafeScreen>
  );
}

const DOT = 14;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  list: { flexGrow: 1, padding: spacing[4], paddingBottom: spacing[8] },
  head: { marginBottom: spacing[5] },
  when: { minHeight: 24, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: spacing[4] },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.white },
  dotFull: { backgroundColor: colors.primary },
  road: { width: 2, height: 26, marginLeft: spacing[4] + DOT / 2 - 1, backgroundColor: "#a9cfc3" },
  short: { height: 10 }
});
