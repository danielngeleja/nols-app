import { type PropsWithChildren } from "react";
import { ActivityIndicator, Modal, View } from "react-native";
import { colors } from "@nolsaf/native-ui";
import { useAuth } from "../auth";
import { useAppLock } from "./AppLockProvider";
import { LockScreen } from "./LockScreen";

/** A native modal also covers account sheets, preserving the screen underneath. */
export function AppLockGate({ children }: PropsWithChildren) {
  const { status } = useAuth();
  const { enabled, locked, ready } = useAppLock();
  const protect = status === "authenticated" && (!ready || (enabled && locked));
  return <View style={{ flex: 1 }}>
    {children}
    <Modal visible={protect} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => {}}>
      {ready ? <LockScreen /> : <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.primaryDeep }}>
        <ActivityIndicator color={colors.white} accessibilityLabel="Checking device security" />
      </View>}
    </Modal>
  </View>;
}
