import { colors } from "@nolsaf/native-ui";
import { Ban } from "lucide-react-native";
import { Linking } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { GateScreen } from "./GateScreen";

export function TerminatedScreen() {
  const { user, signOut } = useAuth();

  return (
    <GateScreen
      icon={<Ban color={colors.danger} size={24} />}
      title="Driver access ended"
      message="This driver account can no longer access NoLSAF. Contact support if you believe this is an error."
      detail={user?.kycNote ?? undefined}
      primaryAction={{
        label: "Contact support",
        onPress: () => void Linking.openURL("mailto:support@nolsaf.com")
      }}
      secondaryAction={{ label: "Sign out", onPress: () => void signOut() }}
    />
  );
}
