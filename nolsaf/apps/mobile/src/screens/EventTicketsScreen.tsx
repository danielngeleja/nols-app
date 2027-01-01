import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CheckCircle2, CloudOff } from "lucide-react-native";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { AppButton, AppText, ConfirmSheet, LoadProblem, PageLoading, ScreenHeader } from "../components";
import { NewRunnerSheet } from "../components/event/NewRunnerSheet";
import { TicketCard } from "../components/event/TicketCard";
import { useTickets } from "../components/event/useTickets";
import type { Runner } from "../events/eventEntry";
import { changeRunner, giveBackEntry } from "../events/eventsApi";
import { money } from "../events/eventWords";
import type { Ticket } from "../events/tickets";
import type { ApiError } from "../lib/apiClient";
import { RootStackParamList } from "../navigation/types";
import { colors, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "EventTickets">;
const savedOn = (at: number) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
const firstName = (name: string) => name.trim().split(/\s+/)[0];

/** The entries bought with a stay: a ticket for each runner, also without internet. */
export function EventTicketsScreen({ navigation, route }: Props) {
  const { order } = route.params, { token } = useAuth();
  const { page, savedAt, failed, asking, load } = useTickets(order);
  const [open, setOpen] = useState(0);
  const [doing, setDoing] = useState<{ what: "name" | "back"; ticket: Ticket } | null>(null);
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [done, setDone] = useState("");

  const start = (what: "name" | "back") => { const ticket = page?.tickets[open]; if (!ticket) return; setWrong(""); setDone(""); setDoing({ what, ticket }); };
  async function send(runner?: Runner) {
    if (!doing || busy) return;
    const { ticket } = doing;
    setBusy(true);
    setWrong("");
    try {
      if (runner) await changeRunner(order, ticket.code, runner, token);
      else await giveBackEntry(order, ticket.code, token);
      setDoing(null);
      setDone(runner ? `${firstName(runner.name)} has the ticket now.` : "Given back. We send the money the way you paid.");
      await load();
    } catch (error) {
      const status = (error as ApiError).status;
      // Without an answer it may have been done all the same, so what is true now is asked for.
      if (!status || status === 409) await load();
      setWrong(status ? (error as ApiError).message : "We got no answer. Close this and look at the ticket before you try again.");
    } finally {
      setBusy(false);
    }
  }

  const gone = failed?.status === 404, live = Boolean(page?.mine) && savedAt == null, last = page && !page.event.calledOff ? page : null;
  const until = last && live && last.tickets.some((t) => t.state === "VALID") ? [last.returnUntil ? `Give back until ${last.returnUntil}.` : null, last.nameUntil ? `Change a runner until ${last.nameUntil}.` : "Names are closed now."].filter(Boolean).join("\n") : null;
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.root}>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} colors={[colors.primary]} tintColor={colors.primary} />}>
        <ScreenHeader title="Your tickets" onBack={() => navigation.goBack()} />
        {page && !gone ? (
          <>
            {savedAt != null && failed ? (
              <View style={styles.saved}>
                <CloudOff color={colors.primary} size={20} />
                <View style={styles.flex}><AppText variant="bodySmall" weight="bold">Saved on this phone</AppText><AppText variant="label" tone="muted">From {savedOn(savedAt)} EAT. Connect to make changes.</AppText></View>
              </View>
            ) : done ? (
              <View accessibilityLiveRegion="polite" style={styles.saved}><CheckCircle2 color={colors.primary} size={20} /><AppText variant="bodySmall" weight="bold" style={styles.flex}>{done}</AppText></View>
            ) : null}
            <TicketCard page={page} open={open} onOpen={setOpen} onChangeRunner={live && last?.nameUntil ? () => start("name") : undefined} onGiveBack={live && last?.returnUntil ? () => start("back") : undefined} />
            {until ? <AppText variant="label" tone="muted" style={styles.center}>{until}</AppText> : null}
            {page.event.slug ? <AppButton title="See the event" variant="secondary" onPress={() => navigation.navigate("Event", { slug: page.event.slug!, name: page.event.title })} /> : null}
          </>
        ) : failed ? <LoadProblem what="Your tickets" message={gone ? "These tickets were not found." : failed.message} onRetry={() => void load()} retrying={asking} />
          : <PageLoading label="Loading your tickets" />}
      </ScrollView>
      {doing?.what === "name" && page ? <NewRunnerSheet from={firstName(doing.ticket.name)} shirt={doing.ticket.shirt} shirts={page.shirts} busy={busy} wrong={wrong} onSend={(runner) => void send(runner)} onClose={() => setDoing(null)} /> : null}
      <ConfirmSheet
        visible={doing?.what === "back"} destructive loading={busy}
        title={wrong ? "Not given back" : "Give this entry back?"}
        message={wrong || (doing && page ? `${money(page.fee)} comes back the way you paid. ${firstName(doing.ticket.name)} cannot run with this ticket any more. Your stay does not change.` : "")}
        confirmLabel="Give it back" cancelLabel={wrong ? "Close" : "Keep it"}
        onConfirm={() => void send()} onCancel={() => { if (!busy) setDoing(null); }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  body: { flexGrow: 1, gap: spacing[4], padding: spacing[4], paddingBottom: spacing[8] },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  saved: { flexDirection: "row", alignItems: "center", gap: spacing[3] }
});
