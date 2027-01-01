"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Building2, Bus, CalendarCheck, Car, Flag, MapPin, MessageCircle, Phone, Plane, Ship, ShieldCheck, Train, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import TransportChat from "@/components/TransportChat";
import PageProblem from "@/components/ui/PageProblem";
import AccountCard, { CardLead, Go } from "@/components/account/AccountCard";
import { StepLine, Way, Ways } from "@/components/account-security/parts";
import { clock, human, place, rideStage, when } from "@/components/account/rideStage";
import { day } from "@/components/account/travel";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./ride.module.css";

const api = apiClient;

type Ride = {
  id: number;
  rideReference: string;
  status: string;
  vehicleType?: string;
  scheduledDate: string;
  pickupTime?: string;
  dropoffTime?: string;
  fromAddress?: string;
  fromLatitude?: number;
  fromLongitude?: number;
  toAddress?: string;
  toLatitude?: number;
  toLongitude?: number;
  amount?: number;
  currency?: string;
  arrivalType?: string;
  arrivalNumber?: string;
  transportCompany?: string;
  arrivalTime?: string;
  pickupLocation?: string;
  numberOfPassengers?: number;
  notes?: string;
  user?: { id: number; name: string; email?: string; phone?: string };
  driver?: {
    id: number;
    name: string | null;
    email?: string | null;
    phone?: string | null;
    avatarUrl?: string | null;
    plateNumber?: string | null;
    vehiclePlate?: string | null;
    vehicleType?: string | null;
    vehicleMake?: string | null;
    rating?: number | null;
    isVipDriver?: boolean;
    operationArea?: string | null;
    district?: string | null;
    region?: string | null;
    /** The ID printed on the driver's own NoLSAF card (HMAC-checked, issued by the server). */
    verificationCode?: string | null;
  };
  property?: { id: number; title: string; regionName?: string; district?: string };
  paymentStatus?: string;
  createdAt: string;
  updatedAt: string;
};

const ARRIVAL: Record<string, { word: string; Icon: LucideIcon }> = {
  FLIGHT: { word: "Flight", Icon: Plane }, BUS: { word: "Bus", Icon: Bus }, TRAIN: { word: "Train", Icon: Train }, FERRY: { word: "Ferry", Icon: Ship },
};

function MapLink({ lat, lng, of }: { lat?: number; lng?: number; of: string }) {
  if (lat == null || lng == null) return null;
  return <a className={css.map} href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noopener noreferrer" aria-label={`${of} on the map`}><MapPin aria-hidden />Map</a>;
}

export default function RideDetailPage() {
  const params = useParams();
  const router = useRouter();
  const rideId = String((params as any)?.id ?? "");
  const [ride, setRide] = useState<Ride | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadCause, setLoadCause] = useState<unknown>(null);
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [showChat, setShowChat] = useState(false);

  useEffect(() => {
    fetchAccountSession().then((res) => setCurrentUserId(res.data?.id || null)).catch(() => {});
    if (!rideId) {
      setError("This ride link is invalid.");
      setLoading(false);
      return;
    }

    api.get(`/api/transport-bookings/${encodeURIComponent(rideId)}`)
      .then((res) => {
        const next = res.data as Ride;
        setRide(next);
        if (/^\d+$/.test(rideId) && next.rideReference) {
          router.replace(`/account/rides/${encodeURIComponent(next.rideReference)}`);
        }
      })
      .catch((err) => { setLoadCause(err); setError(err?.response?.data?.error || "Failed to load ride details"); })
      .finally(() => setLoading(false));
  }, [rideId, router]);

  const back = <p><Link href="/account/rides" className={css.back}><ArrowLeft aria-hidden />My rides</Link></p>;
  if (loading) return <AccountCard title="Your ride" says={back}><div className={pay.wait} role="status" aria-label="Loading your ride"><i /><i /><i /></div></AccountCard>;
  if (error || !ride) return <AccountCard title="Your ride" says={back}><PageProblem what="ride" cause={loadCause} note={error ?? undefined} back={{ href: "/account/rides", label: "My rides" }} compact /></AccountCard>;

  const stage = rideStage(ride), d = ride.driver, paid = ride.paymentStatus === "PAID";
  const destination = ride.property?.title || place(ride.toAddress);
  const at = ride.pickupTime || ride.scheduledDate, time = ride.pickupTime ? `${clock(ride.pickupTime)} EAT` : null;
  const price = ride.amount != null ? `${ride.currency || "TZS"} ${Number(ride.amount).toLocaleString("en-US")}` : null;
  const plate = d?.plateNumber || d?.vehiclePlate || null, driverName = d?.name || "Your driver";
  const over = stage === "expired" || stage === "cancelled";
  const pickupSays = `${day(at)}${time ? `, ${time}` : ""}`;

  const lead = {
    unpaid: { label: price ? `${price} for this ride` : "This ride", big: "Not paid yet", warm: true, text: "NoLSAF looks for a driver only after a ride is paid." },
    finding: { label: "Your pickup", big: when(at), warm: false, text: `${pickupSays}. We are finding your driver. Their name, car and number will show here.` },
    coming: { label: "Your pickup", big: when(at), warm: false, text: `${pickupSays}. ${driverName} is your driver.` },
    moving: { label: "You are riding to", big: destination, warm: false, text: `With ${driverName}.` },
    arrived: { label: "Ride finished", big: day(at), warm: false, text: `You rode to ${destination}${d?.name ? ` with ${d.name}` : ""}.` },
    cancelled: { label: "This ride is", big: "Cancelled", warm: paid, text: paid ? `It was planned for ${day(at)} and it was paid. Ask NoLSAF about the money.` : `It was planned for ${day(at)}. It was not paid.` },
    expired: {
      label: `Planned for ${day(at)}`, big: "Expired", warm: paid,
      text: d ? `${driverName} was your driver, but the ride was never marked as finished.${paid ? " If it did not happen, tell NoLSAF." : ""}` : paid ? "It was paid, but no driver was given. Ask NoLSAF about the money." : "It was not paid, so no driver was looked for.",
    },
  }[stage];
  const reach = d && !over && stage !== "arrived";
  const arrival = ride.arrivalType ? ARRIVAL[ride.arrivalType.toUpperCase()] ?? { word: human(ride.arrivalType), Icon: Car } : null;
  const arriving = [ride.transportCompany, ride.arrivalTime ? `arrives ${day(ride.arrivalTime)}, ${clock(ride.arrivalTime)} EAT` : null, ride.pickupLocation ? `meet at ${ride.pickupLocation}` : null].filter(Boolean).join(", ");
  const car = [d?.vehicleMake, human(d?.vehicleType || ride.vehicleType)].filter(Boolean).join(", ");
  const area = d ? d.operationArea || [d.district, d.region].filter(Boolean).map(human).join(", ") : "";
  const asked = [ride.vehicleType ? human(ride.vehicleType) : null, ride.numberOfPassengers ? `${ride.numberOfPassengers} ${ride.numberOfPassengers === 1 ? "passenger" : "passengers"}` : null].filter(Boolean).join(", ");

  return (
    <AccountCard title={`Ride to ${destination}`} says={back}>
      <CardLead label={lead.label} big={lead.big} says={[{ text: lead.text, warm: lead.warm }]}>
        {reach ? (
          <>
            <button type="button" className={pay.ghost} aria-expanded={showChat} onClick={() => setShowChat(!showChat)}><MessageCircle aria-hidden />{showChat ? "Hide chat" : "Message"}</button>
            {d.phone ? <a href={`tel:${d.phone}`} className={pay.go}><Phone aria-hidden />Call {d.name?.split(" ")[0] || "driver"}</a> : null}
          </>
        ) : over && paid ? <Go href="/help" main>Ask NoLSAF</Go> : over || stage === "arrived" ? <Go href="/account/rides">See my rides</Go> : null}
      </CardLead>
      <StepLine label="Your ride, step by step" steps={[
        { Icon: CalendarCheck, name: "Booked", text: day(ride.createdAt), done: true },
        { Icon: Wallet, name: paid ? "Paid" : "Payment", text: [price, paid ? null : human(ride.paymentStatus) || "Not paid"].filter(Boolean).join(", "), done: paid, held: !paid && (stage === "unpaid" || over) },
        { Icon: UserCheck, name: "Driver", text: d ? driverName : stage === "finding" ? "Being found" : over || stage === "arrived" ? "None given" : "After payment", done: Boolean(d), strong: stage === "finding", held: over && paid && !d, later: !d && !paid },
        { Icon: Car, name: "Pickup", text: pickupSays, done: stage === "moving" || stage === "arrived", strong: stage === "coming", held: over && paid && Boolean(d), later: !d || !paid || stage === "finding" },
        { Icon: Flag, name: "Arrive", text: ride.dropoffTime ? `${clock(ride.dropoffTime)} EAT` : stage === "arrived" ? "Done" : destination, done: stage === "arrived", strong: stage === "moving", later: stage !== "moving" && stage !== "arrived" },
      ]} />

      {d ? (
        <section className={pay.part} aria-label="Your driver">
          <div className={css.driver}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {d.avatarUrl ? <img src={d.avatarUrl} alt="" /> : <i aria-hidden>{driverName.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</i>}
            <div>
              <b>{driverName}</b>
              <span>{[d.isVipDriver ? "Premium certified driver" : "Verified NoLSAF driver", d.rating != null ? `rated ${Number(d.rating).toFixed(1)} of 5` : null, area ? `drives in ${area}` : null].filter(Boolean).join(", ")}</span>
            </div>
            <div className={css.car}>{plate ? <strong aria-label={`Plate ${plate}`}>{plate.toUpperCase()}</strong> : <span>Plate shared before pickup</span>}{car ? <span>{car}</span> : null}</div>
          </div>
          {reach ? <p className={css.safe}><ShieldCheck aria-hidden /><span>Before you get in, match the plate and ask the driver to say your name.{d.verificationCode ? <> <a href={`/verify/driver/${encodeURIComponent(d.verificationCode)}`} target="_blank" rel="noopener noreferrer">Check driver ID {d.verificationCode}</a></> : null}</span></p> : null}
        </section>
      ) : null}
      {showChat && reach && currentUserId ? (
        <section className={`${pay.part} ${css.chat}`} aria-label={`Chat with ${driverName}`}>
          <TransportChat bookingId={ride.id} currentUserId={currentUserId} currentUserType="PASSENGER" otherUserName={d.name ?? undefined} otherUserPhone={d.phone ?? undefined} className="h-[500px]" />
        </section>
      ) : null}

      <section className={pay.part} aria-label="The trip">
        <Ways>
          <Way Icon={MapPin} name={place(ride.fromAddress)} text="Pickup" side={<MapLink lat={ride.fromLatitude} lng={ride.fromLongitude} of="Pickup" />} />
          <Way Icon={Building2} name={destination} text={["Drop-off", [ride.property?.district, ride.property?.regionName].filter(Boolean).map(human).join(", ")].filter(Boolean).join(" in ")} side={<MapLink lat={ride.toLatitude} lng={ride.toLongitude} of="Drop-off" />} />
          {arrival || arriving ? <Way Icon={arrival?.Icon ?? Car} name={[arrival?.word ?? "Your arrival", ride.arrivalNumber].filter(Boolean).join(" ")} text={arriving ? arriving[0].toUpperCase() + arriving.slice(1) : "The driver meets you there"} /> : null}
          {asked ? <Way Icon={Car} name={asked} text="What you asked for" /> : null}
        </Ways>
      </section>
    </AccountCard>
  );
}
