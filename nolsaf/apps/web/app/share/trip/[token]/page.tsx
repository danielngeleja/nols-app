"use client";

import { CalendarDays, CarFront, ChevronRight, CircleAlert, Clock3, Headphones, House, Mail, MapPin, Navigation, Phone, RefreshCw, ShieldCheck, Siren, Ticket, UsersRound } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./trip.module.css";

type Contact = { name?: string | null; phone?: string | null; email?: string | null };
type Trip = {
  serviceKind: "STAY" | "TOUR" | "GROUP_STAY" | "RIDE";
  title: string;
  destination?: string | null;
  pickupArea?: string | null;
  startAt?: string | null;
  endAt?: string | null;
  status: string;
  provider?: Contact;
};
type TripShare = {
  travellerName: string;
  trip: Trip;
  support: Contact;
  emergencyContacts: Array<{ country: string; label: string; phone: string }>;
  expiresAt: string;
};

const DISPLAY = {
  RIDE: { label: "Ride", start: "Scheduled pickup", end: "Drop-off time", contact: "Driver", Icon: CarFront },
  STAY: { label: "Stay", start: "Check-in", end: "Check-out", contact: "Property", Icon: House },
  GROUP_STAY: { label: "Group stay", start: "Check-in", end: "Check-out", contact: "Property", Icon: UsersRound },
  TOUR: { label: "Tour", start: "Starts", end: "Ends", contact: "Tour operator", Icon: Ticket }
};
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam"
});

function displayDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : `${dateFormat.format(date)} EAT`;
}

function statusLabel(status: string) {
  switch (status.toUpperCase()) {
    case "IN_PROGRESS": return "In progress";
    case "CHECKED_IN": return "Checked in";
    case "CONFIRMED": return "Confirmed";
    case "PENDING":
    case "PAYMENT_PENDING":
    case "NEW": return "Awaiting confirmation";
    default: return null;
  }
}

function displayDestination(trip: Trip) {
  const destination = trip.destination?.trim();
  if (!destination) return null;
  const [first, ...remaining] = destination.split(/\s+-\s+|,\s+/);
  const title = trip.title.replace(/^ride to\s+/i, "").trim();
  return remaining.length && first.toLowerCase() === title.toLowerCase() ? remaining.join(", ") : destination;
}

export default function SharedTripPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token;
  const [request, setRequest] = useState(0);
  const [state, setState] = useState<{ token: string; data?: TripShare; expired?: boolean; failed?: boolean }>();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    async function load(currentToken: string) {
      try {
        const response = await fetch(`/api/public/trip-shares/${encodeURIComponent(currentToken)}`, {
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        if (response.status === 400 || response.status === 404 || response.status === 410) {
          setState({ token: currentToken, expired: true });
          return;
        }
        if (!response.ok) throw new Error("Trip request failed");
        const payload = await response.json();
        if (!payload?.ok || !payload.trip) throw new Error("Trip details are unavailable");
        if (!controller.signal.aborted) setState({ token: currentToken, data: payload });
      } catch {
        if (!controller.signal.aborted) setState({ token: currentToken, failed: true });
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    }
    void load(token);
    return () => controller.abort();
  }, [request, token]);

  const current = state?.token === token ? state : undefined;
  const refresh = () => {
    setRefreshing(true);
    setRequest((previous) => previous + 1);
  };

  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <header className={styles.topBar}>
          <div className={styles.brand}><span className={styles.brandIcon}><ShieldCheck aria-hidden="true" size={20} /></span><span>NoLSAF</span></div>
          {current?.data ? (
            <button type="button" className={styles.refresh} disabled={refreshing} onClick={refresh}>
              <RefreshCw aria-hidden="true" size={15} /> {refreshing ? "Refreshing" : "Refresh trip"}
            </button>
          ) : null}
        </header>
        {current?.data ? <SharedTrip data={current.data} /> : (
          <section className={current?.failed || current?.expired || !token ? styles.state : styles.loading} aria-live="polite">
            {current?.failed || current?.expired || !token ? (
              <>
                <CircleAlert aria-hidden="true" size={28} />
                <h1>{current?.failed ? "Couldn’t load the trip" : "This trip link is unavailable"}</h1>
                <p>{current?.failed ? "Check your connection and try again." : "Ask the traveller to share a new link."}</p>
                {current?.failed ? <button type="button" className={styles.refresh} disabled={refreshing} onClick={refresh}>{refreshing ? "Loading" : "Try again"}</button> : null}
              </>
            ) : (
              <>
                <RefreshCw aria-hidden="true" size={16} />
                <p>Opening shared trip…</p>
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function SharedTrip({ data }: { data: TripShare }) {
  const { trip, support, emergencyContacts } = data;
  const { label, start, end, contact, Icon } = DISPLAY[trip.serviceKind];
  const status = statusLabel(trip.status);
  const destination = displayDestination(trip);
  const starts = displayDate(trip.startAt);
  const ends = displayDate(trip.endAt);
  const expires = displayDate(data.expiresAt);
  const provider = trip.provider;
  const hasSupport = support.phone || support.email;
  return (
    <>
      <div className={styles.grid}>
        <section className={styles.trip} aria-labelledby="trip-title">
          <div className={styles.tripHeader}>
            <div className={styles.tripMeta}>
              <div className={styles.tripKind}><Icon aria-hidden="true" size={16} /> {label}</div>
              {status ? <span className={styles.status}>{status}</span> : null}
            </div>
            <h1 id="trip-title">{trip.title}</h1>
            <p className={styles.sharedBy}>Shared by {data.travellerName}</p>
          </div>
          <div className={styles.itinerary}>
            {trip.pickupArea ? <TripDetail Icon={Navigation} label="Pickup area" value={trip.pickupArea} /> : null}
            {destination ? <TripDetail Icon={MapPin} label={trip.serviceKind === "RIDE" ? "Drop-off" : "Destination"} value={destination} /> : null}
            {starts ? <TripDetail Icon={CalendarDays} label={start} value={starts} /> : null}
            {ends ? <TripDetail Icon={Clock3} label={end} value={ends} /> : null}
          </div>
        </section>

        <aside className={styles.help} aria-labelledby="trip-help">
          <h2 id="trip-help">Get help</h2>
          {emergencyContacts.length ? (
            <section className={styles.emergency} aria-labelledby="emergency-heading">
              <h3 id="emergency-heading"><Siren aria-hidden="true" size={18} /> Emergency contacts</h3>
              <p>For immediate danger in Tanzania, call emergency services.</p>
              <ul className={styles.emergencyList}>
                {emergencyContacts.map(({ label: service, phone }) => (
                  <li key={phone}>
                    <a href={`tel:${phone}`}><span>{service}</span><strong>{phone}</strong><Phone aria-hidden="true" size={14} /></a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {provider && (provider.phone || provider.email) ? <ContactRow Icon={Phone} title={provider.name || contact} contact={provider} /> : null}
          {hasSupport ? <ContactRow Icon={Headphones} title="NoLSAF support" contact={support} /> : null}
        </aside>
      </div>
      <footer className={styles.footer}>
        <span><ShieldCheck aria-hidden="true" size={16} /> Trip details are shared without live location.</span>
        {expires ? <span><Clock3 aria-hidden="true" size={15} /> Link expires {expires}</span> : null}
      </footer>
    </>
  );
}

function TripDetail({ Icon, label, value }: { Icon: typeof MapPin; label: string; value: string }) {
  return (
    <div className={styles.detail}>
      <span className={styles.detailIcon}><Icon aria-hidden="true" size={17} /></span>
      <div><p>{label}</p><strong>{value}</strong></div>
    </div>
  );
}

function ContactRow({ Icon, title, contact }: { Icon: typeof Phone; title: string; contact: Contact }) {
  const method = contact.phone ? "Call" : "Email";
  return (
    <a className={styles.contact} href={contact.phone ? `tel:${contact.phone}` : `mailto:${contact.email}`} aria-label={`${method} ${title}`}>
      <span className={styles.detailIcon}>{contact.phone ? <Icon aria-hidden="true" size={18} /> : <Mail aria-hidden="true" size={18} />}</span>
      <span><strong>{title}</strong><small>{method}</small></span>
      <ChevronRight aria-hidden="true" size={16} />
    </a>
  );
}
