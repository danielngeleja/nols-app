"use client";

/**
 * Guest reviews: every review guests can see on the owner's properties, and
 * the owner's public reply to each. A reply shows under the review on the
 * property page. Reviews NoLSAF has hidden are not listed here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Building2, Check, CheckCircle2, ChevronDown, CircleAlert, Loader2, MessageSquareReply, Pencil, Send, Star, Trash2, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { resolveOwnerPropertyRef } from "@/lib/ownerPropertyRefs";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./reviews.module.css";

const REPLY_MAX = 2000;
const CLAMP_AT = 320;

type Review = {
  id: number;
  rating: number;
  title: string | null;
  comment: string | null;
  categoryRatings: Record<string, number> | null;
  isVerified: boolean;
  createdAt: string;
  ownerResponse: string | null;
  ownerResponseAt: string | null;
  guest: { name: string };
  property: { id: number; title: string };
};

type PropertyStat = { id: number; title: string; total: number; averageRating: number | null; unanswered: number };

type Summary = { total: number; unanswered: number; averageRating: number | null; distribution: Record<string, number> };

type ListResponse = {
  reviews: Review[];
  page: number;
  pageSize: number;
  matching: number;
  summary: Summary;
  properties: PropertyStat[];
};

type Filter = "all" | "unanswered" | "answered";

const EMPTY_SUMMARY: Summary = { total: 0, unanswered: 0, averageRating: null, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } };

/** Same keys as the API's review category registry (nrmsReviewCategories.ts), plus older keys some reviews still carry. */
const CATEGORY_LABEL: Record<string, string> = {
  customerCare: "Customer care",
  security: "Security",
  reality: "As described",
  comfort: "Comfort",
  cleanliness: "Cleanliness",
  value: "Value",
  restaurant: "Food",
  location: "Location",
  service: "Service",
  communication: "Communication",
};

function eat(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }) + " EAT";
}

function ago(value: string | null) {
  if (!value) return "";
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: Array<[number, Intl.RelativeTimeFormatUnit]> = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.345, "week"], [12, "month"], [Infinity, "year"]];
  let amount = seconds;
  for (const [size, unit] of steps) {
    if (Math.abs(amount) < size) return rtf.format(-Math.round(amount), unit);
    amount /= size;
  }
  return "";
}

function initials(name: string) {
  return name.replace(/\./g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "G";
}

function errorText(cause: any, fallback: string) {
  return cause?.response?.data?.error || fallback;
}

function Stars({ value }: { value: number }) {
  return (
    <span className={css.stars} role="img" aria-label={`${Number(value.toFixed(1))} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => {
        // 4.7 fills seven tenths of the fifth star.
        const part = Math.max(0, Math.min(1, value - n + 1));
        return <i key={n} aria-hidden><Star />{part > 0 && <Star data-on style={{ clipPath: `inset(0 ${(1 - part) * 100}% 0 0)` }} />}</i>;
      })}
    </span>
  );
}

/** Openers an owner can start from, then make their own. */
function starters(firstName: string, rating: number) {
  return rating >= 4
    ? [
        `Thank you, ${firstName}. We are glad you enjoyed your stay and hope to welcome you back soon.`,
        `Thank you for the kind words, ${firstName}. Our team will be happy to read this.`,
      ]
    : [
        `Thank you for your feedback, ${firstName}. We are sorry your stay fell short, and we are looking into what you raised.`,
        `Thank you, ${firstName}. We take this seriously and have shared it with our team so it does not happen again.`,
      ];
}

function ReviewCard({ review, replyNow, onSaved }: { review: Review; /** Opened from "Reply now". */ replyNow: boolean; onSaved: (next: Review, notice: string) => void }) {
  const [editing, setEditing] = useState(replyNow);
  const [draft, setDraft] = useState(review.ownerResponse ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const firstName = review.guest.name.split(" ")[0] || "there";
  const long = (review.comment?.length ?? 0) > CLAMP_AT;

  const startEdit = () => {
    setDraft(review.ownerResponse ?? "");
    setError(null);
    setConfirmRemove(false);
    setEditing(true);
  };

  const save = async () => {
    const text = draft.trim();
    if (text.length < 2) {
      setError("Write a reply first.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const { data } = await apiClient.put<{ review: Review }>(`/api/owner/reviews/${review.id}/response`, { response: text });
      setEditing(false);
      onSaved(data.review, review.ownerResponse ? "Your reply was updated." : `Reply posted. ${firstName} and future guests will see it under the review.`);
    } catch (cause) {
      setError(errorText(cause, "Your reply was not saved. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    setError(null);
    try {
      const { data } = await apiClient.delete<{ review: Review }>(`/api/owner/reviews/${review.id}/response`);
      setConfirmRemove(false);
      onSaved(data.review, "Your reply was removed from the property page.");
    } catch (cause) {
      setError(errorText(cause, "Your reply was not removed. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const categories = review.categoryRatings
    ? Object.entries(review.categoryRatings).filter(([key, value]) => CATEGORY_LABEL[key] && typeof value === "number")
    : [];

  const open = !review.ownerResponse;
  return (
    <li>
      <div className={css.say} data-open={open || undefined}>
        <i className={css.face} aria-hidden>{initials(review.guest.name)}</i>
        <div className={css.who}>
          <b>{review.guest.name}</b><Stars value={review.rating} />
          {review.isVerified && <span className={css.stay}><BadgeCheck aria-hidden />Verified stay</span>}
          <time dateTime={review.createdAt} title={eat(review.createdAt)}>{ago(review.createdAt)}</time>
        </div>
        <p className={css.where}>{review.property.title}</p>
        <div className={css.said}>
          {review.title && <b>{review.title}</b>}
          {review.comment ? <p data-short={(long && !expanded) || undefined}>{review.comment}</p> : !review.title && <p data-none="">Stars only, no written comment.</p>}
          {long && <button type="button" className={css.link} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>{expanded ? "Show less" : "Read more"}</button>}
        </div>
        {categories.length > 0 && <ul className={css.marks}>{categories.map(([key, value]) => <li key={key}>{CATEGORY_LABEL[key]}<b><Star aria-hidden />{value}</b></li>)}</ul>}
      </div>

      <div className={css.mine} data-open={open || undefined}>
        <i aria-hidden>{open ? <MessageSquareReply /> : <Check />}</i>
        {editing ? (
          <div className={css.write}>
            <label htmlFor={`reply-${review.id}`}>{open ? `Reply to ${firstName}` : "Edit your reply"}<small>{draft.length}/{REPLY_MAX}</small></label>
            {!draft.trim() && <div className={css.start} role="group" aria-label="Start from one of these">{starters(firstName, review.rating).map((text) => <button key={text} type="button" onClick={() => setDraft(text)}>{text}</button>)}</div>}
            <textarea id={`reply-${review.id}`} value={draft} onChange={(e) => setDraft(e.target.value.slice(0, REPLY_MAX))} rows={4} autoFocus placeholder={`Thank ${firstName}, and answer anything they raised.`} />
            {error && <p className={css.bad} role="alert">{error}</p>}
            <div className={css.foot}>
              <span>Everyone can read this. Leave out private booking details.</span>
              <span>
                <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
                <button type="button" className={pay.go} disabled={Boolean(busy) || draft.trim().length < 2} onClick={() => void save()}>{busy === "save" ? <Loader2 className={css.spin} aria-hidden /> : <Send aria-hidden />}{open ? "Post reply" : "Save changes"}</button>
              </span>
            </div>
          </div>
        ) : open ? (
          <div className={css.ask}>Waiting for your reply<button type="button" className={pay.go} onClick={startEdit}><MessageSquareReply aria-hidden />Reply to {firstName}</button></div>
        ) : (
          <div className={css.reply}>
            <header>
              <b>Your reply</b><span title={eat(review.ownerResponseAt)}>{ago(review.ownerResponseAt)}</span>
              {!confirmRemove && <>
                <button type="button" className={css.link} onClick={startEdit}><Pencil aria-hidden />Edit</button>
                <button type="button" className={css.link} data-bad="" onClick={() => { setConfirmRemove(true); setError(null); }}><Trash2 aria-hidden />Remove</button>
              </>}
            </header>
            <p>{review.ownerResponse}</p>
            {confirmRemove && <div className={css.sure}>
              <span>Take this reply off the property page?</span>
              <span>
                <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => setConfirmRemove(false)}>Keep it</button>
                <button type="button" className={`${pay.ghost} ${css.remove}`} disabled={Boolean(busy)} onClick={() => void remove()}>{busy === "remove" ? <Loader2 className={css.spin} aria-hidden /> : <Trash2 aria-hidden />}Remove</button>
              </span>
            </div>}
            {error && <p className={css.bad} role="alert">{error}</p>}
          </div>
        )}
      </div>
    </li>
  );
}

export default function OwnerReviewsPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [property, setProperty] = useState<number | null>(null);
  // Opened from one home's card (?home=pp_...): wait for that home before reading.
  const [ready, setReady] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [page, setPage] = useState(1);
  const [matching, setMatching] = useState(0);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [properties, setProperties] = useState<PropertyStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // The caught error when the list itself did not open.
  const [problem, setProblem] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  // "Reply now" opens one review. The number makes a second press open it again.
  const [opened, setOpened] = useState<{ id: number; n: number } | null>(null);
  const wantFirst = useRef(false);
  // Only the newest request may fill the page: a slow earlier filter must not replace it.
  const newest = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchPage = useCallback(async (nextPage: number) => {
    const params: Record<string, string | number> = { filter, page: nextPage };
    if (property) params.property = property;
    if (rating) params.rating = rating;
    const { data } = await apiClient.get<ListResponse>("/api/owner/reviews", { params });
    return data;
  }, [filter, property, rating]);

  const load = useCallback(async () => {
    const mine = ++newest.current;
    setLoading(true);
    setProblem(null);
    setError(null);
    try {
      const data = await fetchPage(1);
      if (mine !== newest.current) return;
      setReviews(data.reviews ?? []);
      setPage(1);
      setMatching(data.matching ?? 0);
      setSummary({ ...EMPTY_SUMMARY, ...data.summary });
      setProperties(data.properties ?? []);
      const first = data.reviews?.find((review) => !review.ownerResponse);
      if (wantFirst.current && first) setOpened((last) => ({ id: first.id, n: (last?.n ?? 0) + 1 }));
      wantFirst.current = false;
    } catch (cause) {
      if (mine === newest.current) setProblem(cause || new Error("Reviews did not open"));
    } finally {
      if (mine === newest.current) setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    let current = true;
    void resolveOwnerPropertyRef(new URLSearchParams(window.location.search).get("home") ?? "").then((id) => {
      if (!current) return;
      if (id) setProperty(id);
      setReady(true);
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const loadMore = async () => {
    const mine = newest.current;
    setLoadingMore(true);
    setError(null);
    try {
      const data = await fetchPage(page + 1);
      if (mine !== newest.current) return;
      setReviews((current) => [...current, ...(data.reviews ?? []).filter((next) => !current.some((review) => review.id === next.id))]);
      setPage(page + 1);
      setMatching(data.matching ?? 0);
    } catch (cause) {
      if (mine === newest.current) setError(errorText(cause, "Could not load more reviews."));
    } finally {
      setLoadingMore(false);
    }
  };

  const onSaved = (next: Review, message: string) => {
    const before = reviews.find((r) => r.id === next.id);
    const delta = Boolean(before?.ownerResponse) === Boolean(next.ownerResponse) ? 0 : next.ownerResponse ? -1 : 1;
    setReviews((current) => current.map((r) => (r.id === next.id ? next : r)));
    if (delta) {
      setSummary((s) => ({ ...s, unanswered: Math.max(0, s.unanswered + delta) }));
      setProperties((list) => list.map((p) => (p.id === next.property.id ? { ...p, unanswered: Math.max(0, p.unanswered + delta) } : p)));
    }
    setNotice(message);
    window.dispatchEvent(new Event("nols:owner-reviews-changed"));
  };

  const pick = (fn: () => void) => {
    setNotice(null);
    fn();
  };

  // The score, the counts and the stars all follow the property picked at the top.
  const scope = property ? properties.find((p) => p.id === property) : null;
  const total = scope ? scope.total : summary.total;
  const open = scope ? scope.unanswered : summary.unanswered;
  const score = scope ? scope.averageRating : summary.averageRating;
  const maxBar = Math.max(1, ...Object.values(summary.distribution));
  const tabs: Array<{ key: Filter; label: string; count: number }> = [
    { key: "all", label: "All", count: total },
    { key: "unanswered", label: "Waiting for you", count: open },
    { key: "answered", label: "Replied", count: total - open },
  ];
  const replyNow = () => pick(() => {
    const first = reviews.find((review) => !review.ownerResponse);
    if (first) return setOpened((last) => ({ id: first.id, n: (last?.n ?? 0) + 1 }));
    wantFirst.current = true;
    setRating(null);
    setFilter("unanswered");
  });

  if (problem) return <div className={css.page}><PageProblem what="page" title="Your reviews did not open" cause={problem} onRetry={load} /></div>;

  return (
    <div className={css.page}>
      <div className={pay.card}>
        <header className={css.head}>
          <div><h1>Guest reviews</h1><p>Your reply shows under the review, for everyone to read.</p></div>
          {properties.length > 1 && (
            <label className={css.home}>
              <Building2 aria-hidden />
              <select aria-label="Property" value={property ?? ""} onChange={(e) => { const id = Number(e.target.value) || null; pick(() => { setProperty(id); setRating(null); }); }}>
                <option value="">All properties</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.title}{p.unanswered ? ` (${p.unanswered} waiting)` : ""}</option>)}
              </select>
              <ChevronDown aria-hidden />
            </label>
          )}
        </header>

        {total > 0 && (
          <div className={css.sum}>
            <section aria-label="Guest rating">
              <p>Guest rating</p>
              <div className={css.score}><b>{score ? score.toFixed(1) : "0"}</b><Stars value={score ?? 0} /></div>
              <p>From {total} {total === 1 ? "review" : "reviews"}</p>
            </section>
            <section aria-label="Stars guests gave">
              <ul className={css.bars}>
                {[5, 4, 3, 2, 1].map((n) => {
                  const count = summary.distribution[String(n)] ?? 0, active = rating === n;
                  return (
                    <li key={n}>
                      <button type="button" aria-pressed={active} disabled={!count && !active} aria-label={`${n} stars, ${count} ${count === 1 ? "review" : "reviews"}`} onClick={() => pick(() => setRating(active ? null : n))}>
                        <span>{n}<Star aria-hidden /></span><i style={{ "--part": `${(count / maxBar) * 100}%` } as React.CSSProperties} /><small>{count}</small>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section className={css.replies} aria-label="Your replies">
              <p>{open ? "Waiting for your reply" : "Your replies"}</p>
              <div className={css.score}><b data-warm={open > 0 || undefined}>{open || "All done"}</b></div>
              <i className={css.done} style={{ "--part": `${((total - open) / total) * 100}%` } as React.CSSProperties} aria-hidden />
              <p>{total - open} of {total} replied</p>
              {open > 0 && <button type="button" className={pay.go} onClick={replyNow}><MessageSquareReply aria-hidden />Reply now</button>}
            </section>
          </div>
        )}

        {(total > 0 || property) && (
          <div className={css.bar}>
            <div className={css.tabs} role="group" aria-label="Show">
              {tabs.map(({ key, label, count }) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => pick(() => setFilter(key))}>{label}<small data-warm={(key === "unanswered" && count > 0) || undefined}>{count}</small></button>)}
            </div>
            {rating && <button type="button" className={css.clear} aria-label={`Showing ${rating} stars only. Show all stars`} onClick={() => pick(() => setRating(null))}>{rating} {rating === 1 ? "star" : "stars"} only<X aria-hidden /></button>}
          </div>
        )}

        {notice && <p className={css.note} role="status"><CheckCircle2 aria-hidden />{notice}</p>}
        {error && <p className={css.note} data-bad="" role="alert"><CircleAlert aria-hidden />{error}</p>}

        {loading ? (
          <ul className={`${css.list} ${css.wait}`} aria-label="Opening your reviews"><li /><li /></ul>
        ) : reviews.length === 0 ? (
          <div className={css.empty} role="status">
            <i aria-hidden>{filter === "unanswered" && !rating ? <Check /> : <Star />}</i>
            <div>
              <b>{!total ? "No guest reviews yet" : filter === "unanswered" && !rating ? "Every guest has your reply" : "No reviews here"}</b>
              <p>{!total ? "Guests can review a stay after they check out. We tell you when one arrives." : filter === "unanswered" && !rating ? "New reviews show here first." : "Try another star or tab."}</p>
            </div>
          </div>
        ) : (
          <>
            <ul className={css.list}>
              {reviews.map((review) => {
                const now = opened?.id === review.id ? opened.n : 0;
                return <ReviewCard key={`${review.id}-${now}`} review={review} replyNow={now > 0 && !review.ownerResponse} onSaved={onSaved} />;
              })}
            </ul>
            {reviews.length < matching && <div className={css.more}><button type="button" className={pay.ghost} disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore && <Loader2 className={css.spin} aria-hidden />}Show more reviews</button></div>}
          </>
        )}
      </div>
    </div>
  );
}
