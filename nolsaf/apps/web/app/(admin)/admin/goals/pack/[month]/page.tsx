"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import DocumentViewer from "@/components/admin/DocumentViewer";
import { FinanceLockedError, LockedCard, financeFetch } from "../../../expenses/_shared";
import { monthName } from "../../_ui";
import { PACK_PDF_FLOW, packHtml, type PackData } from "./packDocument";

/**
 * The monthly performance pack: built only from a seal, so a reprint is the
 * same document. The API records every print before serving it and refuses
 * when it cannot record it. Shown in the shared DocumentViewer, like payslips
 * and leases, so it prints and saves as PDF the way every NoLSAF document does.
 */

const eatTime = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT`;

export default function PackPage() {
  const params = useParams<{ month: string }>();
  const router = useRouter();
  const month = String(params?.month ?? "");
  const [pack, setPack] = useState<PackData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      financeFetch<PackData>(`/api/admin/goals/months/${encodeURIComponent(month)}/pack`)
        .then((p) => { if (!cancelled) { setPack(p); setLocked(false); setError(null); } })
        .catch((err) => { if (cancelled) return; if (err instanceof FinanceLockedError) setLocked(true); else setError(err?.message || "The pack could not be built."); });
    };
    load();
    window.addEventListener("finance-grant-granted", load);
    return () => { cancelled = true; window.removeEventListener("finance-grant-granted", load); };
  }, [month]);

  const html = useMemo(() => (pack ? packHtml(pack) : ""), [pack]);

  if (locked) return <div className="min-h-screen bg-neutral-100 p-6"><LockedCard what="The performance pack" /></div>;

  return (
    <DocumentViewer
      open
      title="Performance pack"
      subtitle={month ? monthName(month) : undefined}
      meta={pack ? <span className="text-xs text-neutral-500">Print recorded {eatTime(pack.printedAt)}</span> : undefined}
      html={html}
      loading={!pack && !error}
      error={error}
      filename={`NoLSAF performance pack ${month}.pdf`}
      pdfFormat="a4"
      pdfFlow={PACK_PDF_FLOW}
      onClose={() => router.push("/admin/goals/months")}
    />
  );
}
