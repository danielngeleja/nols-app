import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CalendarDays, ChevronRight, History, House, ShieldCheck } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppText, SafeScreen, ScreenHeader, StateView } from "../components";
import { RootStackParamList } from "../navigation/types";
import { listTenantStays, StaySummary } from "../properties/longStayApi";
import { formatStayDay } from "../properties/longStayDates";
import { stayStatus } from "../properties/longStayStatus";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MyLongStays">;
type StayScope = "open" | "closed";

const tabs: { scope: StayScope; title: string }[] = [
  { scope: "open", title: "Current" },
  { scope: "closed", title: "Past" }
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Longstay ID. Manage identity verification"
        onPress={() => navigation.navigate("LongStayIdentity")}
        style={({ pressed }) => [styles.identityRow, pressed && styles.pressed]}
      >
        <View style={styles.rowIcon}><ShieldCheck size={19} color={colors.primary} /></View>
        <View style={styles.copy}>
          <AppText variant="bodySmall" weight="bold">Longstay ID</AppText>
          <AppText variant="caption" tone="muted">Manage identity verification</AppText>
        </View>
        <ChevronRight size={17} color={colors.softText} />
      </Pressable>
    </SafeScreen>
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
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" style={({ pressed }) => [styles.stayRow, pressed && styles.pressed]} onPress={() => onSelect(item.ref)}>
          <View style={styles.rowIcon}><House size={19} color={colors.primary} /></View>
          <View style={styles.copy}>
            <AppText variant="body" weight="bold">{item.homeTitle || "Long stay"}</AppText>
            {item.moveInDate ? (
              <View style={styles.stayDate}>
                <CalendarDays size={13} color={colors.softText} />
                <AppText variant="caption" tone="muted">Move-in {formatStayDay(item.moveInDate)}</AppText>
              </View>
            ) : null}
            <View style={styles.statusLabel}>
              <AppText variant="caption" weight="semiBold" tone="primary">{stayStatus(item.status, Boolean(item.leaseSigned?.tenant))}</AppText>
            </View>
          </View>
          <ChevronRight size={17} color={colors.softText} />
        </Pressable>
      )}
      ListEmptyComponent={loading ? <ActivityIndicator accessibilityLabel="Loading reservations" color={colors.primary} />
        : error ? <StateView title="Could not load reservations" message={error} actionLabel="Try again" onAction={() => void load(1)} />
          : <EmptyStays scope={scope} onBrowse={onBrowse} />}
      ListFooterComponent={items.length ? (
        loading ? <ActivityIndicator accessibilityLabel="Refreshing reservations" color={colors.primary} />
          : error ? <StateView title="Could not refresh reservations" message={error} actionLabel="Refresh" onAction={() => void load(1)} />
            : more ? <AppButton title="Load more" onPress={() => void load(loadedPage + 1)} /> : null
      ) : null}
    />
  );
}

function EmptyStays({ scope, onBrowse }: { scope: StayScope; onBrowse: () => void }) {
  const current = scope === "open";
  const Icon = current ? House : History;
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}><Icon size={30} color={colors.primary} strokeWidth={1.8} /></View>
      <AppText variant="titleSm" weight="bold" accessibilityRole="header" style={styles.centered}>
        {current ? "No current long stays" : "No past long stays"}
      </AppText>
      <AppText variant="bodySmall" tone="muted" style={styles.centered}>
        {current ? "Your reservation requests and active leases will appear here." : "Completed and cancelled long stays will appear here."}
      </AppText>
      {current ? <AppButton title="Browse long stays" onPress={onBrowse} style={styles.browse} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: spacing[3], paddingTop: spacing[2], paddingBottom: spacing[2] },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabSelected: { borderBottomColor: colors.primary },
  list: { flex: 1 },
  results: { paddingBottom: spacing[4] },
  emptyResults: { flexGrow: 1, justifyContent: "center", paddingVertical: spacing[5] },
  emptyState: { alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4] },
  emptyIcon: { width: 66, height: 66, borderRadius: radius.xl, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center", marginBottom: spacing[2] },
  centered: { textAlign: "center", maxWidth: 280 },
  browse: { marginTop: spacing[2], minWidth: 176 },
  identityRow: { minHeight: 60, flexDirection: "row", gap: spacing[3], alignItems: "center", borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing[2] },
  stayRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3], borderBottomWidth: 1, borderBottomColor: colors.border },
  rowIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  stayDate: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  statusLabel: { alignSelf: "flex-start", maxWidth: "100%", borderRadius: radius.sm, backgroundColor: colors.brand[50], paddingHorizontal: spacing[2], paddingVertical: spacing[1] },
  copy: { flex: 1, minWidth: 0, gap: spacing[1] },
  pressed: { opacity: 0.7 }
});
