// The public page that explains NRMS to somebody who has no account yet.
// Everything said here is checked against the product: see owner/nrms/help, lib/nrmsShifts,
// lib/nrmsHousekeeping and lib/channels in the API. Say nothing here that NRMS does not do.
import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, Banknote, FileCheck2, LockKeyhole, LogIn, MapPinned, QrCode, UserCheck, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import FindYours from "./FindYours";
import KeepOrMove from "./KeepOrMove";
import LiveDoors from "./LiveDoors";
import LiveHotel from "./LiveHotel";
import LiveMenu from "./LiveMenu";
import LiveOwner from "./LiveOwner";
import LiveTeam from "./LiveTeam";
import OwnersAsk from "./OwnersAsk";
import PayAsYouGo from "./PayAsYouGo";
import css from "./nrms.module.css";

const JOIN = "/account/register?mode=register&role=owner&next=%2Fowner%2Fnrms";

const TRAIL: Array<{ Icon: LucideIcon; name: string; says: string }> = [
  { Icon: QrCode, name: "The sale", says: "Carries the name of who made it" },
  { Icon: Banknote, name: "The count", says: "Cash is counted when a shift ends" },
  { Icon: UserCheck, name: "The manager", says: "Signs, and it cannot be undone" },
  { Icon: LockKeyhole, name: "The night audit", says: "Balances the day and locks it" },
  { Icon: FileCheck2, name: "The report", says: "Ready for you, your accountant or your bank" },
];

const START = [
  { name: "Open an owner account", says: "Free, and no card is asked for" },
  { name: "List your place", says: "We check it and approve it" },
  { name: "Open NRMS", says: "Your terms are shown first, then the trial begins" },
];

export default function NrmsPublicPitch() {
  return (
    <main className={css.page}>
      <div className="public-container">
        <header className={css.hero}>
          <p className={css.name}><BrandMark size={22} /><b>NRMS</b><span>NoLSAF Rooms Management System</span></p>
          <h1>One booking. <span>The whole hotel knows.</span></h1>
          <p className={css.lead}>Bookings, reception, cleaning, kitchen, store and money, joined in one place. For hotels, lodges and guest houses.</p>
          <div className={css.acts}>
            <Link href={JOIN} className={css.main}>Start with your hotel <span><ArrowRight size={17} aria-hidden /></span></Link>
            <Link href="/public/request-a-visit" className={css.also} aria-label="Ask for a free visit"><MapPinned size={18} aria-hidden />Free visit</Link>
          </div>
          <i className={css.join} aria-hidden />
        </header>

        <LiveHotel />
        <FindYours />

        <section className={css.part} aria-labelledby="nrms-doors">
          <h2 id="nrms-doors">Every channel, one reception</h2>
          <p className={css.under}>No more running from inbox to inbox. Messages come to one screen, and every booking reaches one calendar.</p>
          <LiveDoors />
        </section>

        <section className={css.part} aria-labelledby="nrms-team">
          <h2 id="nrms-team">One team, without the running around</h2>
          <p className={css.under}>Each person opens only their own work. NRMS carries the news between them.</p>
          <LiveTeam />
        </section>

        <section className={css.part} aria-labelledby="nrms-menu">
          <h2 id="nrms-menu">Your menu speaks for you</h2>
          <p className={css.under}>A traveller sees the food, what is in it and the price before booking. Then orders from the room by the photo, even without sharing your language.</p>
          <LiveMenu />
        </section>

        <section className={css.part} aria-labelledby="nrms-trail">
          <h2 id="nrms-trail">Money that can be followed</h2>
          <p className={css.under}>From one plate of food to the report, every shilling keeps its trail.</p>
          <ol className={css.trail} tabIndex={0} aria-label="The trail of money">
            {TRAIL.map(({ Icon, name, says }, i) => <li key={name} style={{ "--i": i } as CSSProperties}><span><Icon size={22} aria-hidden /></span><div><b>{name}</b><small>{says}</small></div></li>)}
          </ol>
        </section>

        <section className={css.part} aria-labelledby="nrms-owner">
          <h2 id="nrms-owner">Your hotel in your hand</h2>
          <p className={css.under}>You do not have to be there to know. One evening and one morning, on the owner&apos;s phone.</p>
          <LiveOwner />
        </section>

        <section className={css.part} aria-labelledby="nrms-price">
          <h2 id="nrms-price">Pay as you go</h2>
          <p className={css.under}>No monthly fee. Enter your own numbers and see what a month would cost.</p>
          <PayAsYouGo />
        </section>

        <section className={css.part} aria-labelledby="nrms-have">
          <h2 id="nrms-have">Already have a system?</h2>
          <p className={css.under}>The same hotel day, two ways. See who does the work.</p>
          <KeepOrMove />
        </section>

        <section className={css.part} aria-labelledby="nrms-ask">
          <h2 id="nrms-ask">What owners ask us</h2>
          <p className={css.under}>Plain answers, and the limits too.</p>
          <OwnersAsk />
        </section>

        <section className={css.begin} aria-labelledby="nrms-start">
          <h2 id="nrms-start">Three steps to begin</h2>
          <ol>{START.map(({ name, says }, i) => <li key={name}><span>{i + 1}</span><div><b>{name}</b><small>{says}</small></div></li>)}</ol>
          <div className={css.acts}>
            <Link href={JOIN} className={css.main}>Start with your hotel <span><ArrowRight size={17} aria-hidden /></span></Link>
            <Link href="/account/login" className={css.also}><LogIn size={18} aria-hidden />Sign in</Link>
          </div>
        </section>
      </div>
    </main>
  );
}
