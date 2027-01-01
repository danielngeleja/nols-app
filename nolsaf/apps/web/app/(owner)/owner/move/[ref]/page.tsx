"use client";

// An owner's answer about one guest: is it true that you cannot host them, or can you take a guest who chose your place.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BedDouble, CalendarDays, Check, Loader2, User, Wallet, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import css from "./move.module.css";

type Move = { place: string; guest: string | null; checkIn: string; checkOut: string; rooms: number; until: string | null; said: "CAN_HOST" | "CANNOT_HOST" | null; at: string | null; open: boolean; coming?: boolean; room?: string | null; payout?: number };
const EAT = "Africa/Dar_es_Salaam";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: EAT });
const moment = (iso: string) => `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: EAT }).replace(",", "")} EAT`;

export default function MoveCheckPage() {
  const params = useParams<{ ref?: string | string[] }>(), ref = String([params?.ref].flat()[0] ?? "");
  const [move, setMove] = useState<Move>(), [failed, setFailed] = useState<unknown>(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const url = `/api/owner/bookings/move-check/${encodeURIComponent(ref)}`;
  const load = useCallback(async () => {
    try { setMove((await apiClient.get<Move>(url)).data); setFailed(undefined); } catch (cause) { setFailed(cause); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const answer = async (canHost: boolean) => {
    setBusy(true); setError("");
    try { await apiClient.post(url, { canHost }); } catch (cause) { setError((cause as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Your answer was not saved. Try again."); }
    await load(); setBusy(false);
  };

  if (!move) return failed ? <PageProblem what="question" cause={failed} back={{ href: "/owner/notifications", label: "Notifications" }} onRetry={load} /> : <p className={css.wait}><Loader2 aria-hidden />Opening the question</p>;
  const { coming, said, open } = move;
  const title = coming
    ? said === "CAN_HOST" ? "You are hosting this guest" : said === "CANNOT_HOST" ? "You said no to this guest" : open ? "Can you host a paid guest?" : "This guest is not coming"
    : said === "CAN_HOST" ? "You can host this guest" : said === "CANNOT_HOST" ? "You cannot host this guest" : open ? "Can you still host this guest?" : "This question is closed";
  const words = coming
    ? said === "CAN_HOST" ? "Keep the room ready. They will show their code when they arrive, and you do not charge them." : said === "CANNOT_HOST" ? "Thank you for the quick answer. You can keep selling the room." : open ? "They chose your place after their first host could not take them. The stay is already paid." : "They went somewhere else. You can keep selling the room."
    : said === "CAN_HOST" ? "Keep the room ready. NoLSAF checks with the guest and calls you." : said === "CANNOT_HOST" ? "Thank you. The guest is choosing another place." : open ? "NoLSAF was told that you cannot. If that is not true, say so here." : "The move is over, so there is nothing to answer.";
  return (
    <div className={css.page}>
      <Link href="/owner/notifications" className={css.back}><ArrowLeft aria-hidden />Notifications</Link>
      <section className={css.card}>
        <header>
          <h1>{title}</h1>
          <p>{words}{move.said && move.at ? ` You answered ${moment(move.at)}.` : ""}</p>
        </header>
        <ul>
          <li><User aria-hidden />{move.guest || "Your guest"}</li>
          <li><CalendarDays aria-hidden />{day(move.checkIn)} to {day(move.checkOut)}</li>
          <li><BedDouble aria-hidden />{move.place}, {move.room ? `${move.room}, ` : ""}{move.rooms} {move.rooms === 1 ? "room" : "rooms"}</li>
          {coming && move.payout ? <li><Wallet aria-hidden />You are paid TZS {Math.round(move.payout).toLocaleString("en-US")}</li> : null}
        </ul>
        {error ? <p className={css.error} role="alert">{error}</p> : null}
        {move.open ? (
          <div className={css.ways}>
            <button type="button" data-yes disabled={busy} onClick={() => void answer(true)}><Check aria-hidden /><span><b>Yes, I can host them</b>{coming ? "Book my room for them" : "The guest should stay with me"}</span></button>
            <button type="button" disabled={busy} onClick={() => void answer(false)}><X aria-hidden /><span><b>No, I cannot</b>{coming ? "They choose another place" : "Move them to another place"}</span></button>
          </div>
        ) : null}
        {move.open && move.until ? <footer>You can answer once. {coming ? <>Please answer by {moment(move.until)}. The guest is waiting.</> : <>Please answer by {moment(move.until)}. After that the guest may be moved without your answer.</>}</footer> : null}
      </section>
    </div>
  );
}
