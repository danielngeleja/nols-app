"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import { Check, Eye, EyeOff, Fingerprint, KeyRound, Loader2, Mail, Phone, Plus, ShieldCheck, Trash2, TriangleAlert, UserRound, X, type LucideIcon } from "lucide-react";
import api from "@/lib/apiClient";
import { PASSKEYS_API, addPasskey } from "@/lib/addPasskey";
import { useServerPasswordPolicy } from "@/hooks/useServerPasswordPolicy";
import { validatePasswordAgainstPolicy } from "@/lib/passwordPolicy";
import { PLACES, day, fullPhone, whyNot, type AdminProfile, type Asked } from "./model";
import css from "./profile.module.css";

type Props = { kind: Asked; data: AdminProfile; onClose: () => void; onDone: (said: string) => Promise<void> };
type Inside = Omit<Props, "kind" | "onClose"> & { close: () => void };
const HEADS: Record<Asked, [LucideIcon, string]> = { details: [UserRound, "Name and address"], password: [KeyRound, "Change password"], passkeys: [Fingerprint, "Passkeys"], authenticator: [ShieldCheck, "Authenticator app"], email: [Mail, "Email"], phone: [Phone, "Phone"] };
const DIGITS = 6;

/** One change at a time, with what went wrong next to the button. */
function useWork() {
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setWrong(null);
    try { await work(); } catch (error) { setWrong(error instanceof Error && !("response" in error) ? error.message : whyNot(error)); } finally { setBusy(false); }
  };
  return { busy, wrong, setWrong, run };
}
const Wrong = ({ text }: { text: string | null }) => (text ? <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{text}</p> : null);
const Main = ({ busy, off, children, onClick }: { busy: boolean; off?: boolean; children: ReactNode; onClick?: () => void }) => <button type={onClick ? "button" : "submit"} data-main disabled={busy || off} onClick={onClick}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}{children}</button>;
const Code = ({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }) => <label className={css.code}><span>{label}</span><input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={DIGITS} placeholder="000000" value={value} onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, DIGITS))} /></label>;

function Details({ data, onDone, close }: Inside) {
  const [name, setName] = useState(data.me.fullName ?? ""), [address, setAddress] = useState(data.me.address ?? "");
  const { busy, wrong, run } = useWork();
  const same = name.trim() === (data.me.fullName ?? "") && address.trim() === (data.me.address ?? "");
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.put("/api/account/profile", { ...(name.trim() !== (data.me.fullName ?? "") ? { fullName: name.trim() } : {}), ...(address.trim() !== (data.me.address ?? "") ? { address: address.trim() } : {}) });
      window.dispatchEvent(new CustomEvent("account:avatarUrl", { detail: { name: name.trim() } }));
      close();
      await onDone("Your details are saved.");
    });
  };
  return <form onSubmit={save}><div className={css.fill}><label><span>Full name</span><input autoFocus maxLength={160} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label><label><span>Address</span><input maxLength={500} autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} /></label></div><Wrong text={wrong} /><footer><Main busy={busy} off={same || !name.trim()}>Save</Main></footer></form>;
}

function Password({ data }: Inside) {
  const [now, setNow] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState(""), [seen, setSeen] = useState(false), [done, setDone] = useState(false);
  const { policy, policyReady, policyStatus, retryPolicy } = useServerPasswordPolicy(), { busy, wrong, run } = useWork();
  const { valid, requirements } = validatePasswordAgainstPolicy(next, policy);
  // Every device is signed out with the old password, this one too.
  useEffect(() => { if (!done) return; const timer = window.setTimeout(() => { window.location.href = "/admin/login"; }, 2200); return () => window.clearTimeout(timer); }, [done]);
  if (!data.signIn.password) return <p className={css.none}>No password yet. Choose Forgot password on the sign-in page to set one.</p>;
  if (done) return <p className={css.gone} role="status"><Check aria-hidden /><b>Password changed</b>Every device is signed out. Sign in with the new one.</p>;
  const type = seen ? "text" : "password";
  const save = (event: FormEvent) => { event.preventDefault(); void run(async () => { await api.post("/api/account/password/change", { currentPassword: now, newPassword: next }); setDone(true); }); };
  return (
    <form onSubmit={save}>
      <div className={css.fill}>
        <label><span>Password now</span><input autoFocus type={type} autoComplete="current-password" value={now} onChange={(event) => setNow(event.target.value)} /></label>
        <label><span>New password</span><input type={type} autoComplete="new-password" maxLength={policy.maxLength} value={next} onChange={(event) => setNext(event.target.value)} /></label>
        <ul className={css.rules} aria-label="What it needs">{requirements.map((rule) => <li key={rule.id} data-ok={rule.pass && next ? "" : undefined}><Check aria-hidden />{rule.label}</li>)}</ul>
        <label><span>New password again</span><input type={type} autoComplete="new-password" maxLength={policy.maxLength} value={again} aria-invalid={Boolean(again && again !== next)} onChange={(event) => setAgain(event.target.value)} /></label>
      </div>
      <Wrong text={wrong ?? (again && !next.startsWith(again) ? "The two new passwords are not the same." : next && next === now ? "Choose one that is different from now." : null)} />
      {policyStatus === "error" && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />The password rules did not load.<button type="button" onClick={retryPolicy}>Try again</button></p>}
      <footer><button type="button" data-quiet onClick={() => setSeen(!seen)} aria-pressed={seen}>{seen ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{seen ? "Hide" : "Show"}</button><Main busy={busy} off={!policyReady || !now || !valid || next !== again || next === now}>Change it</Main></footer>
    </form>
  );
}

/** The new address is proved before it counts: first the contact you have, then the new one. */
function Contact({ field, data, onDone, close }: Inside & { field: "email" | "phone" }) {
  const now = data.me[field], verified = field === "email" ? data.me.emailVerifiedAt : data.me.phoneVerifiedAt;
  const [value, setValue] = useState(verified ? "" : now ?? ""), [stage, setStage] = useState<"new" | "prove" | "old" | "check">("new");
  const [sentTo, setSentTo] = useState(""), [code, setCode] = useState(""), [secret, setSecret] = useState(""), [byApp, setByApp] = useState(false);
  const { busy, wrong, setWrong, run } = useWork();
  const step = stage === "check" ? 2 : stage === "new" ? 0 : 1;

  const ask = async () => {
    const next = field === "phone" ? fullPhone(value) : value.trim().toLowerCase();
    if (!next || (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(next))) return setWrong(field === "phone" ? "Enter the number with its country code, like +255 7XX XXX XXX." : "Enter a full email address.");
    setValue(next);
    try {
      const { data: body } = await api.post("/api/account/contact/request-change", { field, value: next, ...(secret ? (byApp ? { totpCode: secret } : { currentPassword: secret }) : {}) });
      setSentTo(body?.data?.sentTo ?? "you");
      setCode("");
      setSecret("");
      setStage(body?.data?.stage === "AUTHORIZE_EXISTING" ? "old" : "check");
    } catch (error) {
      const said = (error as { response?: { data?: { code?: string; methods?: { totp?: boolean } } } })?.response?.data;
      if (said?.code !== "CONTACT_CHANGE_STEP_UP_REQUIRED" || stage === "prove") throw error;
      setByApp(Boolean(said.methods?.totp));
      setStage("prove");
    }
  };
  const answer = async () => {
    try {
      const { data: body } = await api.post(`/api/account/contact/${stage === "old" ? "authorize" : "confirm"}-change`, { field, otp: code });
      setCode("");
      if (stage === "old") { setSentTo(body?.data?.sentTo ?? "the new contact"); return setStage("check"); }
      close();
      await onDone(field === "email" ? "Your email is verified and saved." : "Your phone is verified and saved.");
    } catch (error) {
      setCode("");
      const said = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (said === "CONTACT_CHANGE_LOCKED" || said === "CONTACT_CHANGE_EXPIRED") setStage("new");
      throw error;
    }
  };
  const coded = stage === "old" || stage === "check";
  return (
    <form onSubmit={(event) => { event.preventDefault(); void run(coded ? answer : ask); }}>
      <ol className={css.steps}>{[field === "email" ? "New email" : "New phone", "Prove it is you", "Check the new one"].map((label, i) => <li key={label} data-at={i === step ? "now" : i < step ? "done" : undefined}><i>{i < step ? <Check aria-hidden /> : i + 1}</i>{label}</li>)}</ol>
      <div className={css.fill}>
        {stage === "new" && <label><span>{now ? `Now ${now}` : "None yet"}</span><input autoFocus type={field === "email" ? "email" : "tel"} autoComplete={field === "email" ? "email" : "tel"} placeholder={field === "email" ? "name@example.com" : "+255 7XX XXX XXX"} value={value} onChange={(event) => setValue(event.target.value)} /></label>}
        {stage === "prove" && (byApp ? <Code value={secret} onChange={setSecret} label="Code from your authenticator app" /> : <label><span>Your password</span><input autoFocus type="password" autoComplete="current-password" value={secret} onChange={(event) => setSecret(event.target.value)} /></label>)}
        {coded && <Code key={stage} value={code} onChange={setCode} label={`Code sent to ${sentTo}`} />}
      </div>
      <Wrong text={wrong} />
      <footer><p>{stage === "check" ? "Other devices are signed out when it changes." : ""}</p><Main busy={busy} off={coded ? code.length !== DIGITS : stage === "prove" ? !secret : !value.trim()}>{coded ? "Confirm" : "Send code"}</Main></footer>
    </form>
  );
}

function Passkeys({ data, onDone, close }: Inside) {
  const { keys, twoKeys, authenticator } = data.signIn;
  const [sure, setSure] = useState<string | null>(null);
  const { busy, wrong, run } = useWork();
  const finish = async (again: boolean, said: string) => {
    if (again) { window.location.href = "/admin/login"; return; }
    await onDone(said);
  };
  const fewest = twoKeys ? 2 : authenticator ? 0 : 1;
  return (
    <>
      {keys.length ? (
        <ul className={css.keys}>
          {keys.map((one) => (
            <li key={one.id}>
              <i><Fingerprint aria-hidden /></i><p><b>{PLACES[one.place ?? ""] ?? "Passkey"}</b><span>Added {day(one.createdAt)}</span></p>
              {keys.length > fewest && (sure === one.id
                ? <><button type="button" onClick={() => setSure(null)}>Keep</button><button type="button" data-away disabled={busy} onClick={() => void run(async () => { const { data: body } = await api.delete(`${PASSKEYS_API}/${encodeURIComponent(one.id)}`); setSure(null); await finish(Boolean(body?.signInRequired), "The passkey is removed."); })}>Remove</button></>
                : <button type="button" data-icon onClick={() => setSure(one.id)} aria-label="Remove this passkey"><Trash2 aria-hidden /></button>)}
            </li>
          ))}
        </ul>
      ) : <p className={css.none}>No passkey yet. It signs you in with your fingerprint, face or screen lock.</p>}
      <Wrong text={wrong} />
      <footer><p>{keys.length <= 1 ? "Keep a second one, in case this device is lost." : ""}</p><Main busy={busy} onClick={() => void run(async () => { const { signInRequired } = await addPasskey(); close(); await finish(signInRequired, "The passkey is saved."); })}><Plus aria-hidden />{keys.length ? "Add another" : "Add a passkey"}</Main></footer>
    </>
  );
}

function Authenticator({ data, onDone, close }: Inside) {
  const on = data.signIn.authenticator;
  const [picture, setPicture] = useState<string | null>(null), [code, setCode] = useState("");
  const { busy, wrong, run } = useWork();
  const begin = () => run(async () => { const { data: body } = await api.post("/api/account/2fa/totp/setup", {}); if (!body?.data?.qrDataUrl) throw new Error("The picture did not come. Try again."); setPicture(body.data.qrDataUrl); });
  const send = () => run(async () => {
    try { await api.post(on ? "/api/account/2fa/disable" : "/api/account/2fa/totp/verify", { code }); } catch (error) { setCode(""); throw error; }
    close();
    await onDone(on ? "The authenticator app is off." : "The authenticator app is on.");
  });
  // These accounts sign in with a passkey only: a code would never be accepted.
  if (data.signIn.twoKeys && !on) return <p className={css.none}>Your account signs in with passkeys only, so an authenticator app is not used.</p>;
  if (!on && !picture) return <><p className={css.none}>A second way in when your passkey is not with you.</p><Wrong text={wrong} /><footer><Main busy={busy} onClick={() => void begin()}>Set it up</Main></footer></>;
  return (
    <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <div className={css.scanit}>{!on && picture && <Image src={picture} alt="Scan this with your authenticator app" width={148} height={148} unoptimized />}<Code value={code} onChange={setCode} label={on ? "Code from the app, to turn it off" : "Scan, then type the code from the app"} /></div>
      <Wrong text={wrong} />
      <footer><p>{on && !data.signIn.keys.length ? "Add a passkey first. This is your only second step." : ""}</p><Main busy={busy} off={code.length !== DIGITS || (on && !data.signIn.keys.length)}>{on ? "Turn off" : "Turn on"}</Main></footer>
    </form>
  );
}

export default function AccountPopup({ kind, data, onClose, onDone }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  const [Icon, title] = HEADS[kind], close = () => box.current?.close(), inside = { data, onDone, close };
  return (
    <dialog ref={box} className={css.popup} aria-labelledby="account-title" onClose={onClose}>
      <header><i><Icon aria-hidden /></i><h2 id="account-title">{title}</h2><button type="button" onClick={close} aria-label="Close"><X aria-hidden /></button></header>
      {kind === "details" ? <Details {...inside} /> : kind === "password" ? <Password {...inside} /> : kind === "passkeys" ? <Passkeys {...inside} /> : kind === "authenticator" ? <Authenticator {...inside} /> : <Contact field={kind} {...inside} />}
    </dialog>
  );
}

/** Adding, verifying or changing an email or phone, for any account. */
export function ContactPopup({ field, me, onClose, onDone }: { field: "email" | "phone"; me: Pick<AdminProfile["me"], "email" | "phone" | "emailVerifiedAt" | "phoneVerifiedAt">; onClose: () => void; onDone: Props["onDone"] }) {
  return <AccountPopup kind={field} data={{ me } as AdminProfile} onClose={onClose} onDone={onDone} />;
}
