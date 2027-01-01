import { CalendarX2, CarFront, ChevronRight, House, KeyRound, Mountain, UserRound, Wallet, type LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { ASKED_MOST, HELP_TOPICS, findHelp, type HelpTopic } from "../help/topics";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { StopList } from "./StopList";
import { TalkToUs } from "./TalkToUs";

const ICONS: Record<HelpTopic["key"], LucideIcon> = { booking: House, paying: Wallet, arriving: KeyRound, changing: CalendarX2, rides: CarFront, tours: Mountain, account: UserRound };
const TOPICS = HELP_TOPICS.map((topic) => ({ key: topic.key, Icon: ICONS[topic.key], title: topic.title, text: topic.text }));

/** What most people ask, then every topic in the order of a trip, then a person. */
export function HelpHome({ onOpen, onTalk }: { onOpen: (topic: string, question?: string) => void; onTalk: () => void }) {
  return (
    <View style={styles.page}>
      <View style={styles.most}>
        <AppText accessibilityRole="header" variant="label" weight="bold" tone="primary" style={styles.head}>Asked most</AppText>
        {ASKED_MOST.map((path, i) => {
          const found = findHelp(path);
          return found ? (
            <Pressable key={path} accessibilityRole="button" onPress={() => onOpen(found.topic.key, found.question.key)} style={({ pressed }) => [styles.ask, i > 0 && styles.ruled, pressed && styles.pressed]}>
              <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{found.question.ask}</AppText>
              <ChevronRight color={colors.primary} size={17} />
            </Pressable>
          ) : null;
        })}
      </View>
      <StopList items={TOPICS} onOpen={(key) => onOpen(key)} />
      <TalkToUs onPress={onTalk} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing[4] },
  flex: { flex: 1, minWidth: 0 },
  most: { overflow: "hidden", borderRadius: radius.md, backgroundColor: "#e4f4ef" },
  head: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2 },
  ask: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, marginLeft: 16, paddingRight: 14, paddingVertical: 8 },
  ruled: { borderTopWidth: 1, borderColor: "#c9e3da" },
  pressed: { opacity: 0.6 }
});
