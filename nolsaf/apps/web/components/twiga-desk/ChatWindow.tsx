"use client";

/** One visitor's chat on the team's desk: who it is, where it stands on the line, the words, and what they need beside them. */
import { useState, type RefObject } from "react";
import { CalendarCheck2, Bot, Check, CheckCheck, Clock, Globe, Headphones, House, Loader2, Mail, MessageSquare, MapPinCheck, MessagesSquare, Phone, RefreshCw, Send, ShieldAlert, User, UserSearch, X, type LucideIcon } from "lucide-react";
import { homeRequestLine, readHomeRequest } from "@/lib/homeRequest";
import { renderWithMentions } from "@/lib/twigaMentions";
import { carriesHome, wasShared, withLinks, withPlace, type HomeBooked, type HomeTrip } from "@/lib/homeSearch";
import HomeSearch from "./HomeSearch";
import css from "./chat-window.module.css";

export type DeskMessage = { id: number; role: "user" | "assistant" | "agent"; content: string; timestamp: string };
export type DeskChat = {
  id: number; userId: number | null; userName: string | null; userEmail: string | null; userPhone: string | null; status?: string;
  handoffReason?: string | null; handoffAt?: string | null; resolvedAt?: string | null; followedUpAt: string | null; followedUpBy: number | null; followedUpByName?: string | null;
  followUpNotes: string | null; visitorLastReadAt?: string | null; createdAt: string; messages: DeskMessage[];
  /** Set when they asked us to find a home: the partner who looks for it, if any. */
  home?: { trip: HomeTrip | null; booked?: HomeBooked | null } | null;
};
type Props = {
  chat: DeskChat; language: string; loading: boolean; error: string | null; transcript: RefObject<HTMLDivElement>;
  /** An operator's support request stands here in place of the reason. */
  support?: React.ReactNode;
  reply: string; onReply: (text: string) => void; sending: boolean; onSend: (content: string) => void;
  notes: string; onNotes: (text: string) => void; resolving: boolean; onResolve: () => void;
  onRetry: () => void; swahili?: boolean; onClose: () => void;
};

const eat = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", ...options }).format(new Date(value));
const dayOf = (value: string) => eat(value, { day: "numeric", month: "long", year: "numeric" });
const timeOf = (value: string) => eat(value, { hour: "2-digit", minute: "2-digit" });
const whenOf = (value: string) => `${eat(value, { day: "numeric", month: "short" })}, ${timeOf(value)}`;
/** Longer answers of Twiga open folded: the visitor's own words matter most here. */
const LONG = 280;

export default function ChatWindow({ chat, language, loading, error, transcript, support, reply, onReply, sending, onSend, notes, onNotes, resolving, onResolve, onRetry, onClose, swahili = false }: Props) {
  const { messages, status } = chat, first = chat.userName?.trim().split(/\s+/)[0] || "", initials = (chat.userName || "").split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const open = status === "AWAITING_AGENT" || status === "AGENT_ACTIVE", closed = status === "RESOLVED";
  const answered = messages.filter(({ role, timestamp }) => role === "agent" && (!chat.handoffAt || timestamp >= chat.handoffAt)).pop();
  /** The visitor wrote last, or nobody has answered yet. */
  const ours = open && messages.filter(({ role }) => role !== "assistant").pop()?.role !== "agent";
  const asked = messages.filter(({ role, content }) => role === "user" && readHomeRequest(content)).pop(), home = asked ? readHomeRequest(asked.content) : null;
  const trip = home ? chat.home?.trip ?? null : null, places = trip?.places ?? [], back = trip && (trip.stage === "FOUND" || trip.stage === "NONE") ? trip.at : null;
  // What we sent before they asked, or before the partner answered, is not the answer.
  const askedAt = messages.reduce((last, { role, content, timestamp }) => (role === "user" && readHomeRequest(content) ? timestamp : last), ""), booked = chat.home?.booked ?? null;
  const homeSent = messages.filter(({ role, content, timestamp }) => role === "agent" && timestamp > (back ?? askedAt) && carriesHome(content)).pop(), unanswered = Boolean(home) && !booked && !homeSent;
  /** What our team still owes a visitor who asked for a home: someone to look, or word of what was found. */
  const wroteAgain = Boolean(asked && open && messages.some(({ role, id, timestamp }) => role === "user" && id > asked.id && (!answered || timestamp > answered.timestamp)));
  const tell = open && !booked && (wroteAgain || Boolean(back && !homeSent)), choose = open && !booked && !trip && !homeSent && !tell;
  const send = () => onSend(withLinks(reply, places));
  const seen = (at: string) => Boolean(chat.visitorLastReadAt && Date.parse(chat.visitorLastReadAt) >= Date.parse(at));
  // A person closing it stamps both times together; the quiet hours stamp only the one.
  const byPerson = Boolean(chat.followedUpBy && (!chat.resolvedAt || (chat.followedUpAt && Math.abs(Date.parse(chat.resolvedAt) - Date.parse(chat.followedUpAt)) < 5000)));
  const ending = { name: "Resolved", Icon: Check, at: closed ? chat.resolvedAt || chat.followedUpAt : null, say: "Not yet" };
  const stops: Array<{ name: string; Icon: LucideIcon; at?: string | null; say?: string; now?: boolean }> = asked ? [
    { name: "Asked us", Icon: House, at: asked.timestamp },
    { name: trip ? `With ${trip.name.split(/\s+/)[0]}` : "Partner", Icon: UserSearch, at: trip?.givenAt, say: choose ? "Choose one" : homeSent || booked ? "Not needed" : "Nobody yet", now: choose },
    { name: trip?.stage === "NONE" ? "Nothing found" : "Found", Icon: MapPinCheck, at: back ?? homeSent?.timestamp ?? booked?.at, say: trip?.stage === "LOOKING" ? "Looking now" : "Not yet" },
    booked ? { name: "They booked it", Icon: CalendarCheck2, at: booked.at } : { name: tell ? "Answer them" : "We answered", Icon: Send, at: tell ? null : homeSent?.timestamp, say: tell ? "Your turn" : "Not yet", now: tell },
    ending,
  ] : [    { name: "Chat opened", Icon: MessageSquare, at: chat.createdAt },
    { name: "Handed to us", Icon: Headphones, at: chat.handoffAt, say: "Twiga has it" },
    { name: ours ? (answered ? "Answer again" : "Answer them") : "We answered", Icon: Send, at: ours ? null : answered?.timestamp, say: ours ? "Your turn" : "Not yet", now: ours },
    ending,
  ];

  return (
    <div role="dialog" aria-modal="true" aria-label="Conversation details" className={css.window} onClick={(e) => e.stopPropagation()}>
      <header className={css.head}>
        <span className={css.face} aria-hidden>{initials || <User />}</span>
        <div className={css.who}>
          <h2>{chat.userName || "Visitor without an account"}</h2>
          <p>
            {chat.userEmail ? <a href={`mailto:${chat.userEmail}`}><Mail aria-hidden />{chat.userEmail}</a> : null}
            {chat.userPhone ? <a href={`tel:${chat.userPhone}`}><Phone aria-hidden />{chat.userPhone}</a> : null}
            {!chat.userEmail && !chat.userPhone ? <span>No contact details left</span> : null}
          </p>
        </div>
        <button type="button" className={css.close} aria-label="Close conversation" title="Close (Esc)" onClick={onClose}><X aria-hidden /></button>
      </header>

      {loading ? <div className={css.blank} role="status"><Loader2 className={css.spin} aria-hidden /><span className="sr-only">Loading the conversation</span></div>
        : error ? <div className={css.blank}><b>This conversation could not be loaded</b><p>{error}</p><button type="button" onClick={onRetry}><RefreshCw aria-hidden />Try again</button></div>
        : (
          <>
            <ol className={css.line} data-stops={stops.length} aria-label="Where this chat stands">
              {stops.map(({ name, Icon, at, say, now }) => <li key={name} data-done={at ? "" : undefined} data-now={now ? "" : undefined}><i aria-hidden><Icon /></i><span><b>{name}</b><span>{at ? <time dateTime={at}>{whenOf(at)}</time> : say}</span></span></li>)}
            </ol>

            <div className={css.body}>
              <div className={css.talk}>
                <div className={css.words} ref={transcript}>
                  {messages.length ? messages.map((message, i) => {
                    const before = messages[i - 1], day = dayOf(message.timestamp), newDay = !before || dayOf(before.timestamp) !== day;
                    return <Message key={message.id} message={message} day={newDay ? day : null} named={newDay || before.role !== message.role} name={message.role === "user" ? first || "Visitor" : message.role === "agent" ? "NoLSAF Support" : "Twiga"} seen={message.role === "agent" ? seen(message.timestamp) : false} />;
                  }) : <p className={css.none}>No messages in this conversation.</p>}
                </div>
                {closed ? <p className={css.shut}>This chat is resolved. It opens again when {first || "the visitor"} asks for a person.</p> : (
                  <div className={css.answer}>
                    <textarea aria-label={`Reply to ${first || "the visitor"}`} rows={2} maxLength={5000} value={reply} placeholder={`Reply to ${first || "the visitor"}`} onChange={(e) => onReply(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && reply.trim() && !sending) { e.preventDefault(); send(); } }} />
                    <div><span>{support ? "Goes to the operator’s app inbox" : unanswered ? "Put a home in it, or its NoLSAF link, to answer the request" : "Goes to their chat as NoLSAF Support"}<kbd>Ctrl + Enter</kbd></span>
                      <button type="button" disabled={sending || !reply.trim()} onClick={send}>{sending ? <Loader2 className={css.spin} aria-hidden /> : <Send aria-hidden />}{sending ? "Sending" : "Send"}</button></div>
                  </div>
                )}
              </div>

              <aside className={css.side}>
                {support ? <div className={css.support}>{support}</div> : null}
                {home ? <HomeSearch ask={home} trip={trip} booked={booked} chatId={chat.id} monthly={/\bmonth/.test(home.facts.find(({ name }) => name === "Stay")?.value ?? "")} shared={trip ? places.filter((place) => wasShared(place, messages, trip.givenAt)).map(({ slug }) => slug) : []} open={!closed && Boolean(chat.userId)} onGiven={onRetry} onUse={(place) => onReply(withPlace(reply, place, swahili))} /> : null}
                {!home && chat.handoffReason ? <section className={css.why}><h3>Why it came to us</h3><p>{chat.handoffReason}</p></section> : null}
                <ul className={css.facts}>
                  <li><Globe aria-hidden />{language}</li>
                  <li><MessagesSquare aria-hidden />{messages.length} {messages.length === 1 ? "message" : "messages"}</li>
                  <li><Clock aria-hidden />Times are in EAT</li>
                  <li data-care=""><ShieldAlert aria-hidden /><span>{chat.userId ? "Signed in is not proof of who they are." : "Not signed in."} Check before changing an account.</span></li>
                </ul>
                <section className={css.end}>
                  {open ? (
                    <>
                      <h3><label htmlFor="desk-notes">Finished with this chat?</label></h3>
                      <textarea id="desk-notes" rows={3} maxLength={2000} value={notes} placeholder={support ? "How was it handled? Needed to resolve" : "A note for the team, if you like"} onChange={(e) => onNotes(e.target.value)} />
                      <button type="button" disabled={resolving} onClick={onResolve}>{resolving ? <Loader2 className={css.spin} aria-hidden /> : <Check aria-hidden />}Resolve chat</button>
                      <p>{status === "AGENT_ACTIVE" && !support && !home ? "Closes by itself after 12 quiet hours." : "Stays open until you resolve it."}</p>
                    </>
                  ) : closed || chat.followUpNotes ? (
                    <>
                      <h3>Resolved</h3>
                      <p>{byPerson ? `By ${chat.followedUpByName || "an admin"}` : "Closed by itself after 12 quiet hours"}</p>
                      {chat.followUpNotes?.trim() ? <blockquote>{chat.followUpNotes}</blockquote> : null}
                    </>
                  ) : <p className={css.twiga}><Bot aria-hidden />Twiga handled this one. Nobody was asked for.</p>}
                </section>
              </aside>
            </div>
          </>
        )}
    </div>
  );
}

function Message({ message: { role, content, timestamp }, day, name, named, seen }: { message: DeskMessage; day: string | null; name: string; named: boolean; seen: boolean }) {
  const home = role === "user" ? readHomeRequest(content) : null, long = role === "assistant" && content.length > LONG, [whole, setWhole] = useState(false);
  return (
    <>
      {day ? <p className={css.day}><span>{day}</span></p> : null}
      <div className={css.message} data-role={role} data-next={named ? undefined : ""}>
        {named ? <p className={css.name}><b>{name}</b><time dateTime={timestamp}>{timeOf(timestamp)}</time></p> : null}
        {home ? <div className={css.asked}><i aria-hidden><House /></i><span><b>Asked us to find a home</b>{homeRequestLine(home)}</span></div> : (
          <div className={css.bubble}>
            {/* Tagged stays and regions open in a new tab, so the reply being written is not lost. */}
            <div data-short={long && !whole ? "" : undefined}>{renderWithMentions(content, role === "agent" ? "onBrand" : "light", true)}</div>
            {long ? <button type="button" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? "Show less" : "Show all"}</button> : null}
          </div>
        )}
        {role === "agent" ? <p className={css.seen} data-seen={seen ? "" : undefined}>{seen ? <CheckCheck aria-hidden /> : <Check aria-hidden />}{seen ? "Seen" : "Delivered"}</p> : null}
      </div>
    </>
  );
}
