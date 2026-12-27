import { ReactNode } from "react";
import { AppButton, AppText, colors, SafeScreen, spacing } from "@nolsaf/native-ui";
import { StyleSheet, View } from "react-native";

type GateAction = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  variant?: "primary" | "secondary" | "ghost" | "danger";
};

type GateScreenProps = {
  icon: ReactNode;
  title: string;
  message: string;
  detail?: string;
  primaryAction?: GateAction;
  secondaryAction?: GateAction;
};

export function GateScreen({ icon, title, message, detail, primaryAction, secondaryAction }: GateScreenProps) {
  return (
    <SafeScreen contentStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.iconMark}>{icon}</View>
        <AppText variant="titleSm" weight="bold" style={styles.center}>{title}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>{message}</AppText>
        {detail ? (
          <View style={styles.detail}>
            <AppText variant="bodySmall" style={styles.center}>{detail}</AppText>
          </View>
        ) : null}
        {primaryAction || secondaryAction ? (
          <View style={styles.actions}>
            {primaryAction ? (
              <AppButton
                title={primaryAction.label}
                variant={primaryAction.variant ?? "primary"}
                loading={primaryAction.loading}
                onPress={primaryAction.onPress}
              />
            ) : null}
            {secondaryAction ? (
              <AppButton
                title={secondaryAction.label}
                variant={secondaryAction.variant ?? "ghost"}
                onPress={secondaryAction.onPress}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    justifyContent: "center"
  },
  card: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[5],
    gap: spacing[3]
  },
  iconMark: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50]
  },
  center: {
    textAlign: "center"
  },
  detail: {
    alignSelf: "stretch",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#EEE5D6",
    backgroundColor: "#FFFCF7",
    padding: spacing[3]
  },
  actions: {
    alignSelf: "stretch",
    gap: spacing[2],
    marginTop: spacing[1]
  }
});
