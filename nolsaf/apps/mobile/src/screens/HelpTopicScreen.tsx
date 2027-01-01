import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, SafeScreen, ScreenHeader } from "../components";
import { TalkToUs } from "../components/TalkToUs";
import { HELP_TOPICS, type HelpPlace } from "../help/topics";
import type { RootStackParamList } from "../navigation/types";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "HelpTopic">;

/** One topic: its questions on a line, one answer open at a time, each with the button that solves it. */
export function HelpTopicScreen({ navigation, route }: Props) {
  const topic = HELP_TOPICS.find((one) => one.key === route.params.topic) ?? HELP_TOPICS[0];
  const [open, setOpen] = useState<string | null>(route.params.question ?? topic.questions[0].key);
  // `HelpPlace` already holds each page together with what it needs.
  const go = ({ screen, params }: HelpPlace) => (navigation.navigate as (screen: string, params?: object) => void)(screen, params);

  return (
    <SafeScreen contentStyle={styles.screen}>
      <ScreenHeader title={topic.title} onBack={() => navigation.goBack()} />
      <View style={styles.card}>
        {topic.questions.map(({ key, ask, answer, button, to }, i) => {
          const shown = open === key, Arrow = shown ? ChevronUp : ChevronDown, last = i === topic.questions.length - 1;
          return (
            <View key={key} style={[styles.row, shown && styles.shown]}>
              <View style={styles.rail}>
                <View style={[styles.road, !i && styles.roadFirst, last && styles.roadLast]} />
                <View style={[styles.dot, shown && styles.dotOn]} />
              </View>
              <View style={[styles.words, i > 0 && styles.ruled]}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: shown }} onPress={() => setOpen(shown ? null : key)} style={styles.ask}>
                  <AppText variant="body" weight={shown ? "bold" : "semiBold"} style={styles.flex}>{ask}</AppText>
                  <Arrow color={colors.primary} size={18} />
                </Pressable>
                {shown ? (
                  <View style={styles.answer}>
                    <AppText variant="bodySmall" tone="muted" style={styles.read}>{answer}</AppText>
                    <Pressable accessibilityRole="button" onPress={() => go(to)} style={({ pressed }) => [styles.go, pressed && styles.goPressed]}>
                      <AppText variant="bodySmall" weight="bold" tone="inverse" style={styles.shrink}>{button}</AppText>
                      <ArrowRight color={colors.white} size={16} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
      <TalkToUs onPress={() => navigation.navigate("AccountResources", { mode: "support" })} />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  screen: { gap: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  row: { flexDirection: "row", paddingLeft: 12 },
  shown: { backgroundColor: "#f3faf7" },
  rail: { width: 20, alignItems: "center" },
  road: { position: "absolute", top: 0, bottom: 0, width: 2, backgroundColor: "#b9dace" },
  roadFirst: { top: 28 },
  roadLast: { bottom: undefined, height: 28 },
  dot: { width: 12, height: 12, marginTop: 22, borderRadius: 6, borderWidth: 2.5, borderColor: colors.primary, backgroundColor: colors.white },
  dotOn: { backgroundColor: colors.primary },
  words: { flex: 1, minWidth: 0, marginLeft: 10, paddingRight: 14 },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  ask: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
  answer: { gap: 12, paddingBottom: 16 },
  read: { lineHeight: 21 },
  go: { alignSelf: "flex-start", minHeight: 42, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.full, backgroundColor: colors.primary },
  goPressed: { backgroundColor: colors.primaryDark }
});
