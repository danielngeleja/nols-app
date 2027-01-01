import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { StyleSheet } from "react-native";

import { SafeScreen, ScreenHeader } from "../components";
import { HelpHome } from "../components/HelpHome";
import { PolicyList } from "../components/PolicyList";
import { SupportWays } from "../components/SupportWays";
import type { RootStackParamList } from "../navigation/types";
import { spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "AccountResources">;

const TITLES = { help: "How can we help?", policies: "Policies", support: "Contact support" } as const;

/** Help, policies, or the ways to reach a person. */
export function AccountResourcesScreen({ route, navigation }: Props) {
  const { mode } = route.params;
  return (
    <SafeScreen contentStyle={styles.screen}>
      <ScreenHeader title={TITLES[mode]} subtitle={mode === "support" ? "Choose the way that is easy for you." : undefined} onBack={() => navigation.goBack()} />
      {mode === "policies" ? <PolicyList onOpen={(policy) => navigation.navigate("Policy", { policy })} />
        : mode === "help" ? <HelpHome onOpen={(topic, question) => navigation.navigate("HelpTopic", { topic, question })} onTalk={() => navigation.push("AccountResources", { mode: "support" })} />
          : <SupportWays onHelp={() => navigation.push("AccountResources", { mode: "help" })} />}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({ screen: { gap: spacing[4], paddingBottom: spacing[8] } });
