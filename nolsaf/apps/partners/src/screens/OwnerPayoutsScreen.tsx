import { AppButton, AppInput, AppText, colors, formatPasskeyError, getErrorMessage, nativePasskeysSupported, radius, signInWithNativePasskey, signNativePasskeyChallenge, spacing, type ApiError } from "@nolsaf/native-ui";
import { ArrowDownLeft, ArrowLeft, FileText, ArrowUpRight, Check, ChevronDown, ChevronRight, Clock3, Landmark, LockKeyhole, RefreshCw, ShieldCheck, Wallet } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { OwnerLongStaysScreen } from "./OwnerLongStaysScreen";
import { useAuth, type AuthUser } from "../auth";
import { confirmWithdrawal, loadOwnerPayoutLedger, loadOwnerPayouts, payoutTotals, readableDestination, startWithdrawal, type Challenge, type Transfer, type WithdrawalResult } from "../ownerPayouts";
import { PayoutOverview, PayoutAccountRow, PayoutSupportLinks, payoutMoney } from "./PayoutWorkspace";
import { OwnerPayoutDestination } from "./OwnerPayoutDestination";
import { LegacyPayoutClaims, PayoutDocumentViewer, type PayoutDocument } from "./OwnerPayoutDocuments";

type Page = "balance" | "tracking" | "history" | "destination" | "claims" | "longStays";
type Snapshot = Awaited<ReturnType<typeof loadOwnerPayouts>>;
const TABS = [{ key: "balance", label: "Balance" }, { key: "tracking", label: "In progress" }, { key: "history", label: "History" }] as const;
const labels: Record<string, string> = {
  READY: "Ready", WAITING: "Waiting", UNLOCKING: "Unlocking", ON_HOLD: "On hold",
  PROCESSING: "Preparing", SENDING: "Sending", UNDER_REVIEW: "Under review",
  PREPARING: "Preparing", CHECKING: "Checking", PAID: "Paid", RETURNED: "Returned", SETTLED: "Applied to refund", CANCELLED: "Cancelled",
};
const terminal = new Set(["PAID", "RETURNED", "SETTLED", "CANCELLED"]);
const active = new Set(["PREPARING", "PROCESSING", "CHECKING", "UNDER_REVIEW", "SENDING"]);
const pollInterval = 5000;
const endCodes = new Set(["CHANGED", "EXPIRED", "ALREADY_USED", "TOO_MANY_ATTEMPTS", "OTP_LOCKED", "NOT_FOUND", "DAILY_LIMIT", "LIMIT_UNAVAILABLE", "SENDING_PAUSED"]);
const money = payoutMoney;
const dateTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
function eatDate(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? `${dateTime.format(date)} EAT` : "";
}

export function OwnerPayoutsScreen({ onBack, onSecurity }: { onBack: () => void; onSecurity: () => void }) {
  const { token, user, adoptSession, signOut } = useAuth();
  const [page, setPage] = useState<Page>("balance");
  const [document, setDocument] = useState<PayoutDocument | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [securityAction, setSecurityAction] = useState<"setup" | "sign-in" | null>(null);
  const [amount, setAmount] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [result, setResult] = useState<WithdrawalResult | null>(null);
  const [checkResult, setCheckResult] = useState(false);
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);
  const [trackedRef, setTrackedRef] = useState<string | null>(null);
  const [confirmationDeadline, setConfirmationDeadline] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== "background" && AppState.currentState !== "inactive");
  const [pollDelayed, setPollDelayed] = useState(false);
  const action = useRef(false);
  const loadId = useRef(0);
  const content = useRef<ScrollView>(null);

  const refresh = useCallback(async () => {
    const request = ++loadId.current;
    setLoading(true);
    setReadError("");
    try {
      if (!token) throw new Error("Sign in to see your payouts.");
      const snapshot = await loadOwnerPayouts(token);
      if (loadId.current === request) {
        setData(snapshot);
        setNow(Date.now());
        setPollDelayed(false);
      }
    } catch (error) {
      if (loadId.current === request) setReadError(getErrorMessage(error, "Payouts could not be loaded."));
    } finally {
      if (loadId.current === request) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    setData(null);
    setDocument(null);
    setChallenge(null);
    setCode("");
    setAmount("");
    setResult(null);
    setCheckResult(false);
    setConfirmedRef(null);
    setTrackedRef(null);
    setConfirmationDeadline(0);
    setActionError("");
    setSecurityAction(null);
    void refresh();
    const resume = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state === "active") void refresh();
    });
    return () => { ++loadId.current; resume.remove(); };
  }, [refresh]);

  useEffect(() => {
    if (!challenge && !data?.activeUsableFrom) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [challenge, data?.activeUsableFrom]);

  const ledger = data?.ledger;
  const totals = ledger ? payoutTotals(ledger) : null;
  const chosen = Number(amount);
  const coolingOff = !!data?.activeUsableFrom && Date.parse(data.activeUsableFrom) > now;
  const amountWithdrawalsEnabled = Array.isArray(ledger?.withdrawals);
  const canStart = amountWithdrawalsEnabled && !!totals && !!data?.destination && !coolingOff && !loading && !readError && !checkResult
    && /^\d+$/.test(amount) && Number.isSafeInteger(chosen) && chosen > 0 && chosen <= totals.available;
  const passkey = challenge?.method === "PASSKEY" || challenge?.channel === "PASSKEY";
  const expires = challenge ? Date.parse(challenge.expiresAt) : 0;
  const expired = !expires || expires <= now;
  const transfers = ledger?.withdrawals ?? [];
  const confirmedInHistory = !!confirmedRef && transfers.some((item) => item.reference === confirmedRef);
  const firstActiveRef = transfers.find((item) => active.has(item.state))?.reference;
  const trackedTransfer = transfers.find((item) => item.reference === trackedRef) ?? transfers.find((item) => item.reference === firstActiveRef);
  const awaitingTransfer = !!confirmedRef && !confirmedInHistory && confirmationDeadline > 0;
  const shouldPoll = !!ledger?.enabled && (!!firstActiveRef || awaitingTransfer);

  useEffect(() => {
    if (page === "tracking" && firstActiveRef) setTrackedRef((ref) => ref ?? firstActiveRef);
  }, [firstActiveRef, page]);

  useEffect(() => {
    if (!confirmationDeadline) return;
    const timer = setTimeout(() => setConfirmationDeadline(0), Math.max(0, confirmationDeadline - Date.now()));
    return () => clearTimeout(timer);
  }, [confirmationDeadline]);

  useEffect(() => {
    if (!token || !foreground || !shouldPoll || loading || busy || page === "longStays") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(authToken: string) {
      const generation = loadId.current;
      let delay = pollInterval;
      try {
        const latest = await loadOwnerPayoutLedger(authToken);
        if (!stopped && generation === loadId.current) {
          setData((current) => current && { ...current, ledger: latest });
          setPollDelayed(false);
        }
      } catch {
        delay = 15000;
        if (!stopped && generation === loadId.current) setPollDelayed(true);
      } finally {
        if (!stopped) timer = setTimeout(() => void poll(authToken), delay);
      }
    }
    timer = setTimeout(() => void poll(token), pollInterval);
    return () => { stopped = true; clearTimeout(timer); };
  }, [token, foreground, shouldPoll, loading, busy, page]);

  function showSecurityError(error: unknown) {
    const code = ((error as ApiError | undefined)?.payload as { code?: string } | undefined)?.code;
    if (code !== "OWNER_MFA_SETUP_REQUIRED" && code !== "OWNER_MFA_SIGNIN_REQUIRED") return false;
    setSecurityAction(code === "OWNER_MFA_SETUP_REQUIRED" ? "setup" : "sign-in");
    setActionError(getErrorMessage(error, "Verify your sign-in to continue."));
    content.current?.scrollTo({ y: 0, animated: true });
    return true;
  }

  async function verifySignIn() {
    if (securityBusy || !user) return;
    setSecurityBusy(true);
    try {
      const session = await signInWithNativePasskey<AuthUser>();
      if (!session.ok || !session.token || !session.user || session.user.id !== user.id) {
        throw new Error("Choose a passkey for this owner account.");
      }
      await adoptSession(session.token, session.user);
    } catch (error) {
      setActionError(formatPasskeyError(error, "Sign-in verification failed. Try again or sign in with your authenticator."));
    } finally {
      setSecurityBusy(false);
    }
  }

  function reportError(error: unknown, fallback: string) {
    if (showSecurityError(error)) return;
    const payload = (error as ApiError | undefined)?.payload as { code?: string; attemptsRemaining?: number } | undefined;
    const remaining = payload?.attemptsRemaining;
    setActionError(`${getErrorMessage(error, fallback)}${typeof remaining === "number" ? ` Attempts left: ${remaining}.` : ""}`);
    if (payload?.code && endCodes.has(payload.code)) { setChallenge(null); setCode(""); void refresh(); }
  }

  async function requestVerification() {
    if (!token || !canStart || action.current) return;
    action.current = true;
    setBusy(true);
    setActionError("");
    setSecurityAction(null);
    setResult(null);
    try {
      const response = await startWithdrawal(token, chosen);
      setChallenge(response);
      setSentAt(Date.now());
      setCode("");
      setNow(Date.now());
    } catch (error) {
      reportError(error, "Could not prepare this withdrawal.");
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  async function verifyWithdrawal() {
    if (!token || !challenge || !expires || Date.now() >= expires || checkResult || action.current || (!passkey && !/^\d{6}$/.test(code))) return;
    action.current = true;
    setBusy(true);
    setActionError("");
    let posted = false;
    try {
      const proof = passkey ? { passkey: await signNativePasskeyChallenge(challenge.publicKey) } : { code };
      posted = true;
      const confirmation = await confirmWithdrawal(token, challenge.challengeRef, proof);
      setResult(confirmation);
      setConfirmedRef(challenge.challengeRef);
      setTrackedRef(challenge.challengeRef);
      setConfirmationDeadline(Date.now() + 120000);
      setChallenge(null);
      setCode("");
      setAmount("");
      setPage("tracking");
      void refresh();
    } catch (error) {
      if (!posted) {
        const message = formatPasskeyError(error);
        setActionError(message.startsWith("Passkey was cancelled") ? message : "This device could not approve the withdrawal. Check your passkey in Account security and try again.");
      } else if (!(error as ApiError)?.status || Number((error as ApiError).status) >= 500) {
        setCheckResult(true);
        setConfirmedRef(challenge.challengeRef);
        setTrackedRef(challenge.challengeRef);
        setConfirmationDeadline(Date.now() + 120000);
        setChallenge(null);
        setCode("");
        setAmount("");
        setPage("tracking");
        void refresh();
      } else {
        reportError(error, "Could not confirm this withdrawal.");
      }
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  const nextUnlock = ledger?.releases.filter((row) => row.stage === "UNLOCKING" && row.rule !== "CHECKIN_CONFIRMED")
    .filter((row) => Date.parse(row.releaseAt) > now).sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))[0];
  const visibleTransfers = transfers.filter((item) => page === "history"
    ? terminal.has(item.state) : !terminal.has(item.state) && item.reference !== trackedTransfer?.reference);
  const visibleReleases = (ledger?.releases ?? []).filter((item) => page === "history" ? terminal.has(item.stage) : !terminal.has(item.stage));

  if(page === "longStays") return <OwnerLongStaysScreen onBack={()=>{setPage("balance");void refresh();}}/>;
  return (
    <View style={styles.screen}>
      <View style={styles.heading}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" disabled={busy || securityBusy} onPress={() => page === "destination" ? setPage("balance") : page === "claims" ? setPage("history") : onBack()} style={styles.iconButton}><ArrowLeft size={20} color={colors.ink} /></Pressable>
        <View style={styles.flex}>
          <AppText variant="titleSm" weight="bold" accessibilityRole="header">{page === "destination" ? "Payout destination" : page === "claims" ? "Older claims" : "Payouts"}</AppText>
          {page !== "destination" && page !== "claims" ? <AppText variant="caption" tone="muted">Invoice balances and withdrawals</AppText> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh payouts" disabled={loading} onPress={() => void refresh()} style={styles.iconButton}><RefreshCw size={17} color={colors.primary} /></Pressable>
      </View>
      <ScrollView ref={content} key={page} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
        {page === "balance" ? <PayoutOverview ledger={ledger} loading={loading} error={readError} resetAt={eatDate(ledger?.dailyResetAt)}/> : null}
        {!data && loading ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading payouts" /> : null}
        {readError ? <View style={styles.notice}><AppText variant="bodySmall" tone="danger">{readError}</AppText><AppButton title="Retry" variant="secondary" onPress={() => void refresh()} /></View> : null}
        {data && ledger && totals ? (
          <>
            {page !== "destination" && page !== "claims" ? <View style={styles.tabs}>
              {TABS.map((tab) => (
                <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected: page === tab.key }}
                  accessibilityLabel={`${tab.label} payouts`} disabled={busy} onPress={() => setPage(tab.key)} style={[styles.tab, page === tab.key && styles.tabActive]}>
                  {tab.key === "balance" ? <Wallet size={15} color={page===tab.key?colors.primary:colors.mutedText}/> : tab.key === "tracking" ? <Clock3 size={15} color={page===tab.key?colors.primary:colors.mutedText}/> : <FileText size={15} color={page===tab.key?colors.primary:colors.mutedText}/>}<AppText variant="caption" weight="bold" tone={page === tab.key ? "primary" : "muted"}>{tab.label}</AppText>
                </Pressable>
              ))}
            </View> : null}
            {result && !confirmedInHistory ? <View style={styles.notice}>
              <AppText variant="bodySmall" weight="bold" tone="primary">Withdrawal request received</AppText>
              <AppText variant="caption" tone="muted">{money(result.total)} requested to {readableDestination(result.destination)}. Check the transfer status for delivery.</AppText>
              {Number(result.recoveryDeduction) > 0 ? <Summary label="Refund deduction" value={money(result.recoveryDeduction)} /> : null}
            </View> : null}
            {checkResult ? <View style={styles.notice}>
              <AppText variant="bodySmall" weight="bold">Check the withdrawal status</AppText>
              <AppText variant="caption" tone="muted">{confirmedInHistory ? "The request appears in your activity." : "The confirmation response was interrupted. Check activity before starting another withdrawal."}</AppText>
              <AppButton title={confirmedInHistory ? "Dismiss" : "Check transfer status"} variant="secondary"
                disabled={loading} onPress={() => confirmedInHistory ? setCheckResult(false) : void refresh()} />
            </View> : null}
            {actionError ? <View style={securityAction ? styles.securityNotice : styles.errorNotice}>
              <AppText accessibilityRole="alert" variant="bodySmall" tone={securityAction ? "warning" : "danger"}>{actionError}</AppText>
              {securityAction === "setup" ? <AppButton title="Account security" variant="secondary" onPress={onSecurity} /> : null}
              {securityAction === "sign-in" ? <>
                {nativePasskeysSupported() ? <AppButton title="Verify sign-in with passkey" variant="secondary" loading={securityBusy} onPress={() => void verifySignIn()} /> : null}
                <AppButton title="Sign in again in the app" variant="ghost" disabled={securityBusy} onPress={() => Alert.alert(
                  "Sign in again?",
                  "Sign in with your passkey or authenticator to continue.",
                  [{ text: "Cancel", style: "cancel" }, { text: "Sign in again", onPress: () => void signOut() }]
                )} />
              </> : null}
            </View> : null}
            {page === "balance" ? <PayoutAccountRow destination={data.destination} unavailable={data.accountUnavailable} coolingUntil={coolingOff ? eatDate(data.activeUsableFrom):undefined} disabled={busy||!!challenge} onEdit={()=>setPage("destination")} onRetry={()=>void refresh()}/> : null}
            {page === "destination" && token ? <OwnerPayoutDestination token={token} current={data.destination}
              previous={data.previousDestinations} usableFrom={coolingOff ? eatDate(data.activeUsableFrom) : ""}
              unavailable={data.accountUnavailable} onReload={refresh} onSecurityError={showSecurityError} />
            : page === "claims" && token ? <LegacyPayoutClaims token={token} finished={false} onDocument={setDocument} />
            : page === "balance" && ledger.enabled ? (
              <>
                <View style={styles.card}>
                  <AppText variant="bodySmall" weight="bold">Release breakdown</AppText>
                  <Summary label="Unlocking" value={money(totals.unlocking)} />
                  {nextUnlock ? <AppText variant="caption" tone="muted">Next scheduled release {eatDate(nextUnlock.releaseAt)}</AppText> : null}
                  <Summary label="In progress" value={money(totals.inProgress)} />
                  <Summary label="On hold" value={money(totals.onHold)} />
                  {Number(ledger.recoveryDue) > 0 ? <Summary label="Refund deductions due" value={money(ledger.recoveryDue)} /> : null}
                </View>
                {!amountWithdrawalsEnabled ? <View style={styles.card}>
                  <AppText variant="bodySmall" weight="bold">Withdrawals are temporarily unavailable</AppText>
                  <AppButton title="Check availability" variant="secondary" disabled={loading} onPress={() => void refresh()} />
                </View> : null}
                {amountWithdrawalsEnabled && data.destination && (totals.available > 0 || challenge) ? (
                  <View style={styles.card}>
                    <View style={styles.line}><LockKeyhole size={16} color={colors.primary} /><AppText variant="bodySmall" weight="bold">Secure withdrawal</AppText></View>
                    {challenge ? (
                      <>
                        <Summary label="You receive" value={money(challenge.total)} />
                        <Summary label="Destination" value={readableDestination(challenge.destination)} />
                        {Number(challenge.recoveryDeduction) > 0 ? <Summary label="Refund deduction" value={money(challenge.recoveryDeduction)} /> : null}
                        <AppText variant="caption" tone={expired ? "danger" : "muted"}>
                          {expired ? "Verification expired. Start again." : passkey ? `Approve with your passkey by ${eatDate(challenge.expiresAt)}.` : `Code sent by ${challenge.channel === "EMAIL" ? "email" : "SMS"}${challenge.sentTo ? ` to ${challenge.sentTo}` : ""}.`}
                        </AppText>
                        {!passkey && !expired ? <AppInput label="6-digit code" keyboardType="number-pad" autoComplete="one-time-code"
                          textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={(text) => setCode(text.replace(/\D/g, ""))} /> : null}
                        <AppButton title={passkey ? "Confirm with passkey" : "Confirm withdrawal"} loading={busy}
                          disabled={expired || (passkey ? !nativePasskeysSupported() : code.length !== 6)} onPress={() => void verifyWithdrawal()} />
                        {passkey ? <AppButton title="Account security" variant="secondary" disabled={busy} onPress={onSecurity} />
                          : <AppButton title="Send a new code" variant="ghost" disabled={busy || !canStart || !expired && now - sentAt < 60000} onPress={() => void requestVerification()} />}
                        <AppButton title="Change amount" variant="ghost" disabled={busy} onPress={() => { setChallenge(null); setCode(""); setActionError(""); }} />
                      </>
                    ) : (
                      <>
                        <AppInput label="Amount in TZS" keyboardType="number-pad" placeholder="Enter a whole amount" maxLength={15} value={amount}
                          onChangeText={(text) => { setAmount(text.trim()); setActionError(""); }} />
                        {amount && !/^\d+$/.test(amount) ? <AppText variant="caption" tone="danger">Enter a whole TZS amount using digits only.</AppText> : null}
                        {chosen > totals.available ? <AppText variant="caption" tone="danger">Today’s available amount is {money(totals.available)}.</AppText> : null}
                        <AppButton title="Review withdrawal" loading={busy} disabled={!canStart} onPress={() => void requestVerification()} />
                      </>
                    )}
                  </View>
                ) : null}
              </>
            ) : page === "tracking" || page === "history" ? (
              <>
                {page === "tracking" && trackedTransfer ? (
                  <TrackedTransfer item={trackedTransfer} delayed={pollDelayed} deduction={trackedTransfer.reference === confirmedRef ? result?.recoveryDeduction : undefined} />
                ) : null}
                {visibleTransfers.length > 0 || ledger.enabled && (page === "history" || !trackedTransfer) ? <View style={styles.card}>
                  <AppText variant="bodySmall" weight="bold">{page === "history" ? "Completed transfers" : trackedTransfer ? "Other withdrawals" : "Withdrawals"}</AppText>
                  {visibleTransfers.length ? visibleTransfers.map((item) => <TransferRow key={item.reference} item={item} onTrack={page === "tracking" ? () => setTrackedRef(item.reference) : undefined} />)
                    : <AppText variant="caption" tone="muted">{page === "history" ? "No completed transfers yet." : awaitingTransfer ? "Waiting for the transfer to appear. This screen updates automatically." : "No transfers in progress."}</AppText>}
                </View> : null}
                {ledger.enabled || visibleReleases.length ? <View style={styles.card}>
                  <AppText variant="bodySmall" weight="bold">{page === "history" ? "Booking payout history" : "Booking releases"}</AppText>
                  {visibleReleases.length ? visibleReleases.map((item) => (
                    <View key={item.invoiceReference} style={styles.listRow}>
                      <Summary label={item.propertyTitle || item.bookingReference} value={money(item.amount)} />
                      <AppText variant="caption" tone="muted">{[labels[item.stage] ?? "Status pending", item.stage === "UNLOCKING" && item.rule !== "CHECKIN_CONFIRMED" ? eatDate(item.releaseAt) : eatDate(item.paidAt), item.invoiceReference].filter(Boolean).join(" · ")}</AppText>
                      {item.reason ? <AppText variant="caption" tone="muted">{item.reason}</AppText> : null}
                      {page === "history" && item.stage !== "CANCELLED" ? <ActionRow title="View payout statement" onPress={() => setDocument({ reference: item.invoiceReference })} /> : null}
                    </View>
                  )) : <AppText variant="caption" tone="muted">No booking payouts in this view.</AppText>}
                </View> : null}
                {page === "tracking" && !ledger.enabled ? <View style={styles.notice}><AppText variant="bodySmall" weight="semiBold">Transfer tracking is unavailable</AppText><ActionRow title="View older payout records" onPress={()=>setPage("claims")}/></View> : null}
                {page === "history" && token ? <>
                  <LegacyPayoutClaims token={token} finished onDocument={setDocument} />
                  <View style={styles.card}><ActionRow title="Open older claims" onPress={() => setPage("claims")} /></View>
                </> : null}
              </>
            ) : null}
          </>
        ) : null}
        {page === "balance" ? <PayoutSupportLinks disabled={busy||securityBusy||!!challenge} onStatements={()=>setPage("history")} onLongStays={()=>setPage("longStays")}/> : null}
        {!data && page === "history" && token ? <LegacyPayoutClaims token={token} finished onDocument={setDocument}/> : null}
      </ScrollView>
      {token && document ? <PayoutDocumentViewer token={token} document={document} onClose={() => setDocument(null)} /> : null}
    </View>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <View style={styles.line}><AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{label}</AppText>
    <AppText variant="caption" weight="bold" style={styles.number}>{value}</AppText></View>;
}

function TrackedTransfer({ item, delayed, deduction }: { item: Transfer; delayed: boolean; deduction?: number }) {
  const status = labels[item.state] ?? "Status pending";
  const moving = active.has(item.state);
  const finished = item.state === "PAID";
  const waiting = item.state === "CHECKING" || item.state === "UNDER_REVIEW";
  const returned = item.state === "RETURNED";
  return (
    <View style={styles.tracker}>
      <View style={styles.trackerHeader}>
        <View style={styles.line}>
          <AppText variant="bodySmall" weight="semiBold" tone="muted" style={styles.flex}>Withdrawal</AppText>
          <View style={[styles.status, (moving || finished) && styles.statusActive, waiting && styles.statusWaiting, returned && styles.statusReturned]}>
            {finished ? <Check size={14} color={colors.primary} /> : waiting ? <Clock3 size={14} color="#92500c" />
              : returned ? <ArrowDownLeft size={14} color="#a12730" /> : moving ? <View style={styles.statusDot} /> : null}
            <AppText variant="caption" weight="bold" tone={waiting ? "warning" : returned ? "danger" : moving || finished ? "primary" : "default"} accessibilityLiveRegion="polite">{status}</AppText>
          </View>
        </View>
        <AppText variant="headline" weight="extraBold" tone="primary">{money(item.amount)}</AppText>
        <View style={styles.destination}>
          <View style={styles.mark}><Landmark size={18} color={colors.primary} /></View>
          <View style={styles.flex}>
            <AppText variant="caption" tone="muted">Destination</AppText>
            <AppText variant="bodySmall" weight="bold">{readableDestination(item.destination)}</AppText>
          </View>
        </View>
      </View>
      <View style={styles.trackerBody}>
        <AppText variant="bodySmall" weight="bold">Transfer timeline</AppText>
        {moving ? <AppText variant="caption" tone="muted">{delayed ? "Connection interrupted. Retrying automatically." : "Updates automatically"}</AppText> : null}
        <TransferTimeline item={item} />
        {Number(deduction) > 0 ? <Summary label="Refund deduction" value={money(deduction)} /> : null}
        <View style={styles.reference}>
          <AppText variant="caption" tone="muted">Transfer reference</AppText>
          <AppText variant="caption" weight="semiBold" selectable>{item.reference}</AppText>
        </View>
      </View>
    </View>
  );
}

function TransferTimeline({ item }: { item: Transfer }) {
  const phase = ["CHECKING", "UNDER_REVIEW"].includes(item.state) ? 1 : item.state === "SENDING" ? 2 : item.state === "PAID" ? 3 : 0;
  const steps = [
    { label: "Requested", date: item.requestedAt, hint: "Transfer is queued" },
    { label: "Transfer check", date: item.checkedAt, hint: "Reviewing transfer details" },
    { label: "Sending payout", date: item.sendingAt },
    { label: "Paid", date: item.paidAt },
  ];
  const stopped = terminal.has(item.state) && item.state !== "PAID";
  const events = stopped ? [
    ...steps.filter((step) => eatDate(step.date)),
    { label: labels[item.state] ?? "Closed", date: item.returnedAt, hint: undefined },
  ] : steps;
  return <View style={styles.timeline}>
    {events.map((step, index) => {
      const current = active.has(item.state) && phase === index;
      const done = stopped ? index < events.length - 1 : item.state === "PAID" || index < phase;
      const detail = eatDate(step.date) || (current ? step.hint : "");
      return <View key={step.label} style={styles.timelineRow}>
        <View style={styles.timelineRail}>
          {index < events.length - 1 ? <View style={[styles.connector, done && (stopped || index < phase) && styles.connectorDone]} /> : null}
          <View style={[styles.step, done && styles.stepDone, current && styles.stepCurrent]}>
            {done ? <Check size={13} color={colors.white} /> : current ? <View style={styles.statusDot} /> : null}
          </View>
        </View>
        <View style={[styles.stepBody, current && styles.stepBodyCurrent]}>
          <AppText variant="bodySmall" weight={done || current ? "bold" : "medium"} tone={current ? "primary" : done || stopped ? undefined : "muted"}>{step.label}</AppText>
          {detail ? <AppText variant="caption" tone="muted">{detail}</AppText> : null}
        </View>
      </View>;
    })}
  </View>;
}

function TransferRow({ item, onTrack }: { item: Transfer; onTrack?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const date = item.returnedAt || item.paidAt || item.sendingAt || item.checkedAt || item.requestedAt;
  const Icon = item.state === "RETURNED" ? ArrowDownLeft : ArrowUpRight;
  return <View style={styles.listRow}>
    <Pressable accessibilityRole="button" accessibilityState={onTrack ? undefined : { expanded }} onPress={onTrack ?? (() => setExpanded((open) => !open))} style={[styles.line, styles.webRow]}>
      <View style={styles.mark}><Icon size={17} color={colors.primary} /></View>
      <View style={styles.flex}>
        <Summary label={labels[item.state] ?? "Status pending"} value={money(item.amount)} />
        <AppText variant="caption" tone="muted">{[readableDestination(item.destination), eatDate(date)].filter(Boolean).join(" · ")}</AppText>
      </View>
      {onTrack ? <ChevronRight size={16} color={colors.primary} /> : <ChevronDown size={16} color={colors.primary} style={expanded ? styles.openChevron : undefined} />}
    </Pressable>
    {expanded ? <View style={styles.transferDetails}>
      <AppText variant="caption" tone="muted" selectable>{item.reference}</AppText>
      <TransferTimeline item={item} />
    </View> : null}
  </View>;
}

function ActionRow({ title, onPress }: { title: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={[styles.line, styles.webRow]}>
    <AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{title}</AppText><ChevronRight size={17} color={colors.primary} />
  </Pressable>;
}

const styles = StyleSheet.create({ longStayLink: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, longStayIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  screen: { flex: 1, backgroundColor: "#F6F9F6" },
  heading: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  flex: { flex: 1, minWidth: 0 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  content: { padding: 14, paddingTop: 6, gap: 14 },
  tabs: { flexDirection: "row", gap: 5, borderBottomWidth: 1, borderBottomColor: "#D4E0D8", paddingBottom: 5 },
  tab: { flex: 1, minHeight: 42, flexDirection:"row", gap:6, alignItems: "center", justifyContent: "center", borderRadius: 4 },
  tabActive: { backgroundColor: "#E6F0E9", borderBottomWidth: 2, borderBottomColor: "#087567" },
  balance: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: spacing[4], gap: spacing[1] },
  light: { color: colors.white },
  card: { backgroundColor: colors.white, borderRadius: 7, borderWidth: 1, borderColor: "#D7E1DB", padding: 14, gap: 10 },
  notice: { backgroundColor: colors.brand[50], borderRadius: radius.md, padding: spacing[3], gap: spacing[2] },
  securityNotice: { backgroundColor: "#fff7e6", borderColor: "#faeacc", borderWidth: 1, borderRadius: radius.md, padding: spacing[3], gap: spacing[2] },
  errorNotice: { backgroundColor: "#fff1f1", borderColor: "#f8e0e0", borderWidth: 1, borderRadius: radius.md, padding: spacing[3], gap: spacing[2] },
  line: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  number: { fontVariant: ["tabular-nums"], textAlign: "right", flexShrink: 1 },
  mark: { width: 34, height: 34, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50], borderRadius: radius.sm },
  listRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing[2], gap: spacing[1] },
  webRow: { minHeight: 44 },
  transferDetails: { backgroundColor: colors.surface, borderRadius: radius.sm, padding: spacing[2], gap: spacing[1] },
  tracker: { borderWidth: 1, borderColor: colors.borderBrand, borderRadius: radius.md, backgroundColor: colors.white, overflow: "hidden" },
  trackerHeader: { padding: spacing[4], gap: spacing[2], backgroundColor: colors.brand[50], borderBottomWidth: 1, borderBottomColor: colors.borderBrand },
  status: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[2], paddingVertical: 5, backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border },
  statusActive: { borderColor: colors.borderBrand },
  statusWaiting: { backgroundColor: "#fff7e6", borderColor: "#faeacc" },
  statusReturned: { backgroundColor: "#fff1f1", borderColor: "#f8e0e0" },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  destination: { flexDirection: "row", alignItems: "center", gap: spacing[2], padding: spacing[2], backgroundColor: colors.white, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.borderBrand },
  trackerBody: { padding: spacing[4], gap: spacing[2] },
  timeline: { gap: 0, paddingVertical: spacing[1] },
  timelineRow: { flexDirection: "row", alignItems: "stretch", gap: spacing[2], minHeight: 44 },
  timelineRail: { width: 24, alignItems: "center" },
  connector: { position: "absolute", top: 20, bottom: -14, width: 2, backgroundColor: colors.border },
  connectorDone: { backgroundColor: colors.primary },
  step: { marginTop: 9, width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  stepDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepCurrent: { borderWidth: 2, borderColor: colors.primary },
  stepBody: { flex: 1, minWidth: 0, paddingHorizontal: spacing[2], paddingVertical: 9, borderRadius: radius.sm, marginBottom: 2, gap: 2 },
  stepBodyCurrent: { backgroundColor: colors.brand[50] },
  reference: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing[2], gap: 2 },
  openChevron: { transform: [{ rotate: "180deg" }] },
});
