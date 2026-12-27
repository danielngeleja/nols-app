import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AppText, colors, radius, spacing, StateView } from "@nolsaf/native-ui";
import { ArrowLeft, FileCheck2, FileText, RefreshCw } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { fetchDriverContract } from "../driver/driverApi";
import { DriverContractInfo } from "../driver/types";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Contract">;

export function ContractScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [contract, setContract] = useState<DriverContractInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to view your agreement.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setContract(await fetchDriverContract(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your agreement.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.headerRow}>
        <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.backButton}>
          <ArrowLeft color={colors.ink} size={22} />
        </Pressable>
        <AppText variant="title" weight="bold">Contract</AppText>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {loading ? (
          <StateView title="Checking your agreement" message="Loading the document linked to your driver account." />
        ) : error ? (
          <StateView title="Could not load your agreement" message={error} actionLabel="Try again" onAction={() => void load()} />
        ) : contract?.available && contract.url ? (
          <View style={styles.documentPanel}>
            <View style={styles.icon}><FileCheck2 color={colors.primary} size={24} /></View>
            <AppText variant="titleSm" weight="bold">Your driver agreement</AppText>
            <AppText variant="bodySmall" tone="muted">The approved agreement linked to your NoLSAF driver account is ready to view.</AppText>
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate("WebPage", { title: "Driver agreement", url: contract.url! })} style={styles.primaryAction}>
              <FileText color={colors.white} size={18} />
              <AppText variant="bodySmall" weight="bold" tone="inverse">View agreement</AppText>
            </Pressable>
          </View>
        ) : (
          <View style={styles.documentPanel}>
            <View style={styles.icon}><FileText color={colors.primary} size={24} /></View>
            <AppText variant="titleSm" weight="bold">{contract?.status === "PENDING" ? "Agreement under review" : "No agreement on file"}</AppText>
            <AppText variant="bodySmall" tone="muted">
              {contract?.status === "PENDING"
                ? "Your agreement has not been approved yet. Check back after NoLSAF completes its review."
                : "There is no approved driver agreement linked to your account yet. Contact support if you expect one."}
            </AppText>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.secondaryAction}>
              <RefreshCw color={colors.primary} size={16} />
              <AppText variant="bodySmall" weight="bold" tone="primary">Check again</AppText>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[2] },
  backButton: { width: 44, height: 44, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  scrollContent: { padding: spacing[4], paddingBottom: spacing[8] },
  documentPanel: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 20, gap: 12 },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.brand[50] },
  primaryAction: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, backgroundColor: colors.primary, borderRadius: 10, padding: 14 },
  secondaryAction: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, backgroundColor: colors.brand[50], borderRadius: 10, padding: 12 }
});
