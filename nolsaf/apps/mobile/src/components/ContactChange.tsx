import { Check, LockKeyhole, Mail, MonitorSmartphone, Phone } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";

import { authorizeContactChange, confirmContactChange, requestContactChange } from "../auth/authApi";
import { codeProblem, sendProblem } from "../auth/contactChange";
import type { ContactField as Field } from "../auth/types";
import type { ApiError } from "../lib/apiClient";
import { EMAIL_PATTERN } from "../lib/contact";
import { DEFAULT_PHONE_COUNTRY_CODE, isPhoneLengthValid } from "../lib/phone";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";
import { AuthField } from "./AuthField";
import { CodeStep } from "./CodeStep";
import { ContactField } from "./ContactField";

type Props = {
  field: Field;
  value?: string | null;
  verified: boolean;
  token: string | null;
  onChanged: () => Promise<void>;
  /** Where the row stands in the card: the two contacts hang on one line. */
  place?: "first" | "last" | "alone";
};
type Step = "value" | "proof" | "authorize" | "verify";

const WAIT = 60;

/** One contact. Changing it opens its steps on the same line: the new one, check it is you, check it is yours. */
export function ContactChange({ field, value, verified, token, onChanged, place = "alone" }: Props) {
  const name = field, Icon = field === "email" ? Mail : Phone, good = Boolean(value && verified);
  const [step, setStep] = useState<Step | null>(null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState(DEFAULT_PHONE_COUNTRY_CODE);
  /** What this round is about: a new contact, or the one already here that is not verified yet. */
  const [target, setTarget] = useState("");
  const [fresh, setFresh] = useState(true);
  const [sentTo, setSentTo] = useState("");
  const [asked, setAsked] = useState<"password" | "totp" | "code">("code");
  const [proof, setProof] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<"changed" | "verified" | null>(null);
  const [wait, setWait] = useState(0);
  const locked = useRef(false);

  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const typed = field === "email" ? email.trim().toLowerCase() : `${country}${phone}`;
  const valid = field === "email" ? EMAIL_PATTERN.test(typed) : isPhoneLengthValid(phone, country);
  const same = valid && typed === (value ?? "").toLowerCase();

  function close() {
    setStep(null); setEmail(""); setPhone(""); setProof(""); setCode(""); setProblem(null);
  }

  function open() {
    close(); setDone(null); setFresh(true); setStep("value");
  }

  /** Back to the first step with what was typed still there; a check of the present contact just closes. */
  function again(text: string | null = null) {
    setCode(""); setProof("");
    setStep(fresh ? "value" : null);
    setProblem(text);
  }

  async function send(to: string, isNew: boolean, credentials?: { currentPassword?: string; totpCode?: string }) {
    if (!token || locked.current) return;
    locked.current = true;
    setTarget(to); setFresh(isNew); setDone(null); setProblem(null); setBusy(true);
    try {
      const { data } = await requestContactChange(token, field, to, credentials);
      const authorize = data?.stage === "AUTHORIZE_EXISTING";
      if (authorize) setAsked("code");
      setSentTo(data?.sentTo ?? to); setCode(""); setWait(WAIT);
      setStep(authorize ? "authorize" : "verify");
    } catch (error) {
      const payload = (error as ApiError).payload as { code?: string; methods?: { password?: boolean; totp?: boolean } } | undefined;
      if (payload?.code === "CONTACT_CHANGE_STEP_UP_REQUIRED" && (payload.methods?.password || payload.methods?.totp)) {
        const by = payload.methods.totp ? "totp" : "password";
        setAsked(by); setStep("proof");
        setProblem(credentials ? (by === "totp" ? "That code is not right." : "That password is not right.") : null);
      } else setProblem(sendProblem(error));
    } finally {
      locked.current = false;
      setProof(""); setBusy(false);
    }
  }

  async function check(digits: string) {
    if (!token || locked.current || digits.length !== 6) return;
    locked.current = true;
    setBusy(true); setProblem(null);
    try {
      if (step === "authorize") {
        const { data } = await authorizeContactChange(token, field, digits);
        setSentTo(data?.sentTo ?? target); setCode(""); setWait(WAIT); setStep("verify");
        return;
      }
      await confirmContactChange(token, field, digits);
      // The change is made; a slow refresh must not read as a wrong code.
      await onChanged().catch(() => undefined);
      close(); setDone(fresh ? "changed" : "verified");
    } catch (error) {
      const { text, over, wrong } = codeProblem(error);
      if (over) return again(text);
      // Sending the same wrong code again would only use up a try.
      if (wrong) setCode("");
      setProblem(text);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const first = place === "first", last = place === "last", opened = step !== null;
  const at = step === "value" ? 0 : step === "verify" ? 2 : 1;
  const sent = <AppText variant="label" tone="muted">Code sent to <AppText variant="label" weight="bold">{sentTo.replace(/^\*{4,}/, "••• ")}</AppText></AppText>;
  // A new code for the new contact needs the first check again: the server starts the change over.
  const codes = (
    <View style={styles.codes}>
      {sent}
      <CodeStep code={code} onCode={(text) => { setCode(text); setProblem(null); }} onCheck={(text) => void check(text)} problem={problem} busy={busy} waitFor={wait}
        resend={fresh && step === "verify" ? "Start again" : undefined}
        onResend={() => (fresh && step === "verify" ? again() : void send(target, fresh))} other={null} />
    </View>
  );

  const unproven = Boolean(value && !verified && !opened);
  const change = (
    <Pressable accessibilityRole="button" accessibilityLabel={opened ? `Stop changing your ${name}` : `${value ? "Change" : "Add"} your ${name}`} disabled={busy} onPress={opened ? close : open} hitSlop={10} style={[!unproven && styles.change, busy && styles.dim]}>
      <AppText variant="label" weight="bold" tone={opened ? "muted" : "primary"}>{opened ? "Cancel" : value ? "Change" : "Add"}</AppText>
    </Pressable>
  );

  return (
    <View>
      <View style={styles.row}>
        {last ? <View style={[styles.line, styles.up]} /> : null}
        {first || opened ? <View style={[styles.line, styles.down]} /> : null}
        <View style={[styles.node, !good && styles.nodeOpen]}><Icon color={good ? colors.white : colors.warningText} size={17} /></View>
        <View style={styles.flex}>
          <AppText variant="bodySmall" weight="bold" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value || `No ${name} yet`}</AppText>
          <View style={styles.status}>
            <AppText variant="label" weight="semiBold" tone={good ? "success" : "warning"}>{!value ? "Add it to get your codes" : verified ? "Verified" : "Not verified"}</AppText>
            {unproven ? change : null}
          </View>
        </View>
        {unproven ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void send(value ?? "", false)} hitSlop={6} style={[styles.verify, busy && styles.dim]}>
            <AppText variant="label" weight="bold" tone="inverse">{busy ? "Sending" : "Verify"}</AppText>
          </Pressable>
        ) : change}
      </View>

      {!opened && (problem || done) ? (
        <View style={styles.after}>
          {first ? <View style={[styles.line, styles.through]} /> : null}
          <View accessibilityLiveRegion="polite" style={styles.news}>
            {done === "changed" ? <MonitorSmartphone color={colors.primary} size={15} /> : done ? <Check color={colors.primary} size={15} /> : null}
            <AppText variant="label" weight="semiBold" tone={done ? "primary" : "danger"} style={styles.flex}>{done === "changed" ? "Saved. Your other devices were signed out." : done ? `Your ${name} is verified.` : problem}</AppText>
          </View>
        </View>
      ) : null}

      {opened ? (
        <View style={styles.steps}>
          {fresh ? (
            <>
              <Stop on={at === 0} done={at > 0} title={at > 0 ? target : `Your new ${name}`} edit={at > 0 && !busy ? () => again() : undefined}>
                <ContactField autoFocus channel={field === "email" ? "EMAIL" : "PHONE"} countryCode={country} onCountryCode={setCountry} phone={phone} onPhone={(text) => { setPhone(text); setProblem(null); }}
                  email={email} onEmail={(text) => { setEmail(text); setProblem(null); }} problem={same ? `This is already your ${name}.` : problem} busy={busy} disabled={!valid || same} onGo={() => { if (valid && !same) void send(typed, true); }} />
              </Stop>
              <Stop on={at === 1} done={at > 1} title={at > 1 ? "It is you" : "Check it is you"}>
                {step === "proof" ? (
                  <AuthField key={asked} autoFocus label={asked === "totp" ? "Authenticator code" : "Your password"} placeholder={asked === "totp" ? "Code from your authenticator app" : "Password"} value={proof} onChangeText={(text) => { setProof(text); setProblem(null); }}
                    before={<LockKeyhole color={colors.primary} size={18} />} secureTextEntry={asked === "password"} keyboardType={asked === "totp" ? "number-pad" : "default"} autoCapitalize="none" autoCorrect={false}
                    problem={problem} go="Continue" busy={busy} disabled={!proof.trim()} onGo={() => { if (proof.trim()) void send(target, true, asked === "totp" ? { totpCode: proof.trim() } : { currentPassword: proof }); }} />
                ) : codes}
              </Stop>
            </>
          ) : null}
          <Stop on={at === 2} title={`Check the ${fresh ? "new " : ""}${name}`} end={!first}>{codes}</Stop>
        </View>
      ) : null}
    </View>
  );
}

/** One step: a dot on the line, and what is asked while it is this step's turn. */
function Stop({ on, done = false, end = false, title, edit, children }: { on: boolean; done?: boolean; end?: boolean; title: string; edit?: () => void; children: ReactNode }) {
  const still = useReducedMotion(), [show] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) return show.setValue(0);
    const play = Animated.timing(show, { toValue: 1, duration: still ? 0 : 240, useNativeDriver: true });
    play.start();
    return () => play.stop();
  }, [on, show, still]);
  return (
    <View style={styles.stop}>
      <View style={[styles.line, end ? styles.ends : styles.through]} />
      <View style={styles.rail}><View style={[styles.dot, done && styles.dotDone, on && styles.dotOn]}>{done ? <Check color={colors.white} size={12} strokeWidth={3.5} /> : on ? <View style={styles.core} /> : null}</View></View>
      <View style={styles.flex}>
        <View style={styles.title}>
          <AppText variant="bodySmall" weight={on ? "bold" : "semiBold"} tone={on || done ? "default" : "muted"} numberOfLines={1} style={styles.flex}>{title}</AppText>
          {edit ? <Pressable accessibilityRole="button" accessibilityLabel="Correct it" onPress={edit} hitSlop={10}><AppText variant="label" weight="bold" tone="primary">Edit</AppText></Pressable> : null}
        </View>
        {on ? <Animated.View style={[styles.ask, { opacity: show, transform: [{ translateY: show.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }]}>{children}</Animated.View> : null}
      </View>
    </View>
  );
}

const MID = spacing[4] + 17;
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  line: { position: "absolute", left: MID, width: 2, backgroundColor: "#a9cfc3" },
  up: { top: 0, bottom: "50%" },
  down: { top: "50%", bottom: 0 },
  through: { top: 0, bottom: 0 },
  ends: { top: 0, height: 20 },
  node: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primary },
  nodeOpen: { borderColor: "#dba96a", backgroundColor: "#fff6e9" },
  status: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  verify: { minHeight: 32, justifyContent: "center", paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.primary },
  change: { minHeight: 32, justifyContent: "center" },
  dim: { opacity: 0.5 },
  after: { paddingLeft: spacing[4] + 36 + spacing[3], paddingRight: spacing[4], paddingBottom: spacing[3] },
  news: { flexDirection: "row", alignItems: "center", gap: 7 },
  steps: { backgroundColor: "#f3faf7" },
  stop: { flexDirection: "row", gap: spacing[3], paddingLeft: spacing[4], paddingRight: spacing[4] },
  rail: { width: 36, height: 42, alignItems: "center", justifyContent: "center" },
  dot: { width: 14, height: 14, borderRadius: 7, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#a9cfc3", backgroundColor: colors.white },
  dotOn: { width: 22, height: 22, borderRadius: 11, borderColor: colors.primary },
  dotDone: { width: 20, height: 20, borderRadius: 10, borderColor: colors.primary, backgroundColor: colors.primary },
  core: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  title: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  ask: { paddingBottom: spacing[4] },
  codes: { gap: spacing[3] }
});
