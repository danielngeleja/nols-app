import { type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { CodeBoxes } from "./CodeBoxes";

type Props = {
  code: string;
  onCode: (value: string) => void;
  onCheck: (value: string) => void;
  problem: string | null;
  busy: boolean;
  /** Seconds until a new code may be asked for. */
  waitFor: number;
  /** The server asked for a longer pause; nothing can be sent until it ends. */
  paused?: boolean;
  onResend: () => void;
  /** What the link says, when a new code means more than that. */
  resend?: string;
  other: ReactNode;
};

/** The six digits. They are checked by themselves; the button only appears when that did not work. */
export function CodeStep({ code, onCode, onCheck, problem, busy, waitFor, paused = false, onResend, resend, other }: Props) {
  const wait = waitFor > 0;
  return (
    <>
      <CodeBoxes value={code} onChange={onCode} onComplete={onCheck} error={Boolean(problem)} editable={!busy && !paused} />
      {problem ? <AppText variant="label" tone="danger" accessibilityLiveRegion="polite" style={styles.center}>{problem}</AppText> : null}
      {busy || (problem && code.length === 6) ? <AppButton title="Try again" loading={busy} disabled={paused} onPress={() => onCheck(code)} /> : null}
      <View style={styles.row}>
        <Pressable accessibilityRole="button" hitSlop={8} disabled={wait || busy || paused} onPress={onResend} style={styles.link}>
          <AppText variant="bodySmall" tone={wait || paused ? "muted" : "primary"} weight="semiBold">
            {wait ? `${resend ?? "New code"} in ${Math.floor(waitFor / 60)}:${String(waitFor % 60).padStart(2, "0")}` : resend ?? "Send a new code"}
          </AppText>
        </Pressable>
        {other}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  link: { minHeight: 40, justifyContent: "center" }
});
