"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowRight, ArrowRightLeft, ChevronDown } from "lucide-react";
import apiClient from "@/lib/apiClient";
import css from "./[id]/relocate.module.css";
type Row = {
  id: number;
  reference: string;
  fromTitle: string;
  updatedAt: string;
  status: string;
  offers: { title: string; status: string }[];
};
export default function RelocationQueue() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState("active");
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<{ rows: Row[]; more: boolean }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    setError(false);
    setResults(undefined);
    apiClient
      .get("/api/admin/bookings/relocation-cases", { params: { scope, page }, signal: abort.signal })
      .then(({ data }) => {
        if (!abort.signal.aborted) setResults(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [open, scope, page]);
  return (
    <details className={css.queue} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={css.queueHead}>
        <span className={css.queueIcon}><ArrowRightLeft size={18} aria-hidden /></span>
        <span className={css.queueTitle}><b>Relocation cases</b><small>Find moves, owner responses and refund reviews</small></span>
        {open && results && <span className={css.queueCount}>{results.rows.length} on this page</span>}
        <ChevronDown className={css.queueChevron} size={17} aria-hidden />
      </summary>
      {open && (
        <div className={css.queueBody}>
          <label className={css.queueFilter}>
            <span>Show cases</span>
            <select
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                setPage(0);
              }}
            >
              <option value="active">Open cases and refund reviews</option>
              <option value="refusals">Owner refusals awaiting review</option>
              <option value="settlements">Settlements awaiting reconciliation</option>
              <option value="history">Relocated and closed cases</option>
            </select>
          </label>
          {error ? (
            <p className={css.queueMessage} role="alert">Unable to load cases. Close and reopen to retry.</p>
          ) : !results ? (
            <p className={css.queueMessage} role="status">Loading cases…</p>
          ) : (
            <>
              {!results.rows.length && <p className={css.queueMessage}>No cases in this view.</p>}
              {results.rows.map((row) => (
                <Link className={css.queueRow} href={"/admin/bookings/" + encodeURIComponent(row.reference)} key={row.id}>
                  <span className={css.queueRowName}>
                    <b>{row.fromTitle}</b>
                    <small>Case #{row.id}{row.offers[0] ? ` · To ${row.offers[0].title}` : ""}</small>
                  </span>
                  <span className={css.queueRowState}>{row.status.toLowerCase().replaceAll("_", " ")}</span>
                  <small className={css.queueDate}>{new Date(row.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</small>
                  <ArrowRight size={16} aria-hidden />
                </Link>
              ))}
              {(page > 0 || results.more) && (
                <nav className={css.queuePager}>
                  <button disabled={!page} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <span>Page {page + 1}</span>
                  <button disabled={!results.more} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}
