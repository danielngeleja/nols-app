import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import {
  Ban,
  Bell,
  BookHeart,
  Bookmark,
  CircleHelp,
  Coffee,
  Coins,
  DatabaseZap,
  FileText,
  HeartHandshake,
  History,
  House,
  KeyRound,
  LogOut,
  MessageCircleQuestion,
  MonitorSmartphone,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  MapPinned
} from "lucide-react-native";
import { useCallback, useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";

import { AccountOverview, fetchAccountOverview } from "../accountPreferences";
import { useAuth } from "../auth";
import { fetchAccountPasskeys } from "../auth/authApi";
import { AppText, ConfirmSheet, CustomerBottomNav, SafeScreen } from "../components";
import { AccountLinks, AccountTop, CommunityCard, HelpCard, TravelRoad } from "../components/AccountTop";
import { PendingBookingsCart } from "../components/PendingBookingsCart";
import { useCurrency } from "../currency";
import { RootStackParamList } from "../navigation/types";
import { fetchReferralInfo } from "../referrals";
import { colors, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "Account">;

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: "Traveller"
};

const EMPTY_OVERVIEW: AccountOverview = { stays: null, rides: null, groupStays: null, tours: null, saved: null };

function roleLabel(role?: string | null) {
  const key = String(role || "CUSTOMER").toUpperCase();
  return ROLE_LABELS[key] || key;
}

export function AccountScreen({ navigation }: Props) {
  const { token, user, signOut } = useAuth();
  const { currency } = useCurrency();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [referralLink, setReferralLink] = useState<string | null>(null);
  const [referralTotal, setReferralTotal] = useState<number | null>(null);
  const [overview, setOverview] = useState<AccountOverview>(EMPTY_OVERVIEW);
  const [passkeyCount, setPasskeyCount] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      fetchAccountOverview(token)
        .then((next) => setOverview((prev) => ({
          stays: next.stays ?? prev.stays,
          rides: next.rides ?? prev.rides,
          groupStays: next.groupStays ?? prev.groupStays,
          tours: next.tours ?? prev.tours,
          saved: next.saved ?? prev.saved
        })))
        .catch(() => undefined);
      fetchAccountPasskeys(token)
        .then((res) => setPasskeyCount((res.items || []).length))
        .catch(() => undefined);
      fetchReferralInfo(token)
        .then((res) => {
          setReferralLink(res.link);
          setReferralTotal(res.total);
        })
        .catch(() => undefined);
    }, [token])
  );

  const displayName = user?.fullName || user?.name || user?.email || "NoLSAF customer";
  const twoFactorOn = Boolean(user?.twoFactorEnabled);

  const since = user?.createdAt ? new Date(user.createdAt) : null;
  const about = [roleLabel(user?.role), since && !Number.isNaN(since.getTime()) ? `Since ${since.toLocaleDateString("en-GB", { month: "short", year: "numeric" })}` : ""].filter(Boolean).join(" · ");
  const ready = Boolean((user?.fullName || user?.name) && user?.email && user?.phone);
  const profile = () => navigation.navigate("ProfileCompletion");

  async function logout() {
    setLoggingOut(true);
    await signOut();
    setLoggingOut(false);
  }

  async function inviteFriends() {
    let link = referralLink;
    if (!link && token) {
      try {
        const res = await fetchReferralInfo(token);
        link = res.link;
        setReferralLink(res.link);
        setReferralTotal(res.total);
      } catch {
        // ignore - fall back to a linkless share
      }
    }
    const message = link
      ? `Join me on NoLSAF for verified stays, rides, and approved tour packages: ${link}`
      : "Join me on NoLSAF for verified stays, rides, and approved tour packages.";
    Share.share({ message }).catch(() => undefined);
  }

  return (
    <View style={styles.root}>
      <SafeScreen contentStyle={styles.screen}>
        <View style={styles.content}>
          <View style={styles.topBar}>
            <AppText variant="headline" weight="extraBold">
              Account
            </AppText>
            <View style={styles.tools}>
              {/* The unpaid cart stands here, so it covers nothing on this page. */}
              {ready ? <PendingBookingsCart inline joined /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={() => navigation.navigate("Notifications")} style={({ pressed }) => [styles.headerBell, pressed && styles.bellPressed]}>
                <Bell color={colors.primary} size={20} />
              </Pressable>
            </View>
          </View>

          {/* The same four checks as the account page on the website. */}
          <AccountTop name={displayName} about={about} photo={user?.avatarUrl} onProfile={profile} guards={[
            { key: "email", done: Boolean(user?.emailVerifiedAt), go: profile },
            { key: "phone", done: Boolean(user?.phoneVerifiedAt), go: profile },
            { key: "twoStep", done: twoFactorOn, go: () => navigation.navigate("AccountSecurity", { mode: "2fa" }) },
            { key: "passkey", done: passkeyCount == null ? null : passkeyCount > 0, go: () => navigation.navigate("AccountSecurity", { mode: "passkeys" }) }
          ]} />

          <Section title="Your travel">
            <TravelRoad counts={overview} onOpen={(key) => navigation.navigate(({ stays: "MyBookings", rides: "MyRides", tours: "MyTours", groupStays: "MyGroupStays" } as const)[key])} more={[
              { Icon: House, title: "Long stays", onPress: () => navigation.navigate("MyLongStays") },
              { Icon: Bookmark, title: "Saved", value: overview.saved, onPress: () => navigation.navigate("SavedProperties") },
              { Icon: Ban, title: "Cancellations", onPress: () => navigation.navigate("MyCancellations") },
              { Icon: BookHeart, title: "My story", onPress: () => navigation.navigate("KaribuStory") }
            ]} />
          </Section>

          {/* Two-step and passkeys are on the line at the top. */}
          <Section title="Security">
            <AccountLinks links={[
              { Icon: KeyRound, title: "Password", onPress: () => navigation.navigate("AccountSecurity", { mode: "password" }) },
              { Icon: ShieldCheck, title: "App Lock", onPress: () => navigation.navigate("AccountSecurity", { mode: "applock" }) },
              { Icon: MonitorSmartphone, title: "Your devices", onPress: () => navigation.navigate("AccountSecurity", { mode: "sessions" }) },
              { Icon: History, title: "Login history", onPress: () => navigation.navigate("AccountSecurity", { mode: "logins" }) },
              { Icon: DatabaseZap, title: "Privacy and your data", onPress: () => navigation.navigate("PrivacyData") }
            ]} />
          </Section>

          <Section title="Preferences">
            <AccountLinks links={[
              { Icon: Coins, title: "Currency", value: currency, onPress: () => navigation.navigate("AccountPreferences") },
              { Icon: Coffee, title: "Welcome", onPress: () => navigation.navigate("KaribuStory", { focus: "preferences" }) },
              { Icon: SlidersHorizontal, title: "Notifications and privacy", onPress: () => navigation.navigate("AccountPreferences") }
            ]} />
          </Section>

          <Section title="Community">
            <CommunityCard joined={referralTotal} onInvite={() => void inviteFriends()} links={[
              { Icon: Users, title: "Travel groups", onPress: () => navigation.navigate("TravellerGroups") },
              { Icon: MapPinned, title: "Find me a home", onPress: () => navigation.navigate("HomeRequest") },
              { Icon: HeartHandshake, title: "For business", onPress: () => navigation.navigate("BusinessAccess") }
            ]} />
          </Section>

          <Section title="Help">
            <HelpCard onSafety={() => navigation.navigate("SafetyCenter")} links={[
              { Icon: CircleHelp, title: "Help Center", onPress: () => navigation.navigate("AccountResources", { mode: "help" }) },
              { Icon: MessageCircleQuestion, title: "Support", onPress: () => navigation.navigate("AccountResources", { mode: "support" }) },
              { Icon: FileText, title: "Policies", onPress: () => navigation.navigate("AccountResources", { mode: "policies" }) }
            ]} />
          </Section>

          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirmLogout(true)}
            style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}
          >
            <LogOut color={colors.danger} size={17} />
            <AppText variant="bodySmall" weight="bold" tone="danger">
              Sign out
            </AppText>
          </Pressable>
        </View>
      </SafeScreen>

      <CustomerBottomNav active="Account" />

      <ConfirmSheet
        visible={confirmLogout}
        title="Sign out?"
        message="Your secure session will be removed from this device."
        confirmLabel="Sign out"
        destructive
        loading={loggingOut}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={logout}
      />
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText accessibilityRole="header" variant="titleSm" weight="bold">{title}</AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  screen: {
    paddingBottom: spacing[10]
  },
  content: {
    gap: spacing[6]
  },
  flex: {
    flex: 1,
    minWidth: 0
  },
  pressed: {
    opacity: 0.8
  },
  bellPressed: { backgroundColor: "#eef8f5" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: -spacing[2]
  },
  headerBell: {
    width: 46,
    height: 44,
    alignItems: "center",
    justifyContent: "center"
  },
  /** One button for both; with an empty cart only the bell is left, and it is round. */
  tools: { flexDirection: "row", alignItems: "center", overflow: "hidden", borderRadius: radius.full, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  section: {
    gap: spacing[3]
  },
  signOut: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    gap: spacing[2],
    minHeight: 44,
    paddingHorizontal: spacing[6]
  }
});
