"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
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
    <details className={css.panel} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Relocation cases</summary>
      {open && (
        <>
          <label>
            Show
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
            <p role="alert">Unable to load cases. Close and reopen to retry.</p>
          ) : !results ? (
            <p role="status">Loading cases…</p>
          ) : (
            <>
              {!results.rows.length && <p>No cases in this view.</p>}
              {results.rows.map((row) => (
                <Link className={css.row} href={"/admin/bookings/" + encodeURIComponent(row.reference)} key={row.id}>
                  <span>
                    <b>
                      #{row.id} · {row.fromTitle}
                    </b>
                    {row.offers[0] && (
                      <span>
                        {row.offers[0].title} · {row.offers[0].status.toLowerCase().replaceAll("_", " ")}
                      </span>
                    )}
                  </span>
                  <span>
                    {row.status.toLowerCase().replaceAll("_", " ")} · {new Date(row.updatedAt).toLocaleDateString()}
                  </span>
                </Link>
              ))}
              {(page > 0 || results.more) && (
                <nav>
                  <button disabled={!page} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <button disabled={!results.more} onClick={() => setPage(page + 1)}>
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </details>
  );
}
