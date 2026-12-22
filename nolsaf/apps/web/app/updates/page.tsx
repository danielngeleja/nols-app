"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, ExternalLink, Play, Search, Share2, X } from "lucide-react";
import { updateAnchor } from "@/lib/updateLink";

interface Update {
  id: string;
  title: string;
  content: string;
  images?: string[];
  videos?: string[];
  createdAt: string;
  updatedAt: string;
}

function isSafeMediaUrl(url: string): boolean {
  const t = url.trim();
  if (!t) return false;
  if (t.startsWith("/")) return true;
  if (t.startsWith("data:image/")) return true;
  try {
    const p = new URL(t);
    return p.protocol === "http:" || p.protocol === "https:";
  } catch { return false; }
}

function getYouTubeId(url: string): string | null {
  const t = url.trim();
  if (!t) return null;
  try {
    const p = new URL(t);
    const h = p.hostname.replace(/^www\./, "");
    if (h === "youtu.be") return p.pathname.split("/").filter(Boolean)[0] || null;
    if (h === "youtube.com" || h === "m.youtube.com") {
      const parts = p.pathname.split("/").filter(Boolean);
      if (parts[0] === "embed" && parts[1]) return parts[1];
      if (parts[0] === "shorts" && parts[1]) return parts[1];
      return p.searchParams.get("v");
    }
    return null;
  } catch { return null; }
}

function parseUpdate(u: Update) {
  const safeImages = (u.images || []).filter((img) => typeof img === "string" && isSafeMediaUrl(img));
  const ytUrl = (u.videos || []).find((v) => typeof v === "string" && getYouTubeId(v) !== null);
  const ytId = ytUrl ? getYouTubeId(ytUrl) : null;
  const hasVideo = !!ytId || (u.videos || []).length > 0;
  const mediaSrc = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : safeImages[0] ?? null;
  return { safeImages, ytId, hasVideo, mediaSrc };
}

const EAT = "Africa/Dar_es_Salaam";
const RECENT_MS = 30 * 24 * 60 * 60 * 1000;
/** Dates by the calendar day in Dar es Salaam. */
const part = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-GB", { ...options, timeZone: EAT });
const readMinutes = (content: string) => Math.max(1, Math.round(content.trim().split(/\s+/).filter(Boolean).length / 200));
const isRecent = (iso: string) => Date.now() - new Date(iso).getTime() < RECENT_MS;

/** The stop on the route: the day an update came out. */
function Day({ iso, on }: { iso: string; on: boolean }) {
  return (
    <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full border-2 border-solid text-[13px] font-bold tabular-nums transition-colors duration-500 ${on ? "border-[#02665e] bg-[#02665e] text-white" : "border-slate-300 bg-white text-slate-600 group-hover:border-[#02665e] group-hover:text-[#02665e]"}`}>
      {part(iso, { day: "numeric" })}
    </span>
  );
}

function When({ item }: { item: Update }) {
  return (
    <span className="block text-xs font-medium text-slate-500">
      {part(item.createdAt, { month: "long", year: "numeric" })}
      <span aria-hidden> · </span>{readMinutes(item.content)} min read
      {isRecent(item.createdAt) ? <span className="ml-2 font-semibold text-[#02665e]">New</span> : null}
    </span>
  );
}

const TOOL = "flex h-9 w-9 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/40";

function ShareButton({ item }: { item: Update }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [item.id]);

  async function share() {
    const url = `${window.location.origin}/updates#${updateAnchor(item.title)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the visitor cancelled the share sheet */
    }
  }

  return (
    <button type="button" onClick={() => void share()} className={TOOL} aria-label={copied ? "Link copied" : "Share this update"} title={copied ? "Link copied" : "Share"}>
      {copied ? <Check className="h-4 w-4 text-[#02665e]" aria-hidden /> : <Share2 className="h-4 w-4" aria-hidden />}
    </button>
  );
}

/** The whole post: its words, and its own video or pictures when it has any. */
function Story({ item, beside = false }: { item: Update; beside?: boolean }) {
  const { safeImages, ytId } = parseUpdate(item);
  const heroImage = ytId ? null : safeImages[0] ?? null;
  const galleryImages = ytId ? safeImages : safeImages.slice(1);
  return (
    <>
      {ytId ? (
        <div className="mt-4">
          <iframe src={`https://www.youtube-nocookie.com/embed/${ytId}`} className="aspect-video w-full rounded-md border-0 bg-black" loading="lazy" referrerPolicy="no-referrer" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen title={item.title} />
          <a href={`https://www.youtube.com/watch?v=${ytId}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#02665e] no-underline hover:underline">
            Watch on YouTube <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>
      ) : heroImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={heroImage} alt="" className={beside ? "float-right mb-3 ml-7 mt-3 block w-[clamp(150px,18vw,230px)] rounded-md bg-slate-50" : "mt-4 block max-h-[44vh] w-full rounded-md bg-slate-50 object-contain"} referrerPolicy="no-referrer" />
      ) : null}
      <p className="m-0 mt-3 whitespace-pre-line text-[15px] leading-[1.7] text-slate-700">{item.content}</p>
      {galleryImages.length > 0 && (
        <div className="clear-both mt-4 grid grid-cols-3 gap-2">
          {galleryImages.map((img, i) => (
            <a key={i} href={img} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt={`${item.title}, picture ${i + 2}`} className="block aspect-[4/3] w-full object-cover transition-transform duration-300 hover:scale-[1.04]" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            </a>
          ))}
        </div>
      )}
    </>
  );
}

/** The route goes on: the update before this one and the one after. */
function Onward({ newer, older, onOpen }: { newer: Update | null; older: Update | null; onOpen: (item: Update) => void }) {
  if (!newer && !older) return null;
  return (
    <div className="flex flex-none items-stretch border-0 border-t border-solid border-slate-200">
      {[newer, older].map((next, index) => (next ? (
        <button key={index} type="button" onClick={() => onOpen(next)} className={`group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent px-5 py-3 [font-family:inherit] transition-colors hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-100 sm:px-6 ${index ? "justify-end text-right" : "text-left"}`}>
          {index ? null : <ArrowLeft className="h-4 w-4 flex-none text-[#02665e] transition-transform group-hover:-translate-x-0.5" aria-hidden />}
          <span className="min-w-0">
            <span className="block text-[11px] font-medium text-slate-500">{index ? "Older" : "Newer"}</span>
            <span className="block truncate text-[13px] font-semibold text-slate-900">{next.title}</span>
          </span>
          {index ? <ArrowRight className="h-4 w-4 flex-none text-[#02665e] transition-transform group-hover:translate-x-0.5" aria-hidden /> : null}
        </button>
      ) : null))}
    </div>
  );
}

// ── One update, opened over the page (phones and tablets) ────────────────────────────────────────────────────────
function DetailModal({ item, newer, older, onOpen, onClose }: { item: Update; newer: Update | null; older: Update | null; onOpen: (item: Update) => void; onClose: () => void }) {
  const still = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  // Esc closes; the page behind stops scrolling, and the visitor returns to where they were.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      before?.focus?.();
    };
  }, [onClose]);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [item.id]);

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
      onClick={onClose}
      initial={still ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
    >
      <motion.div
        ref={panel}
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl bg-white outline-none shadow-[0_30px_70px_-24px_rgba(2,6,23,0.5)] sm:max-w-[560px] sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
        initial={still ? false : { y: 24, scale: 0.985 }}
        animate={{ y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
      >
        <div className="flex flex-none items-center gap-3 px-5 pb-2 pt-4 sm:px-6">
          <Day iso={item.createdAt} on />
          <span className="min-w-0 flex-1"><When item={item} /></span>
          <ShareButton item={item} />
          <button type="button" onClick={onClose} className={`${TOOL} -ml-2`} aria-label="Close"><X className="h-[18px] w-[18px]" aria-hidden /></button>
        </div>

        <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
          <motion.article key={item.id} className="px-5 pb-6 pt-1 sm:px-6" initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            <h2 id="update-dialog-title" className="m-0 text-[21px] font-bold leading-tight tracking-tight text-slate-900">{item.title}</h2>
            <Story item={item} />
          </motion.article>
        </div>

        <Onward newer={newer} older={older} onOpen={onOpen} />
      </motion.div>
    </motion.div>
  );
}

// ── One stop on the page ──────────────────────────────────────────────────────
function Stop({ item, first, last, onOpen }: { item: Update; first: boolean; last: boolean; onOpen: () => void }) {
  const still = useReducedMotion();
  const { mediaSrc, hasVideo } = parseUpdate(item);
  const [broken, setBroken] = useState(false);
  return (
    <motion.li className={`relative ${last ? "" : "pb-8 sm:pb-10"}`} initial={still ? false : { opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.3 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
      {/* The road to the next stop draws itself as this one comes into view. */}
      {last ? null : (
        <span aria-hidden className="absolute bottom-0 left-[17px] top-9 w-0.5 bg-slate-200">
          <motion.span className="block h-full w-full origin-top bg-[#02665e]" initial={still ? false : { scaleY: 0 }} whileInView={{ scaleY: 1 }} viewport={{ once: true, amount: 0.4 }} transition={{ duration: 1.1, delay: 0.35, ease: [0.4, 0, 0.2, 1] }} />
        </span>
      )}
      <button type="button" onClick={onOpen} className="group flex w-full cursor-pointer items-start gap-4 rounded-md border-0 bg-transparent p-0 text-left [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#02665e]/50 sm:gap-5">
        <span className="relative z-10 flex rounded-full bg-slate-50 ring-4 ring-slate-50"><Day iso={item.createdAt} on={first} /></span>
        <span className="min-w-0 flex-1 pt-0.5">
          <When item={item} />
          <span className={`mt-1 block font-bold leading-snug tracking-tight text-slate-900 transition-colors group-hover:text-[#02665e] ${first ? "text-[21px] sm:text-[24px]" : "text-[17px]"}`}>{item.title}</span>
          <span className={`mt-1.5 max-w-[720px] text-[14.5px] leading-6 text-slate-600 ${first ? "line-clamp-4" : "line-clamp-2"}`}>{item.content}</span>
          <span className="mt-2 inline-flex items-center gap-1 text-[13.5px] font-semibold text-[#02665e]">Read <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" aria-hidden /></span>
        </span>
        {mediaSrc && !broken ? (
          <span className={`relative hidden flex-none overflow-hidden rounded-md bg-slate-200 sm:block ${first ? "h-[150px] w-[220px]" : "h-[92px] w-[136px]"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mediaSrc} alt="" onError={() => setBroken(true)} className="block h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            {hasVideo ? <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#02665e] shadow-md"><Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden /></span></span> : null}
          </span>
        ) : null}
      </button>
    </motion.li>
  );
}

// ── The reader: the route on the left, the chosen post open beside it (wide screens) ──
function Reader({ items, current, newer, older, onOpen }: { items: Update[]; current: Update; newer: Update | null; older: Update | null; onOpen: (item: Update) => void }) {
  const still = useReducedMotion();
  const roll = { initial: still ? false as const : { y: "70%", opacity: 0 }, animate: { y: 0, opacity: 1 }, exit: still ? undefined : { y: "-70%", opacity: 0 }, transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] as const } };
  return (
    <div className="grid grid-cols-[minmax(280px,360px)_minmax(0,1fr)] items-start gap-8">
      <ol className="m-0 list-none p-0 pt-5">
        {items.map((item, index) => {
          const on = item.id === current.id;
          return (
            <li key={item.id} className={`relative ${index < items.length - 1 ? "pb-7" : ""}`}>
              {index < items.length - 1 ? <span aria-hidden className="absolute bottom-0 left-[17px] top-9 w-0.5 bg-slate-200" /> : null}
              {/* The road from the chosen stop into its story; it slides along when another is chosen. */}
              {on ? <motion.span layoutId={still ? undefined : "updates-road"} aria-hidden className="absolute -right-8 left-[34px] top-[17px] h-0.5 bg-[#02665e]" transition={{ type: "spring", stiffness: 320, damping: 34 }} /> : null}
              <button type="button" onClick={() => onOpen(item)} aria-current={on ? "true" : undefined} className="group relative flex w-full cursor-pointer items-start gap-3.5 border-0 bg-transparent p-0 text-left [font-family:inherit] focus:outline-none">
                <span className="relative flex flex-none rounded-full group-focus-visible:ring-2 group-focus-visible:ring-[#02665e]/40 group-focus-visible:ring-offset-2">
                  {on && !still ? <motion.span aria-hidden className="absolute inset-0 rounded-full bg-[#02665e]" initial={{ scale: 1, opacity: 0.35 }} animate={{ scale: 1.55, opacity: 0 }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} /> : null}
                  <span className="relative flex rounded-full bg-slate-50"><Day iso={item.createdAt} on={on} /></span>
                </span>
                <span className="min-w-0 pt-0.5">
                  <span className="relative -ml-1.5 inline-block bg-slate-50 px-1.5 text-xs font-medium text-slate-500">
                    {part(item.createdAt, { month: "long", year: "numeric" })}
                    {isRecent(item.createdAt) ? <span className="ml-2 font-semibold text-[#02665e]">New</span> : null}
                  </span>
                  <span className={`mt-1 line-clamp-2 text-[15px] font-semibold leading-snug transition-colors ${on ? "text-[#02665e]" : "text-slate-700 group-hover:text-slate-950"}`}>{item.title}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <article aria-live="polite" className="sticky top-24 grid min-h-[236px] grid-cols-[124px_minmax(0,1fr)] overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-[0_18px_44px_-30px_rgba(2,6,23,0.45)]">
        <div className="flex flex-col bg-[#02665e] px-5 pb-5 pt-6 text-white">
          <span className="relative block h-[52px] overflow-hidden text-[52px] font-bold leading-none tracking-tighter tabular-nums">
            <AnimatePresence initial={false}><motion.span key={current.id} className="absolute left-0 top-0 block" {...roll}>{part(current.createdAt, { day: "numeric" })}</motion.span></AnimatePresence>
          </span>
          <span className="relative mt-2 block h-10 overflow-hidden">
            <AnimatePresence initial={false}>
              <motion.span key={current.id} className="absolute inset-x-0 top-0 block" {...roll}>
                <span className="block text-[15px] font-semibold leading-5">{part(current.createdAt, { month: "long" })}</span>
                <span className="block text-[13px] leading-5 text-white/75">{part(current.createdAt, { year: "numeric" })}</span>
              </motion.span>
            </AnimatePresence>
          </span>
          <span className="mt-auto text-xs text-white/75">{readMinutes(current.content)} min read</span>
        </div>
        <div className="flex min-w-0 flex-col">
          <motion.div key={current.id} className="relative flex-1 px-7 pb-6 pt-5" initial={still ? false : { opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
            <div className="flex items-start gap-3">
              <h2 className="m-0 min-w-0 flex-1 pt-0.5 text-[24px] font-bold leading-[1.2] tracking-tight text-slate-900">{current.title}</h2>
              <span className="-mr-2 -mt-0.5 flex"><ShareButton item={current} /></span>
            </div>
            <Story item={current} beside />
          </motion.div>
          <Onward newer={newer} older={older} onOpen={onOpen} />
        </div>
      </article>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function UpdatesIndexPage() {
  const [updates, setUpdates] = useState<Update[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Update | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const api = axios.create({ baseURL: "" });
        const res = await api.get<{ items: Update[] }>("/api/public/updates");
        const items = res.data?.items || [];
        setUpdates([...items].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        // A link from the home page names one update: open it straight away.
        const wanted = window.location.hash.slice(1);
        if (wanted) setSelected(items.find((item) => updateAnchor(item.title) === wanted) ?? null);
      } catch (err) {
        console.error("Failed to load updates:", err);
        setFailed(true);
        setUpdates([]);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // The address names the open update, so it can be shared, refreshed and closed.
  const openDetail = useCallback((item: Update) => { setSelected(item); window.history.replaceState(null, "", `#${updateAnchor(item.title)}`); }, []);
  // Stable so the dialog's Esc listener is not re-attached on every render
  const closeDetail = useCallback(() => { setSelected(null); window.history.replaceState(null, "", window.location.pathname); }, []);

  const q = query.trim().toLowerCase();
  const matches = q ? updates.filter((u) => `${u.title} ${u.content}`.toLowerCase().includes(q)) : updates;
  // Wide screens read beside the route; smaller ones open the update over the page.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const current = selected && matches.some((u) => u.id === selected.id) ? selected : matches[0] ?? null;
  const shown = wide ? current : selected;
  const at = shown ? updates.findIndex((u) => u.id === shown.id) : -1;
  const newer = at > 0 ? updates[at - 1] : null;
  const older = at >= 0 ? updates[at + 1] ?? null : null;

  return (
    <main id="updates-page" className="pb-16 pt-6 text-slate-900 sm:pt-8">
      <style>{"#updates-page, #updates-page * { box-sizing: border-box; }"}</style>
      <div className="public-container">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <Link href="/public" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 no-underline hover:text-[#02665e]">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Home
            </Link>
            <h1 className="m-0 mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Updates</h1>
            <p className="m-0 mt-1 text-sm text-slate-500">
              News and announcements from NoLSAF
            </p>
          </div>
          {updates.length > 3 && (
            <label className="relative block w-full sm:w-72">
              <span className="sr-only">Search updates</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search updates"
                className="h-10 w-full rounded-lg border border-solid border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none [font-family:inherit] focus:border-[#02665e] focus:ring-4 focus:ring-[#02665e]/10"
              />
            </label>
          )}
        </header>

        <div className="mt-6 sm:mt-8">
          {loading ? (
            <div className="space-y-8" aria-label="Loading updates">
              {[0, 1, 2].map((n) => (
                <div key={n} className="flex animate-pulse gap-5">
                  <span className="h-9 w-9 flex-none rounded-full bg-slate-200" />
                  <span className="flex-1 space-y-2.5 pt-1"><span className="block h-3 w-28 rounded bg-slate-200" /><span className="block h-5 w-2/5 rounded bg-slate-200" /><span className="block h-3 w-3/5 rounded bg-slate-200" /></span>
                </div>
              ))}
            </div>
          ) : failed || updates.length === 0 ? (
            <div className="py-10">
              <p className="m-0 text-[17px] font-semibold text-slate-900">{failed ? "Updates could not load" : "No updates yet"}</p>
              <p className="m-0 mt-1 text-sm text-slate-500">{failed ? "Please refresh the page in a moment." : "Our news will appear here."}</p>
            </div>
          ) : (
            <div>
              {matches.length && wide && current ? (
                <Reader items={matches} current={current} newer={newer} older={older} onOpen={openDetail} />
              ) : matches.length ? (
                <ol className="m-0 max-w-[1080px] list-none p-0">
                  {matches.map((u, index) => <Stop key={u.id} item={u} first={index === 0 && !q} last={index === matches.length - 1} onOpen={() => openDetail(u)} />)}
                </ol>
              ) : (
                <p className="m-0 py-6 text-sm text-slate-500">No updates match &ldquo;{query.trim()}&rdquo;.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {selected && !wide && <DetailModal item={selected} newer={newer} older={older} onOpen={openDetail} onClose={closeDetail} />}
    </main>
  );
}
