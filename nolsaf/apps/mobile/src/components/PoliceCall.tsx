import { Phone } from "lucide-react-native";
import { useState } from "react";
import { Linking, Pressable, StyleSheet } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";

/** One touch opens the phone with the emergency number ready. */
export function PoliceCall({ number }: { number: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`tel:${number}`).catch(() => setFailed(true))} style={styles.call}>
        <Phone size={20} color={colors.white} />
        <AppText variant="body" weight="bold" tone="inverse">{`Call the police ${number}`}</AppText>
      </Pressable>
      {failed ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{`Your phone could not start the call. Dial ${number}.`}</AppText> : null}
    </>
  );
}

const styles = StyleSheet.create({
  call: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], borderRadius: radius.sm, backgroundColor: colors.danger }
});
