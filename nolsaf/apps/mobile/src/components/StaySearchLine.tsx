import { CalendarDays, Check, ChevronRight, MapPin, Search, SlidersHorizontal, X } from "lucide-react-native";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

type Props = {
  open: boolean;
  onOpen: () => void;
  /** Leaves typing; the parent turns the words into choices. */
  onDone: () => void;
  query: string;
  onQuery: (text: string) => void;
  /** What is being looked at: "3-bedroom homes in Arusha". */
  title: string;
  detail: string;
  region: string;
  date: string;
  onRegion: () => void;
  onDate: () => void;
  filterCount: number;
  onFilters: () => void;
};

/** One line that says what the page shows. Touched, it becomes the search with its place and day. */
export function StaySearchLine({ open, onOpen, onDone, query, onQuery, title, detail, region, date, onRegion, onDate, filterCount, onFilters }: Props) {
  return (
    <View style={styles.box}>
      <View style={styles.line}>
        <Search color={colors.primary} size={19} />
        {open ? (
          <TextInput
            autoFocus
            accessibilityLabel="Search by place, stay name or size"
            placeholder="3 bedroom in Dar es Salaam"
            placeholderTextColor={colors.softText}
            value={query}
            onChangeText={onQuery}
            returnKeyType="search"
            onSubmitEditing={onDone}
            autoCorrect={false}
            style={styles.input}
          />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`} accessibilityHint="Opens the search" onPress={onOpen} style={styles.words}>
            <AppText variant="bodySmall" weight="semiBold" numberOfLines={1}>{title}</AppText>
            <AppText variant="caption" tone="muted" numberOfLines={1}>{detail}</AppText>
          </Pressable>
        )}
        {open && query ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear the words" onPress={() => onQuery("")} hitSlop={6} style={styles.clear}>
            <X color={colors.mutedText} size={16} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? "Done" : filterCount ? `Filters, ${filterCount} on` : "Filters"}
          onPress={open ? onDone : onFilters}
          hitSlop={4}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          {open ? <Check color={colors.white} size={19} /> : <SlidersHorizontal color={colors.white} size={18} />}
        </Pressable>
      </View>
      {open ? (
        <View style={styles.choices}>
          <Choice Icon={MapPin} name="Where" value={region || "Anywhere"} onPress={onRegion} />
          <Choice Icon={CalendarDays} name="Your dates" value={date} onPress={onDate} last />
        </View>
      ) : null}
    </View>
  );
}

function Choice({ Icon, name, value, onPress, last }: { Icon: typeof MapPin; name: string; value: string; onPress: () => void; last?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${value}`} onPress={onPress} style={({ pressed }) => [styles.choice, !last && styles.choiceLine, pressed && styles.choicePressed]}>
      <Icon color={colors.primary} size={17} />
      <AppText variant="label" tone="muted">{name}</AppText>
      <AppText variant="label" weight="semiBold" numberOfLines={1} style={styles.value}>{value}</AppText>
      <ChevronRight color={colors.softText} size={15} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 10, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.card, overflow: "hidden" },
  line: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: spacing[3], paddingRight: spacing[2] },
  words: { flex: 1, minWidth: 0, minHeight: 54, justifyContent: "center" },
  input: { flex: 1, minWidth: 0, minHeight: 54, fontSize: 14, fontFamily: fonts.regular, color: colors.ink },
  clear: { width: 32, height: 40, alignItems: "center", justifyContent: "center" },
  button: { width: 40, height: 40, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  buttonPressed: { backgroundColor: colors.primaryDark },
  choices: { borderTopWidth: 1, borderColor: colors.brand[100] },
  choice: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: spacing[3] },
  choiceLine: { borderBottomWidth: 1, borderColor: colors.brand[50] },
  choicePressed: { opacity: 0.6 },
  value: { flex: 1, minWidth: 0, textAlign: "right" }
});
