import { RefreshCw } from "lucide-react-native";
import { Component, type ErrorInfo, type PropsWithChildren } from "react";
import { StyleSheet, View } from "react-native";

import { reportCrash } from "../lib/crashReports";
import { colors, spacing } from "../theme";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";

/** A screen that fails to draw offers a way back instead of closing the app, and reports itself. */
export class CrashBoundary extends Component<PropsWithChildren<{ onStopped?: () => void }>, { failed: boolean; turn: number }> {
  state = { failed: false, turn: 0 };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportCrash(error, { componentStack: info.componentStack });
    this.props.onStopped?.();
  }

  render() {
    if (!this.state.failed) return <View key={this.state.turn} style={styles.fill}>{this.props.children}</View>;
    return (
      <View style={styles.stopped}>
        <View style={styles.icon}><RefreshCw size={24} color={colors.primary} /></View>
        <AppText variant="titleSm" weight="bold" style={styles.words}>This screen stopped</AppText>
        <AppText tone="muted" style={styles.words}>Your bookings and payments are safe. Open it again to continue.</AppText>
        <AppButton title="Open again" style={styles.button} onPress={() => this.setState(({ turn }) => ({ failed: false, turn: turn + 1 }))} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stopped: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing[4], padding: spacing[6], backgroundColor: colors.white },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  words: { textAlign: "center" },
  button: { alignSelf: "stretch" }
});
