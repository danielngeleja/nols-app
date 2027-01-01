import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { ChevronRight, Flag, Map as MapIcon } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { RootStackParamList } from "../../navigation/types";
import { lastAsk, type NearAsk, type NearDates, SPOT_NAME } from "../../near/nearPlace";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";

/** For visitors who know the place they come for, not our regions. The place asked about last is one touch away. */
export function NewHere({ monthly, dates }: { monthly?: boolean; dates?: NearDates }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [last, setLast] = useState<NearAsk | null>(null);
  useFocusEffect(useCallback(() => { let here = true; void lastAsk().then((ask) => { if (here) setLast(ask); }); return () => { here = false; }; }, []));
  const per = monthly ? "month" as const : "night" as const, name = last && (last.place.short ?? (last.place.name === SPOT_NAME ? "My spot" : last.place.name));
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="New to Tanzania? Show us where you are going" onPress={() => navigation.navigate("PlaceFinder", { per, dates })} style={({ pressed }) => [styles.ask, pressed && styles.pressed]}>
        <View style={styles.mark}><MapIcon color={colors.white} size={17} /></View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>New to Tanzania?</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{last ? "Show us where" : "Show us where you are going"}</AppText>
        </View>
        {last ? null : <ChevronRight color={colors.primary} size={18} />}
      </Pressable>
      {last ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${last.place.name}. See the stays near it again`} onPress={() => navigation.navigate("NearStays", { ask: { ...last, per }, dates })} style={({ pressed }) => [styles.last, pressed && styles.pressed]}>
          <Flag color="#063f3a" fill="#063f3a" size={13} />
          <AppText variant="label" weight="bold" tone="primary" numberOfLines={1} style={styles.shrink}>{name}</AppText>
          <ChevronRight color={colors.primary} size={15} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  row: { flexDirection: "row", overflow: "hidden", borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: "#eef8f5" },
  ask: { flex: 1, minWidth: 0, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 7 },
  mark: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  last: { maxWidth: "38%", flexDirection: "row", alignItems: "center", gap: 5, paddingLeft: spacing[3], paddingRight: 7, borderLeftWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white }
});
