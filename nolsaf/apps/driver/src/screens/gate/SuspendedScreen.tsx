import { colors } from "@nolsaf/native-ui";
import { Ban } from "lucide-react-native";
import { Linking } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { GateScreen } from "./GateScreen";

export function SuspendedScreen() {
  const { signOut } = useAuth();

  return (
    <GateScreen
      icon={<Ban color={colors.danger} size={24} />}
      title="Account temporarily suspended"
      message="Your driver account is under review. Contact NoLSAF support if you believe this is an error."
      primaryAction={{
        label: "Contact support",
        onPress: () => void Linking.openURL("mailto:support@nolsaf.com")
      }}
      secondaryAction={{ label: "Sign out", onPress: () => void signOut() }}
    />
  );
}
