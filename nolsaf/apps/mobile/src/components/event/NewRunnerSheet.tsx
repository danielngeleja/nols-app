import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { missingFor, NOBODY, readyRunner, type Runner } from "../../events/eventEntry";
import { colors, radius, spacing } from "../../theme";
import { AppButton } from "../AppButton";
import { AppText } from "../AppText";
import { SheetModal, useSheetBottomInset } from "../SheetModal";
import { RunnerFields } from "./RunnerParts";

type Props = { from: string; shirt: string; shirts: string[]; busy: boolean; wrong: string; onSend: (runner: Runner) => void; onClose: () => void };

/** Another person takes the entry. Drawn only while it is open, so it always starts empty. */
export function NewRunnerSheet({ from, shirt, shirts, busy, wrong, onSend, onClose }: Props) {
  const [runner, setRunner] = useState<Runner>({ ...NOBODY, shirt });
  const [checked, setChecked] = useState(false);
  const bottom = useSheetBottomInset(spacing[4]);
  const send = () => { if (missingFor(runner)) setChecked(true); else onSend(readyRunner(runner)); };
  const close = () => { if (!busy) onClose(); };
  return (
    <SheetModal visible onRequestClose={close}>
      <View style={styles.back}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={close} />
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.body, { paddingBottom: bottom }]}>
            <View style={styles.head}>
              <AppText accessibilityRole="header" variant="title" weight="extraBold">Who runs instead?</AppText>
              <AppText variant="bodySmall" tone="muted">They get a new code. The ticket of {from} stops working.</AppText>
            </View>
            <RunnerFields runner={runner} shirts={shirts} missing={checked ? missingFor(runner) : null} onChange={(change) => setRunner((now) => ({ ...now, ...change }))} />
            {wrong ? <AppText accessibilityRole="alert" variant="bodySmall" weight="semiBold" tone="danger">{wrong}</AppText> : null}
            <AppButton title="Change the runner" loading={busy} onPress={send} />
            <AppButton title="Not now" variant="ghost" disabled={busy} onPress={close} />
          </ScrollView>
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.42)" },
  sheet: { maxHeight: "92%", borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, backgroundColor: colors.white },
  body: { gap: spacing[3], padding: spacing[5] },
  head: { gap: 4 }
});
