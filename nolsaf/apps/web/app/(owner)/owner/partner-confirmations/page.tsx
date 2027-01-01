"use client";

/**
 * Partner confirmations: the owner says whether a NoLSAF sales partner really
 * brought them to the platform. Answers are only accepted from the signed-in
 * owner of the property; a link from SMS or email only highlights the request.
 *
 * The owner sees who the partner is (name, partner code, region, ID card
 * photo and its live validity, with a link to the public card check), never
 * what they earn. A "yes" also says how the partner reached them.
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AtSign, BadgeCheck, Check, CheckCircle2, CircleAlert, CircleHelp, Handshake, HeartHandshake, House, Loader2, MessageCircle, MessagesSquare, Music2, PartyPopper, Phone, ShieldAlert, ThumbsUp, Users, X, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./partner-confirmations.module.css";

type PartnerCard = {
  valid: boolean;
  validity: string;
  message: string;
  cardNumber: string;
  photoUrl: string | null;
  expiresAt: string;
  verifyUrl: string;
};

type Confirmation = {
  id: number;
  status: string;
  requestedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  contactChannel: string | null;
  note: string | null;
  property: { title: string };
  partner: {
    name: string;
    agentCode: string;
    region: string | null;
    territory: string | null;
    partnerSince: string | null;
    teamLead: boolean;
    card: PartnerCard | null;
  };
};

type Answer = "CONFIRMED" | "DENIED" | "UNKNOWN_PARTNER";

const ANSWERS: Record<Answer, { ask: string; label: string; Icon: LucideIcon }> = {
  CONFIRMED: { ask: "Yes, they did", label: "You said yes", Icon: Check },
  DENIED: { ask: "No, they did not", label: "You said no", Icon: X },
  UNKNOWN_PARTNER: { ask: "I do not know them", label: "You do not know them", Icon: CircleHelp },
};
const CHOICES = Object.keys(ANSWERS) as Answer[];

/** Same keys as OWNER_CONTACT_CHANNELS on the API. */
const CHANNELS: Array<{ key: string; label: string; past: string; Icon: LucideIcon }> = [
  { key: "FACE_TO_FACE", label: "In person", past: "in person", Icon: Handshake },
  { key: "PHONE_CALL", label: "Phone call", past: "by phone", Icon: Phone },
  { key: "WHATSAPP", label: "WhatsApp", past: "on WhatsApp", Icon: MessageCircle },
  { key: "INSTAGRAM", label: "Instagram", past: "on Instagram", Icon: AtSign },
  { key: "FACEBOOK", label: "Facebook", past: "on Facebook", Icon: ThumbsUp },
  { key: "TIKTOK", label: "TikTok", past: "on TikTok", Icon: Music2 },
  { key: "REFERRAL", label: "Someone sent them", past: "through someone", Icon: Users },
  { key: "EVENT", label: "At an event", past: "at an event", Icon: PartyPopper },
  { key: "OTHER", label: "Another way", past: "another way", Icon: MessagesSquare },
];
const CHANNEL_PAST = Object.fromEntries(CHANNELS.map((c) => [c.key, c.past]));

function eat(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT";
}

function monthYear(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "NP";
}

function errorText(cause: any, fallback: string) {
  return cause?.response?.data?.error || fallback;
}

function Photo({ partner }: { partner: Confirmation["partner"] }) {
  const [lost, setLost] = useState(false);
  const url = lost ? null : partner.card?.photoUrl;
  return (
    <span className={css.photo} data-valid={partner.card?.valid || undefined} data-bad={(partner.card && !partner.card.valid) || undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={`${partner.name}, from their NoLSAF ID card`} onError={() => setLost(true)} /> : <span aria-hidden>{initials(partner.name)}</span>}
    </span>
  );
}

/** Whether their NoLSAF ID card holds up today, with the public card check behind it. */
function CardLink({ card }: { card: PartnerCard | null }) {
  if (!card) return <span>No ID card yet</span>;
  return <a href={card.verifyUrl} target="_blank" rel="noopener noreferrer" data-bad={!card.valid || undefined}>{card.valid ? <BadgeCheck aria-hidden /> : <ShieldAlert aria-hidden />}{card.valid ? "ID card is valid" : card.message}</a>;
}

function PartnerConfirmations() {
  const params = useSearchParams();
  const reference = params.get("r");
  const [pending, setPending] = useState<Confirmation[]>([]);
  const [answered, setAnswered] = useState<Confirmation[]>([]);
  const [loading, setLoading] = useState(true);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<"pending" | "answered" | null>(null);
  // The answer picked but not sent yet: it cannot be changed once sent.
  const [picked, setPicked] = useState<{ id: number; say: Answer } | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setProblem(null);
    try {
      const { data } = await apiClient.get<{ pending: Confirmation[]; answered: Confirmation[] }>("/api/owner/sales-confirmations");
      setPending(data.pending ?? []);
      setAnswered(data.answered ?? []);
    } catch (cause) {
      setProblem(cause || new Error("failed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A link reference only points at the owner's own request. It confirms nothing.
  useEffect(() => {
    if (!reference) return;
    apiClient
      .post<{ id: number }>("/api/owner/sales-confirmations/resolve", { reference })
      .then(({ data }) => { setHighlight(data.id); setView("pending"); })
      .catch(() => setHighlight(null))
      .finally(() => {
        // Keep the reference out of history and screenshots once used.
        try {
          window.history.replaceState(null, "", "/owner/partner-confirmations");
        } catch {
          /* ignore */
        }
      });
  }, [reference]);

  const pick = (item: Confirmation, say: Answer) => {
    setPicked(picked?.id === item.id && picked.say === say ? null : { id: item.id, say });
    setChannel(null);
    setNote("");
    setError(null);
    setNotice(null);
  };

  const answer = async (item: Confirmation, value: Answer) => {
    if (value === "CONFIRMED" && !channel) {
      setError("Choose how they reached you.");
      return;
    }
    setBusy(`${item.id}-${value}`);
    setError(null);
    setNotice(null);
    try {
      await apiClient.post(`/api/owner/sales-confirmations/${item.id}/answer`, {
        answer: value,
        ...(value === "CONFIRMED" ? { contactChannel: channel } : {}),
        ...(value === "CONFIRMED" && note.trim() ? { note: note.trim() } : {}),
      });
      window.dispatchEvent(new Event("nols:partner-confirmations-changed"));
      setNotice(
        value === "CONFIRMED"
          ? `Thank you. ${item.partner.name} is confirmed for ${item.property.title}.`
          : "Thank you. NoLSAF will look into it. Nobody is credited for your property until then.",
      );
      setPicked(null);
      setView("answered");
      await load();
    } catch (cause) {
      setError(errorText(cause, "Your answer was not saved. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const shown = view ?? (pending.length || loading ? "pending" : "answered");
  if (problem) return <div className={css.page}><PageProblem what="page" title="Your partner requests did not open" cause={problem} onRetry={load} /></div>;

  return (
    <div className={css.page}>
      <section className={pay.card} aria-label="Confirm partner">
        <header className={css.head}>
          <h1>Confirm partner</h1>
          <p>Did a NoLSAF partner help you list your property? Only you can say.</p>
          <div className={css.tabs} role="group" aria-label="Show">
            <button type="button" aria-pressed={shown === "pending"} onClick={() => setView("pending")}>Waiting for you<small data-warm={pending.length > 0 || undefined}>{loading ? "" : pending.length}</small></button>
            <button type="button" aria-pressed={shown === "answered"} onClick={() => setView("answered")}>Answered<small>{loading ? "" : answered.length}</small></button>
          </div>
        </header>
        {error && <p className={css.note} data-bad="" role="alert"><CircleAlert aria-hidden />{error}</p>}
        {notice && <p className={css.note} role="status"><CheckCircle2 aria-hidden />{notice}</p>}

        {loading && !pending.length && !answered.length ? <div className={css.wait} role="status" aria-label="Opening" /> : shown === "pending" ? (
          !pending.length ? (
            <div className={css.empty} role="status"><i aria-hidden><Check /></i><div><b>Nothing to answer</b><p>When a partner says they helped you, they show here first.</p></div></div>
          ) : (
            <ul className={css.asks}>
              {pending.map((item) => {
                const say = picked?.id === item.id ? picked.say : null, { partner } = item, first = partner.name.split(" ")[0];
                return (
                  <li key={item.id} data-lit={highlight === item.id || undefined}>
                    <div className={css.pair}>
                      <div className={css.one}>
                        <Photo partner={partner} />
                        <div className={css.words}>
                          <b>{partner.name}</b>
                          <span>{[partner.teamLead ? "Team lead" : "Sales partner", partner.agentCode].filter(Boolean).join(", ")}</span>
                          <span>{[partner.territory, partner.region].filter(Boolean).join(", ")}</span>
                          {partner.partnerSince && <span>Partner since {monthYear(partner.partnerSince)}</span>}
                          <CardLink card={partner.card} />
                        </div>
                      </div>
                      <div className={css.join}><i aria-hidden><HeartHandshake /></i><span>Did {first} help you list it?</span><small>Answer by {eat(item.expiresAt)}</small></div>
                      <div className={css.one}>
                        <span className={css.photo} aria-hidden><House /></span>
                        <div className={css.words}><b>{item.property.title}</b><span>Your property</span></div>
                      </div>
                    </div>

                    <div className={css.answers} role="group" aria-label={`Did ${partner.name} help you list ${item.property.title}?`}>
                      {CHOICES.map((key) => { const { ask, Icon } = ANSWERS[key]; return <button key={key} type="button" data-say={key} aria-pressed={say === key} disabled={Boolean(busy)} onClick={() => pick(item, key)}><Icon aria-hidden />{ask}</button>; })}
                    </div>

                    {say && (
                      <div className={css.step} data-say={say}>
                        {say === "CONFIRMED" ? <>
                          <h2 id={`how-${item.id}`}>How did {first} reach you?</h2>
                          <div className={css.ways} role="radiogroup" aria-labelledby={`how-${item.id}`}>
                            {CHANNELS.map(({ key, label, Icon }) => <button key={key} type="button" role="radio" aria-checked={channel === key} onClick={() => setChannel(key)}><Icon aria-hidden />{label}</button>)}
                          </div>
                          <label className={css.more}>Anything to add <small>if you want, {300 - note.length} letters left</small>
                            <textarea value={note} rows={2} onChange={(e) => setNote(e.target.value.slice(0, 300))} placeholder="How they helped you" />
                          </label>
                        </> : <>
                          <h2>{say === "DENIED" ? `${first} did not help you?` : `You do not know ${partner.name}?`}</h2>
                          <p>NoLSAF will look into it. Nobody is credited for {item.property.title} until then.</p>
                        </>}
                        <div className={css.foot}>
                          <span>You cannot change this once it is sent.</span>
                          <span>
                            <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => setPicked(null)}>Back</button>
                            <button type="button" className={say === "DENIED" ? `${pay.ghost} ${css.no}` : pay.go} disabled={Boolean(busy) || (say === "CONFIRMED" && !channel)} onClick={() => void answer(item, say)}>{busy === `${item.id}-${say}` ? <Loader2 className={css.spin} aria-hidden /> : <Check aria-hidden />}{say === "CONFIRMED" ? `Confirm ${first}` : "Send my answer"}</button>
                          </span>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        ) : !answered.length ? (
          <div className={css.empty} role="status"><i aria-hidden><HeartHandshake /></i><div><b>No answers yet</b><p>The answers you give are kept here.</p></div></div>
        ) : <>
          <ul className={css.done}>
            {answered.map((item) => {
              const said = ANSWERS[item.status as Answer], met = item.contactChannel ? CHANNEL_PAST[item.contactChannel] : null;
              return (
                <li key={item.id}>
                  <div className={css.one}>
                    <Photo partner={item.partner} />
                    <div className={css.words}><b>{item.partner.name}</b><span>{item.partner.agentCode}</span><CardLink card={item.partner.card} /></div>
                  </div>
                  <div className={css.words}><b>{item.property.title}</b>{met && <span>Reached you {met}</span>}{item.note && <span>{item.note}</span>}</div>
                  <div className={css.when}><span className={css.said} data-say={item.status}>{said && <said.Icon aria-hidden />}{said?.label ?? "Closed"}</span><time dateTime={item.respondedAt ?? undefined}>{eat(item.respondedAt)}</time></div>
                </li>
              );
            })}
          </ul>
          <p className={css.help}>Answered by mistake? <Link href="/owner/support">Tell NoLSAF support</Link> and we can ask you again.</p>
        </>}
      </section>
    </div>
  );
}

export default function PartnerConfirmationsPage() {
  return (
    <Suspense fallback={null}>
      <PartnerConfirmations />
    </Suspense>
  );
}
