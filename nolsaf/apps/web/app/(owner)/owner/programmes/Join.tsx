"use client";

/**
 * An owner joins a sponsored event: rooms and percent, the account they are
 * paid into, the exact terms, then a code or their passkey. The server writes
 * the terms; accepting sends back the mark of the text that was on the screen,
 * so nothing else can be accepted.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BadgeCheck, BedDouble, Check, FileText, Fingerprint, Landmark, Loader2, Plus, Wallet } from "lucide-react";
import { PayoutLogo, canonicalPayoutProvider, tanzaniaWalletSubscriberDigits, toTanzaniaWalletNumber } from "@/components/SecurePayoutPreferenceCard";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { formatEat } from "@/components/owner-payouts/shared";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { dayWords, type HostPlace, type OwnerProgramme } from "@/lib/programmes";
import { Percents, Receive, Rooms } from "./Give";
import css from "./programmes.module.css";
import look from "./join.module.css";

type Sponsor = { name: string; role: "BANK" | "WALLET"; provider: string };
type Account = { ref: string; sponsor: string; label: string; holder: string };
type Ways = { sponsors: Sponsor[]; accounts: Account[]; /** The place is already paid through an earlier event's sponsor, and stays there. */ follows: { sponsor: string; event: string; until: string } | null };
type Terms = { heading: string; lines: string[]; hash: string };
type Asked = { reference: string; method: "CODE" | "PASSKEY"; publicKey?: unknown; channel?: "SMS" | "EMAIL"; sentTo?: string; expiresAt: string };
const said = (cause: any, other: string): string => cause?.response?.data?.error || other;

const Step = ({ Icon, title, done, off, children }: { Icon: typeof Check; title: string; done?: boolean; off?: boolean; children?: ReactNode }) => <li data-done={done || undefined} data-off={off || undefined}><i aria-hidden>{done ? <Check /> : <Icon />}</i><div><h3>{title}</h3>{children}</div></li>;

/** One account with the sponsor: the company confirms the name, the owner says it is theirs. */
function NewAccount({ url, sponsors, onAdded, onClose }: { url: string; sponsors: Sponsor[]; onAdded: (account: Account) => void; onClose?: () => void }) {
  const [at, setAt] = useState(0), sponsor = sponsors[at], bank = sponsor.role === "BANK";
  const [names, setNames] = useState<string[] | null>(null), [bankName, setBankName] = useState("");
  const [number, setNumber] = useState(""), [checked, setChecked] = useState<{ token: string; holder: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!bank) return;
    let gone = false;
    setNames(null);
    apiClient.get<{ banks: string[] }>("/api/account/payouts/banks").then(({ data }) => {
      if (gone) return;
      const mine = (data.banks ?? []).filter((name) => (name.toUpperCase().match(/[A-Z0-9]+/g) ?? []).some((word) => word === sponsor.provider.toUpperCase()));
      setNames(mine); setBankName(mine[0] ?? "");
    }).catch(() => { if (!gone) setError("The bank did not open. Close this and try again."); });
    return () => { gone = true; };
  }, [bank, sponsor.provider]);
  const type = (text: string) => { setNumber(bank ? text.replace(/[^A-Za-z0-9]/g, "").slice(0, 40) : toTanzaniaWalletNumber(text)); setChecked(null); setError(""); };
  const ready = bank ? Boolean(bankName) && number.length >= 4 : number.length === 12;
  const check = async () => {
    setBusy(true); setError("");
    try {
      const found = (await apiClient.post("/api/account/payouts/verify", bank ? { payoutPreferred: "BANK", bankName, bankAccountNumber: number } : { payoutPreferred: "MOBILE_MONEY", mobileMoneyProvider: canonicalPayoutProvider(sponsor.provider), mobileMoneyNumber: number })).data?.data;
      if (!found?.challengeToken || !found?.destination?.accountName) throw new Error("no name");
      setChecked({ token: found.challengeToken, holder: found.destination.accountName });
    } catch (cause) { setError(said(cause, "The name on this account was not found. Check the number.")); } finally { setBusy(false); }
  };
  const keep = async () => {
    if (!checked) return;
    setBusy(true); setError("");
    try { onAdded((await apiClient.post<Account>(`${url}/account`, { challengeToken: checked.token })).data); } catch (cause) { setError(said(cause, "The account was not saved. Check it again.")); setChecked(null); setBusy(false); }
  };
  return (
    <div className={look.add}>
      {sponsors.length > 1 ? <div className={look.pick} role="group" aria-label="Paid through">{sponsors.map((s, i) => <button key={s.role} type="button" aria-pressed={i === at} disabled={busy} onClick={() => { setAt(i); setNumber(""); setChecked(null); setError(""); }}>{s.name}</button>)}</div> : null}
      {bank && names?.length === 0 ? <p className={css.bad}>{sponsor.name} is not open for payouts right now. Try again later.</p> : (
        <>
          <label><span>{bank ? `Your ${bankName || sponsor.name} account number` : `Your ${sponsor.name} number`}</span>
            <span className={look.number}>{bank ? <Landmark aria-hidden /> : <b aria-hidden>+255</b>}<input data-field-focus="" inputMode={bank ? "text" : "numeric"} autoComplete="off" spellCheck={false} disabled={busy} placeholder={bank ? "Account number" : "7XX XXX XXX"} value={bank ? number : tanzaniaWalletSubscriberDigits(number)} onChange={(e) => type(e.target.value)} /></span>
          </label>
          {checked ? <p className={look.holder} role="status"><BadgeCheck aria-hidden /><b>{checked.holder}</b>Is this you?</p> : null}
          <div className={css.act}>
            <button type="button" className={pay.go} disabled={busy || !ready} onClick={() => void (checked ? keep() : check())}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : null}{checked ? "Yes, use this account" : "Check the name"}</button>
            {onClose ? <button type="button" className={pay.ghost} disabled={busy} onClick={onClose}>Cancel</button> : null}
          </div>
          <p className={look.small}>Your usual account does not change. This one is only for this property while it is in the event.</p>
        </>
      )}
      {error ? <p role="alert" className={css.bad}>{error}</p> : null}
    </div>
  );
}

export default function Join({ programme, place, onClose, onDone }: { programme: OwnerProgramme; place: HostPlace; onClose: () => void; onDone: () => Promise<void> }) {
  const url = `/api/owner/programmes/${programme.key}/places/${place.ref}`, most = place.rooms ?? 500, least = Math.min(place.asked, most), before = place.joined ?? place.answer;
  const [rooms, setRooms] = useState(Math.max(least, Math.min(most, before?.rooms ?? least)));
  const [percent, setPercent] = useState<number | null>(before?.percent != null && programme.levels.includes(before.percent) ? before.percent : null);
  const [ways, setWays] = useState<Ways | null>(null), [account, setAccount] = useState(""), [adding, setAdding] = useState(false);
  const [terms, setTerms] = useState<Terms | null>(null), [asked, setAsked] = useState<Asked | null>(null), [code, setCode] = useState(""), [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [round, setRound] = useState(0), sentAt = useRef(0), [, tick] = useState(0);

  useEffect(() => {
    let gone = false;
    apiClient.get<Ways>(`${url}/join`).then(({ data }) => { if (!gone) { setWays(data); setAccount(data.accounts.length === 1 ? data.accounts[0].ref : ""); } }).catch((cause) => { if (!gone) setError(said(cause, "This did not open. Close it and try again.")); });
    return () => { gone = true; };
  }, [url]);

  // The terms are written by the server for exactly this choice, and again whenever the choice changes.
  const choice = percent != null && account ? { rooms, percent, account } : null, wanted = choice ? JSON.stringify(choice) : "";
  useEffect(() => {
    setTerms(null); setAsked(null); setCode("");
    if (!wanted) return;
    let gone = false;
    const wait = setTimeout(() => { apiClient.post<Terms>(`${url}/terms`, JSON.parse(wanted)).then(({ data }) => { if (!gone) { setTerms(data); if (!round) setError(""); } }).catch((cause) => { if (!gone) setError(said(cause, "The terms did not open. Try again.")); }); }, 350);
    return () => { gone = true; clearTimeout(wait); };
  }, [url, wanted, round]);

  const failed = useCallback((cause: any, other: string) => {
    setError(passkeyErrorMessage(cause) ?? said(cause, other));
    const why = cause?.response?.data?.code;
    if (why === "ENDED" || why === "CHANGED") { setAsked(null); setCode(""); }
    if (why === "CHANGED") setRound((r) => r + 1);
  }, []);
  const agree = async () => {
    if (!terms || !choice) return;
    setBusy(true); setError("");
    try {
      const { data } = await apiClient.post<Asked>(`${url}/agree`, { ...choice, hash: terms.hash });
      setAsked(data); setCode(""); sentAt.current = Date.now(); setTimeout(() => tick((n) => n + 1), 60_000);
    } catch (cause) { failed(cause, "That did not work. Try again."); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!asked) return;
    setBusy(true); setError("");
    try {
      const proof = asked.method === "PASSKEY" ? { passkey: await signWithPasskey(asked.publicKey) } : { code };
      await apiClient.post(`${url}/confirm`, { reference: asked.reference, ...proof });
      await onDone();
    } catch (cause) { failed(cause, "That could not be confirmed. Try again."); setCode(""); } finally { setBusy(false); }
  };

  const chosen = ways?.accounts.find((a) => a.ref === account), locked = busy || Boolean(asked);
  return (
    <>
      <ol className={look.steps}>
        <Step Icon={BedDouble} title="What you give" done={percent != null}>
          <fieldset className={css.ask} disabled={locked}>
            <div><span>Rooms you keep</span><Rooms value={rooms} least={least} most={most} all={place.rooms} onChange={setRooms} /></div>
            <div><span>From event stays only</span><Percents levels={programme.levels} value={percent} price={place.price} onChange={setPercent} /></div>
            <Receive price={place.price} percent={percent} />
          </fieldset>
        </Step>
        <Step Icon={Wallet} title="Where this place is paid" done={Boolean(chosen) && !adding} off={percent == null}>
          {!ways ? (error ? null : <p className={look.small} role="status">Looking for your accounts</p>)
            : ways.follows && !ways.accounts.length ? <p className={look.moved}><span><b>This place is paid through {ways.follows.sponsor}</b> until {dayWords(ways.follows.until)}, but that account was not found. Write to support.</span></p>
            : adding || !ways.accounts.length ? <NewAccount url={url} sponsors={ways.sponsors} onClose={ways.accounts.length ? () => setAdding(false) : undefined} onAdded={(added) => { setWays({ ...ways, accounts: [added, ...ways.accounts.filter((a) => a.ref !== added.ref)] }); setAccount(added.ref); setAdding(false); }} />
            : (
              <fieldset className={look.accounts} disabled={locked}>
                {ways.accounts.map((a) => <label key={a.ref} data-on={a.ref === account || undefined}><input type="radio" name={`account-${place.ref}`} checked={a.ref === account} onChange={() => setAccount(a.ref)} /><span aria-hidden>{ways.sponsors.find((s) => s.name === a.sponsor)?.role === "WALLET" ? <PayoutLogo provider={canonicalPayoutProvider(a.label.split(" ***")[0])} /> : <Landmark />}</span><span><b>{a.sponsor} ***{a.label.split("***")[1]}</b><small>{a.holder}</small></span></label>)}
                {ways.follows ? <p className={look.small}>You agreed to this for {ways.follows.event}. Nothing changes for this place until {dayWords(ways.follows.until)}.</p> : <button type="button" className={look.more} onClick={() => setAdding(true)}><Plus aria-hidden />Another account</button>}
              </fieldset>
            )}
        </Step>
        <Step Icon={FileText} title="The terms" off={!wanted || adding}>
          {!wanted || adding ? <p className={look.small}>They are written here once you choose.</p> : !terms ? (error ? null : <p className={look.small} role="status">Writing your terms</p>) : (
            <>
              <ol className={look.lines}>{terms.lines.map((line) => <li key={line}>{line}</li>)}</ol>
              {asked ? (
                <div className={look.proof}>
                  <p>{asked.method === "PASSKEY" ? <>Confirm with your fingerprint, face or device PIN before {formatEat(asked.expiresAt)}.</> : <>Code sent by {asked.channel === "EMAIL" ? "email" : "SMS"} to <b>{asked.sentTo}</b>. It ends at {formatEat(asked.expiresAt)}. Never share it.</>}</p>
                  {asked.method === "CODE" ? (
                    <div className={pay.code}>
                      <div aria-hidden>{Array.from({ length: 6 }, (_, i) => <span key={i} data-now={(focused && i === code.length) || undefined}>{code[i]}</span>)}</div>
                      <input data-field-focus="" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
                    </div>
                  ) : null}
                  <div className={css.act}>
                    <button type="button" className={pay.go} disabled={busy || (asked.method === "CODE" && code.length !== 6)} onClick={() => void confirm()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : asked.method === "PASSKEY" ? <Fingerprint aria-hidden /> : null}{asked.method === "PASSKEY" ? "Confirm with passkey" : "Accept and join"}</button>
                    {asked.method === "CODE" ? <button type="button" className={pay.ghost} disabled={busy || Date.now() - sentAt.current < 60_000} onClick={() => void agree()}>Send again</button> : null}
                    <button type="button" className={pay.plain} disabled={busy} onClick={() => { setAsked(null); setCode(""); setError(""); }}>Back</button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </Step>
      </ol>
      {error ? <p role="alert" className={`${css.bad} ${look.error}`}>{error}</p> : null}
      {asked ? null : <div className={`${css.act} ${look.end}`}><button type="button" className={pay.go} disabled={busy || !terms || adding} onClick={() => void agree()}>{busy ? <Loader2 className={pay.spin} aria-hidden /> : <Check aria-hidden />}I accept these terms</button><button type="button" className={pay.ghost} disabled={busy} onClick={onClose}>Not now</button></div>}
    </>
  );
}
