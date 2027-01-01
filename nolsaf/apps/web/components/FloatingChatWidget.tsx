"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { usePathname } from "next/navigation";
import { renderWithMentions, stripMentions, type MentionTone } from "@/lib/twigaMentions";
import { twigaPage, twigaTopicsFor, type TwigaHello } from "@/lib/twigaTopics";
import { twigaHellos } from "@/lib/twigaHello";
import { readRecentStays } from "@/lib/recentStays";
import TwigaWelcome, { TwigaHeadline } from "@/components/twiga/TwigaWelcome";
import TwigaNudge, { TwigaLive } from "@/components/twiga/TwigaNudge";
import BrandMark from "@/components/BrandMark";
import HomeRequestCard from "@/components/near/HomeRequestCard";
import HomeSteps from "@/components/near/HomeSteps";
import { OPEN_TWIGA, holdHome, homeIsHeld, homeRequestLine, isJoining, readHomeRequest } from "@/lib/homeRequest";
import "@/components/twiga/twiga.css";
import {
  ArrowDown, ArrowUpRight, AtSign, Bell, Building2, Check, CheckCheck, ChevronDown, Clock3, Copy, Globe, Headphones, LogIn, MapPin, Maximize2, UserPlus,
  Minimize2, Send, ThumbsDown, ThumbsUp, X,
} from "lucide-react";

/*
 * Twiga support widget.
 *
 * Built on the project's own design language rather than a private palette:
 *   .card    -> bg-white rounded-2xl border-gray-200 shadow-card
 *   .btn     -> rounded-lg px-4 py-2 text-sm font-medium
 *   brand    -> #02665e (bg-brand / text-brand / border-brand)
 *   surface  -> #fafcfc
 * Earlier revisions of this file invented their own ink and accent colours,
 * which is why the widget never sat properly next to the rest of the product.
 *
 * A deep green header over a white conversation, like the rest of the product.
 * Once NoLSAF Support has the chat the header and actions turn amber (see
 * `theme` in the component). The opening screen is TwigaWelcome, and the
 * questions it offers live in lib/twigaTopics.ts.
 *
 * Preflight is disabled in this project, so every button carries an explicit
 * background and border, and every border is declared `border-solid`. Without
 * those, buttons keep browser chrome and borders do not draw.
 *
 * Behaviour notes, all deliberate reversals of how this used to work:
 *   - The panel closes itself after 30 seconds unused, but never wipes the
 *     transcript, and never while the visitor is pointing at it, typing, tagging,
 *     or waiting on a reply. Agent replies still reach a closed panel through
 *     the badge, preview card, chime and tab title.
 *   - The panel is anchored, not draggable.
 *   - Messages are grouped, so a three-part answer is not three avatars.
 *   - `links` and `followUps` from the API are rendered. The old UI discarded
 *     both, which is why answers felt like dead ends.
 */

const API_BASE_URL = "";
/** For browser notifications, which need an image file. On the page the mark is the BrandMark vector. */
const NOTIFICATION_ICON = "/assets/NoLS2025-04.png";

interface MessageLink {
  label: string;
  href: string;
}

interface Message {
  id: string | number;
  /** "agent" is a person from the support team, not Twiga. */
  role: "user" | "assistant" | "agent";
  content: string;
  timestamp: Date | string;
  links?: MessageLink[];
  followUps?: string[];
  /** Dates and party as booking parameters, for the stays named in the reply. */
  trip?: string | null;
  reaction?: "like" | "dislike" | null;
  /** Twiga asked an anonymous visitor to sign in before a person can join. */
  signInRequired?: boolean;
}

type SupportedLanguage = "en" | "sw" | "es" | "fr" | "pt" | "ar" | "zh";

const LANGUAGES: { code: SupportedLanguage; name: string }[] = [
  { code: "en", name: "English" },
  { code: "sw", name: "Kiswahili" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "pt", name: "Português" },
  { code: "ar", name: "العربية" },
  { code: "zh", name: "中文" },
];

/* ── @ mentions ───────────────────────────────────────────────────────────
 * Typing @ opens a picker of approved properties and regions. The textarea
 * shows a readable "@Sea Breeze Villa"; on send each picked label is swapped
 * for the token the API validates and stores (see lib/twigaMentions.tsx).
 * ──────────────────────────────────────────────────────────────────────── */

const MAX_MENTIONS = 3;

interface PickedMention {
  label: string;
  token: string;
}

interface MentionOption {
  key: string;
  kind: "region" | "property";
  label: string;
  detail: string;
  token: string;
  thumbnail?: string | null;
  here?: boolean;
}

function tokenLabel(value: string): string {
  return value.replace(/[[\]()\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function propertyOption(p: {
  title: string;
  type?: string;
  place?: string;
  slug: string;
  thumbnail?: string | null;
  here?: boolean;
}): MentionOption {
  const kind = String(p.type || "").replace(/_/g, " ").toLowerCase();
  return {
    key: `property-${p.slug}`,
    kind: "property",
    label: String(p.title),
    detail: [kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : null, p.place].filter(Boolean).join(" · "),
    token: `@[${tokenLabel(String(p.title))}](property:${p.slug})`,
    thumbnail: p.thumbnail ?? null,
    here: Boolean(p.here),
  };
}

/**
 * The @ query the caret is currently inside, if any. The @ must start the text
 * or follow whitespace, so an email address never opens the picker. Up to three
 * words are allowed ("@dar es salaam"); a trailing space closes it.
 */
function findMentionQuery(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const match = before.match(/(^|\s)@([^\s@[\]()]{0,30}(?: [^\s@[\]()]{1,30}){0,2})$/);
  if (!match) return null;
  const query = match[2];
  return { start: caret - query.length - 1, query };
}

/** Replace each picked "@Label" in the text with its token, first occurrence each. */
function encodeMentions(text: string, picked: PickedMention[]): string {
  let out = text;
  let from = 0;
  for (const mention of picked) {
    const needle = `@${mention.label}`;
    const at = out.indexOf(needle, from);
    if (at < 0) continue;
    const after = out.charAt(at + needle.length);
    if (after && /[\p{L}\p{N}]/u.test(after)) continue;
    out = out.slice(0, at) + mention.token + out.slice(at + needle.length);
    from = at + mention.token.length;
  }
  return out;
}

/** Conversation lifecycle, mirrored from apps/api/src/lib/twiga/handoff.ts. */
type ConversationStatus = "BOT" | "AWAITING_AGENT" | "AGENT_ACTIVE" | "RESOLVED";

function isWithHuman(status: ConversationStatus): boolean {
  return status === "AWAITING_AGENT" || status === "AGENT_ACTIVE";
}

const AGENT_POLL_INTERVAL_MS = 8_000;

/** Unused this long, the open panel closes. The conversation is kept. */
const AUTO_CLOSE_MS = 30_000;

/**
 * Two soft rising notes, synthesised so there is no audio file to ship or
 * fail to load. Browsers block audio until the page has had a user gesture;
 * asking for a person is one, so the chime is allowed by the time it matters.
 */
function playChime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const start = ctx.currentTime;
    [880, 1318.5].forEach((frequency, i) => {
      const at = start + i * 0.13;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.4);
    });
    window.setTimeout(() => void ctx.close(), 900);
  } catch {
    // Audio is a nicety; never let it break the conversation.
  }
}

/* ─────────────────────────────────────────────────────────────────────────
 * Message body
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Render a reply with its structure intact.
 *
 * Answers are written as a lead, a list, then a closing line. Flattening that
 * into one pre-wrapped paragraph made every reply a block you had to read end
 * to end to find the one line you wanted.
 */
function MessageBody({ content, tone, trip }: { content: string; tone: MentionTone; trip?: string | null }) {
  const text = typeof content === "string" ? content : "";
  // Tagged properties and regions render as linked chips inside the prose.
  const rich = (value: string) => renderWithMentions(value, tone, false, trip);
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim().length > 0);

  // Never render an empty bubble. A message that looks blank is worse than one
  // formatted plainly, and the reader cannot tell it is a bug.
  if (blocks.length === 0) {
    return <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed">{rich(text)}</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        // Measure the visible text, not the token syntax behind a chip.
        const isList = lines.length > 1 && (lines.slice(1).every((l) => /^(- |\d+[.)]\s)/.test(l)) || lines.every((l) => stripMentions(l).length <= 90));

        if (!isList) {
          return (
            <p key={bi} className="m-0 text-[13.5px] leading-relaxed">
              {rich(lines.join(" "))}
            </p>
          );
        }

        const heading = /:$/.test(lines[0]) ? lines[0] : null;
        const items = heading ? lines.slice(1) : lines;

        // Steps are already numbered in the copy ("1. Register with the driver
        // role"). Adding a bullet to those gave every step two markers, so an
        // ordered list keeps its own numbers and drops the dot.
        const ordered = items.length > 1 && items.every((l) => /^\d+[.)]\s+/.test(l));

        return (
          <div key={bi} className="flex flex-col gap-1.5">
            {heading && <p className="m-0 text-xs font-semibold leading-snug opacity-75">{rich(heading)}</p>}
            {ordered ? (
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {items.map((line, li) => {
                  const [, number, rest] = line.match(/^(\d+)[.)]\s+([\s\S]*)$/) ?? [];
                  return (
                    <li key={li} className="flex gap-2.5 text-[13.5px] leading-snug">
                      <span
                        aria-hidden
                        className={`mt-px flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${tone === "onBrand" ? "bg-white" : tone === "agent" ? "bg-amber-700" : "bg-[#02665e]"}`}
                      >
                        {/* Drawn by the style, not written: copied text already gets its number from the list. */}
                        <span data-n={number} className={`before:content-[attr(data-n)] ${tone === "onBrand" ? "text-[#02665e]" : "text-white"}`} />
                      </span>
                      <span className="min-w-0 pt-px">{rich(rest ?? "")}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {items.map((line, li) => (
                  <li key={li} className="flex gap-2 text-[13.5px] leading-snug">
                    <span
                      aria-hidden
                      className="mt-[7px] h-1 w-1 flex-shrink-0 rounded-full bg-current opacity-40"
                    />
                    <span className="min-w-0">{rich(line.replace(/^[-•]\s*/, ""))}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Widget
 * ──────────────────────────────────────────────────────────────────────── */

interface FloatingChatWidgetProps {
  hiddenRoutes?: string[];
  position?: "bottom-right" | "bottom-left";
  /** Extra bottom offset applied on mobile so the launcher clears a mobile nav bar. */
  mobileBottomOffset?: number;
}

export default function FloatingChatWidget({
  hiddenRoutes: _hiddenRoutes = [],
  position = "bottom-right",
  mobileBottomOffset = 0,
}: FloatingChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  // Stored for the next visit only. The server derives the real session from
  // the token or httpOnly cookie and ignores any id the client sends.
  const [, setSessionId] = useState<string | null>(null);
  const [language, setLanguage] = useState<SupportedLanguage>("en");
  const [languageOpen, setLanguageOpen] = useState(false);
  const [status, setStatus] = useState<ConversationStatus>("BOT");
  /** The team is looking for a home for this visitor; Twiga answers everything else meanwhile. */
  const [waitingForHome, setWaitingForHome] = useState(false);
  /** A home request that waits for the visitor to have an account. */
  const [homeHeld, setHomeHeld] = useState(false);
  /** It has just gone to our team: said once, in a card they can close. */
  const [homeSent, setHomeSent] = useState(false);
  const sentHome = homeSent && waitingForHome ? messages.map(({ role, content }) => (role === "user" ? readHomeRequest(content) : null)).filter((ask) => ask !== null).pop() : undefined;
  /** True from the first page on: a request still held then may belong to someone who has just signed in. */
  const wasJoiningRef = useRef(true);
  const withPerson = isWithHuman(status) && !waitingForHome;
  /** While a message is on its way the poll holds still, so nothing is shown twice. */
  const sendingRef = useRef(false);
  const [unreadCount, setUnreadCount] = useState(0);
  /** Wide mode: a long itinerary or policy answer is unreadable in a 392px column. */
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | number | null>(null);
  const [showJump, setShowJump] = useState(false);
  /** An admin console is connected: the visitor's messages show two ticks. */
  const [agentOnline, setAgentOnline] = useState(false);
  /** When an agent last opened this chat; older visitor messages read as seen. */
  const [agentLastReadAt, setAgentLastReadAt] = useState<number>(0);
  const [historyReady, setHistoryReady] = useState(false);
  /** Latest agent reply, previewed over the launcher while the panel is closed. */
  const [preview, setPreview] = useState<string | null>(null);
  const [notifyPermission, setNotifyPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null);
  const [mentionOptions, setMentionOptions] = useState<MentionOption[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionOpenRef = useRef(false);
  const mentionCacheRef = useRef(new Map<string, MentionOption[]>());
  const pathname = usePathname();
  // A one-time, page-aware nudge: shown once per visit after a short pause,
  // never over an agent reply or unread messages.
  const [nudge, setNudge] = useState<TwigaHello[] | null>(null);
  /** Asked from the hello, waiting for the chat's history so it is not overwritten. */
  const [queued, setQueued] = useState<string | null>(null);
  useEffect(() => {
    let seen = false;
    try { seen = sessionStorage.getItem("twiga.nudge.seen") === "1"; } catch {}
    if (seen) return;
    let on = true;
    const t = window.setTimeout(async () => {
      // Who they are and where stays are; without an answer the hello is about the page.
      const known = await fetch(`${API_BASE_URL}/api/chatbot/hello`, { credentials: "include" }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
      if (!on) return;
      setNudge(twigaHellos({ pathname: twigaPage(pathname, window.location.search), personal: known?.hello ?? null, places: Array.isArray(known?.places) ? known.places : [], recent: readRecentStays()[0] ?? null }));
    }, 5000);
    return () => { on = false; window.clearTimeout(t); };
  }, [pathname]);
  const dismissNudge = useCallback(() => {
    setNudge(null);
    try { sessionStorage.setItem("twiga.nudge.seen", "1"); } catch {}
  }, []);

  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const revealRef = useRef<NodeJS.Timeout | null>(null);
  const initialisedRef = useRef(false);
  /** Highest NUMERIC message id rendered. Local ids are strings so they cannot poison it. */
  const lastSeenIdRef = useRef(0);
  /** Was the reader at the bottom as of the last scroll event? */
  const atBottomRef = useRef(true);

  const hasConversation = messages.length > 0;

  /** Opening topics, with one about the page the visitor is on where Twiga knows it. */
  const page = isOpen ? twigaPage(pathname, window.location.search) : pathname;
  const opening = useMemo(() => twigaTopicsFor(page), [page]);
  const [openTopic, setOpenTopic] = useState(opening.start);
  useEffect(() => setOpenTopic(opening.start), [opening]);
  const topicHeadline = (opening.topics.find((topic) => topic.id === openTopic) ?? opening.topics[0]).headline;

  // Ctrl/Cmd + / opens the widget from anywhere, Escape closes it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "/") {
        event.preventDefault();
        setIsOpen((open) => !open);
        setIsMinimized(false);
        setUnreadCount(0);
      }
      if (event.key === "Escape" && isOpen && !mentionOpenRef.current) setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  /* ── auto close ──────────────────────────────────────────────────────────
   * Anything the visitor does inside the panel resets the clock. It never
   * closes while the pointer is over it (they are reading), while there is a
   * draft or the @ picker is open, or while a reply is on its way.
   * ──────────────────────────────────────────────────────────────────────── */
  const lastActivityRef = useRef(Date.now());
  const pointerInsideRef = useRef(false);
  const busyRef = useRef(false);
  const markActive = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    busyRef.current = isSending || isThinking;
  }, [isSending, isThinking]);

  // New messages count as activity: someone is talking to the visitor.
  useEffect(() => {
    markActive();
  }, [messages, markActive]);

  useEffect(() => {
    if (!isOpen) return;
    markActive();
    const timer = window.setInterval(() => {
      if (pointerInsideRef.current || busyRef.current || mentionOpenRef.current) return;
      if (inputRef.current?.value.trim()) return;
      if (Date.now() - lastActivityRef.current < AUTO_CLOSE_MS) return;
      setLanguageOpen(false);
      setIsOpen(false);
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [isOpen, markActive]);

  /**
   * Show a jump button instead of yanking the reader down mid-answer.
   *
   * The result is kept in a ref as well as state because the scroll effect has
   * to know where the reader was BEFORE a new message was committed. Measuring
   * after the commit counts the new bubble itself as distance from the bottom,
   * which made every single reply look like the reader had scrolled away.
   */
  const onTranscriptScroll = useCallback(() => {
    markActive();
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    atBottomRef.current = atBottom;
    setShowJump(!atBottom);
  }, [markActive]);

  const copyAnswer = useCallback(async (id: string | number, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1600);
    } catch {
      // Clipboard can be blocked; silently leave the icon as it was.
    }
  }, []);

  useEffect(() => {
    if (!isOpen || isMinimized) return;
    // Only follow the conversation when the reader was already at the bottom.
    // Yanking the view down while somebody is re-reading an earlier answer is
    // the single most annoying thing a chat panel can do; the jump button
    // below tells them there is something new instead.
    if (!atBottomRef.current) {
      setShowJump(true);
      return;
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    setShowJump(false);
  }, [messages, isThinking, isOpen, isMinimized]);

  /* ── attention ────────────────────────────────────────────────────────────
   * A visitor who asked for a person has usually wandered off to another tab
   * or closed the panel by the time an agent answers. Before this, the reply
   * only arrived if the panel happened to be open, and arrived silently. Now:
   *   - polling runs whenever the conversation is with a human, open or not
   *   - a short chime plays on every agent reply
   *   - closed panel: unread badge plus a preview card over the launcher
   *   - hidden tab: the tab title flashes and, if allowed, a browser
   *     notification is shown
   * ──────────────────────────────────────────────────────────────────────── */

  const isOpenRef = useRef(isOpen);
  const isMinimizedRef = useRef(isMinimized);
  const messagesRef = useRef<Message[]>([]);
  /** Highest agent message id already announced, so nothing chimes twice. */
  const announcedRef = useRef(0);
  const titleFlashRef = useRef<{ original: string; timer: number | null }>({ original: "", timer: null });

  useEffect(() => {
    isOpenRef.current = isOpen;
    isMinimizedRef.current = isMinimized;
  }, [isOpen, isMinimized]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) setNotifyPermission(Notification.permission);
  }, []);

  const stopTitleFlash = useCallback(() => {
    const flash = titleFlashRef.current;
    if (flash.timer === null) return;
    window.clearInterval(flash.timer);
    flash.timer = null;
    document.title = flash.original;
  }, []);

  const startTitleFlash = useCallback((label: string) => {
    const flash = titleFlashRef.current;
    if (flash.timer !== null) return;
    flash.original = document.title;
    let showing = false;
    flash.timer = window.setInterval(() => {
      showing = !showing;
      document.title = showing ? label : flash.original;
    }, 1200);
  }, []);

  useEffect(() => {
    const onReturn = () => {
      if (!document.hidden && isOpenRef.current && !isMinimizedRef.current) stopTitleFlash();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      stopTitleFlash();
    };
  }, [stopTitleFlash]);

  const announce = useCallback(
    (incoming: Message[]) => {
      const replies = incoming.filter(
        (m) => m.role === "agent" && typeof m.id === "number" && m.id > announcedRef.current
      );
      if (replies.length === 0) return;
      announcedRef.current = Math.max(...replies.map((m) => m.id as number));
      const latest = replies[replies.length - 1];

      playChime();

      const inView = isOpenRef.current && !isMinimizedRef.current && !document.hidden;
      if (inView) return;

      setUnreadCount((c) => c + replies.length);
      if (!isOpenRef.current || isMinimizedRef.current) setPreview(latest.content);

      if (document.hidden) {
        startTitleFlash("New reply from NoLSAF Support");
        if ("Notification" in window && Notification.permission === "granted") {
          try {
            const note = new Notification("NoLSAF Support replied", {
              body: latest.content.slice(0, 140),
              icon: NOTIFICATION_ICON,
              tag: "twiga-agent-reply",
            });
            note.onclick = () => {
              window.focus();
              setIsOpen(true);
              setIsMinimized(false);
              note.close();
            };
          } catch {
            // Some browsers only allow notifications from a service worker.
          }
        }
      }
    },
    [startTitleFlash]
  );

  const enableNotifications = useCallback(async () => {
    if (!("Notification" in window)) return;
    try {
      setNotifyPermission(await Notification.requestPermission());
    } catch {
      // Permission prompts can be blocked outright; nothing to do.
    }
  }, []);

  // Reading the panel clears everything and records how far the visitor got,
  // so a reply that lands while they are on another page is still flagged.
  useEffect(() => {
    if (!isOpen || isMinimized) return;
    setUnreadCount(0);
    setPreview(null);
    stopTitleFlash();
    const top = messages.reduce((max, m) => (typeof m.id === "number" && m.id > max ? m.id : max), 0);
    if (top > 0) {
      try {
        localStorage.setItem("chatbot_seen_id", String(top));
      } catch {
        // Storage can be unavailable in private windows.
      }
    }
  }, [isOpen, isMinimized, messages, stopTitleFlash]);

  useEffect(() => {
    for (const m of messages) {
      if (typeof m.id === "number" && m.id > lastSeenIdRef.current) {
        lastSeenIdRef.current = m.id;
      }
    }
  }, [messages]);

  /* ── history ─────────────────────────────────────────────────────────── */

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const stored = localStorage.getItem("chatbot_session_id") ?? "";
      const savedLang = localStorage.getItem("chatbot_language") as SupportedLanguage | null;
      if (savedLang) setLanguage(savedLang);

      const res = await fetch(
        `${API_BASE_URL}/api/chatbot/conversations/${encodeURIComponent(stored || "new")}`,
        { credentials: "include" }
      );
      const data = await res.json();

      const resolved = data?.conversation?.sessionId ?? data?.sessionId;
      if (resolved) {
        setSessionId(resolved);
        localStorage.setItem("chatbot_session_id", resolved);
      }
      if (data?.conversation?.status) setStatus(data.conversation.status);
      setWaitingForHome(Boolean(data?.conversation?.waitingForHome));
      setHomeHeld(Boolean(data?.conversation?.homeHeld));
      holdHome(Boolean(data?.conversation?.homeHeld) || (homeIsHeld() && String(resolved ?? "").startsWith("user_")));
      if (data?.conversation?.language) setLanguage(data.conversation.language);
      if (typeof data?.agentOnline === "boolean") setAgentOnline(data.agentOnline);

      if (Array.isArray(data?.messages) && data.messages.length > 0) {
        const mapped: Message[] = data.messages.map((m: any) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          timestamp: new Date(m.timestamp),
        }));
        setMessages(mapped);

        // Anything already stored counts as announced, except agent replies
        // that arrived after the visitor last had the panel open.
        const numericIds = mapped.map((m) => m.id).filter((id): id is number => typeof id === "number");
        const newest = numericIds.length ? Math.max(...numericIds) : 0;
        let seen = 0;
        try {
          seen = Number(localStorage.getItem("chatbot_seen_id") || 0);
        } catch {
          seen = 0;
        }
        if (!isOpenRef.current && seen > 0 && newest > seen) {
          announcedRef.current = seen;
          announce(mapped);
        } else {
          announcedRef.current = newest;
        }
      }
    } catch {
      // An unreachable history endpoint should not stop a new conversation.
    } finally {
      setIsLoadingHistory(false);
      setHistoryReady(true);
    }
  }, [announce]);

  useEffect(() => {
    if (isOpen && !initialisedRef.current) {
      initialisedRef.current = true;
      void loadHistory();
    }
  }, [isOpen, loadHistory]);

  // "Find one for me" was sent, or an email about it was opened: show the chat.
  const showChat = useCallback(async () => {
    initialisedRef.current = true;
    setIsOpen(true);
    setIsMinimized(false);
    await loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const open = () => { setHomeSent(true); void showChat(); };
    window.addEventListener(OPEN_TWIGA, open);
    const url = new URL(window.location.href);
    if (url.searchParams.get("twiga") === "open") {
      url.searchParams.delete("twiga");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      void showChat().then(() => {
        // Opened from the email in a browser that is not signed in: the answer waits behind the sign-in.
        let signedOut = false;
        try { signedOut = !localStorage.getItem("chatbot_session_id")?.startsWith("user_"); } catch { /* Storage can be unavailable. */ }
        if (!signedOut) return;
        const next = encodeURIComponent(`${url.pathname}${url.search ? `${url.search}&` : "?"}twiga=open`);
        setMessages((prev) => [...prev, {
          id: "local-sign-in-to-read", role: "assistant", content: "Sign in to read what our team wrote to you.", timestamp: new Date(),
          links: [{ label: "Sign in", href: `/login?next=${next}` }, { label: "Create free account", href: `/account/register?next=${next}` }], signInRequired: true,
        }]);
      });
    }
    return () => window.removeEventListener(OPEN_TWIGA, open);
  }, [showChat]);

  // Back from signing in. The link Twiga gave carried ?twiga=handoff: move the
  // anonymous transcript into the account, hand it to the team, and reopen the
  // chat exactly where the visitor left it. The marker is removed first so a
  // refresh or a shared link never repeats the hand-off. A home request this
  // browser is keeping is sent too when they signed in some other way.
  useEffect(() => {
    const url = new URL(window.location.href);
    const joined = wasJoiningRef.current && !isJoining(pathname), sentBack = url.searchParams.get("twiga") === "handoff";
    wasJoiningRef.current = isJoining(pathname);
    if (isJoining(pathname) || !(sentBack || (joined && homeIsHeld()))) return;
    if (sentBack) {
      url.searchParams.delete("twiga");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }

    void (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/chatbot/resume-after-sign-in`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(sentBack ? { handoff: true } : { home: true }),
        });
        // 401: they came back without finishing sign-in. Leave the chat as it was.
        if (!res.ok) return;
        const data = await res.json();
        if (!data?.success) return;
        holdHome(false);
        try {
          if (data.sessionId) localStorage.setItem("chatbot_session_id", data.sessionId);
          if (data.status) localStorage.setItem("chatbot_status", data.status);
        } catch {
          // Storage can be unavailable in private windows.
        }
        if (data.status) setStatus(data.status as ConversationStatus);
        initialisedRef.current = true;
        setHomeSent(Boolean(data.handedOff));
        await loadHistory();
        setIsOpen(true);
        setIsMinimized(false);
      } catch {
        // The visitor can still open the chat and ask again.
      }
    })();
  }, [loadHistory, pathname]);

  // A visitor handed to support who navigates to another page must keep
  // receiving replies, so resume the conversation without waiting for a click.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem("chatbot_status");
    } catch {
      stored = null;
    }
    if ((stored === "AWAITING_AGENT" || stored === "AGENT_ACTIVE") && !initialisedRef.current) {
      initialisedRef.current = true;
      void loadHistory();
    }
  }, [loadHistory]);

  useEffect(() => {
    if (!historyReady) return;
    try {
      localStorage.setItem("chatbot_status", status);
    } catch {
      // Storage can be unavailable in private windows.
    }
  }, [status, historyReady]);

  /* ── polling for a human reply ───────────────────────────────────────── */

  useEffect(() => {
    if (!historyReady || !isWithHuman(status)) return;
    let cancelled = false;

    const poll = async () => {
      if (sendingRef.current) return;
      try {
        // Only claim "seen" when the chat is actually on screen.
        const onScreen = isOpenRef.current && !isMinimizedRef.current && !document.hidden;
        const res = await fetch(`${API_BASE_URL}/api/chatbot/updates?after=${lastSeenIdRef.current}${onScreen ? "&seen=1" : ""}`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || sendingRef.current || !data?.success) return;

        if (data.status) setStatus(data.status as ConversationStatus);
        setWaitingForHome(Boolean(data.waitingForHome));
        if (typeof data.agentOnline === "boolean") setAgentOnline(data.agentOnline);
        if (data.agentLastReadAt) setAgentLastReadAt(new Date(data.agentLastReadAt).getTime() || 0);
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          const known = new Set(messagesRef.current.map((m) => m.id));
          const fresh: Message[] = data.messages
            .filter((m: any) => !known.has(m.id))
            .map((m: any) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              timestamp: new Date(m.timestamp),
            }));
          if (fresh.length === 0) return;
          messagesRef.current = [...messagesRef.current, ...fresh];
          setMessages((prev) => {
            const have = new Set(prev.map((m) => m.id));
            const add = fresh.filter((m) => !have.has(m.id));
            return add.length ? [...prev, ...add] : prev;
          });
          announce(fresh);
        }
      } catch {
        // The next tick retries; a failed poll is not worth surfacing.
      }
    };

    const id = setInterval(poll, AGENT_POLL_INTERVAL_MS);
    void poll();
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [historyReady, status, announce]);

  useEffect(
    () => () => {
      if (revealRef.current) clearTimeout(revealRef.current);
    },
    []
  );

  /* ── actions ─────────────────────────────────────────────────────────── */

  const changeLanguage = useCallback(async (next: SupportedLanguage) => {
    setLanguage(next);
    setLanguageOpen(false);
    localStorage.setItem("chatbot_language", next);
    try {
      await fetch(`${API_BASE_URL}/api/chatbot/set-language`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ language: next }),
      });
    } catch {
      // Cosmetic; the next message carries the language anyway.
    }
  }, []);

  /**
   * Take the conversation back from the queue.
   *
   * Asking for a person silences Twiga, which is right while an agent is
   * handling it. If nobody has picked it up, the visitor is otherwise stuck
   * with "support has this one" and cannot get an answer to anything.
   */
  const cancelHandoff = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/chatbot/cancel-handoff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const data = await res.json();
      if (!data?.success) return;
      setStatus((data.status as ConversationStatus) ?? "BOT");
      setMessages((prev) => [
        ...prev,
        {
          id: `local-resumed-${Date.now()}`,
          role: "assistant",
          content: "No problem, I am back. Ask me anything, and say the word if you still want a person.",
          timestamp: new Date(),
        },
      ]);
    } catch {
      // Leave the banner as it is; the visitor can try again.
    }
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const body = encodeMentions(raw.trim(), picked);
      if (!body || isSending) return;
      setPicked([]);
      setMentionQuery(null);

      // String id on purpose: the poll cursor tracks the highest NUMERIC id, so
      // a locally-invented numeric id would push it past every real database id
      // and agent replies would never be fetched again.
      // Sending is an explicit act, so always follow your own message down even
      // if you were reading further up a moment ago.
      atBottomRef.current = true;
      setShowJump(false);

      const localId = `local-user-${Date.now()}`;
      setMessages((prev) => [...prev, { id: localId, role: "user", content: body, timestamp: new Date() }]);
      setInput("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      setIsSending(true);
      sendingRef.current = true;

      try {
        const res = await fetch(`${API_BASE_URL}/api/chatbot/message`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          // The page is only used as the return path if Twiga has to ask the
          // visitor to sign in before a person can join.
          body: JSON.stringify({
            message: body,
            language,
            page: `${window.location.pathname}${window.location.search}`,
            // So the next suggestions are new ones.
            shown: messagesRef.current.flatMap((m) => m.followUps ?? []).slice(-60),
          }),
        });
        const data = await res.json();
        if (!data?.success) throw new Error(data?.error || "Failed to send");

        if (data.sessionId) {
          setSessionId(data.sessionId);
          localStorage.setItem("chatbot_session_id", data.sessionId);
        }
        if (data.status) setStatus(data.status as ConversationStatus);
        setWaitingForHome(Boolean(data.waitingForHome));
        if (typeof data.agentOnline === "boolean") setAgentOnline(data.agentOnline);

        // Swap the optimistic copy for the stored one so it carries its real id,
        // otherwise the poll would later fetch it again as a duplicate.
        const stored = data.messages?.find((m: any) => m.role === "user");
        if (stored) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === localId
                ? { ...m, id: stored.id, content: stored.content ?? m.content, timestamp: new Date(stored.timestamp) }
                : m
            )
          );
        }

        const reply = data.messages?.find((m: any) => m.role === "assistant");
        if (!reply) { sendingRef.current = false; return; }

        // A short beat on the indicator, then the whole reply. Typing it out
        // character by character over a fixed window meant hundreds of
        // characters per tick on a long answer, which reads as a jumpy dump.
        setIsThinking(true);
        if (revealRef.current) clearTimeout(revealRef.current);
        const beat = Math.min(900, 280 + String(reply.content ?? "").length * 1.1);

        revealRef.current = setTimeout(() => {
          setIsThinking(false);
          sendingRef.current = false;
          setMessages((prev) =>
            prev.some((m) => m.id === reply.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: reply.id,
                    role: "assistant",
                    content: reply.content,
                    timestamp: new Date(reply.timestamp),
                    links: Array.isArray(reply.links) ? reply.links : undefined,
                    followUps: Array.isArray(reply.followUps) ? reply.followUps : undefined,
                    trip: typeof reply.trip === "string" ? reply.trip : undefined,
                    signInRequired: Boolean(data.signInRequired),
                  },
                ]
          );
        }, beat);
      } catch {
        sendingRef.current = false;
        setIsThinking(false);
        setMessages((prev) => [
          ...prev.map((m) => (m.id === localId ? { ...m, id: `local-failed-${Date.now()}` } : m)),
          {
            id: `local-error-${Date.now()}`,
            role: "assistant",
            content: "Something went wrong sending that. Please try again.",
            timestamp: new Date(),
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [isSending, language, picked]
  );

  useEffect(() => {
    if (!queued || !isOpen || !historyReady) return;
    setQueued(null);
    void send(queued);
  }, [queued, isOpen, historyReady, send]);

  const handleInput = (value: string, caret?: number) => {
    setInput(value);
    // A tag whose text was edited away is no longer a tag.
    setPicked((prev) => prev.filter((m) => value.includes(`@${m.label}`)));
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
    syncMentionQuery(value, caret ?? el.selectionStart ?? value.length);
  };

  /** Open, update or close the picker from the caret position. */
  const syncMentionQuery = (value: string, caret: number) => {
    const found = findMentionQuery(value, caret);
    // An @ that already begins a picked tag is finished, even when the words
    // typed after it would otherwise read as a longer query.
    const insidePicked = found && picked.some((m) => value.startsWith(`@${m.label}`, found.start));
    const next = found && !insidePicked ? found : null;
    setMentionQuery((prev) => (prev?.start === next?.start && prev?.query === next?.query ? prev : next));
    if (!next) setMentionIndex(0);
  };

  const mentionContext = useMemo(() => {
    const match = (pathname || "").match(/^\/public\/properties\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }, [pathname]);

  const mentionLimitReached = picked.length >= MAX_MENTIONS;

  useEffect(() => {
    mentionOpenRef.current = mentionQuery !== null;
  }, [mentionQuery]);

  // Debounced search. Results are cached per query for the life of the panel,
  // so backspacing through a word does not refetch it.
  useEffect(() => {
    if (!mentionQuery || mentionLimitReached) return;
    const cacheKey = `${mentionContext}::${mentionQuery.query.toLowerCase()}`;
    const cached = mentionCacheRef.current.get(cacheKey);
    if (cached) {
      setMentionOptions(cached);
      setMentionLoading(false);
      return;
    }
    setMentionLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: mentionQuery.query });
        if (mentionContext) params.set("context", mentionContext);
        const res = await fetch(`${API_BASE_URL}/api/chatbot/mentions?${params}`, {
          credentials: "include",
          signal: controller.signal,
        });
        const data = await res.json();
        if (!data?.success) throw new Error("mentions failed");
        const options: MentionOption[] = [
          ...(data.properties ?? [])
            .filter((p: any) => p.here)
            .map((p: any) => propertyOption(p)),
          ...(data.regions ?? []).map((r: any) => ({
            key: `region-${r.name}`,
            kind: "region" as const,
            label: String(r.name),
            detail: `${r.count} ${r.count === 1 ? "stay" : "stays"}`,
            token: `@[${tokenLabel(String(r.name))}](region:${encodeURIComponent(String(r.name))})`,
          })),
          ...(data.properties ?? [])
            .filter((p: any) => !p.here)
            .map((p: any) => propertyOption(p)),
        ];
        mentionCacheRef.current.set(cacheKey, options);
        setMentionOptions(options);
        setMentionIndex(0);
      } catch (error) {
        if ((error as Error)?.name !== "AbortError") setMentionOptions([]);
      } finally {
        if (!controller.signal.aborted) setMentionLoading(false);
      }
    }, 160);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [mentionQuery, mentionContext, mentionLimitReached]);

  const chooseMention = (option: MentionOption) => {
    if (!mentionQuery) return;
    const el = inputRef.current;
    const insert = `@${option.label} `;
    const end = mentionQuery.start + 1 + mentionQuery.query.length;
    const next = input.slice(0, mentionQuery.start) + insert + input.slice(end);
    const caret = mentionQuery.start + insert.length;
    setPicked((prev) => [...prev.filter((m) => m.label !== option.label), { label: option.label, token: option.token }]);
    setMentionQuery(null);
    setInput(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
    });
  };

  /** The @ button: drop an @ at the caret and open the picker, for phones and the curious. */
  const startMention = () => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? input.length;
    const needsSpace = caret > 0 && !/\s/.test(input.charAt(caret - 1));
    const insert = needsSpace ? " @" : "@";
    const next = input.slice(0, caret) + insert + input.slice(caret);
    const nextCaret = caret + insert.length;
    setInput(next);
    setMentionQuery({ start: nextCaret - 1, query: "" });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const pickerOpen = mentionQuery !== null && !mentionLimitReached;

    if (pickerOpen && mentionOptions.length > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setMentionIndex((i) => (i + step + mentionOptions.length) % mentionOptions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        chooseMention(mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)]);
        return;
      }
    }
    if (mentionQuery !== null && e.key === "Escape") {
      e.preventDefault();
      setMentionQuery(null);
      return;
    }

    // Backspace straight after a tag removes the whole tag, like a chip.
    if (e.key === "Backspace") {
      const el = e.currentTarget;
      if (el.selectionStart === el.selectionEnd) {
        const caret = el.selectionStart;
        const before = input.slice(0, caret);
        const hit = picked.find((m) => before.endsWith(`@${m.label}`));
        if (hit) {
          e.preventDefault();
          const start = caret - hit.label.length - 1;
          const next = input.slice(0, start) + input.slice(caret);
          setPicked((prev) => prev.filter((m) => m !== hit));
          setInput(next);
          requestAnimationFrame(() => el.setSelectionRange(start, start));
          return;
        }
      }
    }

    // Enter sends, Shift+Enter makes a new line.
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  };

  const formatTime = (ts: Date | string) => {
    const d = typeof ts === "string" ? new Date(ts) : ts;
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  /** Group consecutive messages from one sender so avatars do not repeat. */
  const grouped = useMemo(
    () =>
      messages.map((message, i) => ({
        message,
        firstOfGroup: i === 0 || messages[i - 1].role !== message.role,
        lastOfGroup: i === messages.length - 1 || messages[i + 1].role !== message.role,
      })),
    [messages]
  );

  const firstAgentIndex = messages.findIndex((m) => m.role === "agent");
  /** Any visitor message older than the latest agent reply has been read by the team. */
  const latestAgentReplyId = messages.reduce(
    (max, m) => (m.role === "agent" && typeof m.id === "number" && m.id > max ? m.id : max),
    0
  );
  const lastMessage = messages[messages.length - 1];
  const suggestions =
    !isThinking && !isSending && lastMessage?.role === "assistant" && lastMessage.followUps?.length
      ? lastMessage.followUps
      : [];

  const anchor = position === "bottom-left" ? { left: "20px" } : { right: "20px" };

  /**
   * Nobody should have to read a label to know who is answering. Twiga is
   * green. The moment the chat is with NoLSAF Support (queued or live) the
   * header and the actions turn amber. Earlier bubbles keep their own colour,
   * so the hand-over point is visible in the transcript as well.
   */
  const theme = withPerson
    ? {
        header: "bg-[#4a3208]",
        ring: "ring-[#4a3208]",
        field: "border-[#7c8b99] focus-within:border-amber-600 focus-within:ring-amber-500/20",
        caret: "caret-amber-600",
        send: "bg-amber-500 text-amber-950 hover:bg-amber-400",
        spinner: "border-amber-950/30 border-t-amber-950",
        pickerActive: "bg-amber-50",
        pickerIcon: "text-amber-700",
      }
    : {
        header: "bg-[#02665e]",
        ring: "ring-[#02665e]",
        field: "border-[#7c8b99] focus-within:border-[#02665e] focus-within:ring-[#02665e]/15",
        caret: "caret-[#02665e]",
        send: "bg-[#02665e] text-white hover:bg-[#014e47]",
        spinner: "border-white/40 border-t-white",
        pickerActive: "bg-[#02665e]/[0.07]",
        pickerIcon: "text-[#02665e]",
      };

  return (
    <div className="fixed z-50">
      {mobileBottomOffset > 0 && (
        <style>{`@media (max-width:767px){.twiga-launcher{bottom:${20 + mobileBottomOffset}px !important}.twiga-panel{bottom:${20 + mobileBottomOffset}px !important}.twiga-preview{bottom:${72 + mobileBottomOffset}px !important}}`}</style>
      )}
      {/* A page with a sticky action bar (property booking bar) sets html[data-sticky-bar] and
          --sticky-bar-lift (viewport bottom to the bar's top); the launcher then sits above it. */}
      <style>{`@media (max-width:1023px){html[data-sticky-bar] .twiga-launcher{bottom:calc(var(--sticky-bar-lift,0px) + 12px) !important}html[data-sticky-bar] .twiga-preview{bottom:calc(var(--sticky-bar-lift,0px) + 64px) !important}}html[data-sticky-bar="always"] .twiga-launcher{bottom:calc(var(--sticky-bar-lift,0px) + 12px) !important}html[data-sticky-bar="always"] .twiga-preview{bottom:calc(var(--sticky-bar-lift,0px) + 64px) !important}`}</style>

      {isOpen && (
        <div
          className={`twiga-panel twg-panel ${position === "bottom-left" ? "is-left" : ""} fixed flex flex-col overflow-hidden rounded-lg border border-solid border-slate-300 bg-white shadow-[0_24px_60px_-16px_rgba(5,59,53,0.45)] transition-colors duration-500`}
          style={{
            ...anchor,
            bottom: "20px",
            width: isExpanded ? "min(calc(100vw - 32px), 480px)" : "min(calc(100vw - 32px), 340px)",
            // The opening screen is as tall as what it holds, so it never shows an empty half.
            height: isMinimized || (!hasConversation && !isLoadingHistory) ? "auto" : isExpanded ? "min(640px, calc(100dvh - 60px))" : "min(480px, calc(100dvh - 100px))",
            maxHeight: "calc(100dvh - 40px)",
            transition: "width 220ms cubic-bezier(0.22, 1, 0.36, 1), height 220ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          onPointerEnter={() => {
            pointerInsideRef.current = true;
            markActive();
          }}
          onPointerLeave={() => {
            pointerInsideRef.current = false;
            markActive();
          }}
          onPointerDown={markActive}
          onKeyDown={markActive}
          onWheel={markActive}
          onTouchStart={markActive}
          onScroll={markActive}
        >
          {/* ── Header ──
              Says who is on the other end right now. Once an agent takes the
              chat, the title becomes NoLSAF Support and a second avatar joins
              Twiga's, so the visitor can see a person arrived without reading
              a banner that repeats the same sentence. */}
          <div
            className={`relative z-10 flex-shrink-0 px-3 py-2.5 transition-colors duration-500 ${theme.header}`}
          >
            <div className="flex items-center gap-2.5">
              <div className="relative flex flex-shrink-0 items-center">
                <TwigaLive />
                {withPerson && (
                  <span
                    className={`-ml-1.5 flex h-8 w-8 items-center justify-center rounded-md ring-2 ${theme.ring} ${
                      status === "AGENT_ACTIVE" ? "bg-amber-400 text-amber-950" : "bg-white/10 text-white/80"
                    }`}
                  >
                    <Headphones className="h-4 w-4" />
                  </span>
                )}
                {withPerson && (
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ${theme.ring} ${
                      status === "AWAITING_AGENT" ? "animate-pulse bg-amber-300" : "bg-emerald-400"
                    }`}
                  />
                )}
              </div>

              {/* One word. The avatars and the dot already say who is here and
                  whether they are live; a sentence under it was just noise. */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <p
                  className="m-0 truncate text-[14px] font-semibold leading-tight text-white"
                  title={
                    status === "AWAITING_AGENT"
                      ? "Waiting for the support team"
                      : status === "AGENT_ACTIVE"
                        ? "NoLSAF Support is in this chat"
                        : "Twiga replies instantly"
                  }
                >
                  {withPerson ? "Support" : "Twiga"}
                  <span className="mt-0.5 block truncate text-[11.5px] font-medium leading-[1.35] text-white/85">
                    {!hasConversation && !withPerson && !isMinimized ? <TwigaHeadline key={topicHeadline} text={topicHeadline} /> : "NoLSAF"}
                  </span>
                </p>
                {status === "AWAITING_AGENT" && !waitingForHome && (
                  <span className="rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-200">
                    Queued
                  </span>
                )}
                {isMinimized && unreadCount > 0 && (
                  <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold leading-none text-amber-950">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </div>

              <div className="flex flex-shrink-0 items-center">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setLanguageOpen((o) => !o)}
                    aria-label={`Change language (${language.toUpperCase()})`}
                    title={`Language: ${LANGUAGES.find((l) => l.code === language)?.name ?? language}`}
                    aria-expanded={languageOpen}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border-0 bg-transparent px-2 text-[11.5px] font-semibold text-white/80 [font-family:inherit] transition hover:bg-white/10 hover:text-white"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    {language.toUpperCase()}
                  </button>
                  {languageOpen && (
                    <div className="absolute right-0 top-9 z-10 w-40 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white py-1 shadow-xl">
                      {LANGUAGES.map((l) => (
                        <button
                          key={l.code}
                          type="button"
                          onClick={() => changeLanguage(l.code)}
                          className="flex w-full items-center justify-between border-0 bg-transparent px-3 py-2 text-left text-[13px] text-slate-700 [font-family:inherit] transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          {l.name}
                          {language === l.code && <Check className="h-3.5 w-3.5 text-[#02665e]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {!isMinimized && (
                  <button
                    type="button"
                    onClick={() => setIsExpanded((e) => !e)}
                    aria-label={isExpanded ? "Narrow the chat" : "Widen the chat"}
                    title={isExpanded ? "Narrow" : "Widen"}
                    className="hidden h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-white/80 transition hover:bg-white/10 hover:text-white sm:inline-flex"
                  >
                    {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsMinimized((m) => !m)}
                  aria-label={isMinimized ? "Show conversation" : "Hide conversation"}
                  title={isMinimized ? "Show" : "Hide"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-white/80 transition hover:bg-white/10 hover:text-white"
                >
                  <ChevronDown className={`h-4 w-4 transition ${isMinimized ? "rotate-180" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close chat"
                  title="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-white/80 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {!isMinimized && (
            <>
              {/* ── Queue strip ──
                  Only while waiting. Once an agent is on, the header already
                  says so and a second banner is noise. */}
              {status === "AWAITING_AGENT" && !sentHome && (
                <div className="flex flex-shrink-0 items-center gap-2.5 border-0 border-b border-solid border-amber-200 bg-amber-50 px-3.5 py-2">
                  <span className="relative flex h-2 w-2 flex-shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
                  </span>
                  <p className="m-0 min-w-0 flex-1 text-[12px] leading-snug text-amber-900">
                    <span className="font-semibold">{waitingForHome ? "We are looking for your home." : "You are in the queue."}</span>{" "}
                    {notifyPermission === "granted" ? "We will notify you when they reply." : waitingForHome ? "We answer here and let you know." : "We will chime when they reply."}
                  </p>
                  {notifyPermission === "default" && (
                    <button
                      type="button"
                      onClick={() => void enableNotifications()}
                      title="Get a browser notification when an agent replies"
                      className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border-0 bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-amber-950 transition hover:bg-amber-300"
                    >
                      <Bell className="h-3 w-3" />
                      Notify me
                    </button>
                  )}
                  {waitingForHome ? null : <button
                    type="button"
                    onClick={cancelHandoff}
                    className="flex-shrink-0 rounded-md border border-solid border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
                  >
                    Ask Twiga
                  </button>}
                </div>
              )}

              {/* ── Transcript ── */}
              <div className="relative flex min-h-0 flex-1 flex-col">
              <div
                ref={scrollRef}
                onScroll={onTranscriptScroll}
                className={`min-h-0 flex-1 bg-white ${hasConversation || isLoadingHistory ? "overflow-y-auto px-3 py-3" : "overflow-y-auto overflow-x-hidden"}`}
              >
                {isLoadingHistory && !hasConversation ? (
                  <div className="flex h-full items-center justify-center">
                    <span className="h-5 w-5 animate-spin rounded-full border-2 border-solid border-slate-200 border-t-[#02665e]" />
                  </div>
                ) : !hasConversation ? (
                  <TwigaWelcome topics={opening.topics} openId={openTopic} onOpen={setOpenTopic} onAsk={(question) => void send(question)} onDraft={(text) => { setInput(text); requestAnimationFrame(() => { const box = inputRef.current; box?.focus(); box?.setSelectionRange(text.length, text.length); }); }} apiBase={API_BASE_URL} />
                ) : (
                  <div className="space-y-1">
                    {grouped.map(({ message, firstOfGroup, lastOfGroup }, index) => {
                      const mine = message.role === "user";
                      const home = mine ? readHomeRequest(message.content) : null;
                      const fromAgent = message.role === "agent";
                      // Mark the moment a person joined, once, like any chat app does.
                      const agentJoined = fromAgent && index === firstAgentIndex;

                      return (
                        <div key={message.id} className="twg-message">
                          {agentJoined && (
                            <div className="my-3 flex items-center gap-2.5">
                              <span className="h-px flex-1 bg-amber-300" />
                              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2.5 py-1 text-[10.5px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-400/25">
                                <Headphones className="h-3 w-3" />
                                A support agent joined
                              </span>
                              <span className="h-px flex-1 bg-amber-300" />
                            </div>
                          )}
                        <div
                          className={`group flex gap-2.5 ${mine ? "justify-end" : "justify-start"} ${
                            lastOfGroup ? "pb-3" : "pb-0.5"
                          }`}
                        >
                          {!mine && (
                            <div className="w-7 flex-shrink-0">
                              {firstOfGroup &&
                                (fromAgent ? (
                                  <div className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-400 text-amber-950">
                                    <Headphones className="h-3.5 w-3.5" />
                                  </div>
                                ) : (
                                  <div className="flex h-7 w-7 items-center justify-center rounded-md border border-solid border-slate-200 bg-white">
                                    <BrandMark size={14} />
                                  </div>
                                ))}
                            </div>
                          )}

                          <div className={`min-w-0 ${mine ? "max-w-[82%]" : "max-w-[88%]"}`}>
                            {firstOfGroup && !mine && (
                              <p className="m-0 mb-1 text-[11px] font-semibold leading-none text-slate-600">
                                {fromAgent ? (
                                  <>
                                    NoLSAF Support <span className="font-normal text-slate-500">· Agent</span>
                                  </>
                                ) : (
                                  "Twiga"
                                )}
                              </p>
                            )}

                            {home ? <HomeRequestCard ask={home} /> : <div
                              className={`rounded-lg px-3.5 py-2.5 ${
                                mine
                                  ? "rounded-br-none bg-[#02665e] text-white"
                                  : fromAgent
                                    ? "rounded-tl-none bg-amber-50 text-amber-950 ring-1 ring-inset ring-amber-300"
                                    : "rounded-tl-none bg-[#eef4f3] text-slate-800"
                              }`}
                            >
                              <MessageBody content={message.content} trip={message.trip} tone={mine ? "onBrand" : fromAgent ? "agent" : "twiga"} />
                            </div>}

                            {/* Sign-in gate: two clear actions rather than small chips,
                                because this is the only way forward to a person. */}
                            {message.signInRequired && message.links && message.links.length > 0 && (
                              <div className="mt-2 grid grid-cols-2 gap-1.5">
                                {message.links.map((link, li) => (
                                  <a
                                    key={link.href}
                                    href={link.href}
                                    className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-[12.5px] font-semibold no-underline transition ${
                                      li === 0
                                        ? "bg-[#02665e] text-white hover:bg-[#014e47]"
                                        : "border border-solid border-[#7c8b99] bg-white text-slate-800 hover:border-[#02665e] hover:text-[#02665e]"
                                    }`}
                                  >
                                    {li === 0 ? <LogIn className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                                    {link.label}
                                  </a>
                                ))}
                                <p className="col-span-2 m-0 mt-0.5 text-[11px] leading-snug text-slate-600">
                                  You come back to this page and the chat goes to the team automatically.
                                </p>
                              </div>
                            )}

                            {/* Deep links the answer carries. Previously discarded. */}
                            {!message.signInRequired && message.links && message.links.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {message.links.map((link) => (
                                  <a
                                    key={link.href}
                                    href={link.href}
                                    {...(link.href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
                                    className="inline-flex items-center gap-1 rounded-md border border-solid border-[#02665e]/40 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#02665e] no-underline transition hover:bg-[#02665e]/[0.07]"
                                  >
                                    {link.label}
                                    <ArrowUpRight className="h-3 w-3" />
                                  </a>
                                ))}
                              </div>
                            )}

                            {lastOfGroup && (
                              <div className={`mt-1 flex items-center gap-2 ${mine ? "justify-end" : ""}`}>
                                <span className="text-[10.5px] text-slate-500">
                                  {/* A locally created id means the server has not stored it yet. */}
                                  {mine && String(message.id).startsWith("local-user-")
                                    ? "Sending…"
                                    : mine && String(message.id).startsWith("local-failed-")
                                      ? <span className="font-semibold text-rose-700">Not sent</span>
                                      : formatTime(message.timestamp)}
                                </span>
                                {/* Delivery ticks while a person has the chat, in place of
                                    the old "added to the thread" message after every line:
                                    one tick saved, two ticks the support console has it,
                                    two blue ticks an agent opened the chat or replied since. */}
                                {mine && withPerson && (() => {
                                  const id = message.id;
                                  if (typeof id !== "number") {
                                    return String(id).startsWith("local-user-")
                                      ? <Clock3 className="h-3 w-3 text-slate-400" aria-label="Sending" />
                                      : null;
                                  }
                                  const sentAt = new Date(message.timestamp).getTime();
                                  if (latestAgentReplyId > id || (agentLastReadAt > 0 && sentAt <= agentLastReadAt)) {
                                    return (
                                      <span title="Seen by the support team" aria-label="Seen by the support team" className="text-sky-600">
                                        <CheckCheck className="h-3.5 w-3.5" />
                                      </span>
                                    );
                                  }
                                  if (agentOnline || status === "AGENT_ACTIVE") {
                                    return (
                                      <span title="Delivered to the support team" aria-label="Delivered to the support team" className="text-slate-500">
                                        <CheckCheck className="h-3.5 w-3.5" />
                                      </span>
                                    );
                                  }
                                  return (
                                    <span title="Sent. The team will see it as soon as they are online." aria-label="Sent" className="text-slate-500">
                                      <Check className="h-3.5 w-3.5" />
                                    </span>
                                  );
                                })()}
                                {!mine && (
                                  <span className="flex gap-0.5 opacity-100 transition-opacity focus-within:opacity-100 group-hover:opacity-100 sm:opacity-0">
                                    {/* A booking reference or a set of steps is
                                        usually wanted somewhere else. */}
                                    <button
                                      type="button"
                                      aria-label="Copy answer"
                                      title="Copy answer"
                                      onClick={() => void copyAnswer(message.id, message.content)}
                                      className={`flex h-5 w-5 items-center justify-center rounded border-0 p-0 transition ${
                                        copiedId === message.id
                                          ? "bg-[#02665e]/10 text-[#02665e]"
                                          : "bg-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                      }`}
                                    >
                                      {copiedId === message.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                    </button>
                                    {(["like", "dislike"] as const).map((kind) => {
                                      const Icon = kind === "like" ? ThumbsUp : ThumbsDown;
                                      const active = message.reaction === kind;
                                      return (
                                        <button
                                          key={kind}
                                          type="button"
                                          aria-label={kind === "like" ? "Helpful" : "Not helpful"}
                                          onClick={() =>
                                            setMessages((prev) =>
                                              prev.map((m) =>
                                                m.id === message.id
                                                  ? { ...m, reaction: m.reaction === kind ? null : kind }
                                                  : m
                                              )
                                            )
                                          }
                                          className={`flex h-5 w-5 items-center justify-center rounded border-0 p-0 transition ${
                                            active
                                              ? "bg-[#02665e]/10 text-[#02665e]"
                                              : "bg-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                          }`}
                                        >
                                          <Icon className="h-3 w-3" />
                                        </button>
                                      );
                                    })}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                        </div>
                      );
                    })}

                    {(isThinking || isSending) && (
                      <div className="twg-thinking" role="status" aria-label={withPerson ? "Sending" : "Twiga is writing"}>
                        <span className="twg-thinking-mark"><BrandMark size={14} /></span>
                        <span className="twg-thinking-line" aria-hidden><i /></span>
                      </div>
                    )}

                    <div ref={endRef} />
                  </div>
                )}
              </div>

              {/* Back to the newest message, shown only once the reader has
                  scrolled away from it. */}
              {showJump && hasConversation && (
                <button
                  type="button"
                  onClick={() => {
                    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                    atBottomRef.current = true;
                    setShowJump(false);
                  }}
                  className={`absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 shadow-lg transition hover:border-[#02665e] hover:text-[#02665e]`}
                >
                  <ArrowDown className="h-3 w-3" />
                  Latest message
                </button>
              )}
              </div>

              {homeHeld ? <HomeSteps /> : sentHome ? <HomeSteps sent={homeRequestLine(sentHome)} onClose={() => setHomeSent(false)} /> : null}

              {/* ── Suggested replies ──
                  One scrolling row, so three long follow-ups cannot push the
                  composer down the panel. */}
              {suggestions.length > 0 && !homeHeld && !sentHome && (
                <div className="twg-chips flex flex-shrink-0 gap-1.5 overflow-x-auto bg-white px-3 pb-2 pt-1">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      className="inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-solid border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 [font-family:inherit] transition hover:border-[#02665e] hover:text-[#02665e]"
                    >
                      {s}
                      <ArrowUpRight className="h-3 w-3 opacity-60" />
                    </button>
                  ))}
                </div>
              )}

              {/* ── Composer ── */}
              <div className={`relative flex-shrink-0 border-0 border-t border-solid border-slate-200 bg-white p-2.5`}>
                {/* ── @ picker ──
                    Hidden once a multi-word query stops matching anything: that
                    is someone writing "@ the office" in prose, not tagging. */}
                {mentionQuery !== null &&
                  !(mentionQuery.query.includes(" ") && !mentionLoading && mentionOptions.length === 0) && (
                  <div
                    role="listbox"
                    aria-label="Tag a property or region"
                    className={`absolute bottom-full left-3 right-3 z-20 mb-2 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-12px_rgba(15,23,42,0.35)]`}
                  >
                    <div className="flex items-center justify-between gap-2 border-0 border-b border-solid border-slate-200 px-3 py-2">
                      <span className="text-[11.5px] font-semibold text-slate-600">
                        {mentionQuery.query ? `Matching "${mentionQuery.query}"` : "Tag a place"}
                      </span>
                      <span className="hidden text-[10px] text-slate-500 sm:inline">
                        <kbd className="rounded bg-slate-100 px-1 font-sans text-slate-600">↑↓</kbd>{" "}
                        <kbd className="rounded bg-slate-100 px-1 font-sans text-slate-600">Enter</kbd>
                      </span>
                    </div>

                    {mentionLimitReached ? (
                      <p className="m-0 px-3 py-3 text-[12px] text-slate-600">
                        Up to {MAX_MENTIONS} tags per message. Send this one, then tag more.
                      </p>
                    ) : mentionLoading && mentionOptions.length === 0 ? (
                      <div className="space-y-1.5 p-2">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="flex animate-pulse items-center gap-2.5 rounded-lg px-2 py-1.5">
                            <span className="h-8 w-8 rounded-lg bg-slate-100" />
                            <span className="h-2.5 w-32 rounded bg-slate-100" />
                          </div>
                        ))}
                      </div>
                    ) : mentionOptions.length === 0 ? (
                      <p className="m-0 px-3 py-3 text-[12px] text-slate-600">
                        No approved stay or region matches that. Keep typing, or remove the @.
                      </p>
                    ) : (
                      <ul className="m-0 max-h-64 list-none overflow-y-auto p-1.5">
                        {mentionOptions.map((option, i) => {
                          const active = i === mentionIndex;
                          const sectionStart = i === 0 || mentionOptions[i - 1].kind !== option.kind || mentionOptions[i - 1].here !== option.here;
                          return (
                            <li key={option.key}>
                              {sectionStart && (
                                <p className="m-0 px-2 pb-1 pt-1.5 text-[11px] font-semibold text-slate-500">
                                  {option.here ? "This page" : option.kind === "region" ? "Regions" : "Stays"}
                                </p>
                              )}
                              <button
                                type="button"
                                role="option"
                                aria-selected={active}
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setMentionIndex(i)}
                                onClick={() => chooseMention(option)}
                                className={`flex w-full items-center gap-2.5 rounded-lg border-0 px-2 py-1.5 text-left [font-family:inherit] transition ${
                                  active ? theme.pickerActive : "bg-transparent"
                                }`}
                              >
                                {option.kind === "property" && option.thumbnail ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={option.thumbnail} alt="" className="h-8 w-8 flex-shrink-0 rounded-lg object-cover" />
                                ) : (
                                  <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-slate-100 ${theme.pickerIcon}`}>
                                    {option.kind === "region" ? <MapPin className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
                                  </span>
                                )}
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[13px] font-medium text-slate-900">{option.label}</span>
                                  <span className="block truncate text-[11px] text-slate-500">{option.detail}</span>
                                </span>
                                {active && <span className="hidden text-[10px] font-semibold text-slate-500 sm:inline">Enter</span>}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(input);
                  }}
                  className={`flex items-end gap-1 rounded-lg border border-solid bg-white py-[3px] pl-3 pr-[3px] transition focus-within:ring-2 ${theme.field}`}
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={input}
                    onChange={(e) => handleInput(e.target.value, e.target.selectionStart)}
                    onKeyDown={onComposerKeyDown}
                    onClick={(e) => syncMentionQuery(e.currentTarget.value, e.currentTarget.selectionStart)}
                    onKeyUp={(e) => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
                        syncMentionQuery(e.currentTarget.value, e.currentTarget.selectionStart);
                      }
                    }}
                    onBlur={() => window.setTimeout(() => setMentionQuery(null), 120)}
                    aria-autocomplete="list"
                    placeholder={withPerson ? "Message the support team" : "Ask Twiga anything"}
                    className={`mb-[5px] max-h-24 min-h-[22px] flex-1 resize-none border-0 bg-transparent p-0 font-[inherit] text-base leading-[22px] text-slate-900 outline-none ring-0 placeholder:text-slate-500 sm:text-[14px] focus:ring-0 ${theme.caret}`}
                  />
                  <button
                    type="button"
                    onClick={startMention}
                    aria-label="Tag a property or region"
                    title="Tag a property or region"
                    className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md border-0 bg-transparent transition hover:bg-slate-100 ${theme.pickerIcon}`}
                  >
                    <AtSign className="h-4 w-4" />
                  </button>
                  <button
                    type="submit"
                    disabled={!input.trim() || isSending}
                    aria-label="Send message"
                    className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md border-0 transition ${
                      input.trim() && !isSending
                        ? theme.send
                        : "cursor-not-allowed bg-slate-200 text-slate-500"
                    }`}
                  >
                    {isSending ? <span className={`h-3.5 w-3.5 animate-spin rounded-full border-2 border-solid ${theme.spinner}`} /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </form>
                {/* Keyboard hint on the left, the way out to a person on the right.
                    The opening screen has its own row for a person. */}
                {hasConversation && <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
                  <span className="hidden text-[10.5px] text-slate-500 sm:inline">
                    <kbd className="rounded bg-slate-100 px-1 font-sans text-[10px] text-slate-600">Enter</kbd> to send ·{" "}
                    <kbd className="rounded bg-slate-100 px-1 font-sans text-[10px] text-slate-600">@</kbd> to tag a place
                  </span>
                  {!withPerson ? (
                    <button
                      type="button"
                      onClick={() => void send("I would like to talk to a person")}
                      className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[#02665e] [font-family:inherit] transition hover:text-[#014e47]"
                    >
                      <Headphones className="h-3 w-3" aria-hidden />
                      Talk to a person
                    </button>
                  ) : (
                    <span className="text-[10.5px] text-slate-500">Twiga · NoLSAF support</span>
                  )}
                </div>}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Launcher ── */}
      {/* Preview of the agent's reply, so the visitor reads it without opening
          anything and knows a person, not the bot, is waiting on them. */}
      {!isOpen && preview && (
        <div
          className="twiga-preview animate-fadeIn fixed w-[min(calc(100vw-32px),300px)]"
          style={{ ...anchor, bottom: "88px" }}
        >
          <div className="relative overflow-hidden rounded-lg border border-solid border-slate-300 bg-white shadow-[0_16px_40px_-12px_rgba(15,23,42,0.4)]">
            <button
              type="button"
              onClick={() => {
                setIsOpen(true);
                setIsMinimized(false);
              }}
              className="flex w-full items-start gap-2.5 border-0 bg-transparent py-3 pl-3 pr-9 text-left [font-family:inherit]"
            >
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-amber-400 text-amber-950">
                <Headphones className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[12px] font-semibold text-slate-900">
                  NoLSAF Support <span className="font-normal text-slate-500">replied</span>
                </span>
                <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-slate-700">{preview}</span>
                <span className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#02665e]">
                  Open chat
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              aria-label="Dismiss"
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md border-0 bg-transparent text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Page-aware nudge: once per visit, small, dismissible */}
      {!isOpen && nudge && !pathname?.startsWith("/public/nolscope") && !preview && unreadCount === 0 && (
        <div className="twiga-preview fixed" style={{ ...anchor, bottom: "72px" }}>
          <TwigaNudge key={nudge[0].ask} hellos={nudge} left={position === "bottom-left"} onClose={dismissNudge}
            onOpen={() => { dismissNudge(); setIsOpen(true); setIsMinimized(false); }}
            onAsk={(message) => { dismissNudge(); setQueued(message); setIsOpen(true); setIsMinimized(false); }} />
        </div>
      )}

      {!isOpen && (
        <button
          type="button"
          onClick={() => {
            dismissNudge();
            setIsOpen(true);
            setIsMinimized(false);
            setUnreadCount(0);
          }}
          aria-label={unreadCount > 0 ? `Open chat, ${unreadCount} new replies` : "Open chat with Twiga"}
          title="Ask Twiga (Ctrl + /)"
          className="twiga-launcher group fixed flex h-10 items-center gap-2 rounded-lg border-0 bg-brand px-1 text-white shadow-[0_6px_16px_-8px_rgba(2,102,94,0.7)] transition-colors hover:bg-[#014e47] [font-family:inherit]"
          style={{ ...anchor, bottom: "20px" }}
        >
          {/* A ring that keeps pulsing until the reply is read. */}
          {unreadCount > 0 && <span className="absolute inset-0 animate-ping rounded-md bg-amber-400/40" aria-hidden />}
          <TwigaLive small />
          {/* The label only appears on hover, so the resting footprint stays compact. */}
          <span className="hidden max-w-0 overflow-hidden whitespace-nowrap text-[13.5px] font-semibold opacity-0 transition-all duration-200 group-hover:max-w-[7rem] group-hover:pr-1.5 group-hover:opacity-100 sm:inline">
            Ask Twiga
          </span>
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-md bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-white">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
