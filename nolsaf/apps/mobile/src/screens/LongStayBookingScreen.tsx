import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState } from "react-native";

import { useAuth } from "../auth";
import { AppButton, AppCard, AppInput, AppStack, AppText, SafeScreen, ScreenHeader, StateView } from "../components";
import { StayPrice } from "../components/DisplayPrice";
import { RootStackParamList } from "../navigation/types";
import {
  BalanceMethod, confirmStayMoveIn, readStayIdentity, readStayLease, readTenantStay, reportStayProblem,
  signStayLease, startStayCardPayment, StayIdentity, StayLease, TenantStay
} from "../properties/longStayApi";
import { darDay, formatStayDay, formatStayDeadline } from "../properties/longStayDates";
import { stayStatus } from "../properties/longStayStatus";
import { longStayCardReturn } from "../properties/longStayCardReturn";

type Props = NativeStackScreenProps<RootStackParamList, "LongStayBooking">;
const CARD_RETURN_URL = "nolsaf://long-stay-card-return";
const CARD_CONFIRMATION_TIMEOUT_MS = 4 * 60 * 1000;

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
  const sequence = useRef(0);
  const locked = useRef(false);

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
      if (!silent && (result.status === "ACCEPTED" || result.status === "AWAITING_PAYMENT")) {
        const profile = await readStayIdentity(token).catch(() => null);
        if (id === sequence.current) setIdentity(profile);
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
  const readyForMoveIn = stay?.status === "MOVE_IN" || (stay?.status === "RESERVED" && stay.offer != null && stay.offer.moveInDate <= darDay());

  return (
    <SafeScreen>
      <AppStack gap={4}>
        <ScreenHeader title="Long-stay booking" subtitle={stay?.home?.title || undefined} onBack={() => navigation.goBack()} />
        {loading && !stay ? <ActivityIndicator accessibilityLabel="Loading reservation" /> : null}
        {!loading && !stay ? <StateView title="Could not load reservation" message={error} actionLabel="Try again" onAction={() => void load()} /> : null}
        {stay ? (
          <>
            <AppCard tone="success">
              <AppStack gap={2}>
                <AppText variant="titleSm" weight="bold">{stayStatus(stay.status, Boolean(stay.lease?.tenantAcceptedAt))}</AppText>
                {stay.offer ? <AppText tone="muted">Move-in {formatStayDay(stay.offer.moveInDate)} · {stay.offer.termMonths} {stay.offer.termMonths === 1 ? "month" : "months"}</AppText> : null}
                {stay.confirmBy ? <AppText variant="caption" tone="muted">Landlord response due {formatStayDeadline(stay.confirmBy)}</AppText> : null}
                {stay.cancelReason ? <AppText variant="caption" tone="muted">{stay.cancelReason}</AppText> : null}
                <AppText variant="caption" tone="muted">Ref {stay.ref}</AppText>
              </AppStack>
            </AppCard>

            {stay.lease ? (
              <AppCard>
                <AppStack gap={2}>
                  <AppText variant="titleSm" weight="bold">Lease agreement</AppText>
                  <AppText variant="caption" tone="muted">
                    You {stay.lease.tenantAcceptedAt ? "signed" : "haven’t signed"} · Landlord {stay.lease.landlordAcceptedAt ? "signed" : "hasn’t signed"}
                  </AppText>
                  {lease ? <AppText variant="bodySmall" selectable>{lease.text}</AppText> : null}
                  <AppButton title={lease ? "Hide lease" : "Read lease"} variant="secondary" loading={busy === "lease"} disabled={Boolean(busy && busy !== "lease")}
                    onPress={() => lease ? setLease(null) : void run("lease", async (auth) => setLease(await readStayLease(auth, ref)))} />
                  {stay.status === "ACCEPTED" && !stay.lease.tenantAcceptedAt ? (
                    <>
                      {identityBlock ? (
                        <AppStack gap={2}>
                          <AppText variant="caption" tone="muted">{identityBlock}</AppText>
                          <AppButton title="Open Long-stay ID" variant="secondary" disabled={Boolean(busy)}
                            onPress={() => navigation.navigate("LongStayIdentity")} />
                        </AppStack>
                      ) : null}
                      {lease && lease.hash === stay.lease.hash ? (
                        <AppButton title="I accept and sign this lease" disabled={Boolean(identityBlock || loading || busy)} loading={busy === "sign"}
                          onPress={() => void run("sign", async (auth) => {
                            await signStayLease(auth, ref, lease.hash);
                            await load();
                          })} />
                      ) : null}
                    </>
                  ) : null}
                </AppStack>
              </AppCard>
            ) : null}

            {stay.money ? (
              <AppCard>
                <AppStack gap={2}>
                  <AppText variant="titleSm" weight="bold">{stay.paidAt ? "Payment recorded" : "Payment breakdown"}</AppText>
                  <AppText variant="caption" tone="muted">{stay.paidAt ? "First payment and fee received by NoLSAF" : "First rent payment and service fee to NoLSAF"}</AppText>
                  <StayPrice amount={stay.receiptAmount ?? stay.money.bookingAmount} currency={stay.money.currency} showSettlementNote={false} variant="titleSm" weight="bold" tone="primary" />
                  <AppText variant="caption" tone="muted">Upfront rent balance paid directly to the landlord at move-in</AppText>
                  <StayPrice amount={stay.money.balanceDue} currency={stay.money.currency} showSettlementNote={false} variant="body" weight="bold" />
                  {stay.paidAt ? <AppText variant="caption" tone="muted">Paid {formatStayDeadline(stay.paidAt)}</AppText> : null}
                  {stay.status === "AWAITING_PAYMENT" ? (
                    <>
                      {stay.paymentDueAt ? <AppText variant="caption" tone="muted">Pay by {formatStayDeadline(stay.paymentDueAt)}</AppText> : null}
                      {identityBlock ? (
                        <AppStack gap={2}>
                          <AppText variant="caption" tone="muted">{identityBlock}</AppText>
                          <AppButton title="Open Long-stay ID" variant="secondary" disabled={Boolean(busy)}
                            onPress={() => navigation.navigate("LongStayIdentity")} />
                        </AppStack>
                      ) : null}
                      {pending ? <AppText variant="caption" tone="muted">Checking your card payment. Refresh the booking if confirmation takes longer.</AppText> : null}
                      <AppButton title={pending ? "Reopen card checkout" : "Pay by card"} loading={busy === "payment"}
                        disabled={Boolean(identityBlock || loading || busy)} onPress={() => void pay()} />
                    </>
                  ) : null}
                </AppStack>
              </AppCard>
            ) : null}

            {stay.contactsShared && stay.otherParty.phone ? (
              <AppCard>
                <AppText variant="bodySmall" weight="bold">{stay.otherParty.name || "Landlord"}</AppText>
                <AppText variant="bodySmall" selectable>{stay.otherParty.phone}</AppText>
              </AppCard>
            ) : null}
            {readyForMoveIn && stay.money && stay.paidAt ? (
              <MoveInCard key={stay.ref} stay={stay} busy={busy} onConfirm={(amount, method) => run("move-in", async (auth) => {
                await confirmStayMoveIn(auth, ref, amount, method);
                await load();
              })} onReport={(reason) => run("problem", async (auth) => {
                await reportStayProblem(auth, ref, reason);
                await load();
              })} />
            ) : null}
            {error ? <AppText tone="danger" accessibilityRole="alert">{error}</AppText> : null}
            <AppButton title="Refresh booking" variant="secondary" loading={loading} disabled={Boolean(busy)} onPress={() => void load()} />
          </>
        ) : null}
      </AppStack>
    </SafeScreen>
  );
}

function MoveInCard({ stay, busy, onConfirm, onReport }: {
  stay: TenantStay; busy: string; onConfirm: (amount: number, method: BalanceMethod) => Promise<void>; onReport: (reason: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(stay.money?.balanceDue ?? ""));
  const [method, setMethod] = useState<BalanceMethod | null>(null);
  const [keys, setKeys] = useState(false);
  const [matches, setMatches] = useState(false);
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState("");
  const confirmed = Boolean(stay.moveIn.tenantConfirmedAt);
  const balance = Number(amount);
  const validAmount = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && Number.isFinite(balance)
    && (stay.money?.currency !== "TZS" || Number.isInteger(balance));
  return (
    <AppCard>
      <AppStack gap={2}>
        <AppText variant="titleSm" weight="bold">Move-in</AppText>
        {confirmed ? (
          <AppText tone="muted">You confirmed move-in. NoLSAF is waiting for any remaining confirmation.</AppText>
        ) : !report ? (
          <>
            <AppText variant="bodySmall" tone="muted">Inspect the home before paying the landlord. Confirm only after receiving your keys.</AppText>
            <AppInput label="Balance paid to landlord" accessibilityLabel="Balance paid to landlord" value={amount}
              onChangeText={setAmount} keyboardType="decimal-pad" editable={!busy} />
            <AppButton title="Bank transfer" variant={method === "BANK" ? "primary" : "secondary"}
              accessibilityState={{ selected: method === "BANK" }} disabled={Boolean(busy)} onPress={() => setMethod("BANK")} />
            <AppButton title="Mobile money" variant={method === "MOBILE_MONEY" ? "primary" : "secondary"}
              accessibilityState={{ selected: method === "MOBILE_MONEY" }} disabled={Boolean(busy)} onPress={() => setMethod("MOBILE_MONEY")} />
            <AppButton title={keys ? "✓ Keys received" : "I received the keys"} variant={keys ? "primary" : "secondary"}
              accessibilityRole="checkbox" accessibilityState={{ checked: keys }} disabled={Boolean(busy)} onPress={() => setKeys(!keys)} />
            <AppButton title={matches ? "✓ Home matches listing" : "The home matches the listing"} variant={matches ? "primary" : "secondary"}
              accessibilityRole="checkbox" accessibilityState={{ checked: matches }} disabled={Boolean(busy)} onPress={() => setMatches(!matches)} />
            <AppButton title="Confirm move-in" loading={busy === "move-in"} disabled={Boolean(busy || !validAmount || !method || !keys || !matches)}
              onPress={() => { if (method) void onConfirm(balance, method); }} />
          </>
        ) : null}
        {report ? (
          <>
            <AppInput label="What went wrong?" accessibilityLabel="What went wrong?" value={reason} onChangeText={setReason} multiline maxLength={1000} editable={!busy} />
            <AppButton title="Send to NoLSAF" loading={busy === "problem"} disabled={Boolean(busy || reason.trim().length < 10)}
              onPress={() => void onReport(reason.trim())} />
          </>
        ) : null}
        <AppButton title={report ? "Back to move-in" : "Report a problem"} variant="secondary" disabled={Boolean(busy)} onPress={() => setReport(!report)} />
      </AppStack>
    </AppCard>
  );
}
