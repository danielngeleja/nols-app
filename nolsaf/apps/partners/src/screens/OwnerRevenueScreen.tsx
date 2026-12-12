import {
  AppButton,
  AppText,
  StateView,
  colors,
  spacing
} from "@nolsaf/native-ui";
import { ArrowDownLeft, ArrowUpDown, ChevronRight, Clock3, FileText, ReceiptText, RefreshCw, Search } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import {
  OwnerRevenueInvoice,
  OwnerRevenueSegment,
  OwnerRevenueStats,
  bookingCode,
  fetchOwnerRevenueInvoices,
  fetchOwnerRevenueStats,
  formatPayoutDocumentDate,
  formatTzs,
  invoicePayout,
  invoiceSearchText,
  invoicePresentation,
  propertyTitle
} from "../ownerRevenue";
import { PayoutDocumentViewer, type PayoutDocument } from "./OwnerPayoutDocuments";
import { invoiceStatusColors } from "./OwnerPayoutDocumentView";

type OwnerRevenueScreenProps = {
  initialSegment?: OwnerRevenueSegment;
};

const SEGMENTS: Array<{ key: OwnerRevenueSegment; label: string; helper: string; dot: string }> = [
  { key: "all", label: "All", helper: "Revenue ledger", dot: "#94a3b8" },
  { key: "requested", label: "Requested", helper: "Awaiting review", dot: "#f59e0b" },
  { key: "paid", label: "Paid", helper: "Disbursed", dot: "#10b981" },
  { key: "rejected", label: "Rejected", helper: "Needs action", dot: "#f43f5e" }
];

const EMPTY_STATS: OwnerRevenueStats = {
  totalRevenue: 0,
  paidRevenue: 0,
  pendingRevenue: 0,
  totalInvoices: 0,
  paidInvoices: 0,
  pendingInvoices: 0
};

export function OwnerRevenueScreen({ initialSegment = "all" }: OwnerRevenueScreenProps) {
  const { token } = useAuth();
  const [segment, setSegment] = useState<OwnerRevenueSegment>(initialSegment);
  const requestId = useRef(0);
  const [counts, setCounts] = useState<Record<OwnerRevenueSegment, number> | null>(null);
  const [stats, setStats] = useState<OwnerRevenueStats>(EMPTY_STATS);
  const [invoices, setInvoices] = useState<OwnerRevenueInvoice[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [document, setDocument] = useState<PayoutDocument | null>(null);
  const [sortKey, setSortKey] = useState<"date_desc" | "date_asc" | "amount_desc" | "amount_asc">("date_desc");
  const [showSort, setShowSort] = useState(false);

  useEffect(() => {
    setSegment(initialSegment);
  }, [initialSegment]);

  const load = async (nextSegment = segment, silent = false) => {
    const request = ++requestId.current;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    setCounts(null);
    try {
      const [invoiceRes, nextStats, requestedStats, rejectedStats] = await Promise.all([
        fetchOwnerRevenueInvoices({ token, segment: nextSegment }),
        fetchOwnerRevenueStats({ token, segment: "all" }),
        fetchOwnerRevenueStats({ token, segment: "requested" }),
        fetchOwnerRevenueStats({ token, segment: "rejected" })
      ]);
      if (request !== requestId.current) return;
      setCounts({ all: nextStats.totalInvoices, paid: nextStats.paidInvoices, requested: requestedStats.totalInvoices, rejected: rejectedStats.totalInvoices });
      setInvoices(invoiceRes.items || []);
      setHasMore(Boolean(invoiceRes.hasMore));
      setNextBeforeId(invoiceRes.nextBeforeId ?? null);
      setStats(nextStats);
    } catch (err) {
      if (request !== requestId.current) return;
      setCounts(null);
      setInvoices([]);
      setHasMore(false);
      setNextBeforeId(null);
      setStats(EMPTY_STATS);
      setError(err instanceof Error ? err.message : "Could not load owner revenue.");
    } finally {
      if (request === requestId.current) {
      setLoading(false);
      setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void load(segment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segment, token]);

  const loadMore = async () => {
    if (!hasMore || loadingMore) return;
    const request = requestId.current;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetchOwnerRevenueInvoices({ token, segment, beforeId: nextBeforeId });
      if (request !== requestId.current) return;
      setInvoices((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = prev.slice();
        (res.items || []).forEach((item) => {
          if (!seen.has(item.id)) merged.push(item);
        });
        return merged;
      });
      setHasMore(Boolean(res.hasMore));
      setNextBeforeId(res.nextBeforeId ?? null);
    } catch (err) {
      if (request === requestId.current) setError(err instanceof Error ? err.message : "Could not load more invoices.");
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = invoices.slice();

    list.sort((a, b) => {
      if (sortKey === "date_desc") return new Date(String(b.issuedAt ?? "")).getTime() - new Date(String(a.issuedAt ?? "")).getTime();
      if (sortKey === "date_asc")  return new Date(String(a.issuedAt ?? "")).getTime() - new Date(String(b.issuedAt ?? "")).getTime();
      if (sortKey === "amount_desc") return invoicePayout(b) - invoicePayout(a);
      if (sortKey === "amount_asc")  return invoicePayout(a) - invoicePayout(b);
      return 0;
    });

    if (!q) return list;
    return list.filter((invoice) => invoiceSearchText(invoice).includes(q));
  }, [invoices, query, sortKey]);

  const summary = useMemo(() => {
    const shownValue = filtered.reduce((sum, item) => sum + invoicePayout(item), 0);
    return { count: filtered.length, shownValue };
  }, [filtered]);

  return (
    <View style={styles.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View style={styles.pageHeader}>
          <View style={styles.headerCopy}>
            <AppText variant="titleSm" weight="bold" style={styles.pageTitle} accessibilityRole="header">Revenue</AppText>
            <AppText variant="bodySmall" tone="muted">Your earnings, invoice by invoice</AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh revenue" accessibilityState={{ disabled: loading || refreshing }}
            disabled={loading || refreshing} onPress={() => void load(segment, true)}
            style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}>
            {refreshing ? <ActivityIndicator size="small" color={colors.primary} /> : <RefreshCw size={18} color={colors.primary} />}
          </Pressable>
        </View>

        <View style={styles.hero}>
          <View style={styles.heroHeading}>
            <View style={styles.heroEyebrow}><ReceiptText size={16} color={colors.onHeroSoft} /><AppText variant="caption" style={styles.heroLabel}>TOTAL OWNER REVENUE</AppText></View>
            <AppText variant="caption" style={styles.heroCount}>{counts ? `${stats.totalInvoices} invoices` : loading || refreshing ? "Loading…" : "Unavailable"}</AppText>
          </View>
          <AppText variant="display" weight="bold" tone="inverse" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.heroValue}>{counts ? formatTzs(stats.totalRevenue) : "—"}</AppText>
          <AppText variant="caption" style={styles.heroCount}>Across all invoices</AppText>
          <View style={styles.heroStatRow}>
            <View style={styles.heroStatItem}>
              <View style={styles.statHeading}><ArrowDownLeft size={14} color={colors.onHeroSoft} /><AppText variant="caption" style={styles.heroStatLabel}>Disbursed</AppText></View>
              <AppText variant="bodySmall" weight="semiBold" tone="inverse" numberOfLines={1} adjustsFontSizeToFit>{counts ? formatTzs(stats.paidRevenue) : "—"}</AppText>
              <AppText variant="caption" style={styles.heroStatMeta}>{counts ? `${stats.paidInvoices} paid invoices` : ""}</AppText>
            </View>
            <View style={styles.heroStatDivider} />
            <View style={styles.heroStatItem}>
              <View style={styles.statHeading}><Clock3 size={14} color={colors.onHeroSoft} /><AppText variant="caption" style={styles.heroStatLabel}>Pending</AppText></View>
              <AppText variant="bodySmall" weight="semiBold" tone="inverse" numberOfLines={1} adjustsFontSizeToFit>{counts ? formatTzs(stats.pendingRevenue) : "—"}</AppText>
              <AppText variant="caption" style={styles.heroStatMeta}>{counts ? `${stats.pendingInvoices} pending invoices` : ""}</AppText>
            </View>
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentList}>
          {SEGMENTS.map(item => {
            const active = segment === item.key;
            return <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`${item.label} invoices`} accessibilityState={{ selected: active }} onPress={() => { if (loadingMore) return; setSegment(item.key); }} style={({ pressed }) => [styles.segmentChip, active && styles.segmentChipActive, pressed && styles.pressed]}>
              <AppText variant="bodySmall" weight={active ? "bold" : "medium"} tone={active ? "primary" : "muted"}>{item.label}</AppText>
              <AppText variant="caption" weight="semiBold" style={active ? styles.segmentCountActive : styles.segmentCount}>{counts?.[item.key] ?? "—"}</AppText>
            </Pressable>;
          })}
        </ScrollView>

        <View style={styles.searchRow}>
          <View style={styles.searchBar}>
            <Search size={16} color={colors.softText} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search invoices or properties"
              accessibilityLabel="Search invoices"
              autoCapitalize="none"
              placeholderTextColor={colors.softText}
              style={styles.searchInput}
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
          </View>
          <Pressable
            onPress={() => setShowSort((v) => !v)}
            style={({ pressed }) => [styles.sortToggleBtn, showSort && styles.sortToggleBtnActive, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Sort options"
            accessibilityState={{ expanded: showSort }}
          >
            <ArrowUpDown size={16} color={showSort ? colors.white : colors.primaryDeep} />
            {sortKey !== "date_desc" && !showSort ? <View style={styles.sortActiveDot} /> : null}
          </Pressable>
        </View>

        {showSort ? (
          <View style={styles.sortRow}>
            {([
              { key: "date_desc",   label: "Newest" },
              { key: "date_asc",    label: "Oldest" },
              { key: "amount_desc", label: "Highest" },
              { key: "amount_asc",  label: "Lowest" }
            ] as const).map((opt) => {
              const active = sortKey === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => { setSortKey(opt.key); setShowSort(false); }}
                  style={({ pressed }) => [styles.sortChip, active && styles.sortChipActive, pressed && styles.pressed]}
                >
                  <AppText variant="caption" weight="bold" style={active ? styles.sortChipTextActive : styles.sortChipText}>
                    {opt.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={styles.ledgerHeader}>
          <View>
            <AppText variant="bodySmall" weight="bold">
              {loading ? "Loading invoices…" : counts ? `${summary.count} ${query ? "matching" : "loaded"} invoice${summary.count === 1 ? "" : "s"}${hasMore ? " · more available" : ""}` : "Invoices unavailable"}
            </AppText>
            <AppText variant="caption" tone="muted">
              {counts && !loading ? `${formatTzs(summary.shownValue)} in this view` : ""}
            </AppText>
          </View>
          {refreshing ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <AppText variant="bodySmall" tone="danger">
              {error}
            </AppText>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={colors.primary} />
            <AppText variant="bodySmall" tone="muted">
              Loading owner revenue
            </AppText>
          </View>
        ) : error && !counts ? (
          <StateView title="Revenue is unavailable" message="Please try loading your invoices again." actionLabel="Retry" onAction={() => load(segment, true)} />
        ) : filtered.length === 0 ? (
          <StateView title="No invoices found" message="Try another segment or refresh to pull the latest owner revenue activity." actionLabel="Refresh" onAction={() => load(segment, true)} />
        ) : (
          <View style={styles.list}>
            {filtered.map((invoice) => (
              <InvoiceCard key={`${segment}-${invoice.id}`} invoice={invoice} onOpen={(item, receipt) => setDocument({ invoice: item, receipt })} />
            ))}
          </View>
        )}

        {hasMore && !loading ? (
          <AppButton title={loadingMore ? "Loading..." : "Load more"} variant="secondary" loading={loadingMore} onPress={loadMore} />
        ) : null}
      </ScrollView>
      {token && document ? <PayoutDocumentViewer token={token} document={document} onClose={() => setDocument(null)} /> : null}
    </View>
  );
}

function InvoiceCard({ invoice, onOpen }: { invoice: OwnerRevenueInvoice; onOpen: (invoice: OwnerRevenueInvoice, receipt?: boolean) => void }) {
  const status = String(invoice.status || "").toUpperCase();
  const isPaid = status === "PAID";
  const state = invoicePresentation(status);
  const tone = invoiceStatusColors[state.tone];
  const date = formatPayoutDocumentDate(isPaid ? invoice.paidAt : invoice.issuedAt, false);
  return <View style={styles.invoiceRow}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${invoice.invoiceNumber || `invoice ${invoice.id}`}`} onPress={() => onOpen(invoice)} style={({ pressed }) => [styles.invoiceMain, pressed && styles.pressed]}>
      <View style={styles.invoiceTop}>
        <View style={styles.invoiceIdentity}>
          <AppText variant="caption" tone="muted" numberOfLines={1}>{invoice.invoiceNumber || `Invoice #${invoice.id}`}</AppText>
          <AppText variant="bodySmall" weight="semiBold" numberOfLines={2}>{propertyTitle(invoice)}</AppText>
        </View>
        <ChevronRight size={16} color={colors.softText} />
      </View>
      <View style={styles.invoiceAmounts}>
        <AppText variant="titleSm" weight="bold" style={styles.amountText}>{formatTzs(invoicePayout(invoice))}</AppText>
        <View style={[styles.invoiceStatus, { backgroundColor: tone.fill }]}><View style={[styles.statusDot, { backgroundColor: tone.text }]} /><AppText variant="caption" weight="semiBold" style={{ color: tone.text }}>{state.label}</AppText></View>
      </View>
      <AppText variant="caption" tone="muted">{bookingCode(invoice)}{date ? ` · ${isPaid ? "Paid" : "Issued"} ${date}` : ""}</AppText>
    </Pressable>
    {isPaid ? <Pressable accessibilityRole="button" accessibilityLabel={`View receipt for ${invoice.invoiceNumber || invoice.id}`} onPress={() => onOpen(invoice, true)} style={({ pressed }) => [styles.receiptLink, pressed && styles.pressed]}>
      <ReceiptText size={14} color={colors.primary} /><AppText variant="caption" weight="semiBold" tone="primary">View receipt</AppText>
      {invoice.receiptNumber ? <AppText variant="caption" tone="muted" numberOfLines={1} style={styles.receiptReference}>{invoice.receiptNumber}</AppText> : null}
    </Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing[4], paddingBottom: spacing[8], gap: spacing[4] },
  pageHeader: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingTop: spacing[2] },
  headerCopy: { flex: 1, minWidth: 0, gap: 3 },
  pageTitle: { fontSize: 27, lineHeight: 33, letterSpacing: -0.7, color: colors.ink },
  refreshButton: { width: 44, height: 44, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  hero: { borderRadius: 10, backgroundColor: "#031f1b", padding: spacing[4], gap: spacing[2] },
  heroHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  heroEyebrow: { flexDirection: "row", alignItems: "center", gap: 7 },
  heroLabel: { color: colors.onHeroSoft, fontSize: 10, letterSpacing: 1 },
  heroCount: { color: "rgba(255,255,255,0.6)", fontSize: 11 },
  heroValue: { fontSize: 34, lineHeight: 44, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  heroStatRow: { flexDirection: "row", gap: spacing[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.15)", paddingTop: spacing[3], marginTop: spacing[2] },
  heroStatItem: { flex: 1, minWidth: 0, gap: 4 },
  heroStatDivider: { width: StyleSheet.hairlineWidth, backgroundColor: "rgba(255,255,255,0.15)" },
  statHeading: { flexDirection: "row", alignItems: "center", gap: 5 },
  heroStatLabel: { color: colors.onHeroSoft, fontSize: 11 },
  heroStatMeta: { color: "rgba(255,255,255,0.5)", fontSize: 10 },
  segmentList: { gap: spacing[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  segmentChip: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: 6, borderBottomWidth: 2, borderBottomColor: "transparent", paddingHorizontal: 2 },
  segmentChipActive: { borderBottomColor: colors.primary },
  segmentCount: { color: colors.softText, fontSize: 11 },
  segmentCountActive: { color: colors.primary, fontSize: 11 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  searchBar: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing[2], borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.inputBorder, backgroundColor: colors.white, paddingHorizontal: spacing[3], height: 46 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 13, color: colors.ink, paddingVertical: 0 },
  sortToggleBtn: { width: 46, height: 46, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  sortToggleBtnActive: { backgroundColor: colors.primaryDeep, borderColor: colors.primaryDeep },
  sortActiveDot: { position: "absolute", top: 8, right: 8, width: 5, height: 5, borderRadius: 3, backgroundColor: colors.accent.amber },
  ledgerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sortRow: { flexDirection: "row", gap: spacing[2], flexWrap: "wrap" },
  sortChip: { paddingHorizontal: spacing[3], minHeight: 40, justifyContent: "center", borderRadius: 6, backgroundColor: colors.white },
  sortChipActive: { backgroundColor: colors.primaryDeep },
  sortChipText: { color: colors.text, fontSize: 12 },
  sortChipTextActive: { color: colors.white, fontSize: 12 },
  errorBox: { borderRadius: 8, backgroundColor: "#fef2f2", padding: spacing[3] },
  loadingBox: { padding: spacing[6], alignItems: "center", gap: spacing[2] },
  list: { backgroundColor: colors.white, borderRadius: 8, overflow: "hidden" },
  invoiceRow: { padding: spacing[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  invoiceMain: { gap: spacing[2] },
  invoiceTop: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  invoiceIdentity: { flex: 1, minWidth: 0, gap: 4 },
  invoiceAmounts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  amountText: { color: colors.primaryDeep, fontSize: 20, letterSpacing: -0.4 },
  invoiceStatus: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 5 },
  statusDot: { width: 4, height: 4, borderRadius: 2 },
  receiptLink: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, minHeight: 44, marginTop: 4 },
  receiptReference: { flexShrink: 1, fontSize: 10 },
  pressed: { opacity: 0.7 }
});
