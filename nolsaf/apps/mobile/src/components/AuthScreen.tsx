import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import { StatusBar } from "expo-status-bar";
import { PropsWithChildren, ReactNode, useEffect, useRef } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, spacing } from "../theme";
import { AppText } from "./AppText";
import { AuthSteps } from "./AuthSteps";
import { NolsafLogoMark } from "./NolsafLogoMark";

type AuthScreenProps = PropsWithChildren<{
  title: string;
  /** One short line at most. Leave it out when the title says enough. */
  subtitle?: string;
  onBack?: () => void;
  footer?: ReactNode;
  /** The steps as icons on one line. `at` starts from 0. */
  steps?: { icons: LucideIcon[]; at: number; label: string };
}>;

/**
 * Sign in, registration and recovery share this frame: white, our mark at the
 * top, one title, and the form right under it.
 */
export function AuthScreen({ children, title, subtitle, onBack, footer, steps }: AuthScreenProps) {
  const scrollRef = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();

  // When the keyboard opens, scroll the form up so the focused input rises above
  // the keyboard. KeyboardAvoidingView is a no-op on Android, so this is what
  // actually keeps the field visible there.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.keyboard}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.page, { paddingTop: insets.top + spacing[2], paddingBottom: Math.max(insets.bottom, spacing[4]) + spacing[2] }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.top}>
            {onBack ? (
              <Pressable accessibilityLabel="Go back" accessibilityRole="button" onPress={onBack} style={({ pressed }) => [styles.side, pressed && styles.pressed]}>
                <ArrowLeft color={colors.ink} size={22} />
              </Pressable>
            ) : <View style={styles.side} />}
            <View accessible accessibilityLabel="NoLSAF"><NolsafLogoMark color={colors.primary} width={30} height={34} /></View>
            <View style={styles.side} />
          </View>

          <View style={styles.heading}>
            <AppText variant="title" weight="bold" accessibilityRole="header" style={styles.center}>{title}</AppText>
            {subtitle ? <AppText variant="bodySmall" tone="muted" style={styles.center}>{subtitle}</AppText> : null}
          </View>
          {steps ? <AuthSteps {...steps} /> : null}
          <View style={styles.content}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.white },
  keyboard: { flex: 1 },
  page: { flexGrow: 1, gap: spacing[6], paddingHorizontal: spacing[5] },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  side: { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" },
  heading: { gap: spacing[1], marginTop: spacing[2] },
  center: { textAlign: "center" },
  content: { gap: spacing[4] },
  footer: { marginTop: "auto", paddingTop: spacing[4] },
  pressed: { opacity: 0.6 }
});
