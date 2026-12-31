"use client";

/**
 * Homes visitors asked NoLSAF to find, given to this partner. Each opens as the
 * same card the team reads, on its map. The partner offers places they signed,
 * brings a new owner, or says there is nothing. Who asked is never shown here.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, HousePlus, Loader2 } from "lucide-react";
import PointMap from "@/components/near/PointMap";
import SalesShell from "@/components/SalesShell";
import { tellHomes } from "@/hooks/useSalesAccess";
import apiClient from "@/lib/apiClient";
import { readHomeRequest } from "@/lib/homeRequest";
import { arrival, factOf, lengthOf, stageWords, timeLeft, waits, whereWords, type PartnerHome } from "@/lib/partnerHomes";
import HomeToFind from "./HomeToFind";
import css from "./home-requests.module.css";

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });

export default function HomeRequestsPage() {
  const [homes, setHomes] = useState<PartnerHome[] | null>(null), [error, setError] = useState(""), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError("");
    try { const { items } = (await apiClient.get<{ items: PartnerHome[] }>("/api/sales/home-requests")).data; setHomes(items); tellHomes(items.filter(waits).length); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Your requests could not be read. Please try again."); }
  }, []);
  // A notification leads straight to its request.
  useEffect(() => { setOpen(new URLSearchParams(window.location.search).get("open")); void load(); }, [load]);
  const close = () => { setOpen(null); if (window.location.search) window.history.replaceState(null, "", window.location.pathname); };
  // Who must be answered first stands first.
  const rows = [...(homes ?? [])].sort((a, b) => Number(waits(b)) - Number(waits(a)) || (a.replyBy ?? "").localeCompare(b.replyBy ?? ""));
  const waiting = rows.filter(waits).length, next = rows[0] && timeLeft(rows[0]);

  return (
    <SalesShell>
      <section className={css.page} aria-labelledby="homes-title">
        <header><h1 id="homes-title">Homes to find</h1><p>Visitors know where they are coming for, but found no home there. NoLSAF chose you to look.</p></header>
        {error ? <p className={css.none} role="alert">{error}<button type="button" onClick={() => void load()}>Try again</button></p>
          : !homes ? <p className={css.none} role="status"><Loader2 className={css.spin} aria-hidden /><span className="sr-only">Loading</span></p>
            : !homes.length ? <p className={css.none}><i aria-hidden><HousePlus /></i><b>Nothing to look for now</b>You are told here and in your notifications when a visitor needs a home in your area.</p>
              : (
                <>
                  <p className={css.big}><b>{waiting}</b><span>{waiting ? `${waiting === 1 ? "home" : "homes"} still to find` : "to find. All answered"}</span>{next ? <em data-state={next.state}>{next.state === "late" ? "An answer is late" : `Next answer by ${next.by} EAT`}</em> : null}</p>
                  <table className={css.table}>
                    <thead><tr><th scope="col">Where</th><th scope="col">What they need</th><th scope="col">Arrives</th><th scope="col">Budget</th><th scope="col">Answer by, EAT</th><th scope="col">Where it stands</th></tr></thead>
                    <tbody>{rows.map((home) => {
                      const ask = readHomeRequest(home.text);
                      if (!ask) return null;
                      const where = whereWords(ask, home.close), comes = arrival(ask), time = timeLeft(home), [most, per] = factOf(ask, "Budget").replace(/^Up to /, "").split(/ (?=an? )/), rooms = factOf(ask, "Bedrooms");
                      return (
                        <tr key={home.ref} data-stage={home.bookedAt ? "BOOKED" : home.ended ? "ENDED" : home.stage}>
                          <td data-cell="where"><span className={css.spot}><PointMap at={ask.at} name={where.name} width={104} height={76} zoom={11.5} /></span><p><b>{where.name}</b><span>{where.around}</span></p></td>
                          <td data-cell="need"><b>{[factOf(ask, "Kind") || "Any home", rooms && `${rooms} bedroom${rooms === "1" ? "" : "s"}`].filter(Boolean).join(", ")}</b><span>{lengthOf(ask)}</span></td>
                          <td data-label="Arrives"><b>{comes?.day ?? "Not decided"}</b>{comes ? <span>{comes.away}</span> : null}</td>
                          <td data-label="Budget"><b>{most || "Not said"}</b>{per ? <span>{per}</span> : null}</td>
                          <td data-label="Answer by" data-time={time?.state}>{time ? <><b>{time.by}</b><i aria-hidden><i style={{ width: `${time.used * 100}%` }} /></i><span>{time.left}</span></> : <><b>{home.ended ? "Closed" : "Answered"}</b><span>{day(home.at)}</span></>}</td>
                          <td data-cell="stage"><p><b>{stageWords(home)}</b><span>Since {day(home.bookedAt ?? home.sharedAt ?? home.at)}</span></p><button type="button" onClick={() => setOpen(home.ref)} aria-label={`Open the request: ${where.name}`}><ArrowRight aria-hidden /></button></td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </>
              )}
      </section>
      {open ? <HomeToFind homeRef={open} onClose={close} onAnswered={() => void load()} /> : null}
    </SalesShell>
  );
}
