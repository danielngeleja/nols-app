import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BedDouble, CalendarX, Car, Check, ChevronRight, Clock3, DoorClosed, House, KeyRound, type LucideIcon, Phone, Wallet } from "lucide-react-native";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { fetchMove, fetchMoveBooking, kmAway, type MoveBooking, type MoveParty, type MovePlace, moveReach, type MoveStep, moveWait, moveWaits, type MoveWhy, type OpenMove, sendMove, type StayMove } from "../bookings/moveStay";
import { cancelDates, cancelDay, tidyTitle, tzs } from "../cancellations";
import { AppButton, AppText, LoadProblem, PageLoading, SafeScreen, ScreenHeader, SheetModal, useSheetBottomInset } from "../components";
import { CostStop } from "../components/CostTrip";
import { MoveScene } from "../components/move/MoveScene";
import { PlaceChoice, PlaceLooks } from "../components/move/PlaceChoice";
import { callNoLSAF } from "../components/SupportWays";
import { getErrorMessage } from "../lib/apiClient";
import type { RootStackParamList } from "../navigation/types";
import { colors, fonts, radius, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "MoveStay">;
const EVERY = 20_000;
const WHY: Array<{ key: MoveWhy; name: string; Icon: LucideIcon }> = [
  { key: "HOST_SAID_NO", name: "The host said no", Icon: DoorClosed },
  { key: "CLOSED", name: "Closed, or nobody is there", Icon: Clock3 },
  { key: "NOT_AS_BOOKED", name: "The room is not what I booked", Icon: BedDouble }
];

/** A stay whose host cannot take the guest: the road from the old door to the new one, and the one thing to do now. */
export function MoveStayScreen({ navigation, route }: Props) {
  const { token } = useAuth(), { reference } = route.params;
  const [booking, setBooking] = useState<MoveBooking | null>(null), [move, setMove] = useState<StayMove | null>(null), [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(""), [wrong, setWrong] = useState("");
  const [party, setParty] = useState<MoveParty | null>(null), [picked, setPicked] = useState<MovePlace | null>(null), [found, setFound] = useState<number | null>(null), [turn, setTurn] = useState(0);
  const [asking, setAsking] = useState<"place" | "money" | "keep" | null>(null), [note, setNote] = useState("");
  const locked = useRef(false);

  const load = useCallback(async () => {
    if (!token) return setFailed("Please sign in to see your stay.");
    try {
      const [stay, now] = await Promise.all([fetchMoveBooking(token, reference), fetchMove(token, reference)]);
      setBooking(stay); setMove(now); setFailed(null);
    } catch (problem) { setFailed(getErrorMessage(problem, "This stay could not be read.")); }
  }, [reference, token]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  // While a host or our team has to answer, the page looks again by itself, and only when it is in front.
  const waits = moveWaits(move);
  useFocusEffect(useCallback(() => {
    if (!waits) return undefined;
    const every = setInterval(() => { if (AppState.currentState === "active") void load(); }, EVERY);
    return () => clearInterval(every);
  }, [load, waits]));

  const open = move && move.stage !== "NONE" ? move : null;
  // The people of the booking, until the guest changes them.
  const people = party ?? open?.party ?? { guests: 1, children: 0 };
  useEffect(() => { if (open?.stage !== "CHOOSE") { setPicked(null); setParty(null); } }, [open?.stage]);

  async function act(step: MoveStep, name: string = step.action) {
    if (!token || locked.current) return;
    locked.current = true;
    setBusy(name); setWrong("");
    try { await sendMove(token, reference, step); setAsking(null); setNote(""); } catch (problem) {
      setWrong(getErrorMessage(problem, "This did not work. Try again."));
      setAsking(null);
      setTurn((now) => now + 1);
    }
    await load();
    setBusy(""); locked.current = false;
  }

  const title = tidyTitle(booking?.property?.title || route.params.title), back = () => navigation.goBack();
  const head = (big: string) => <ScreenHeader title={big} subtitle={booking ? cancelDates(booking) : undefined} onBack={back} />;
  if (!booking || !move) return <SafeScreen contentStyle={styles.page}>{head(title)}{failed ? <LoadProblem what="This stay" message={failed} onRetry={() => void load()} /> : <PageLoading label="Loading your stay" />}</SafeScreen>;
  const alert = wrong ? <AppText accessibilityRole="alert" variant="label" weight="semiBold" tone="danger">{wrong}</AppText> : null;

  if (!open) return (
    <SafeScreen contentStyle={styles.page}>
      {head(booking.movedFrom ? "Your new place" : title)}
      {booking.movedFrom ? <Moved booking={booking} title={title} onOpen={() => navigation.navigate("PropertyDetail", { slug: booking.propertySlug ?? undefined, title })}
        onRide={() => navigation.navigate("AddTransport", { bookingId: booking.id, bookingRef: reference, propertyId: booking.property?.id ?? null, propertyTitle: title })} />
        : <Start can={move.stage === "NONE" && move.canStart} often={move.stage === "NONE" && move.tooOften} busy={busy === "START"} alert={alert} onStart={(why, words) => void act({ action: "START", why, note: words })}
          onCancel={booking.code?.status === "ACTIVE" && Date.now() < Date.parse(booking.checkIn) ? () => navigation.navigate("CancelBooking", { reference, propertyTitle: title }) : undefined} />}
    </SafeScreen>
  );

  const { stage, offer } = open, from = tidyTitle(open.from), wait = moveWait(open.until), refund = stage === "REFUND", choose = stage === "CHOOSE";
  const to = choose ? picked : offer, toName = to ? tidyTitle(to.title) : undefined, first = stage === "ASKING" || stage === "DISPUTED", last = stage === "NEW_HOST" || stage === "READY";
  const see = (slug: string, name: string) => navigation.navigate("PropertyDetail", { slug, title: tidyTitle(name) });
  const keep: Way | null = open.canStop && stage !== "OFFERED" ? { name: "Keep my stay", go: () => setAsking("keep") } : null, call: Way = { name: "Call NoLSAF", Icon: Phone, go: () => void callNoLSAF() };
  const offered = offer ? <Pressable accessibilityRole="button" accessibilityLabel={`See ${tidyTitle(offer.title)}`} onPress={() => see(offer.slug, offer.title)} style={({ pressed }) => [styles.card, styles.offer, pressed && styles.pressed]}><PlaceLooks place={offer} /><ChevronRight color={colors.primary} size={19} /></Pressable> : null;

  return (
    <SafeScreen contentStyle={styles.page}>
      {head(refund ? "Your money back" : "Your move")}
      {refund ? (
        <View style={[styles.card, styles.pad]}>
          <AppText variant="label" weight="semiBold" tone="muted">You asked for</AppText>
          <AppText variant="headline" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit>{tzs(open.paid)}</AppText>
          <AppText variant="label" tone="muted">All you paid for {from}</AppText>
        </View>
      ) : (
        <View style={styles.card}>
          <MoveScene from={from} to={toName} km={to ? kmAway(to.km).replace(" away", "") : undefined} reach={choose && picked ? moveReach("OFFERED") : moveReach(stage)}
            left={stage === "ASKING" ? "asked" : stage === "DISPUTED" ? "open" : "closed"} right={!to ? "blank" : stage === "NEW_HOST" || (picked?.asksHost && choose) ? "asked" : "ready"} />
          <View style={styles.same}><Check color={colors.primary} size={15} strokeWidth={3} /><AppText variant="label" weight="semiBold" style={styles.flex}>Same dates, nothing more to pay</AppText></View>
        </View>
      )}
      {alert}

      <View>
        <CostStop Icon={DoorClosed} title={first ? stage === "DISPUTED" ? "Your host says your room is ready" : "We asked your host" : `${from} cannot host you`} says={first ? undefined : refund ? "They could not take you" : "You do not lose your stay"} state={first ? "open" : "done"}>
          <View style={styles.gap}>
            {stage === "DISPUTED" ? <AppText variant="bodySmall" tone="muted">NoLSAF is checking with them and will call you. Your booking and code still work.</AppText> : <Answer who="They" wait={wait} late="They have not answered. NoLSAF is following up." />}
            <Ways ways={[keep, call]} off={Boolean(busy)} />
          </View>
        </CostStop>

        {refund ? <CostStop Icon={House} title="No other place" says="None of them suited you, or none was free" state="done" /> : (
          <CostStop Icon={House} title={choose ? "Choose your new place" : stage === "OFFERED" ? "We found you a place" : last ? toName ?? "Your new place" : "Choose a new place"} says={last && offer ? kmAway(offer.km) : undefined} state={choose || stage === "OFFERED" ? "open" : last ? "done" : "later"}>
            {choose && token ? (
              <View style={styles.gap}>
                <PlaceChoice token={token} reference={reference} party={people} picked={picked?.key ?? null} turn={turn} onParty={setParty} onPick={setPicked} onFound={setFound} />
                {picked ? <AppButton title={picked.asksHost ? "Ask this host" : "Move me there"} loading={busy === "CHOOSE"} onPress={() => setAsking("place")} /> : null}
                {found === 0 ? <AppButton title="Ask for my money back" onPress={() => setAsking("money")} /> : null}
                <Ways ways={[picked ? { name: "See this place", go: () => see(picked.slug, picked.title) } : null, found ? { name: "None suits me", go: () => setAsking("money") } : null, picked ? null : keep]} off={Boolean(busy)} />
              </View>
            ) : (
              <View style={styles.gap}>
                {offered}
                <AppButton title="Yes, move me there" loading={busy === "AGREE"} disabled={Boolean(busy)} onPress={() => void act({ action: "AGREE" })} />
                <AppButton title="Show me another" variant="ghost" disabled={Boolean(busy)} onPress={() => void act({ action: "DECLINE" })} />
              </View>
            )}
          </CostStop>
        )}

        <CostStop last Icon={refund ? Wallet : KeyRound} title={refund ? "NoLSAF checks it" : stage === "NEW_HOST" ? "We asked the new host" : stage === "READY" ? "Your place is ready" : "Get your new code"} state={last || refund ? "open" : "later"}>
          <View style={styles.gap}>
            {refund ? <AppText variant="bodySmall" tone="muted">Then all of it goes back the way you paid. We tell you when it is sent.</AppText>
              : stage === "READY" ? <AppText variant="bodySmall" tone="muted">NoLSAF is finishing the move. Your new code comes here and by SMS.</AppText>
              : <Answer who="They" wait={wait} late="They have not answered yet. You can wait, or choose another place." />}
            {last ? offered : null}
            <Ways ways={[open.canChange ? { name: "Choose another", go: () => void act({ action: "CHANGE" }) } : call, last ? keep : null]} off={Boolean(busy)} />
          </View>
        </CostStop>
      </View>

      <Ask visible={asking === "place"} title={`Stay at ${picked ? tidyTitle(picked.title) : ""}?`} yes={picked?.asksHost ? "Ask this host" : "Move me there"} busy={busy === "CHOOSE"} onClose={() => setAsking(null)}
        onYes={() => picked && void act({ action: "CHOOSE", key: picked.key, ...people })}>
        <Fact>{`Same dates, ${people.guests} ${people.guests === 1 ? "guest" : "guests"}`}</Fact>
        <Fact>{picked?.refund ? `${tzs(picked.refund)} goes back the way you paid` : "Nothing more to pay"}</Fact>
        <Fact>{picked?.asksHost ? "Your old code stops once the host says yes" : "Your new code comes at once, the old one stops"}</Fact>
        <Fact care>You can move only once</Fact>
      </Ask>
      <Ask visible={asking === "money"} title="Ask for your money back?" yes={`Ask for ${tzs(open.paid)} back`} busy={busy === "NONE"} onClose={() => setAsking(null)} onYes={() => void act({ action: "NONE", note: note.trim(), ...people })}>
        <Fact>NoLSAF checks it, then sends all of it</Fact>
        <Fact care>{`Your stay at ${from} ends`}</Fact>
        <Words value={note} onChange={setNote} hint={found ? "Why did none suit you?" : "Anything to add?"} />
      </Ask>
      <Ask visible={asking === "keep"} title={`Keep ${from}?`} yes="Keep my stay" busy={busy === "STOP"} onClose={() => setAsking(null)} onYes={() => void act({ action: "STOP" })}>
        <Fact>We stop looking for another place</Fact>
        <Fact>Your booking and code stay as they are</Fact>
      </Ask>
    </SafeScreen>
  );
}

type Way = { name: string; Icon?: LucideIcon; go: () => void };
/** The other ways out, joined in one row under the main button. */
function Ways({ ways, off }: { ways: Array<Way | null>; off: boolean }) {
  const real = ways.filter((way): way is Way => Boolean(way));
  return real.length ? (
    <View style={styles.ways}>{real.map(({ name, Icon, go }, i) => (
      <Pressable key={name} accessibilityRole="button" disabled={off} onPress={go} style={({ pressed }) => [styles.out, i > 0 && styles.beside, pressed && styles.pressed]}>
        {Icon ? <Icon color={colors.primary} size={15} /> : null}<AppText variant="label" weight="bold" tone="primary" numberOfLines={1} maxFontSizeMultiplier={1.15}>{name}</AppText>
      </Pressable>
    ))}</View>
  ) : null;
}

/** Until when they may answer, and how long that still is. */
function Answer({ who, wait, late }: { who: string; wait: ReturnType<typeof moveWait>; late: string }) {
  if (!wait || wait.late) return <AppText variant="bodySmall" tone="muted">{late}</AppText>;
  return (
    <View style={[styles.card, styles.clock]}>
      <Clock3 color={colors.warningText} size={20} />
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="bold">{who} answer by {wait.by}</AppText>
        <AppText variant="label" weight="bold" tone="warning">{wait.left}</AppText>
        <AppText variant="label" tone="muted">We will text you</AppText>
      </View>
    </View>
  );
}

/** "Something is wrong with this stay": the honest way out for each reason. */
function Start({ can, often, busy, alert, onStart, onCancel }: { can: boolean; often: boolean; busy: boolean; alert: ReactNode; onStart: (why: MoveWhy, note: string) => void; onCancel?: () => void }) {
  const [why, setWhy] = useState<MoveWhy | null>(null), [note, setNote] = useState("");
  const way = (Icon: LucideIcon, name: string, says: string, go: () => void, ruled = false) => (
    <Pressable key={name} accessibilityRole="button" onPress={go} style={({ pressed }) => [styles.way, ruled && styles.ruled, pressed && styles.pressed]}>
      <Icon color={colors.primary} size={20} /><View style={styles.flex}><AppText variant="bodySmall" weight="bold">{name}</AppText><AppText variant="label" tone="muted">{says}</AppText></View><ChevronRight color={colors.primary} size={18} />
    </Pressable>
  );
  return (
    <>
      {can ? (
        <View style={styles.card}>
          <View style={styles.ask}><AppText accessibilityRole="header" variant="titleSm" weight="bold">The place cannot take you?</AppText><AppText variant="label" tone="muted">We find another near it. Same dates, nothing more to pay.</AppText></View>
          <View accessibilityRole="radiogroup">{WHY.map(({ key, name, Icon }) => {
            const on = key === why;
            return <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setWhy(on ? null : key)} style={[styles.way, styles.ruled, on && styles.on]}><Icon color={on ? colors.white : colors.primary} size={20} /><AppText variant="bodySmall" weight={on ? "bold" : "semiBold"} tone={on ? "inverse" : "default"} style={styles.flex}>{name}</AppText>{on ? <Check color={colors.white} size={18} strokeWidth={3} /> : null}</Pressable>;
          })}</View>
          {why ? <View style={[styles.pad, styles.gap, styles.ruled]}><Words value={note} onChange={setNote} hint="Tell us more, if you like" />{alert}<AppButton title="Find me another place" loading={busy} onPress={() => onStart(why, note.trim())} /></View> : null}
        </View>
      ) : (
        <View style={[styles.card, styles.pad, styles.gap]}>
          <View><AppText accessibilityRole="header" variant="titleSm" weight="bold">Talk to us about this stay</AppText><AppText variant="bodySmall" tone="muted">{often ? "We already looked twice. Our team will sort it out with you." : "Our team moves this one with you by phone."}</AppText></View>
          <AppButton title="Call NoLSAF" icon={<Phone color={colors.white} size={17} />} onPress={() => void callNoLSAF()} />
        </View>
      )}
      {onCancel || can ? <View style={styles.card}>{onCancel ? way(CalendarX, "My plans changed", "See your refund and cancel", onCancel) : null}{can ? way(Phone, "Something else", "Call NoLSAF", () => void callNoLSAF(), Boolean(onCancel)) : null}</View> : null}
    </>
  );
}

/** The move is done: the new door, its code, and what comes back. */
function Moved({ booking, title, onOpen, onRide }: { booking: MoveBooking; title: string; onOpen: () => void; onRide: () => void }) {
  const was = booking.movedFrom!, code = booking.code?.code || booking.code?.codeVisible, works = booking.code?.status === "ACTIVE";
  return (
    <>
      <View style={styles.card}>
        <MoveScene from={tidyTitle(was.title)} to={title} reach={1} left="closed" right="ready" />
        {code && works ? <View style={[styles.code, styles.ruled]}><AppText variant="label" weight="semiBold" tone="muted">Your new code</AppText><AppText variant="headline" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit selectable style={styles.digits}>{code}</AppText><AppText variant="label" tone="muted">The old code no longer works</AppText></View> : null}
        {was.back ? <View style={[styles.way, styles.ruled]}><Wallet color={was.backSent ? colors.success : colors.warningText} size={20} /><View style={styles.flex}><AppText variant="bodySmall" weight="bold">{tzs(was.back)} {was.backSent ? "was sent back to you" : "is coming back to you"}</AppText><AppText variant="label" tone="muted">Your new place costs less</AppText></View></View> : null}
        <View style={styles.same}><Check color={colors.primary} size={15} strokeWidth={3} /><AppText variant="label" weight="semiBold" style={styles.flex}>{was.at ? `Moved ${cancelDay(was.at)}. ` : ""}Nothing more to pay</AppText></View>
      </View>
      <View style={styles.gap}>
        <AppButton title="See the place" onPress={onOpen} />
        {works ? <AppButton title="Add a ride there" variant="secondary" icon={<Car color={colors.primary} size={18} />} onPress={onRide} /> : null}
        <AppButton title="Call NoLSAF" variant="ghost" icon={<Phone color={colors.primary} size={17} />} onPress={() => void callNoLSAF()} />
      </View>
    </>
  );
}

function Fact({ care, children }: { care?: boolean; children: string }) {
  return <View style={styles.fact}><View style={[styles.dot, care && styles.care]}>{care ? <AppText variant="caption" weight="bold" tone="inverse">!</AppText> : <Check color={colors.white} size={12} strokeWidth={3.4} />}</View><AppText variant="bodySmall" weight="semiBold" style={styles.flex}>{children}</AppText></View>;
}
function Words({ value, onChange, hint }: { value: string; onChange: (next: string) => void; hint: string }) {
  return <TextInput value={value} onChangeText={onChange} multiline maxLength={300} placeholder={hint} accessibilityLabel={hint} placeholderTextColor={colors.softText} textAlignVertical="top" style={styles.input} />;
}
/** The last look before a step that cannot be taken back. */
function Ask({ visible, title, yes, busy, onYes, onClose, children }: { visible: boolean; title: string; yes: string; busy: boolean; onYes: () => void; onClose: () => void; children: ReactNode }) {
  const inset = useSheetBottomInset(spacing[3]), close = () => { if (!busy) onClose(); };
  return (
    <SheetModal visible={visible} onRequestClose={close}>
      <View style={styles.over}>
        <Pressable accessible={false} style={styles.behind} onPress={close} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: inset }]}>
          <AppText accessibilityRole="header" variant="titleSm" weight="bold">{title}</AppText>
          <View style={styles.facts}>{children}</View>
          <AppButton title={yes} loading={busy} onPress={onYes} />
          <AppButton title="Go back" variant="ghost" disabled={busy} onPress={close} />
        </View>
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  page: { gap: spacing[4], paddingBottom: spacing[8] },
  card: { overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#c6ddd5", backgroundColor: colors.white },
  pad: { padding: spacing[4] },
  gap: { gap: spacing[2] },
  ruled: { borderTopWidth: 1, borderColor: "#dfebe7" },
  same: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: spacing[3], paddingVertical: 8, borderTopWidth: 1, borderColor: "#dfebe7", backgroundColor: "#eef8f5" },
  offer: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  clock: { flexDirection: "row", alignItems: "center", gap: 10, padding: spacing[3], borderColor: "#ecd2ab", backgroundColor: "#fff6e9" },
  ask: { gap: 2, padding: spacing[4] },
  way: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: 9 },
  on: { backgroundColor: colors.primary },
  ways: { flexDirection: "row", overflow: "hidden", borderRadius: radius.md, borderWidth: 1, borderColor: "#a9cfc3", backgroundColor: colors.white },
  out: { flexGrow: 1, minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 8 },
  beside: { borderLeftWidth: 1, borderColor: "#d3e4de" },
  code: { alignItems: "center", padding: spacing[3] },
  digits: { letterSpacing: 3 },
  fact: { flexDirection: "row", alignItems: "center", gap: 10 },
  facts: { gap: 11, paddingVertical: spacing[2] },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  care: { backgroundColor: "#b45309" },
  input: { minHeight: 70, borderRadius: radius.sm, borderWidth: 1, borderColor: "#a9cfc3", padding: spacing[3], color: colors.ink, fontFamily: fonts.regular, fontSize: 15 },
  over: { flex: 1, justifyContent: "flex-end" },
  behind: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2, 6, 23, 0.45)" },
  sheet: { gap: spacing[2], borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, paddingTop: spacing[4], paddingHorizontal: spacing[4], backgroundColor: colors.white }
});
