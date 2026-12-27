import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton, AppCard, AppStack, AppText, colors, radius, spacing, StateView, StatusBadge } from "@nolsaf/native-ui";
import { ArrowLeft, IdCard } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { fetchDriverLicense } from "../driver/driverApi";
import { DOCUMENT_STATUS_TONE, LicenseInfo } from "../driver/types";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "License">;

function formatDate(value: string | null | undefined) {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function LicenseScreen({ navigation }: Props) {
  const { token } = useAuth();
  const [license, setLicense] = useState<LicenseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to view your license.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setLicense(await fetchDriverLicense(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load your license.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.headerRow}>
        <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.backButton}>
          <ArrowLeft color={colors.ink} size={22} />
        </Pressable>
        <AppText variant="title" weight="bold">
          License
        </AppText>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {loading ? (
          <StateView title="Loading your license" message="Fetching your license details." />
        ) : error ? (
          <StateView title="Could not load license" message={error} actionLabel="Try again" onAction={() => load()} />
        ) : license ? (
          <AppCard style={styles.documentCard}>
            <AppStack gap={4}>
              <View style={styles.documentHeader}>
                <View style={styles.documentIcon}><IdCard color={colors.primary} size={22} /></View>
                <View style={styles.documentTitle}>
                  <AppText variant="bodySmall" weight="bold">Driving license</AppText>
                  <AppText variant="caption" tone="muted">Your current driver record</AppText>
                </View>
                {license.status ? <StatusBadge status={DOCUMENT_STATUS_TONE[license.status]} label={license.status} /> : null}
              </View>
              <View style={styles.details}>
                <View style={styles.row}>
                  <AppText variant="caption" tone="muted">License number</AppText>
                  <AppText variant="bodySmall" weight="bold" style={styles.value}>{license.number || "Not recorded"}</AppText>
                </View>
                <View style={styles.row}>
                  <AppText variant="caption" tone="muted">Valid until</AppText>
                  <AppText variant="bodySmall" weight="bold">{formatDate(license.expires)}</AppText>
                </View>
              </View>
              {license.url ? (
                <AppButton title="View license document" variant="secondary" onPress={() => navigation.navigate("WebPage", { title: "Driving license", url: license.url! })} />
              ) : (
                <AppText variant="caption" tone="muted">
                  No license document is linked to this record. You can add one from Profile.
                </AppText>
              )}
            </AppStack>
          </AppCard>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    paddingBottom: spacing[2]
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  scrollContent: {
    gap: spacing[4],
    padding: spacing[4],
    paddingBottom: spacing[8]
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2]
  },
  documentCard: { borderRadius: 14 },
  documentHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  documentIcon: { width: 42, height: 42, borderRadius: 10, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  documentTitle: { flex: 1, minWidth: 0, gap: 2 },
  details: { borderTopWidth: 1, borderTopColor: colors.border, gap: 13, paddingTop: 14 },
  value: { flex: 1, textAlign: "right" }
});
