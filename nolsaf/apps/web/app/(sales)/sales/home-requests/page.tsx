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
import apiClient from "@/lib/apiClient";
import { readHomeRequest } from "@/lib/homeRequest";
import { factOf, needLine, stageWords, type PartnerHome } from "@/lib/partnerHomes";
import HomeToFind from "./HomeToFind";
import css from "./home-requests.module.css";

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Dar_es_Salaam" });

export default function HomeRequestsPage() {
  const [homes, setHomes] = useState<PartnerHome[] | null>(null), [error, setError] = useState(""), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError("");
    try { setHomes((await apiClient.get<{ items: PartnerHome[] }>("/api/sales/home-requests")).data.items); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Your requests could not be read. Please try again."); }
  }, []);
  // A notification leads straight to its request.
  useEffect(() => { setOpen(new URLSearchParams(window.location.search).get("open")); void load(); }, [load]);
  const close = () => { setOpen(null); if (window.location.search) window.history.replaceState(null, "", window.location.pathname); };
  const waiting = homes?.filter(({ stage, ended }) => !ended && (stage === "GIVEN" || stage === "LOOKING")).length ?? 0;

  return (
    <SalesShell>
      <section className={css.page} aria-labelledby="homes-title">
        <header><h1 id="homes-title">Homes to find</h1><p>Visitors know where they are coming for, but found no home there. NoLSAF chose you to look.</p></header>
        {error ? <p className={css.none} role="alert">{error}<button type="button" onClick={() => void load()}>Try again</button></p>
          : !homes ? <p className={css.none} role="status"><Loader2 className={css.spin} aria-hidden /><span className="sr-only">Loading</span></p>
            : !homes.length ? <p className={css.none}><i aria-hidden><HousePlus /></i><b>Nothing to look for now</b>You are told here and in your notifications when a visitor needs a home in your area.</p>
              : (
                <>
                  <p className={css.big}><b>{waiting}</b>{waiting ? `${waiting === 1 ? "home" : "homes"} still to find` : "to find. All answered"}</p>
                  <ul>{homes.map((home) => {
                    const ask = readHomeRequest(home.text);
                    return ask ? (
                      <li key={home.ref}><button type="button" data-stage={home.bookedAt ? "BOOKED" : home.ended ? "ENDED" : home.stage} onClick={() => setOpen(home.ref)}>
                        <span className={css.spot}><PointMap at={ask.at} name={factOf(ask, "Near")} width={132} height={88} zoom={11.5} /></span>
                        <span className={css.need}><b>{factOf(ask, "Near")}</b><span>{needLine(ask)}</span></span>
                        <span className={css.money}>{factOf(ask, "Budget")}</span>
                        <span className={css.stage}><b>{stageWords(home)}</b><span>{day(home.at)}</span></span>
                        <ArrowRight aria-hidden />
                      </button></li>
                    ) : null;
                  })}</ul>
                </>
              )}
      </section>
      {open ? <HomeToFind homeRef={open} onClose={close} onAnswered={() => void load()} /> : null}
    </SalesShell>
  );
}
