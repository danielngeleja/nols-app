import {
  AppText,
  colors,
  radius,
  spacing
} from "@nolsaf/native-ui";
import {
  Bell,
  Building2,
  Calendar,
  ArrowUpRight,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  LogOut,
  Shield,
  UserPen,
  Wallet,
  X
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AuthUser } from "../auth/types";

type Props = {
  visible: boolean;
  onClose: () => void;
  onNavigate: (destination: string) => void;
};

type MenuItem = {
  key: string;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  danger?: boolean;
};

export function OwnerAccountSheet({ visible, onClose, onNavigate }: Props) {
  const { user, signOut, refreshProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const [signingOut, setSigningOut] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => { if (visible) void refreshProfile().catch(() => undefined); }, [visible, refreshProfile]);
  useEffect(() => setPhotoFailed(false), [user?.avatarUrl]);

  const initials = getInitials(user);
  const displayName = user?.fullName ?? user?.name ?? "Owner";
  const displayEmail = user?.email ?? "";

  const menuItems: MenuItem[] = [
    { key:"notifications", label:"Notifications", sub:"Booking, listing and payment updates", icon:<Bell size={18} color={colors.primary}/> },
    {
      key: "profile",
      label: "Personal details",
      sub: "Name, photo and contact",
      icon: <UserPen size={18} color={colors.primary} />
    },
    {
      key: "properties",
      label: "Properties",
      sub: "Listings, rooms and rates",
      icon: <Building2 size={18} color={colors.primary} />
    },
    {
      key: "revenue",
      label: "Revenue",
      sub: "Earnings and invoices",
      icon: <ChartNoAxesCombined size={18} color={colors.primary} />
    },
    {
      key: "payouts",
      label: "Payouts",
      sub: "Withdrawals and transfers",
      icon: <Wallet size={18} color={colors.primary} />
    },
    {
      key: "calendar",
      label: "Availability",
      sub: "Open and blocked dates",
      icon: <Calendar size={18} color={colors.primary} />
    },
    {
      key: "security",
      label: "Security",
      sub: "Password, 2FA and app lock",
      icon: <Shield size={18} color={colors.primary} />
    },
    {
      key: "help",
      label: "Help & support",
      sub: "Answers and contact support",
      icon: <CircleHelp size={18} color={colors.primary} />
    }
  ];

  const doSignOut = async () => {
    setSigningOut(true);
    onClose();
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const onSignOut = () => {
    if (Platform.OS === "web") {
      // Alert.alert is a no-op on web — sign out directly
      void doSignOut();
    } else {
      Alert.alert("Sign out", "Are you sure you want to sign out?", [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void doSignOut() },
      ]);
    }
  };

  const groups = [
    { title: "YOUR BUSINESS", keys: ["properties", "revenue", "payouts", "calendar"] },
    { title: "ACCOUNT & SUPPORT", keys: ["notifications", "profile", "security", "help"] }
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close account menu" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <View style={styles.headingText}>
            <AppText variant="caption" tone="primary" weight="semiBold" style={styles.eyebrow}>PARTNER WORKSPACE</AppText>
            <AppText variant="title" weight="bold" style={styles.title}>Your account</AppText>
          </View>
          <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close account">
            <X size={20} color={colors.mutedText} />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} style={styles.menuScroll} contentContainerStyle={styles.scrollContent}>
          <Pressable style={({ pressed }) => [styles.profileCard, pressed && styles.profilePressed]} onPress={() => { onClose(); onNavigate("profile"); }} accessibilityRole="button" accessibilityLabel="View and edit profile">
            <View style={styles.avatar}>
              {user?.avatarUrl && !photoFailed ? <Image source={{ uri: user.avatarUrl }} style={styles.avatarImage} onError={() => setPhotoFailed(true)} /> : <AppText variant="titleSm" weight="bold" tone="inverse">{initials}</AppText>}
            </View>
            <View style={styles.profileInfo}>
              <AppText variant="caption" style={styles.roleText}>Property owner</AppText>
              <AppText variant="titleSm" weight="bold" tone="inverse" numberOfLines={2}>{displayName}</AppText>
              {displayEmail ? <AppText variant="caption" style={styles.profileEmail} numberOfLines={2}>{displayEmail}</AppText> : null}
            </View>
            <View style={styles.profileArrow}><ArrowUpRight size={18} color={colors.white} /></View>
          </Pressable>
          {groups.map(group => <View key={group.title} style={styles.menuGroup}>
            <AppText variant="caption" weight="semiBold" tone="muted" style={styles.sectionLabel}>{group.title}</AppText>
            {group.keys.map(key => {
              const item = menuItems.find(entry => entry.key === key)!;
              return <Pressable key={item.key} accessibilityRole="button" style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]} onPress={() => { onClose(); onNavigate(item.key); }}>
                <View style={[styles.menuIcon, item.key === "revenue" && styles.revenueIcon, item.key === "security" && styles.securityIcon]}>{item.icon}</View>
                <View style={styles.menuText}>
                  <AppText variant="bodySmall" weight="semiBold">{item.label}</AppText>
                  <AppText variant="caption" tone="muted">{item.sub}</AppText>
                </View>
                <ChevronRight size={16} color={colors.softText} strokeWidth={1.5} />
              </Pressable>;
            })}
          </View>)}
          <View style={styles.footer}>
            <Pressable accessibilityRole="button" style={({ pressed }) => [styles.signOutButton, pressed && styles.menuRowPressed]} onPress={onSignOut} disabled={signingOut}>
              <LogOut size={17} color={colors.danger} />
              <AppText variant="bodySmall" weight="semiBold" tone="danger">{signingOut ? "Signing out…" : "Sign out"}</AppText>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

function getInitials(user: AuthUser | null): string {
  const name = user?.fullName ?? user?.name ?? "";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (parts[0]?.length) return parts[0][0].toUpperCase();
  return "O";
}

const styles = StyleSheet.create({
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(2,24,22,0.46)" },
  sheet: { position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: "92%" },
  handle: { width: 32, height: 4, borderRadius: radius.full, backgroundColor: colors.border, alignSelf: "center", marginTop: spacing[2] },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[4] },
  headingText: { gap: 3, flex: 1 },
  eyebrow: { fontSize: 10, letterSpacing: 1.3 },
  title: { fontSize: 25, lineHeight: 31, letterSpacing: -0.6 },
  closeBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  menuScroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingHorizontal: spacing[5], paddingBottom: spacing[2] },
  profileCard: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4], borderRadius: 20, backgroundColor: colors.primaryDeep, marginBottom: spacing[5] },
  profilePressed: { opacity: 0.9 },
  avatar: { width: 52, height: 52, borderRadius: 18, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarImage: { width: "100%", height: "100%" },
  profileInfo: { flex: 1, minWidth: 0, gap: 3 },
  roleText: { color: colors.onHeroSoft, fontSize: 10, letterSpacing: 0.4 },
  profileEmail: { color: colors.onHeroSoft, fontSize: 11 },
  profileArrow: { width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
  menuGroup: { marginBottom: spacing[4] },
  sectionLabel: { fontSize: 10, letterSpacing: 1.1, marginBottom: spacing[2], paddingHorizontal: 2 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: 10, paddingHorizontal: 2, minHeight: 60, borderRadius: 12 },
  menuRowPressed: { backgroundColor: colors.surface },
  menuIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.brand[50], alignItems: "center", justifyContent: "center" },
  revenueIcon: { backgroundColor: colors.accent.greenSoft },
  securityIcon: { backgroundColor: colors.accent.blueSoft },
  menuText: { flex: 1, minWidth: 0, gap: 2 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2] },
  signOutButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], minHeight: 48, borderRadius: 12 }
});
