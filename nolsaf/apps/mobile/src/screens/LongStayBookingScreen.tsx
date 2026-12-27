import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as WebBrowser from "expo-web-browser";
import { ChevronRight, CircleAlert, CircleX, FileText, LifeBuoy, LucideIcon, Phone, RefreshCw } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, View } from "react-native";

import { useAuth } from "../auth";
import { LoadProblem, PageLoading, AppButton, AppText, SafeScreen, ScreenHeader } from "../components";
import { StayPrice } from "../components/DisplayPrice";
import { LeaseSheet } from "../components/LeaseSheet";
import { MoveInSteps } from "../components/MoveInSteps";
import { StayCancelSheet } from "../components/StayCancelSheet";
import { StayDoor } from "../components/StayDoor";
import { StayLeaseTime, StayNoticeSheet, StayRenewSheet } from "../components/StayLeaseTime";
import { StayPaidCard } from "../components/StayPaidCard";
import { StayPhotos } from "../components/StayPhotos";
import { StayDecision, StayReports } from "../components/StayProblems";
import { StayProblemSheet } from "../components/StayProblemSheet";
import { RootStackParamList } from "../navigation/types";
import { leaseTime } from "../properties/leaseTime";
import {
  answerStayProblem, cancelPaidStay, confirmStayMoveIn, giveStayNotice, readStayIdentity, readStayLease, readTenantStay, renewStay, reportStayProblem,
  signStayLease, startStayCardPayment, StayIdentity, StayLease, StayProblemReason, TenantStay, withdrawStay
} from "../properties/longStayApi";
import { darDay } from "../properties/longStayDates";
import { longStayCardReturn } from "../properties/longStayCardReturn";
import { stayDoor } from "../properties/stayDoor";
import { colors, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayBooking">;
const CARD_RETURN_URL = "nolsaf://long-stay-card-return";
const CARD_CONFIRMATION_TIMEOUT_MS = 4 * 60 * 1000;
/** While the landlord decides or signs, the door opens by itself. */
const WAITING_CHECK_MS = 30 * 1000;

function identityMessage(identity: StayIdentity | null, leaseEnd: string | null) {
  if (!identity) return "Your Long-stay ID status could not be checked.";
  if (identity.barred) return "Your account cannot book long stays. Contact NoLSAF support.";
  if (identity.status === "PENDING") return "NoLSAF is reviewing your Long-stay ID.";
  if (identity.status !== "APPROVED") return "Complete Long-stay ID verification before signing or paying.";
  if (identity.idExpiresOn && (identity.idExpiresOn <= darDay() || (leaseEnd && identity.idExpiresOn < leaseEnd))) {
    return "Your ID must be valid through the end of the lease.";
  }
  return "";
}

export function LongStayBookingScreen({ navigation, route }: Props) {
  const { token } = useAuth();
  const { ref } = route.params;
  const [stay, setStay] = useState<TenantStay | null>(null);
  const [identity, setIdentity] = useState<StayIdentity | null>(null);
  const [lease, setLease] = useState<StayLease | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState<StayProblemReason["severity"] | null>(null);
  const [sheet, setSheet] = useState<"problem" | "cancel" | "renew" | "leave" | null>(null);
  const sequence = useRef(0);
  const locked = useRef(false);
  const identityKnown = useRef(false);
  const focused = useIsFocused();

  const load = useCallback(async (silent = false) => {
    if (!token) return;
    const id = ++sequence.current;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const result = await readTenantStay(token, ref);
      if (id !== sequence.current) return;
      setStay(result);
      setLease((previous) => previous?.hash === result.lease?.hash ? previous : null);
      if (result.status !== "AWAITING_PAYMENT") setPending(false);
      if ((!silent || !identityKnown.current) && (result.status === "ACCEPTED" || result.status === "AWAITING_PAYMENT")) {
        const profile = await readStayIdentity(token).catch(() => null);
        if (id === sequence.current) { setIdentity(profile); identityKnown.current = profile != null; }
      }
      return result;
    } catch (failure) {
      if (id === sequence.current && !silent) setError(failure instanceof Error ? failure.message : "Could not load your reservation.");
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, [ref, token]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { sequence.current++; };
  }, [load]));

  useEffect(() => {
    if (!pending || loading) return;
    const deadline = Date.now() + CARD_CONFIRMATION_TIMEOUT_MS;
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        await load(true);
      } finally {
        checking = false;
      }
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      if (Date.now() >= deadline) {
        setPending(false);
        setError("Card payment has not been confirmed yet. Refresh the booking before trying again.");
      } else void check();
    }, 5000);
    return () => { clearInterval(timer); subscription.remove(); };
  }, [load, loading, pending]);

  const waiting = stay?.status === "OFFERED" || (stay?.status === "ACCEPTED" && Boolean(stay.lease?.tenantAcceptedAt)) || (stay?.status === "MOVE_IN" && Boolean(stay.moveIn.tenantConfirmedAt));
  useEffect(() => {
    if (!waiting || !focused || loading || busy) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void load(true);
    }, WAITING_CHECK_MS);
    return () => clearInterval(timer);
  }, [busy, focused, load, loading, waiting]);

  async function run(name: string, action: (auth: string) => Promise<void>) {
    if (!token || locked.current) return;
    locked.current = true;
    setBusy(name);
    setError("");
    try {
      await action(token);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not complete that action. Try again.");
    } finally {
      locked.current = false;
      setBusy("");
    }
  }

  function pay() {
    return run("payment", async (auth) => {
      setPending(false);
      const response = await startStayCardPayment(auth, ref);
      if (!response.checkoutUrl || new URL(response.checkoutUrl).protocol !== "https:") {
        throw new Error("Secure card checkout is temporarily unavailable.");
      }

      if (response.returnClient !== "app") {
        // An already-open checkout created on the web keeps its original return.
        await WebBrowser.openBrowserAsync(response.checkoutUrl);
        const latest = await load(true);
        if (!latest || latest.status === "AWAITING_PAYMENT") setPending(true);
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(response.checkoutUrl, CARD_RETURN_URL);
      // A redirect only describes the browser outcome. Check our API even if
      // the browser was closed or says the payment failed.
      const latest = await load(true);
      switch (longStayCardReturn(result, latest?.status)) {
        case "resolved":
          return;
        case "closed":
          setError("Card checkout was closed. No payment has been confirmed. You can reopen checkout.");
          return;
        case "closed-unverified":
          setError("Card checkout was closed, but payment status could not be checked. Refresh before trying again.");
          return;
        case "declined":
          setError("The card payment was not completed. You can try again.");
          return;
        case "checking":
          setPending(true);
      }
    });
  }

  const identityBlock = identityMessage(identity, stay?.offer?.endDate ?? null);
  const toConfirm = stay != null && !stay.moveIn.tenantConfirmedAt && (stay.status === "MOVE_IN" || Boolean(stay.moveIn.acceptsLateHandover) || (stay?.status === "RESERVED" && stay.offer != null && stay.offer.moveInDate <= darDay()));

  const toSign = stay?.status === "ACCEPTED" && stay.lease != null && !stay.lease.tenantAcceptedAt;
  const toPay = stay?.status === "AWAITING_PAYMENT" && stay.money != null;
  /** A request can be taken back until it is paid; a paid booking until move-in day. */
  const canLeave = stay ? ["OFFERED", "ACCEPTED", "AWAITING_PAYMENT", "RESERVED"].includes(stay.status) : false;
  const problems = stay?.problems?.reasons.length ? stay.problems : null;
  const paidAmounts = [stay?.moveIn.tenantBalanceAmount, stay?.moveIn.landlordBalanceAmount];
  const amountsDiffer = stay != null && (stay.moveIn.balanceMismatch || paidAmounts.some((amount) => amount != null && amount !== stay.money?.balanceDue));
  const time = stay ? leaseTime(stay) : null;
  const openSheet = (name: "problem" | "cancel" | "renew" | "leave") => { setError(""); setSent(null); setSheet(name); };
  const closeSheet = () => { setSheet(null); setError(""); };
  const phone = stay?.contactsShared ? stay.otherParty.phone : null;
  const readLease = () => void run("lease", async (auth) => setLease(await readStayLease(auth, ref)));

  return (
    <SafeScreen contentStyle={styles.page}>
      <ScreenHeader title={stay?.home?.title || "Your new home"} subtitle={stay?.home?.area || undefined} onBack={() => navigation.goBack()} />
      {loading && !stay ? <PageLoading label="Loading your booking" /> : null}
      {!loading && !stay ? <LoadProblem what="Your booking" message={error} onRetry={() => void load()} /> : null}
      {stay ? (
        <>
          <StayDoor door={stayDoor(stay, darDay())} />
          {error && !lease && !sheet ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}

          {(toSign || toPay) && identityBlock && !loading ? (
            <View style={styles.block}>
              <AppText variant="bodySmall" tone="muted" style={styles.center}>{identityBlock}</AppText>
              {identity?.barred ? null : <AppButton title="Open Long-stay ID" disabled={Boolean(busy)} onPress={() => navigation.navigate("LongStayIdentity")} />}
            </View>
          ) : null}
          {toSign ? <AppButton title={identityBlock ? "Read the lease" : "Read and sign"} variant={identityBlock ? "secondary" : "primary"} loading={busy === "lease"} disabled={Boolean(busy)} onPress={readLease} /> : null}
          {toPay ? (
            <View style={styles.block}>
              <AppButton title={pending ? "Open the card page again" : "Pay by card"} loading={busy === "payment"} disabled={Boolean(identityBlock || loading || busy)} onPress={() => void pay()} />
              {pending ? <AppText variant="label" tone="muted" style={styles.center}>We are checking your card payment.</AppText> : null}
            </View>
          ) : null}
          {stay.dispute && stay.status === "DISPUTED" ? (
            <StayDecision dispute={stay.dispute} busy={busy === "answer"} onAnswer={(text) => void run("answer", async (auth) => {
              await answerStayProblem(auth, ref, text);
              await load();
            })} />
          ) : null}
          {time ? <StayLeaseTime stay={stay} time={time} disabled={Boolean(busy)} onRenew={() => openSheet("renew")} onLeave={() => openSheet("leave")} /> : null}
          {token ? <StayPaidCard stay={stay} token={token} today={darDay()} /> : null}
          {token ? <StayPhotos stay={stay} token={token} onSaved={() => load(true)} /> : null}
          {toConfirm && stay.money && stay.paidAt ? (
            <MoveInSteps key={stay.ref} stay={stay} busy={busy} onConfirm={(amount, method) => void run("move-in", async (auth) => {
              await confirmStayMoveIn(auth, ref, amount, method);
              await load();
            })} />
          ) : null}

          {amountsDiffer ? (
            <View accessible={false} style={styles.differ}>
              <AppText variant="bodySmall" weight="semiBold" tone="warning">The amounts do not match</AppText>
              <AppText variant="label" tone="muted">What was paid to the landlord is not the amount in the lease.</AppText>
              {stay.money ? <Money label="In the lease" amount={stay.money.balanceDue} currency={stay.money.currency} /> : null}
              {stay.money && stay.moveIn.tenantBalanceAmount != null ? <Money label="You paid" amount={stay.moveIn.tenantBalanceAmount} currency={stay.money.currency} /> : null}
              {stay.money && stay.moveIn.landlordBalanceAmount != null ? <Money label="The landlord received" amount={stay.moveIn.landlordBalanceAmount} currency={stay.money.currency} /> : null}
              {problems ? <AppButton title="Ask for a correction" variant="secondary" disabled={Boolean(busy)} onPress={() => openSheet("problem")} /> : null}
            </View>
          ) : null}

          <View style={styles.rows}>
            {stay.money ? (
              <>
                {stay.paidAt ? null : <Money label="To NoLSAF, first rent and fee" amount={stay.money.bookingAmount} currency={stay.money.currency} />}
                {stay.money.balanceDue > 0 && ["ACCEPTED", "AWAITING_PAYMENT", "RESERVED", "MOVE_IN"].includes(stay.status) ? <Money label="To the landlord, when you get the keys" amount={stay.money.balanceDue} currency={stay.money.currency} /> : null}
              </>
            ) : null}
            {phone ? <Go Icon={Phone} label={`Call ${stay.otherParty.name || "the landlord"}`} note={phone} onPress={() => void Linking.openURL(`tel:${phone.replace(/[^+\d]/g, "")}`).catch(() => setError(`Your phone could not start the call. The number is ${phone}.`))} /> : null}
            {stay.lease && !toSign ? <Go Icon={FileText} label="Read the lease" disabled={Boolean(busy)} onPress={readLease} /> : null}
            {problems ? <Go Icon={CircleAlert} label="Something is wrong" disabled={Boolean(busy)} onPress={() => openSheet("problem")} /> : null}
            <Go Icon={LifeBuoy} label="Talk to NoLSAF" onPress={() => navigation.navigate("AccountResources", { mode: "support" })} />
            <Go Icon={RefreshCw} label={loading ? "Checking" : "Check again"} note={`Ref ${stay.ref}`} disabled={Boolean(loading || busy)} onPress={() => void load()} />
            {canLeave ? <Go Icon={CircleX} label={stay.paidAt ? "Cancel this booking" : "Take back my request"} disabled={Boolean(busy)} onPress={() => openSheet("cancel")} /> : null}
          </View>
          {stay.problems ? <StayReports mine={stay.problems.mine} emergencyNumber={stay.problems.emergencyNumber} /> : null}
        </>
      ) : null}
      {lease && stay?.lease ? (
        <LeaseSheet text={lease.text} error={error} signing={busy === "sign"} onClose={() => { setLease(null); setError(""); }}
          note={`You ${stay.lease.tenantAcceptedAt ? "signed" : "have not signed"}. The landlord ${stay.lease.landlordAcceptedAt ? "signed" : "has not signed"}.`}
          onSign={toSign && !identityBlock && !loading && lease.hash === stay.lease.hash ? () => void run("sign", async (auth) => {
            await signStayLease(auth, ref, lease.hash);
            setLease(null);
            await load();
          }) : null} />
      ) : null}
      {sheet === "problem" && stay?.problems && (problems || sent) ? (
        <StayProblemSheet problems={stay.problems} sent={sent} busy={busy === "problem"} error={error} onClose={closeSheet} onSend={(code, note) => void run("problem", async (auth) => {
          const severity = stay?.problems?.reasons.find((reason) => reason.code === code)?.severity ?? "ISSUE";
          const result = await reportStayProblem(auth, ref, code, note);
          setSent(result.severity ?? severity);
          await load(true);
        })} />
      ) : null}
      {sheet === "renew" && stay && time?.canRenew ? (
        <StayRenewSheet stay={stay} busy={busy === "renew"} error={error} onClose={closeSheet} onRenew={(months) => void run("renew", async (auth) => {
          const renewal = await renewStay(auth, ref, months);
          setSheet(null);
          navigation.push("LongStayBooking", { ref: renewal.ref });
        })} />
      ) : null}
      {sheet === "leave" && stay && time?.leaveFrom ? (
        <StayNoticeSheet stay={stay} time={time} busy={busy === "leave"} error={error} onClose={closeSheet} onGive={(leaveOn, reason) => void run("leave", async (auth) => {
          await giveStayNotice(auth, ref, leaveOn, reason);
          setSheet(null);
          await load();
        })} />
      ) : null}
      {sheet === "cancel" && canLeave && stay && token ? (
        <StayCancelSheet token={token} stayRef={ref} paid={Boolean(stay.paidAt)} busy={busy === "cancel"} error={error} onClose={closeSheet} onCancel={(reason) => void run("cancel", async (auth) => {
          await (stay.paidAt ? cancelPaidStay : withdrawStay)(auth, ref, reason);
          setSheet(null);
          await load();
        })} />
      ) : null}
    </SafeScreen>
  );
}

function Money({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="bodySmall" weight="medium" style={styles.flex}>{label}</AppText>
      <StayPrice amount={amount} currency={currency} showSettlementNote={false} variant="bodySmall" weight="bold" />
    </View>
  );
}

function Go({ Icon, label, note, disabled, onPress }: { Icon: LucideIcon; label: string; note?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.row}>
      <Icon size={19} color={colors.primary} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="medium">{label}</AppText>
        {note ? <AppText variant="label" tone="muted">{note}</AppText> : null}
      </View>
      <ChevronRight size={18} color={colors.brand[300]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  page: { gap: spacing[4] },
  block: { gap: spacing[2] },
  differ: { gap: spacing[1] },
  rows: { borderTopWidth: 1, borderColor: colors.brand[100] },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: colors.brand[100] }
});
