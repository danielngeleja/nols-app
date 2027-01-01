import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronRight } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { AppText, PageLoading, SafeScreen, ScreenHeader } from "../components";
import { LoadProblem } from "../components/LoadProblem";
import type { RootStackParamList } from "../navigation/types";
import { findClause, heldPolicies, heldWords, loadPolicyWords, opensMatter, partName, type PolicyLine } from "../policies";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "PolicyPart">;

/** One part of a policy in the website's own words. A clause opened from the short version is found and marked. */
export function PolicyPartScreen({ navigation, route }: Props) {
  const { policy, part: partId, clause } = route.params;
  const [words, setWords] = useState(() => heldWords(policy));
  const [loading, setLoading] = useState(!words);
  const scroll = useRef<ScrollView>(null), cardTop = useRef<number | null>(null), markTop = useRef<number | null>(null), went = useRef("");

  const load = useCallback(() => {
    setLoading(true);
    loadPolicyWords(policy).then(setWords, () => undefined).finally(() => setLoading(false));
  }, [policy]);
  useEffect(() => { if (!heldWords(policy)) load(); }, [load, policy]);

  const mark = useMemo(() => (words && clause ? findClause(words.parts, clause) : null), [clause, words]);
  const shown = partId ?? mark?.part.id;
  const parts = words?.parts ?? [], at = parts.findIndex((one) => one.id === shown), part = parts[at], next = at < 0 ? undefined : parts[at + 1];
  const marked = mark?.part.id === shown ? mark : null;

  // Both heights are known only once the page is laid out, in either order.
  const goToMark = () => {
    if (!clause || went.current === clause || cardTop.current === null || markTop.current === null) return;
    went.current = clause;
    scroll.current?.scrollTo({ y: Math.max(0, cardTop.current + markTop.current - 20), animated: false });
  };
  const line = (one: PolicyLine, i: number) => <Line key={i} line={one} first={!i || i === marked?.from} />;
  const title = heldPolicies()?.policies.find((one) => one.key === policy)?.title;

  return (
    <SafeScreen contentStyle={styles.screen} scrollRef={scroll}>
      <ScreenHeader title={part ? partName(part) : "Policy"} subtitle={part ? [title, `${at + 1} of ${parts.length}`].filter(Boolean).join(", ") : undefined} onBack={() => navigation.goBack()} />
      {part ? (
        <>
          <View style={styles.card} onLayout={({ nativeEvent }) => { cardTop.current = nativeEvent.layout.y; goToMark(); }}>
            {marked ? (
              <>
                {part.lines.slice(0, marked.from).map(line)}
                <View style={styles.mark} onLayout={({ nativeEvent }) => { markTop.current = nativeEvent.layout.y; goToMark(); }}>{part.lines.slice(marked.from, marked.to).map((one, i) => line(one, i + marked.from))}</View>
                {part.lines.slice(marked.to).map((one, i) => line(one, i + marked.to))}
              </>
            ) : part.lines.map(line)}
          </View>
          {next ? (
            <Pressable accessibilityRole="button" onPress={() => { navigation.setParams({ part: next.id, clause: undefined }); scroll.current?.scrollTo({ y: 0, animated: false }); }} style={({ pressed }) => [styles.next, pressed && styles.pressed]}>
              <View style={styles.flex}><AppText variant="label" tone="muted">Next</AppText><AppText variant="body" weight="bold" tone="primary">{partName(next)}</AppText></View>
              <ChevronRight color={colors.primary} size={20} />
            </Pressable>
          ) : null}
        </>
      ) : loading ? <PageLoading label="Loading this policy" /> : <LoadProblem what="This part" onRetry={load} />}
    </SafeScreen>
  );
}

function Line({ line, first }: { line: PolicyLine; first: boolean }) {
  if (line.kind === "list") {
    return <View style={styles.list}>{line.items.map((item, i) => <View key={i} style={styles.item}><AppText variant="bodySmall" weight="bold" tone="primary" style={styles.letter}>{item.mark}.</AppText><AppText variant="bodySmall" style={[styles.flex, styles.read]}>{item.text}</AppText></View>)}</View>;
  }
  const matter = opensMatter(line);
  const num = line.num ? <AppText variant="label" weight="bold" tone="primary">{line.num}  </AppText> : null;
  if (line.kind === "head") return <AppText accessibilityRole="header" variant={matter ? "body" : "bodySmall"} weight="bold" style={[styles.head, matter && !first && styles.matter]}>{num}{line.text}</AppText>;
  if (line.kind === "clause") return <AppText variant="bodySmall" style={[styles.read, matter && !first && styles.matter]}>{num}{line.lead ? <AppText variant="bodySmall" weight="bold">{line.lead} </AppText> : null}{line.text}</AppText>;
  if (line.kind === "text") return <AppText variant="bodySmall" style={styles.read}>{line.text}</AppText>;
  return <View style={[styles.aside, line.kind === "note" && styles.note]}><AppText variant="bodySmall" tone={line.kind === "example" ? "muted" : undefined} style={styles.read}>{line.text}</AppText></View>;
}

const styles = StyleSheet.create({
  screen: { gap: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  card: { gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white, padding: 16 },
  mark: { gap: 10, marginHorizontal: -8, borderRadius: radius.sm, backgroundColor: "#dff3ec", padding: 8 },
  read: { lineHeight: 22 },
  head: { marginTop: 2 },
  matter: { marginTop: 10, borderTopWidth: 1, borderColor: "#dfebe7", paddingTop: 14 },
  list: { gap: 6 },
  item: { flexDirection: "row", gap: 4 },
  letter: { width: 22, lineHeight: 22 },
  aside: { borderRadius: radius.sm, backgroundColor: "#f0f7f4", paddingHorizontal: 12, paddingVertical: 9 },
  note: { backgroundColor: colors.warningSurface },
  next: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 10, borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white, paddingHorizontal: 16, paddingVertical: 10 },
  pressed: { backgroundColor: "#eef8f5" }
});
