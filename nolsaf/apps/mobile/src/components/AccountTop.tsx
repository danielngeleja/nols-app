import { CarFront, ChevronRight, CircleAlert, Fingerprint, Gift, LockKeyhole, type LucideIcon, Mail, Phone, ShieldCheck, Siren, TicketsPlane, UsersRound, CalendarCheck } from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { RemoteImage } from "./RemoteImage";

const NODE = 36;
type Guard = { key: "email" | "phone" | "twoStep" | "passkey"; /** Null while it is not known. */ done: boolean | null; go: () => void };
const GUARDS: Record<Guard["key"], { Icon: LucideIcon; name: string; next: string }> = {
  email: { Icon: Mail, name: "Email", next: "Verify your email" },
  phone: { Icon: Phone, name: "Phone", next: "Verify your phone" },
  twoStep: { Icon: LockKeyhole, name: "Two-step", next: "Turn on two-step verification" },
  passkey: { Icon: Fingerprint, name: "Passkey", next: "Add a passkey" }
};

/** Who this is, and the four things that guard the account on one line. Green is done, amber is still open. */
export function AccountTop({ name, about, photo, guards, onProfile }: { name: string; about: string; photo?: string | null; guards: Guard[]; onProfile: () => void }) {
  const next = guards.find(({ done }) => done === false), all = guards.every(({ done }) => done);
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${about}. Open my profile`} onPress={onProfile} style={({ pressed }) => [styles.who, pressed && styles.pressed]}>
        <View style={styles.face}>
          <RemoteImage uri={photo ?? null} style={StyleSheet.absoluteFill} fallback={<View style={styles.letter}><AppText variant="title" weight="bold" tone="primary">{name.trim().charAt(0).toUpperCase() || "N"}</AppText></View>} />
        </View>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold" numberOfLines={2}>{name}</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{about}</AppText>
        </View>
        <ChevronRight color={colors.primary} size={20} />
      </Pressable>
      <View style={styles.guards}>
        <View pointerEvents="none" style={styles.line} />
        {guards.map(({ key, done, go }) => {
          const { Icon, name: words } = GUARDS[key], open = done === false;
          return (
            <Pressable key={key} accessibilityRole="button" accessibilityLabel={`${words}, ${done ? "done" : open ? "not done" : "checking"}`} onPress={go} style={({ pressed }) => [styles.guard, pressed && styles.pressed]}>
              <View style={styles.gap}>
                <View style={[styles.node, open && styles.nodeOpen, done === null && styles.nodeWait]}><Icon color={open ? colors.warningText : done ? colors.white : colors.mutedText} size={17} /></View>
              </View>
              <AppText variant="caption" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.2} style={open && styles.open}>{words}</AppText>
            </Pressable>
          );
        })}
      </View>
      {next ? (
        <Pressable accessibilityRole="button" onPress={next.go} style={({ pressed }) => [styles.next, pressed && styles.pressed]}>
          <CircleAlert color={colors.warningText} size={17} />
          <AppText variant="label" weight="bold" style={[styles.flex, styles.open]}>{GUARDS[next.key].next}</AppText>
          <ChevronRight color={colors.warningText} size={17} />
        </Pressable>
      ) : all ? (
        <View style={[styles.next, styles.safe]}><ShieldCheck color={colors.primary} size={17} /><AppText variant="label" weight="bold" tone="primary">Your account is well protected</AppText></View>
      ) : null}
    </View>
  );
}

type Counts = { stays: number | null; rides: number | null; tours: number | null; groupStays: number | null };
const TRIPS: Array<{ key: keyof Counts; Icon: LucideIcon; name: string }> = [
  { key: "stays", Icon: CalendarCheck, name: "Stays" }, { key: "rides", Icon: CarFront, name: "Rides" }, { key: "tours", Icon: TicketsPlane, name: "Tours" }, { key: "groupStays", Icon: UsersRound, name: "Groups" }
];
export type AccountLink = { Icon: LucideIcon; title: string; /** A short fact at the end, such as TZS. */ value?: string | number | null; onPress: () => void };

/** What the traveller has booked on one road, with the other pages of their travel under it. */
export function TravelRoad({ counts, onOpen, more }: { counts: Counts; onOpen: (key: keyof Counts) => void; more: AccountLink[] }) {
  return (
    <View style={styles.card}>
      <View style={styles.trips}>
        {TRIPS.map(({ key, Icon, name }, i) => {
          const count = counts[key], some = Boolean(count);
          return (
            <Fragment key={key}>
              {i ? <View style={styles.way} /> : null}
              <Pressable accessibilityRole="button" accessibilityLabel={count == null ? name : `${name}, ${count}`} onPress={() => onOpen(key)} style={({ pressed }) => [styles.trip, pressed && styles.pressed]}>
                <View style={[styles.big, !some && styles.bigNone]}><Icon color={some ? colors.white : colors.primary} size={20} /></View>
                <AppText variant="titleSm" weight="extraBold" tone={some ? "primary" : "soft"} numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.number}>{count ?? " "}</AppText>
                <AppText variant="label" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</AppText>
              </Pressable>
            </Fragment>
          );
        })}
      </View>
      <View style={styles.under}><Rows links={more} /></View>
    </View>
  );
}

/** The pages of one group, each on its own row. The thin line starts at the words, so the icons read as one column. */
function Rows({ links }: { links: AccountLink[] }) {
  return (
    <View>
      {links.map(({ Icon, title, value, onPress }, i) => (
        <Pressable key={title} accessibilityRole="button" accessibilityLabel={value ? `${title}, ${value}` : title} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
          <Icon color={colors.primary} size={20} />
          <View style={[styles.rowWords, i > 0 && styles.rowNext]}>
            <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{title}</AppText>
            {value ? <AppText variant="bodySmall" weight="bold" tone="primary">{value}</AppText> : null}
            <ChevronRight color={colors.softText} size={18} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function AccountLinks({ links }: { links: AccountLink[] }) {
  return <View style={styles.card}><Rows links={links} /></View>;
}

/** Friends come first, with the button that sends the link. */
export function CommunityCard({ joined, onInvite, links }: { joined: number | null; onInvite: () => void; links: AccountLink[] }) {
  return (
    <View style={styles.card}>
      <View style={styles.lead}>
        <View style={styles.big}><Gift color={colors.white} size={20} /></View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1}>Invite friends</AppText>
          <AppText variant="label" tone="muted" numberOfLines={1}>{joined ? `${joined} joined with your link` : "Share your own link"}</AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Invite friends" hitSlop={6} onPress={onInvite} style={({ pressed }) => [styles.invite, pressed && styles.pressed]}>
          <AppText variant="label" weight="bold" tone="inverse">Invite</AppText>
        </Pressable>
      </View>
      <View style={styles.under}><Rows links={links} /></View>
    </View>
  );
}

/** An emergency stands alone in red. The three ways to get an answer are joined under it. */
export function HelpCard({ onSafety, links }: { onSafety: () => void; links: AccountLink[] }) {
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel="Safety and emergency" onPress={onSafety} style={({ pressed }) => [styles.danger, pressed && styles.pressed]}>
        <Siren color={colors.danger} size={20} />
        <AppText variant="bodySmall" weight="bold" tone="danger" numberOfLines={1} style={styles.flex}>Safety and emergency</AppText>
        <ChevronRight color={colors.danger} size={18} />
      </Pressable>
      <View style={styles.ways}>
        <View pointerEvents="none" style={styles.wayLine} />
        {links.map(({ Icon, title, onPress }) => (
          <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [styles.guard, pressed && styles.pressed]}>
            <View style={[styles.big, styles.bigNone]}><Icon color={colors.primary} size={20} /></View>
            <AppText variant="label" weight="semiBold" numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.65 },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  who: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4], paddingBottom: spacing[3] },
  face: { width: 60, height: 60, borderRadius: 30, overflow: "hidden", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.brand[50] },
  letter: { flex: 1, alignItems: "center", justifyContent: "center" },
  guards: { flexDirection: "row", paddingHorizontal: spacing[2], paddingBottom: spacing[3] },
  line: { position: "absolute", left: "15%", right: "15%", top: NODE / 2 - 1, height: 2, backgroundColor: "#a9cfc3" },
  guard: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  gap: { paddingHorizontal: 4, backgroundColor: colors.white },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primary },
  nodeOpen: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  nodeWait: { borderColor: "#a9cfc3", backgroundColor: "#eef3f1" },
  open: { color: colors.warningText },
  next: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], borderTopWidth: 1, borderColor: "#f0dcc0", backgroundColor: "#fff6e9" },
  safe: { borderColor: "#d3e4de", backgroundColor: "#eef8f5" },
  trips: { flexDirection: "row", alignItems: "flex-start", paddingHorizontal: spacing[3], paddingTop: spacing[4], paddingBottom: spacing[3] },
  trip: { width: 58, alignItems: "center" },
  way: { flex: 1, height: 2, marginTop: 21, marginHorizontal: -7, backgroundColor: "#a9cfc3" },
  big: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primary },
  bigNone: { borderColor: "#a9cfc3", backgroundColor: colors.white },
  number: { marginTop: 5 },
  under: { borderTopWidth: 1, borderColor: "#d3e4de" },
  lead: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4] },
  invite: { minHeight: 38, justifyContent: "center", borderRadius: radius.full, paddingHorizontal: spacing[4], backgroundColor: colors.primary },
  danger: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], borderBottomWidth: 1, borderColor: "#f6d3d0", backgroundColor: "#fef4f3" },
  ways: { flexDirection: "row", paddingHorizontal: spacing[2], paddingVertical: spacing[4] },
  wayLine: { position: "absolute", left: "20%", right: "20%", top: spacing[4] + 21, height: 2, backgroundColor: "#a9cfc3" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: spacing[4] },
  rowWords: { flex: 1, minWidth: 0, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: spacing[3], paddingVertical: 8 },
  rowNext: { borderTopWidth: 1, borderColor: "#e3edea" },
  rowPressed: { backgroundColor: "#eef8f5" }
});
