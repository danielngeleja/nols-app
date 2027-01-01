import { ArrowLeft, Check, ChevronDown, CircleAlert, Clock3, House, Lock, type LucideIcon, RefreshCw, UserRound, Wallet } from "lucide-react-native";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { MNO_PROVIDER_LABELS } from "../../payments";
import { colors, radius, spacing } from "../../theme";
import { AppButton } from "../AppButton";
import { AppText } from "../AppText";
import { BottomActionBar } from "../BottomActionBar";
import { RemoteImage } from "../RemoteImage";
import { SafeScreen } from "../SafeScreen";
import type { PayFields } from "./usePayFields";
import type { PayStatus } from "./ways";

export type BillLine = { label: string; amount: string; less?: boolean };
type BillProps = { title: string; about: string; /** Stands over the bill, from side to side. */ picture?: ReactNode; photo?: string | null; /** Drawn when there is no photo. */ Blank: LucideIcon; totalLabel?: string; total: string; /** Said under the total. */ small?: string | null; lines: BillLine[]; /** A promise that goes with the payment. */ foot?: string };

/** A payment page as one ticket: what is paid for on the green part, how it is paid on the white part. */
export function PayPage({ status, onBack, bill, over, bar, children }: { status: PayStatus; onBack?: () => void; bill: BillProps; /** Something to know before paying. */ over?: ReactNode; bar?: ReactNode; children: ReactNode }) {
  const paid = status === "success", page = useRef<ScrollView>(null);
  // A new state starts at the top, not where the last one was left.
  useEffect(() => { page.current?.scrollTo({ y: 0, animated: false }); }, [status]);
  return (
    <View style={styles.root}>
      <SafeScreen scrollRef={page} contentStyle={styles.screen}>
        <View style={styles.head}>
          {onBack ? <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={6} onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><ArrowLeft color={colors.ink} size={22} /></Pressable> : null}
          <PayWay at={paid ? 2 : 1} stuck={status === "failed" || status === "timeout"} />
        </View>
        {over}
        <View style={styles.ticket}>
          <Bill {...bill} totalLabel={paid ? "Paid" : bill.totalLabel ?? "Total to pay"} />
          <PayTear />
          <View style={styles.white}>{children}</View>
        </View>
      </SafeScreen>
      {bar ? <BottomActionBar>{bar}</BottomActionBar> : null}
    </View>
  );
}

/** Where the guest is: details given, paying, booked. Only the stop they are at says its name, so it fits every phone. */
export function PayWay({ at, stuck }: { at: 0 | 1 | 2; stuck?: boolean }) {
  const paid = at === 2;
  const stops = [{ name: "Details", Icon: UserRound, done: at > 0, on: at === 0 }, { name: "Payment", Icon: Wallet, done: paid, on: at === 1 }, { name: "Booked", Icon: House, done: paid, on: paid }];
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={paid ? "Paid and booked" : at ? "Payment, step 2 of 3" : "Your details, step 1 of 3"} style={styles.way}>
      {stops.map(({ name, Icon, done, on }, n) => {
        const Mark = done ? Check : Icon;
        return (
          <Fragment key={name}>
            {n ? <View style={[styles.road, at >= n && styles.roadDone]} /> : null}
            <View style={[styles.spot, (done || on) && styles.spotOn, on && stuck && styles.spotStuck]}><Mark color={done || on ? colors.white : colors.primary} size={15} strokeWidth={done ? 3.2 : 2.2} /></View>
            {on ? <AppText variant="body" weight="extraBold" numberOfLines={1} maxFontSizeMultiplier={1.15}>{name}</AppText> : null}
          </Fragment>
        );
      })}
    </View>
  );
}

/** What is paid for. The total is always seen; the lines behind it open with a touch. */
function Bill({ title, about, picture, photo, Blank, totalLabel, total, small, lines, foot }: BillProps) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.under}>
    {picture}
    <View style={styles.bill}>
      <View style={styles.what}>
        {picture ? null : <RemoteImage uri={photo} style={styles.photo} placeholderColor="#1b7a72" fallback={<Blank color="#bfe6dc" size={24} />} />}
        <View style={styles.flex}>
          <AppText variant="body" weight="bold" tone="inverse" numberOfLines={2}>{title}</AppText>
          <AppText variant="label" numberOfLines={2} style={styles.pale}>{about}</AppText>
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${totalLabel} ${total}. ${open ? "Hide" : "See"} the details`} onPress={() => setOpen(!open)} style={({ pressed }) => [styles.sum, pressed && styles.pressed]}>
        <View style={styles.flex}>
          <AppText variant="label" style={styles.pale}>{totalLabel}</AppText>
          <AppText variant="title" weight="extraBold" tone="inverse" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.total}>{total}</AppText>
          {small ? <AppText variant="label" style={styles.pale}>{small}</AppText> : null}
        </View>
        <View style={styles.more}><AppText variant="label" weight="bold" tone="inverse">Details</AppText><View style={open && styles.turned}><ChevronDown color={colors.white} size={17} /></View></View>
      </Pressable>
      {open ? (
        <View style={styles.lines}>
          {lines.map(({ label, amount, less }) => <View key={label} style={styles.line}><AppText variant="label" style={[styles.pale, styles.flex]}>{label}</AppText><AppText variant="bodySmall" weight="semiBold" tone="inverse">{less ? `- ${amount}` : amount}</AppText></View>)}
          {foot ? <AppText variant="label" style={styles.pale}>{foot}</AppText> : null}
        </View>
      ) : null}
    </View>
    </View>
  );
}

/** Where the white part of the ticket begins. */
export function PayTear() {
  return <View style={styles.tear}><View style={[styles.notch, styles.notchLeft]} /><View style={styles.dots} /><View style={[styles.notch, styles.notchRight]} /></View>;
}

/** The one button, always in reach. A problem stands right over it; under it, the one thing still to do. */
export function PayBar({ fields, status, error, total, onPay, onLook }: { fields: PayFields; status: PayStatus; error: string | null; total: string; onPay: () => void; /** Opens the guest's bookings, to look before paying twice. */ onLook: () => void }) {
  const { channel, provider, number, bankCode, bankAccount, bankOtp, ready } = fields, late = status === "timeout", failed = status === "failed";
  const next = channel === "CARD" ? ready ? "NoLSAF never sees your card number." : "Choose another way to pay."
    : channel === "BANK" ? !bankCode ? "Choose your bank." : !bankAccount.trim() ? "Add your account number." : ready ? "Pays straight from your account." : !bankOtp.trim() ? "Add the code from your bank." : "Add your SIM banking number."
      : !provider ? "Choose your wallet, or type its number." : ready ? `You approve it with your ${MNO_PROVIDER_LABELS[provider]} PIN.` : number.level === "info" ? number.message : "Add the number that pays.";
  return (
    <>
      {late || failed || error ? (
        <View accessibilityRole="alert" style={[styles.note, late && styles.noteLate]}>
          {late ? <Clock3 color="#8a4526" size={19} /> : <CircleAlert color={colors.danger} size={19} />}
          <View style={styles.flex}>
            {late || failed ? <AppText variant="bodySmall" weight="bold">{late ? "Not confirmed yet" : "The payment did not go through"}</AppText> : null}
            <AppText variant="label" tone="muted">{late ? "If you already approved it, look at your bookings before you pay again." : `${error ?? ""}${failed ? " Your booking is saved." : ""}`.trim()}</AppText>
            {late ? <Pressable accessibilityRole="link" hitSlop={8} onPress={onLook} style={styles.look}><AppText variant="label" weight="bold" tone="primary">See my bookings</AppText></Pressable> : null}
          </View>
        </View>
      ) : null}
      <AppButton title={late || failed ? `Try again, ${total}` : `${channel === "CARD" ? "Continue," : "Pay"} ${total}`} icon={late || failed ? <RefreshCw color={colors.white} size={17} /> : <Lock color={colors.white} size={17} />} disabled={!ready} onPress={onPay} />
      <AppText accessibilityLiveRegion="polite" variant="label" tone="muted" style={styles.next}>{next}</AppText>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.7 },
  screen: { gap: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[6] },
  head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  back: { width: 36, height: 44, justifyContent: "center" },
  way: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  road: { flex: 1, minWidth: 8, height: 2, backgroundColor: "#c8e0d8" },
  roadDone: { backgroundColor: colors.primary },
  spot: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#a9cfc3", backgroundColor: colors.white },
  spotOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  spotStuck: { borderColor: "#b4602f", backgroundColor: "#b4602f" },
  ticket: { overflow: "hidden", borderRadius: radius.lg, borderWidth: 1, borderColor: "#b9d9d0", backgroundColor: colors.white },
  under: { backgroundColor: colors.primary },
  bill: { gap: spacing[3], padding: spacing[4], paddingBottom: spacing[3], backgroundColor: colors.primary },
  what: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  photo: { width: 54, height: 54, overflow: "hidden", alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  pale: { color: "#cfe9e2" },
  sum: { flexDirection: "row", alignItems: "flex-end", gap: spacing[2] },
  total: { letterSpacing: -0.4 },
  more: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 2 },
  turned: { transform: [{ rotate: "180deg" }] },
  lines: { gap: 8, paddingTop: spacing[3], borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.22)" },
  line: { flexDirection: "row", alignItems: "baseline", gap: spacing[3] },
  tear: { height: 16, marginTop: -1, justifyContent: "flex-end", backgroundColor: colors.primary },
  dots: { marginHorizontal: 16, borderBottomWidth: 2, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.45)" },
  notch: { position: "absolute", bottom: -8, zIndex: 1, width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: "#b9d9d0", backgroundColor: colors.surface },
  notchLeft: { left: -9 },
  notchRight: { right: -9 },
  white: { padding: spacing[4], paddingTop: spacing[4] },
  note: { flexDirection: "row", gap: spacing[2], padding: spacing[3], borderRadius: radius.sm, backgroundColor: "#fdf0f0" },
  noteLate: { backgroundColor: "#fff6e9" },
  look: { alignSelf: "flex-start", paddingTop: 5 },
  next: { textAlign: "center" }
});
