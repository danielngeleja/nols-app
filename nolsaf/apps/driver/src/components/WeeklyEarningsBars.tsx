import { AppText, colors } from "@nolsaf/native-ui";
import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { EarningsChartPoint } from "../driver/types";

export function WeeklyEarningsBars({ data }: { data: EarningsChartPoint[] }) {
  const values = useRef<Animated.Value[]>([]);
  if (values.current.length !== data.length) values.current = data.map(() => new Animated.Value(0));

  useEffect(() => {
    const bars = values.current;
    bars.forEach((value) => value.setValue(0));
    const animation = Animated.stagger(65, bars.map((value) => Animated.timing(value, {
      toValue: 1,
      duration: 430,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    })));
    animation.start();
    return () => animation.stop();
  }, [data]);

  if (data.length === 0) return null;
  const max = Math.max(1, ...data.map((point) => point.amount));
  const total = data.reduce((sum, point) => sum + point.amount, 0);

  return <View style={styles.chart}>
    {total === 0 ? <View style={styles.emptyCopy}><AppText variant="bodySmall" weight="bold">Your week starts here</AppText><AppText variant="caption" tone="muted">Paid trips will fill this activity chart.</AppText></View> : null}
    <View style={styles.bars}>
      {data.map((point, index) => {
        const height = total === 0 ? 5 : Math.max(7, Math.round(point.amount / max * 72));
        const isLatest = index === data.length - 1;
        return <View key={`${point.day}-${index}`} style={styles.column}>
          <View style={styles.barSlot}><Animated.View style={[styles.bar, isLatest && styles.barLatest, total === 0 && styles.barEmpty, { height, opacity: values.current[index], transform: [{ translateY: values.current[index].interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]} /></View>
          <AppText variant="caption" weight={isLatest ? "bold" : "regular"} style={[styles.day, isLatest && styles.dayLatest]}>{point.day}</AppText>
        </View>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  chart: { minHeight: 125, justifyContent: "flex-end" },
  emptyCopy: { position: "absolute", left: 0, right: 0, top: 6, alignItems: "center", gap: 3 },
  bars: { flexDirection: "row", alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: "#dce8e5", paddingTop: 9 },
  column: { flex: 1, alignItems: "center" },
  barSlot: { height: 78, width: "100%", justifyContent: "flex-end", alignItems: "center" },
  bar: { width: "52%", maxWidth: 24, borderRadius: 5, backgroundColor: "#a1d9cc" },
  barLatest: { backgroundColor: colors.primary },
  barEmpty: { backgroundColor: "#d7e6e1" },
  day: { textAlign: "center", color: colors.mutedText, fontSize: 10, marginTop: 8, marginBottom: 2 },
  dayLatest: { color: colors.primary }
});
