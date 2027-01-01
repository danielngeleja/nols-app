"use client";

// Opening the link changes nothing: some phones open links by themselves. Only the button does.

import { useCallback, useEffect, useState } from "react";
import { BellOff, BellRing, Loader2, MessageSquareText } from "lucide-react";
import PageProblem from "@/components/ui/PageProblem";
import css from "./stop.module.css";

export default function StopMessages({ code }: { code: string }) {
  const [stopped, setStopped] = useState<boolean | null>(null), [unknown, setUnknown] = useState(false), [cause, setCause] = useState<unknown>(null), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(false);
  const address = `/api/public/message-stop/${encodeURIComponent(code)}`;

  const load = useCallback(async () => {
    setCause(null);
    try {
      const answer = await fetch(address, { cache: "no-store" });
      if (answer.status === 404) return setUnknown(true);
      if (!answer.ok) throw { response: { status: answer.status } };
      setStopped(Boolean((await answer.json()).stopped));
    } catch (error) { setCause(error); }
  }, [address]);
  useEffect(() => { void load(); }, [load]);

  const choose = async (stop: boolean) => {
    setBusy(true); setWrong(false);
    try {
      const answer = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stop }) });
      if (!answer.ok) throw new Error();
      setStopped(stop);
    } catch { setWrong(true); } finally { setBusy(false); }
  };

  if (unknown) return <PageProblem what="page" title="This link is not complete" cause={{ response: { status: 404 } }} note="Open it again from the SMS. Fungua tena kutoka kwenye SMS." compact />;
  if (cause) return <PageProblem what="page" title="This page did not open" cause={cause} onRetry={load} compact />;
  if (stopped === null) return <p className={css.wait} role="status"><Loader2 aria-hidden />NoLSAF</p>;
  return (
    <section className={css.stop} data-off={stopped || undefined}>
      <div className={css.line} aria-hidden><b>NoLSAF</b><i /><span>{stopped ? <BellOff /> : <MessageSquareText />}</span></div>
      <h1>{stopped ? "Umeacha kupokea" : "Acha salamu na ofa kwa SMS?"}</h1>
      <p lang="en">{stopped ? "You will not get greetings or offers by SMS" : "Stop greetings and offers by SMS?"}</p>
      <ul><li><BellRing aria-hidden /><span>Bado utapata taarifa za booking, malipo na usalama.<small lang="en">You still get messages about bookings, payments and security.</small></span></li></ul>
      <button type="button" disabled={busy} onClick={() => void choose(!stopped)}>{busy ? <Loader2 aria-hidden /> : null}{stopped ? "Nirudishie salamu" : "Ndiyo, acha"}<small lang="en">{stopped ? "Turn greetings on again" : "Yes, stop"}</small></button>
      {wrong ? <p role="alert">Haikufanikiwa, jaribu tena. That did not work, try again.</p> : null}
    </section>
  );
}
