import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AppText, colors, radius, SafeScreen, spacing } from "@nolsaf/native-ui";
import {
  BadgeCheck,
  Bell,
  CalendarClock,
  ChevronRight,
  CircleHelp,
  CreditCard,
  FileSignature,
  FileText,
  History,
  IdCard,
  LogOut,
  ShieldCheck,
  Star,
  UserRound
} from "lucide-react-native";
import { useState } from "react";
import { Alert, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { DriverBottomNav } from "../components/DriverBottomNav";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Account">;
type AccountRoute = "Profile" | "License" | "Insurance" | "Contract" | "ScheduledTrips" | "History" | "Payouts" | "Rating" | "Notifications" | "Security" | "Support";
type IconType = typeof UserRound;
type AccountItem = { route: AccountRoute; title: string; subtitle: string; Icon: IconType };

const SECTIONS: Array<{ title: string; caption: string; items: AccountItem[] }> = [
  {
    title: "My driver profile",
    caption: "Details reviewed by NoLSAF",
    items: [
      { route: "Profile", title: "Personal & vehicle", subtitle: "Your details, vehicle and driver ID", Icon: UserRound },
      { route: "License", title: "Driving licence", subtitle: "Licence details and renewal", Icon: IdCard },
      { route: "Insurance", title: "Vehicle insurance", subtitle: "Cover and document details", Icon: ShieldCheck },
      { route: "Contract", title: "Driver agreement", subtitle: "Your agreement with NoLSAF", Icon: FileSignature }
    ]
  },
  {
    title: "Work & earnings",
    caption: "Your trips and payments",
    items: [
      { route: "ScheduledTrips", title: "Scheduled trips", subtitle: "See upcoming assignments", Icon: CalendarClock },
      { route: "History", title: "Trip history", subtitle: "Completed and past trips", Icon: History },
      { route: "Payouts", title: "Payouts", subtitle: "Payment destination and transfers", Icon: CreditCard },
      { route: "Rating", title: "Ratings", subtitle: "Feedback from your trips", Icon: Star }
    ]
  },
  {
    title: "Settings & help",
    caption: "Control your account",
    items: [
      { route: "Notifications", title: "Notifications", subtitle: "Trip and account updates", Icon: Bell },
      { route: "Security", title: "Security", subtitle: "Password, passkeys and sign-ins", Icon: ShieldCheck },
      { route: "Support", title: "Help & support", subtitle: "Get help from the NoLSAF team", Icon: CircleHelp }
    ]
  }
];

export function AccountScreen({ navigation }: Props) {
  const { user, signOut } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const name = (user?.fullName || user?.name || "NoLSAF Driver").trim();
  const initial = name.charAt(0).toUpperCase() || "D";
  const approved = user?.kycStatus === "APPROVED_KYC";

  function confirmLogout() {
    Alert.alert("Log out of NoLSAF Driver?", "You can sign in again whenever you are ready.", [
      { text: "Stay signed in", style: "cancel" },
      {
        text: "Log out",
        style: "destructive",
        onPress: () => {
          setLoggingOut(true);
          void signOut().finally(() => setLoggingOut(false));
        }
      }
    ]);
  }

  return (
    <SafeScreen scroll={false} padded={false} contentStyle={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <AppText variant="caption" weight="bold" style={styles.overline}>MY ACCOUNT</AppText>
            <AppText variant="headline" weight="extraBold">Driver account</AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            onPress={() => navigation.navigate("Notifications")}
            style={({ pressed }) => [styles.notificationButton, pressed && styles.pressed]}
          >
            <Bell color={colors.primary} size={21} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open driver profile"
          onPress={() => navigation.navigate("Profile")}
          style={({ pressed }) => [styles.identityCard, pressed && styles.pressed]}
        >
          <View style={styles.identityTop}>
            <View style={styles.avatar}>
              {user?.avatarUrl ? (
                <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} />
              ) : (
                <AppText variant="title" weight="extraBold" style={styles.avatarLetter}>{initial}</AppText>
              )}
            </View>
            <View style={styles.identityText}>
              <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{name}</AppText>
              {user?.email ? <AppText variant="caption" tone="muted" numberOfLines={1}>{user.email}</AppText> : null}
              <View style={styles.identityStatus}>
                <BadgeCheck color={approved ? colors.success : colors.softText} size={13} />
                <AppText variant="caption" tone={approved ? "success" : "muted"}>{approved ? "Approved to drive" : "Driver account"}</AppText>
              </View>
            </View>
            <ChevronRight color={colors.softText} size={18} />
          </View>
        </Pressable>

        {SECTIONS.map((section) => (
          <View key={section.title} style={styles.section}>
            <View style={styles.sectionHeading}>
              <AppText variant="titleSm" weight="bold">{section.title}</AppText>
              <AppText variant="caption" tone="soft">{section.caption}</AppText>
            </View>
            <View style={styles.listCard}>
              {section.items.map((item, index) => (
                <Pressable
                  key={item.route}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  onPress={() => navigation.navigate(item.route)}
                  style={({ pressed }) => [styles.listRow, index > 0 && styles.rowBorder, pressed && styles.rowPressed]}
                >
                  <View style={styles.rowIcon}><item.Icon color={colors.primary} size={20} /></View>
                  <View style={styles.rowText}>
                    <AppText variant="bodySmall" weight="bold" numberOfLines={1}>{item.title}</AppText>
                    <AppText variant="caption" tone="soft" numberOfLines={1}>{item.subtitle}</AppText>
                  </View>
                  <ChevronRight color={colors.softText} size={18} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log out"
          accessibilityState={{ disabled: loggingOut, busy: loggingOut }}
          disabled={loggingOut}
          onPress={confirmLogout}
          style={({ pressed }) => [styles.logoutRow, pressed && styles.rowPressed]}
        >
          <LogOut color={colors.danger} size={19} />
          <AppText variant="bodySmall" weight="bold" tone="danger">{loggingOut ? "Logging out…" : "Log out"}</AppText>
        </Pressable>
      </ScrollView>
      <DriverBottomNav active="Account" />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: spacing[4], paddingTop: spacing[5], paddingBottom: spacing[8], gap: spacing[5] },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  overline: { color: colors.primary, letterSpacing: 1.4, marginBottom: 3 },
  notificationButton: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  identityCard: { borderRadius: 14, paddingHorizontal: 13, paddingVertical: 11, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border },
  identityTop: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  avatar: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarImage: { width: "100%", height: "100%" },
  avatarLetter: { color: colors.primary },
  identityText: { flex: 1, minWidth: 0, gap: 2 },
  identityStatus: { flexDirection: "row", alignItems: "center", gap: 4 },
  section: { gap: spacing[3] },
  sectionHeading: { gap: 2, paddingHorizontal: 2 },
  listCard: { backgroundColor: colors.white, borderColor: colors.border, borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  listRow: { minHeight: 66, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  rowBorder: { borderTopWidth: 1, borderTopColor: "#edf1f2" },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowPressed: { backgroundColor: colors.brand[50] },
  logoutRow: { minHeight: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], borderRadius: 14, borderWidth: 1, borderColor: "#f8d2d2", backgroundColor: "#fff8f8" },
  pressed: { opacity: 0.82 }
});
