import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as WebBrowser from "expo-web-browser";
import { Check, ChevronRight, ExternalLink, Minus, X } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { AppText, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { LoadProblem } from "../components/LoadProblem";
import { PolicyNews } from "../components/PolicyNews";
import { webOrigin } from "../lib/webOrigin";
import type { RootStackParamList } from "../navigation/types";
import { fetchPolicies, findClause, heldPolicies, heldWords, isRecentlyUpdated, loadPolicyWords, loadSavedPolicies, partName, type PolicyPoint, type PolicyWords } from "../policies";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "Policy">;

/** What comes back keeps its own colour everywhere: green all, amber part, red nothing. */
const TONES = { all: [Check, "#15803d"], part: [Minus, "#b45309"], none: [X, "#c81e1e"] } as const;

/** One policy: the short version, where every point opens the clause it stands on, then all its parts. */
export function PolicyScreen({ navigation, route }: Props) {
  const key = route.params.policy;
  const [feed, setFeed] = useState(heldPolicies);
  const [words, setWords] = useState<PolicyWords | null>(() => heldWords(key));
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const saved = await loadSavedPolicies();
    setFeed((now) => now ?? saved);
    const [list, text] = await Promise.allSettled([fetchPolicies(), loadPolicyWords(key)]);
    if (list.status === "fulfilled") setFeed(list.value);
    if (text.status === "fulfilled") setWords(text.value);
    setLoading(false);
  }, [key]);
  useEffect(() => void load(), [load]);

  const policy = feed?.policies.find((one) => one.key === key);
  const openWeb = () => void WebBrowser.openBrowserAsync(`${webOrigin()}${policy?.path ?? ""}`).catch(() => Alert.alert("NoLSAF", "Could not open this page right now."));
  const openClause = (clause: string) => {
    const at = words && findClause(words.parts, clause);
    if (at) navigation.navigate("PolicyPart", { policy: key, part: at.part.id, clause });
  };
  const updated = policy?.lastUpdated || words?.lastUpdated;

  return (
    <SafeScreen contentStyle={styles.screen}>
      <ScreenHeader title={policy?.title ?? "Policy"} subtitle={updated ? `Last updated ${updated}` : undefined} onBack={() => navigation.goBack()} />
      {!policy || (loading && !words) ? <PageLoading label="Loading this policy" /> : (
        <>
          <PolicyNews state={loading ? "checking" : !words ? "basic" : words.saved ? "saved" : "live"} onRetry={load} />

          {policy.points.length ? (
            <View style={styles.card}>
              <View style={styles.top}>
                <AppText accessibilityRole="header" variant="title" weight="extraBold">{policy.ask}</AppText>
                <AppText variant="bodySmall" tone="muted">{policy.summary}</AppText>
              </View>
              {policy.points.map((point, i) => <Point key={point.clause} point={point} first={!i} last={i === policy.points.length - 1} onPress={words ? () => openClause(point.clause) : undefined} />)}
            </View>
          ) : null}

          {isRecentlyUpdated(policy) ? (
            <View style={styles.changed}>
              <AppText accessibilityRole="header" variant="bodySmall" weight="bold" tone="primary">What changed on {policy.lastUpdated}</AppText>
              {policy.latestChanges.map((change) => <AppText key={change} variant="bodySmall">{change}</AppText>)}
            </View>
          ) : null}

          {words ? (
            <View style={styles.full}>
              <View style={styles.fullTop}>
                <AppText accessibilityRole="header" variant="titleSm" weight="bold" style={styles.flex}>The full policy</AppText>
                <AppText variant="label" tone="muted">{words.parts.length} parts</AppText>
              </View>
              <View style={styles.card}>
                {words.parts.map((part, i) => (
                  <Pressable key={part.id} accessibilityRole="button" onPress={() => navigation.navigate("PolicyPart", { policy: key, part: part.id })} style={({ pressed }) => [styles.part, pressed && styles.pressed]}>
                    <AppText variant="label" weight="bold" tone="primary" style={styles.num}>{part.num}</AppText>
                    <View style={[styles.name, i > 0 && styles.ruled]}><AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{partName(part)}</AppText><ChevronRight color={colors.softText} size={16} /></View>
                  </Pressable>
                ))}
              </View>
              <AppText variant="label" tone="muted">The full policy is the one that counts.</AppText>
            </View>
          ) : <View style={styles.card}><LoadProblem what="The full policy" onRetry={load} /></View>}

          <Pressable accessibilityRole="link" hitSlop={8} onPress={openWeb} style={styles.web}><AppText variant="bodySmall" weight="bold" tone="primary">Open it on nolsaf.com</AppText><ExternalLink color={colors.primary} size={15} /></Pressable>
        </>
      )}
    </SafeScreen>
  );
}

function Point({ point, first, last, onPress }: { point: PolicyPoint; first: boolean; last: boolean; onPress?: () => void }) {
  const [Icon, color] = point.tone ? TONES[point.tone] : [null, colors.primary];
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={`${point.big}. ${point.says}`} accessibilityHint={onPress ? `Opens clause ${point.clause}` : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.point, pressed && styles.pressed]}>
      <View style={styles.rail}>
        <View style={[styles.road, first && styles.roadFirst, last && styles.roadLast]} />
        <View style={[styles.stop, Icon ? { backgroundColor: color } : styles.plain]}>{Icon ? <Icon color={colors.white} size={14} strokeWidth={3.2} /> : null}</View>
      </View>
      <View style={styles.says}>
        <AppText variant="titleSm" weight="extraBold" style={{ color: point.tone ? color : colors.ink }}>{point.big}</AppText>
        <AppText variant="bodySmall" tone="muted">{point.says}</AppText>
      </View>
      {onPress ? <View style={styles.clause}><AppText variant="caption" weight="bold" tone="primary">{point.clause}</AppText><ChevronRight color={colors.primary} size={14} /></View> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { gap: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pressed: { backgroundColor: "#eef8f5" },
  top: { gap: 2, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 6 },
  point: { flexDirection: "row", alignItems: "stretch", paddingLeft: 14, paddingRight: 12 },
  rail: { width: 26, alignItems: "center", paddingTop: 11 },
  road: { position: "absolute", top: 0, bottom: 0, width: 2, backgroundColor: "#b9dace" },
  roadFirst: { top: 22 },
  roadLast: { bottom: undefined, height: 22 },
  stop: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  plain: { width: 12, height: 12, marginTop: 6, borderRadius: 6, borderWidth: 2.5, borderColor: colors.primary, backgroundColor: colors.white },
  says: { flex: 1, minWidth: 0, paddingVertical: 10, paddingLeft: 12, paddingRight: 8 },
  clause: { flexDirection: "row", alignItems: "center", gap: 1, alignSelf: "flex-start", paddingTop: 14 },
  changed: { gap: 6, borderRadius: radius.md, backgroundColor: "#e4f4ef", padding: 16 },
  full: { gap: spacing[2] },
  fullTop: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  part: { flexDirection: "row", alignItems: "stretch", paddingLeft: 16 },
  num: { width: 36, alignSelf: "center" },
  name: { flex: 1, minWidth: 0, minHeight: 50, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingRight: 12 },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  web: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }
});
