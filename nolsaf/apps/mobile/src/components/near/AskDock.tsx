import { ArrowRight, BedDouble, CalendarRange, Moon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { type NearAsk } from "../../near/nearPlace";
import { colors, radius } from "../../theme";
import { AppText } from "../AppText";
import { AskRow, Choose, type Option, SIZES } from "./Choose";

const PAY: Array<Option<NearAsk["per"]>> = [{ key: "night", name: "Night" }, { key: "month", name: "Month" }];

/** Bedrooms and how they pay, asked as on the request page, and the request itself closing the same card. */
export function AskDock({ ask, onAsk, onFind }: { ask: NearAsk; onAsk: (next: NearAsk) => void; onFind: () => void }) {
  const size = SIZES.find(({ key }) => key === ask.size) ?? SIZES[0];
  return (
    <View style={styles.dock}>
      <View style={styles.first}><AskRow tight Icon={BedDouble} name="Bedrooms"><Choose label="Bedrooms" options={SIZES} value={size.key} onChoose={(key) => onAsk({ ...ask, size: key })} /></AskRow></View>
      <AskRow tight Icon={ask.per === "month" ? CalendarRange : Moon} name="Pay by"><Choose label="Pay by" options={PAY} value={ask.per} onChoose={(per) => onAsk({ ...ask, per })} /></AskRow>
      <Pressable accessibilityRole="button" accessibilityLabel={`Find one for me, by the ${ask.per}, ${size.label}`} onPress={onFind} style={({ pressed }) => [styles.find, pressed && styles.pressed]}>
        <AppText variant="bodySmall" weight="bold" tone="inverse" numberOfLines={1} maxFontSizeMultiplier={1.2}>Find one for me</AppText>
        <ArrowRight color={colors.white} size={18} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  first: { marginTop: -1 },
  find: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.primary },
  pressed: { opacity: 0.85 }
});
