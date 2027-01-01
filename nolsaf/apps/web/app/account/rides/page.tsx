"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck, Car, CircleSlash, Flag, MapPin, Phone, Search, UserCheck, UserRoundSearch, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import AccountCard, { CardLead, Go } from "@/components/account/AccountCard";
import { StepLine } from "@/components/account-security/parts";
import { clock, human, place, rideStage, when, type RideStage } from "@/components/account/rideStage";
import { day } from "@/components/account/travel";
import MoneyLine, { type Stop } from "@/components/owner-payouts/MoneyLine";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import card from "@/components/account/account-card.module.css";
import css from "../bookings/bookings.module.css";

type Ride = {
  rideReference: string;
  scheduledDate: string;
  pickupTime?: string | null;
  fromRegion?: string | null;
  fromDistrict?: string | null;
  fromWard?: string | null;
  fromAddress?: string | null;
  toRegion?: string | null;
  toDistrict?: string | null;
  toWard?: string | null;
  toAddress?: string | null;
  driver?: { name: string | null; phone?: string | null } | null;
  property?: { title: string } | null;
  status: string;
  amount?: number | string | null;
  currency?: string | null;
  paymentStatus?: string | null;
  rating?: number | string | null;
};

type Key = "unpaid" | "finding" | "ready" | "finished" | "missed";
const AT: Record<RideStage, Key> = { unpaid: "unpaid", finding: "finding", coming: "ready", moving: "ready", arrived: "finished", cancelled: "missed", expired: "missed" };
const STOPS: Array<{ key: Key; label: string; title: string; Icon: LucideIcon }> = [
  { key: "unpaid", label: "Not paid", title: "Waiting for payment", Icon: Wallet },
  { key: "finding", label: "Finding driver", title: "We are finding your driver", Icon: UserRoundSearch },
  { key: "ready", label: "Driver ready", title: "Your driver is ready", Icon: UserCheck },
  { key: "finished", label: "Finished", title: "Rides you took", Icon: Flag },
  { key: "missed", label: "Not taken", title: "Cancelled and expired", Icon: CircleSlash },
];
/** What a ride says for itself, and how many of its five steps are behind it. */
const SAYS: Record<RideStage, { text: string; reached: number }> = {
  unpaid: { text: "Not paid yet", reached: 1 }, finding: { text: "Finding your driver", reached: 2 }, coming: { text: "Driver ready", reached: 3 }, moving: { text: "On the way", reached: 4 },
  arrived: { text: "Finished", reached: 5 }, cancelled: { text: "Cancelled", reached: 0 }, expired: { text: "Expired", reached: 0 },
};
const PAGE = 10;

const stageOf = (ride: Ride) => rideStage(ride);
const stopOf = (ride: Ride) => AT[stageOf(ride)];
const timeOf = (ride: Ride) => Date.parse(ride.pickupTime || ride.scheduledDate) || 0;
const toOf = (ride: Ride) => ride.property?.title || (ride.toAddress ? place(ride.toAddress) : human(ride.toWard || ride.toDistrict || ride.toRegion) || "your stay");
const fromOf = (ride: Ride) => (ride.fromAddress ? place(ride.fromAddress) : human(ride.fromWard || ride.fromDistrict || ride.fromRegion));
const atOf = (ride: Ride) => `${day(ride.pickupTime || ride.scheduledDate)}${ride.pickupTime ? `, ${clock(ride.pickupTime)} EAT` : ""}`;
const hrefOf = (ride: Ride) => `/account/rides/${encodeURIComponent(ride.rideReference)}`;
/** Every word a guest may look for, the month and year included. */
const wordsOf = (ride: Ride) => [
  toOf(ride), fromOf(ride), ride.toWard, ride.toDistrict, ride.toRegion, ride.fromWard, ride.fromDistrict, ride.fromRegion, ride.driver?.name, SAYS[stageOf(ride)].text,
  new Date(ride.scheduledDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }),
].filter(Boolean).join(" ").replace(/[-_]+/g, " ").toLowerCase();

export default function MyRidesPage() {
  const [rides, setRides] = useState<Ride[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  /** The stop open on the line. Until one is touched, the first that has a ride. */
  const [picked, setPicked] = useState<Key | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      // Every page is read, so the numbers on the line count all the rides.
      const all: Ride[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const { data } = await apiClient.get<{ items?: Ride[]; total?: number }>(`/api/customer/rides?pageSize=50&page=${page}`);
        const batch = data.items ?? [];
        all.push(...batch);
        if (batch.length < 50 || (data.total && all.length >= data.total)) break;
      }
      setRides(all);
    } catch (error) {
      setFailed(error);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const all = rides ?? [];
  const soonest = (a: Ride, b: Ride) => timeOf(a) - timeOf(b), latest = (a: Ride, b: Ride) => timeOf(b) - timeOf(a);
  const at = (key: Key) => all.filter((ride) => stopOf(ride) === key).sort(key === "finished" || key === "missed" ? latest : soonest);
  const moving = all.find((ride) => stageOf(ride) === "moving"), next = moving ?? [...at("finding"), ...at("ready")].sort(soonest)[0], owed = at("unpaid")[0];
  const open = picked === undefined ? (next ? stopOf(next) : STOPS.find(({ key }) => at(key).length)?.key ?? null) : picked;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = words.length ? all.filter((ride) => { const bag = wordsOf(ride); return words.every((word) => bag.includes(word)); }).sort(latest) : open ? at(open) : [];

  const find = <Go href="/public/properties" main={!next && !owed}><Search aria-hidden />Find a stay</Go>;
  const lead = () => {
    if (next) {
      const driver = next.driver?.name;
      return (
        <CardLead label={moving ? "You are riding to" : "Your next pickup"} big={moving ? toOf(next) : when(next.pickupTime || next.scheduledDate)}
          says={[{ text: moving ? `With ${driver || "your driver"}.` : `${atOf(next)}, to ${toOf(next)}. ${driver ? `${driver} is your driver.` : "We are finding your driver."}` }]}>
          {next.driver?.phone ? <a href={`tel:${next.driver.phone}`} className={pay.ghost}><Phone aria-hidden />Call driver</a> : null}
          <Go href={hrefOf(next)} main>Open my ride</Go>
        </CardLead>
      );
    }
    if (owed) return <CardLead label={`Ride to ${toOf(owed)}`} big="Not paid yet" says={[{ text: `Planned for ${atOf(owed)}. NoLSAF looks for a driver only after a ride is paid.`, warm: true }]}>{find}<Go href={hrefOf(owed)} main>Open my ride</Go></CardLead>;
    return <CardLead label="Your next ride" big="No ride planned" says={[{ text: "Add a ride when you book a stay, and a NoLSAF driver takes you there." }]}>{find}</CardLead>;
  };

  return (
    <AccountCard title="My rides" says={<p>Rides that come with your stays.</p>}>
      {!rides && !failed ? <div className={pay.wait} role="status" aria-label="Loading your rides"><i /><i /><i /></div> : failed ? <PageProblem what="page" title="Your rides did not open" cause={failed} onRetry={load} compact /> : (
        <>
          {lead()}
          {all.length ? (
            <>
              <MoneyLine label="Your rides, step by step" open={words.length ? null : open} onOpen={(key) => { setQuery(""); setShown(PAGE); setPicked(key); }}
                stops={STOPS.map(({ key, label, Icon }): Stop<Key> => { const count = at(key).length; return { key, label, Icon, amount: count, count, held: key === "unpaid", strong: key === "ready" }; })} />
              <section className={pay.part} aria-label="Rides">
                <div className={css.top}>
                  <h2>{words.length ? `${rows.length} found` : STOPS.find(({ key }) => key === open)?.title ?? "Touch a stop to see its rides"}</h2>
                  {all.length > 5 ? <div className={`${css.find} ${css.end}`}><label><Search aria-hidden /><input type="search" data-field-focus maxLength={100} aria-label="Search your rides" placeholder="Place, driver or month" value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE); }} /></label></div> : null}
                </div>
                {words.length && !rows.length ? <p className={pay.none}>No ride matches that.</p> : null}
                <ul className={pay.rows}>{rows.slice(0, shown).map((ride) => <Row key={ride.rideReference} ride={ride} />)}</ul>
                {rows.length > shown ? <button type="button" className={pay.more} onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button> : null}
              </section>
            </>
          ) : (
            <StepLine label="How rides work" steps={[
              { Icon: CalendarCheck, name: "Book a stay", text: "Add a ride to it" },
              { Icon: Wallet, name: "Pay", text: "Together with the stay" },
              { Icon: UserCheck, name: "Driver", text: "Name, car and number" },
              { Icon: Car, name: "Pickup", text: "Match the plate first" },
              { Icon: MapPin, name: "Arrive", text: "At your stay" },
            ]} />
          )}
        </>
      )}
    </AccountCard>
  );
}

function Row({ ride }: { ride: Ride }) {
  const stage = stageOf(ride), { text, reached } = SAYS[stage], off = AT[stage] === "missed", ready = AT[stage] === "ready", from = fromOf(ride), driver = ride.driver?.name;
  const about = [driver && !off ? `${stage === "arrived" ? "With" : "Driver"} ${driver}` : null, ride.rating ? `you rated it ${Number(ride.rating).toFixed(1)}` : null].filter(Boolean).join(", ");
  return (
    <li className={pay.row}>
      <div className={`${pay.what} ${card.names}`}><b><Link href={hrefOf(ride)}>{toOf(ride)}</Link></b><span>{atOf(ride)}{from ? `, from ${from === "The spot pinned on the map" ? "your pinned spot" : from}` : ""}</span></div>
      <div className={pay.where}>
        <div className={pay.track} data-tone={stage === "unpaid" ? "held" : off ? "off" : stage === "arrived" ? "done" : undefined}>
          <span className={pay.dots} aria-hidden>{[0, 1, 2, 3, 4].map((dot) => <i key={dot} data-done={dot < reached || undefined} data-now={(!off && dot === reached) || undefined} />)}</span>
          <b>{text}</b>
        </div>
        {about ? <p>{about}</p> : null}
      </div>
      <div className={pay.much}>
        {ride.amount != null ? <><b>{ride.currency || "TZS"} {Number(ride.amount).toLocaleString("en-US")}</b><span>{ride.paymentStatus === "PAID" ? "paid" : "not paid"}</span></> : null}
        <Link href={hrefOf(ride)} className={ready ? pay.go : card.act}>Open</Link>
        {ready && ride.driver?.phone ? <a href={`tel:${ride.driver.phone}`} className={card.act}><Phone aria-hidden />Call</a> : null}
      </div>
    </li>
  );
}
