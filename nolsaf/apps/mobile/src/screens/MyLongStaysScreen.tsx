import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronRight, IdCard } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppText, SafeScreen, ScreenHeader } from "../components";
import { StayPrice } from "../components/DisplayPrice";
import { DoorMark } from "../components/DoorMark";
import { RootStackParamList } from "../navigation/types";
import { listTenantStays, readStayIdentity, StayIdentity, StaySummary } from "../properties/longStayApi";
import { darDay, formatStayDay } from "../properties/longStayDates";
import { stayDoor, summaryState } from "../properties/stayDoor";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyLongStays">;
type StayScope = "open" | "closed";

const tabs: { scope: StayScope; title: string }[] = [
  { scope: "open", title: "Now" },
  { scope: "closed", title: "Before" }
];

export function MyLongStaysScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [scope, setScope] = useState<StayScope>("open");
  return (
    <SafeScreen scroll={false} contentStyle={styles.screen}>
      <ScreenHeader title="My long stays" onBack={() => navigation.goBack()} />
      <View accessibilityRole="tablist" style={styles.tabs}>
        {tabs.map((tab) => {
          const selected = scope === tab.scope;
          return (
            <Pressable
              key={tab.scope}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setScope(tab.scope)}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <AppText variant="bodySmall" weight={selected ? "bold" : "semiBold"} tone={selected ? "primary" : "muted"}>
                {tab.title}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {token ? <StayList key={scope} token={token} scope={scope}
        onSelect={(ref) => navigation.navigate("LongStayBooking", { ref })}
        onBrowse={() => navigation.navigate("LongStays")} /> : null}
      {token ? <IdRow token={token} onPress={() => navigation.navigate("LongStayIdentity")} /> : null}
    </SafeScreen>
  );
}

const ID_WORDS: Record<StayIdentity["status"], string> = {
  NONE: "You need it before you sign a lease",
  PENDING: "We are checking it",
  APPROVED: "Approved. You can sign and pay",
  REJECTED: "It needs your attention"
};

/** The ID, with where it stands today. */
function IdRow({ token, onPress }: { token: string; onPress: () => void }) {
  const [identity, setIdentity] = useState<StayIdentity | null>(null);
  useFocusEffect(useCallback(() => {
    let live = true;
    readStayIdentity(token).then((result) => { if (live) setIdentity(result); }).catch(() => undefined);
    return () => { live = false; };
  }, [token]));
  const status = identity?.barred ? null : identity?.status;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.identityRow, pressed && styles.pressed]}>
      <IdCard size={24} color={status === "REJECTED" ? colors.warning : status === "APPROVED" ? colors.success : colors.primary} />
      <View style={styles.copy}>
        <AppText variant="bodySmall" weight="semiBold">Your ID for long stays</AppText>
        <AppText variant="label" tone={status === "REJECTED" ? "warning" : status === "APPROVED" ? "success" : "muted"}>{status ? ID_WORDS[status] : "See where it stands"}</AppText>
      </View>
      <ChevronRight size={18} color={colors.brand[300]} />
    </Pressable>
  );
}

function StayList({ token, scope, onSelect, onBrowse }: {
  token: string; scope: StayScope; onSelect: (ref: string) => void; onBrowse: () => void;
}) {
  const [items, setItems] = useState<StaySummary[]>([]);
  const [loadedPage, setLoadedPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);

  const load = useCallback(async (page: number) => {
    const request = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const result = await listTenantStays(token, scope, page);
      if (sequence.current !== request) return;
      setItems((existing) => {
        if (page === 1) return result.items;
        const byRef = new Map(existing.map((item) => [item.ref, item]));
        for (const item of result.items) byRef.set(item.ref, item);
        return [...byRef.values()];
      });
      setLoadedPage(result.pagination.page);
      setMore(result.pagination.page * result.pagination.pageSize < result.pagination.total);
    } catch (failure) {
      if (sequence.current === request) setError(failure instanceof Error ? failure.message : "Could not load your long stays.");
    } finally {
      if (sequence.current === request) setLoading(false);
    }
  }, [scope, token]);

  useFocusEffect(useCallback(() => {
    void load(1);
    return () => { sequence.current++; };
  }, [load]));

  return (
    <FlatList style={styles.list} contentContainerStyle={[styles.results, !items.length && styles.emptyResults]} data={items} keyExtractor={(item) => item.ref}
      renderItem={({ item }) => <StayLine item={item} onPress={() => onSelect(item.ref)} />}
      ListEmptyComponent={loading ? <PageLoading label="Loading reservations" />
        : error ? <LoadProblem what="Your reservations" message={error} onRetry={() => void load(1)} />
          : <EmptyStays scope={scope} onBrowse={onBrowse} />}
      ListFooterComponent={items.length ? (
        loading ? <ActivityIndicator accessibilityLabel="Refreshing reservations" color={colors.primary} />
          : error ? <LoadProblem slim what="Your reservations" onRetry={() => void load(1)} />
            : more ? <AppButton title="Load more" onPress={() => void load(loadedPage + 1)} /> : null
      ) : null}
    />
  );
}

/** One booking: its door, what is happening, and what is yours to do. */
function StayLine({ item, onPress }: { item: StaySummary; onPress: () => void }) {
  const door = stayDoor(summaryState(item), darDay());
  const tone = door.mood === "problem" ? "warning" : door.mood === "home" ? "success" : door.mood === "over" ? "muted" : "primary";
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.stay, pressed && styles.pressed]}>
      <View style={styles.stayTop}>
        <DoorMark door={door} />
        <View style={styles.copy}>
          <AppText variant="body" weight="semiBold" numberOfLines={2}>{item.homeTitle || "Long stay"}</AppText>
          <AppText variant="bodySmall" weight="medium" tone={tone}>{door.title}</AppText>
        </View>
        <ChevronRight size={18} color={colors.brand[300]} />
      </View>
      {door.step != null ? (
        <View accessible accessibilityLabel={`Step ${door.step + 1} of 5`} style={styles.way}>
          {[0, 1, 2, 3, 4].map((i) => <View key={i} style={[styles.part, i <= door.step! && { backgroundColor: door.mood === "home" ? colors.success : colors.primary }]} />)}
        </View>
      ) : null}
      {door.mood === "over" ? null : <AppText variant="label" tone="muted">{door.words}</AppText>}
      <View style={styles.foot}>
        <View style={styles.copy}>
          {item.moveInDate ? <AppText variant="label" tone="muted">{`${formatStayDay(item.moveInDate)}${item.termMonths ? `, ${item.termMonths} ${item.termMonths === 1 ? "month" : "months"}` : ""}`}</AppText> : null}
          {item.monthlyRent ? <View style={styles.rent}><StayPrice amount={item.monthlyRent} currency={item.currency} showSettlementNote={false} variant="label" weight="semiBold" /><AppText variant="label" tone="muted">each month</AppText></View> : null}
        </View>
        {door.yours ? <View style={styles.yours}><AppText variant="label" weight="semiBold" tone="inverse">{door.yours}</AppText></View> : null}
      </View>
    </Pressable>
  );
}

function EmptyStays({ scope, onBrowse }: { scope: StayScope; onBrowse: () => void }) {
  const current = scope === "open";
  return (
    <View style={styles.emptyState}>
      <DoorMark door={{ step: current ? 3 : null, mood: current ? "going" : "over" }} size={84} />
      <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.centered}>
        {current ? "Your next home starts here" : "Nothing here yet"}
      </AppText>
      <AppText variant="bodySmall" tone="muted" style={styles.centered}>
        {current ? "Ask for a home and follow it here, from the first question to your keys." : "Homes you have left, and requests that closed, stay here."}
      </AppText>
      {current ? <AppButton title="Find a home" onPress={onBrowse} style={styles.browse} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: spacing[3], paddingTop: spacing[2], paddingBottom: spacing[2] },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.brand[100] },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabSelected: { borderBottomColor: colors.primary },
  list: { flex: 1 },
  results: { paddingBottom: spacing[4], gap: spacing[3] },
  emptyResults: { flexGrow: 1, justifyContent: "center", paddingVertical: spacing[5] },
  emptyState: { alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4] },
  centered: { textAlign: "center", maxWidth: 290 },
  browse: { marginTop: spacing[2], minWidth: 176 },
  identityRow: { minHeight: 60, flexDirection: "row", gap: spacing[3], alignItems: "center", borderTopWidth: 1, borderTopColor: colors.brand[100], paddingVertical: spacing[2] },
  stay: { gap: spacing[3], padding: spacing[3], borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.sm, backgroundColor: colors.card },
  stayTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  way: { flexDirection: "row", gap: 3 },
  part: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.brand[100] },
  foot: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  rent: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  yours: { minHeight: 34, justifyContent: "center", paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.primary },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  pressed: { opacity: 0.7 }
});
