import { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as Notifications from "expo-notifications";
import * as WebBrowser from "expo-web-browser";
import { BedDouble, Bell, BellRing, CalendarHeart, Car, Gift, KeyRound, type LucideIcon, Mountain, RefreshCcw, ShieldCheck, Trash2, UsersRound, MapPinned } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { AppButton, LoadProblem, PageLoading, AppText, CustomerBottomNav, SafeScreen, ScreenHeader, StateView } from "../components";
import { ActionSheet } from "../components/ActionSheet";
import { useReducedMotion } from "../lib/useReducedMotion";
import { webOrigin } from "../lib/webOrigin";
import { RootStackParamList } from "../navigation/types";
import {
  deleteCustomerNotification,
  deleteCustomerReadNotifications,
  fetchCustomerNotification,
  fetchCustomerNotifications,
  markCustomerNotificationRead,
  NotificationItem
} from "../notifications";
import { noticeDays, noticeKind, type NoticeKind, noticeTime, noticeWay } from "../notifications/notice";
import { colors, spacing } from "../theme";
import { connectCustomerRealtime } from "../lib/realtime";

type Props = NativeStackScreenProps<RootStackParamList, "Notifications">;

type Tab = "unread" | "viewed";

const ICONS: Record<NoticeKind, LucideIcon> = {
  signIn: ShieldCheck, stay: BedDouble, longStay: KeyRound, group: UsersRound, tour: Mountain, ride: Car, event: CalendarHeart, cancel: RefreshCcw, home: MapPinned, welcome: Gift, other: Bell
};

export function NotificationsScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  /** The message being read in full. */
  const [reading, setReading] = useState<NotificationItem | null>(null);
  const [clearing, setClearing] = useState(false);
  const turn = useRef(0);
  const [focusedItem, setFocusedItem] = useState<NotificationItem | null>(null);
  const [tab, setTab] = useState<Tab>("unread");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [viewedCount, setViewedCount] = useState(0);

  const load = useCallback(
    async (mode: "initial" | "refresh" | "silent" = "initial") => {
      if (!token) {
        setError("Please sign in to view your notifications.");
        setLoading(false);
        return;
      }
      const mine = ++turn.current;
      if (mode === "refresh") setRefreshing(true);
      else if (mode === "initial") setLoading(true);
      setError(null);
      try {
        const response = await fetchCustomerNotifications(token, { tab, page: 1, pageSize: 50 });
        if (mine !== turn.current) return;
        const list = response.items || [];
        setItems(focusedItem && focusedItem.unread === (tab === "unread") && !list.some((item) => item.id === focusedItem.id)
          ? [focusedItem, ...list] : list);
        if (tab === "unread") setUnreadCount(response.total ?? response.items?.length ?? 0);
        else setViewedCount(response.total ?? response.items?.length ?? 0);
      } catch (e) {
        if (mine === turn.current) setError(e instanceof Error ? e.message : "Failed to load notifications.");
      } finally {
        if (mine === turn.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [token, tab, focusedItem]
  );

  useEffect(() => {
    const id = route.params?.notificationId;
    if (!token || !id) return;
    let active = true;
    setFocusedItem(null);
    void fetchCustomerNotification(token, id).then(({ item }) => {
      if (!active) return;
      setFocusedItem(item);
      setTab(item.unread ? "unread" : "viewed");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [route.params?.notificationId, token]);

  const loadOtherCount = useCallback(async () => {
    if (!token) return;
    const otherTab = tab === "unread" ? "viewed" : "unread";
    try {
      const response = await fetchCustomerNotifications(token, { tab: otherTab, page: 1, pageSize: 1 });
      const count = response.total ?? 0;
      if (otherTab === "unread") setUnreadCount(count);
      else setViewedCount(count);
    } catch {
      // ignore - counts are best-effort
    }
  }, [token, tab]);

  useEffect(() => {
    void load();
    void loadOtherCount();
  }, [load, loadOtherCount]);

  useEffect(() => {
    if (!token) return;
    const socket = connectCustomerRealtime(token);
    if (!socket) return;
    const refreshNotifications = () => {
      void load("silent");
      void loadOtherCount();
    };
    socket.on("notification:new", refreshNotifications);
    return () => {
      socket.off("notification:new", refreshNotifications);
      socket.disconnect();
    };
  }, [load, loadOtherCount, token]);

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => {
      void load("silent");
      void loadOtherCount();
    });
    return () => subscription.remove();
  }, [load, loadOtherCount]);

  const markRead = useCallback(
    async (id: NotificationItem["id"]) => {
      if (!token) return;
      try {
        await markCustomerNotificationRead(token, id);
        setItems((prev) => prev.filter((n) => n.id !== id));
        setFocusedItem((prev) => prev?.id === id ? { ...prev, unread: false } : prev);
        setUnreadCount((prev) => Math.max(0, prev - 1));
        setViewedCount((prev) => prev + 1);
      } catch {
        // ignore - list will refresh on next load
      }
    },
    [token]
  );

  const removeOne = useCallback(
    async (id: NotificationItem["id"]) => {
      if (!token) return;
      try {
        await deleteCustomerNotification(token, id);
        setItems((prev) => prev.filter((n) => n.id !== id));
        setFocusedItem((prev) => prev?.id === id ? null : prev);
        setViewedCount((prev) => Math.max(0, prev - 1));
      } catch {
        // ignore
      }
    },
    [token]
  );

  const clearRead = useCallback(async () => {
    if (!token) return;
    try {
      await deleteCustomerReadNotifications(token);
      setItems([]);
      setFocusedItem(null);
      setViewedCount(0);
    } catch {
      // ignore
    }
  }, [token]);

  const read = useCallback((item: NotificationItem) => {
    setReading(item);
    if (tab === "unread") void markRead(item.id);
  }, [markRead, tab]);

  const go = (item: NotificationItem) => {
    const way = noticeWay(item);
    setReading(null);
    if (!way) return;
    if ("link" in way) void WebBrowser.openBrowserAsync(`${webOrigin()}${way.link}`).catch(() => undefined);
    else (navigation.navigate as any)(way.screen, way.params);
  };

  const days = useMemo(() => noticeDays(items), [items]);
  const way = reading ? noticeWay(reading) : null;

  return (
    <View style={styles.root}>
      <SafeScreen scroll={false} padded={false} contentStyle={styles.flex}>
        <View style={styles.header}>
          <ScreenHeader
            title="Notifications"
            onBack={() => navigation.goBack()}
            action={tab === "viewed" && items.length > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear all read messages" onPress={() => setClearing(true)} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
                <Trash2 color={colors.mutedText} size={20} />
              </Pressable>
            ) : undefined}
          />
          <Tabs tab={tab} onTab={setTab} fresh={unreadCount} seen={viewedCount} />
        </View>

        {loading ? (
          <View style={styles.loading}>
            <PageLoading label="Loading notifications" />
          </View>
        ) : error ? (
          <View style={styles.stateWrap}>
            <LoadProblem what="Your notifications" message={error} onRetry={() => load()} />
          </View>
        ) : (
          <SectionList
            sections={days}
            keyExtractor={(n) => String(n.id)}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            stickySectionHeadersEnabled={false}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => load("refresh")} tintColor={colors.primary} colors={[colors.primary]} />
            }
            renderSectionHeader={({ section }) => <AppText variant="label" weight="semiBold" tone="muted" style={styles.day}>{section.title}</AppText>}
            renderItem={({ item, index, section }) => (
              <Notice item={item} first={index === 0} last={index === section.data.length - 1} marked={focusedItem?.id === item.id} onPress={() => read(item)} />
            )}
            ListEmptyComponent={
              <View style={styles.stateWrap}>
                <StateView
                  Icon={BellRing} title={tab === "unread" ? "You're all caught up" : "Nothing here yet"}
                  message={tab === "unread" ? "New updates will show up here." : "Messages you have read will be here."}
                />
              </View>
            }
          />
        )}
      </SafeScreen>

      <CustomerBottomNav active="Account" />

      {reading ? (
        <ActionSheet title={reading.title} onClose={() => setReading(null)}>
          <View style={styles.sheet}>
            <AppText variant="body" selectable>{reading.body}</AppText>
            <AppText variant="label" tone="muted">{[noticeDays([reading])[0].title, noticeTime(reading.createdAt)].filter(Boolean).join(", ")} EAT</AppText>
            {way ? <AppButton title={way.label} onPress={() => go(reading)} /> : null}
            {tab === "viewed" ? <AppButton title="Delete" variant="ghost" onPress={() => { void removeOne(reading.id); setReading(null); }} /> : null}
          </View>
        </ActionSheet>
      ) : null}
      {clearing ? (
        <ActionSheet title="Clear all read messages?" onClose={() => setClearing(false)}>
          <View style={styles.sheet}>
            <AppText variant="bodySmall" tone="muted">They are deleted and cannot come back. New messages stay.</AppText>
            <AppButton title="Clear all" onPress={() => { setClearing(false); void clearRead(); }} />
            <AppButton title="Keep them" variant="secondary" onPress={() => setClearing(false)} />
          </View>
        </ActionSheet>
      ) : null}
    </View>
  );
}

/** New and read, with a green line that slides under the open one. */
function Tabs({ tab, onTab, fresh, seen }: { tab: Tab; onTab: (tab: Tab) => void; fresh: number; seen: number }) {
  const still = useReducedMotion();
  const slide = useRef(new Animated.Value(tab === "unread" ? 0 : 1)).current;
  const [wide, setWide] = useState(0);

  useEffect(() => {
    const move = Animated.timing(slide, { toValue: tab === "unread" ? 0 : 1, duration: still ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [slide, still, tab]);

  return (
    <View accessibilityRole="tablist" onLayout={(event) => setWide(event.nativeEvent.layout.width / 2)} style={styles.tabs}>
      {([["unread", "New", fresh], ["viewed", "Read", seen]] as const).map(([key, name, count]) => (
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => onTab(key)} style={styles.tab}>
          <AppText variant="bodySmall" weight={tab === key ? "bold" : "semiBold"} tone={tab === key ? "primary" : "muted"}>{count ? `${name} ${count}` : name}</AppText>
        </Pressable>
      ))}
      <Animated.View style={[styles.under, { width: wide, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, wide] }) }] }]} />
    </View>
  );
}

function Notice({ item, first, last, marked, onPress }: { item: NotificationItem; first: boolean; last: boolean; marked: boolean; onPress: () => void }) {
  const Icon = ICONS[noticeKind(item)];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}. ${item.body}`} onPress={onPress} style={({ pressed }) => [styles.row, marked && styles.marked, pressed && styles.pressed]}>
      <View style={styles.rail}>
        {first ? null : <View style={[styles.line, styles.lineUp]} />}
        {last ? null : <View style={[styles.line, styles.lineDown]} />}
        <View style={[styles.mark, item.unread && styles.markNew]}><Icon color={item.unread ? colors.white : colors.primary} size={18} /></View>
      </View>
      <View style={styles.words}>
        <View style={styles.top}>
          <AppText variant="bodySmall" weight={item.unread ? "bold" : "semiBold"} numberOfLines={1} style={styles.flex}>{item.title}</AppText>
          <AppText variant="caption" tone="muted">{noticeTime(item.createdAt)}</AppText>
        </View>
        <AppText variant="label" tone="muted" numberOfLines={2}>{item.body}</AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  header: { gap: spacing[2], paddingHorizontal: spacing[4], paddingTop: spacing[4] },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center" },
  under: { position: "absolute", left: 0, bottom: -1, height: 2, backgroundColor: colors.primary },
  loading: { alignItems: "center", justifyContent: "center", gap: spacing[3], padding: spacing[6] },
  stateWrap: { paddingHorizontal: spacing[4], paddingTop: spacing[5] },
  list: { flex: 1 },
  listContent: { paddingHorizontal: spacing[4], paddingBottom: spacing[10] },
  day: { paddingTop: spacing[4], paddingBottom: spacing[1] },
  row: { minHeight: 80, flexDirection: "row", gap: spacing[3] },
  marked: { backgroundColor: colors.brand[50] },
  rail: { width: 40, alignItems: "center", paddingTop: spacing[3] },
  line: { position: "absolute", left: 19, width: 2, backgroundColor: colors.brand[200] },
  lineUp: { top: 0, height: spacing[3] },
  lineDown: { top: spacing[3] + 40, bottom: 0 },
  mark: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  markNew: { borderColor: colors.primary, backgroundColor: colors.primary },
  words: { flex: 1, minWidth: 0, gap: 2, paddingVertical: spacing[3] },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  sheet: { gap: spacing[3] }
});
