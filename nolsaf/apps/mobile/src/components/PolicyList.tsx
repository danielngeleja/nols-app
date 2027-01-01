import { BadgeCheck, CalendarX2, Cookie, FileText, Handshake, ShieldCheck, WalletCards, type LucideIcon } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { PolicyFeed, fetchPolicies, heldPolicies, isRecentlyUpdated, loadSavedPolicies, shortPolicyDate } from "../policies";
import { spacing } from "../theme";
import { PageLoading } from "./PageLoading";
import { PolicyNews } from "./PolicyNews";
import { StopList } from "./StopList";

const ICONS: Record<string, LucideIcon> = { cancellation: CalendarX2, terms: Handshake, privacy: ShieldCheck, verification: BadgeCheck, cookies: Cookie, disbursement: WalletCards };

/** The policies on one line, each named by what a guest would ask. They come live from the website. */
export function PolicyList({ onOpen }: { onOpen: (policy: string) => void }) {
  const [feed, setFeed] = useState<PolicyFeed | null>(heldPolicies);
  const [checking, setChecking] = useState(true);

  const load = useCallback(async () => {
    setChecking(true);
    const saved = await loadSavedPolicies();
    setFeed((now) => now ?? saved);
    try {
      setFeed(await fetchPolicies());
    } catch {
      // What this phone has stays on the page, and the line above it says so.
      setFeed((now) => (now?.source === "live" ? { ...now, source: "saved" } : now));
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (!feed) return <PageLoading label="Loading policies" />;
  return (
    <View style={styles.page}>
      <PolicyNews state={checking ? "checking" : feed.source} onRetry={load} />
      <StopList onOpen={onOpen} items={feed.policies.map((policy) => {
        const fresh = isRecentlyUpdated(policy), date = shortPolicyDate(policy);
        return { key: policy.key, Icon: ICONS[policy.key] ?? FileText, title: policy.ask, text: policy.title, note: date && (fresh ? `Changed ${date}` : date), fresh };
      })} />
    </View>
  );
}

const styles = StyleSheet.create({ page: { gap: spacing[3] } });
