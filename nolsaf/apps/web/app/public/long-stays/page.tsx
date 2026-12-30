import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { ArrowRight, Camera, ChevronDown, DoorClosed, Hammer, House, PiggyBank, type LucideIcon } from "lucide-react";
import { OG_IMAGE, SITE_URL } from "@/lib/seo";
import KindLinks from "./KindLinks";
import MoneyJourney from "./MoneyJourney";
import MonthPlan, { type Rates } from "./MonthPlan";
import css from "./long-stays.module.css";

/*
 * How renting a home by the month works. Every rule here is one the system enforces
 * (api lib/longStay, and the same answers Twiga gives in lib/twiga/longStayAnswers).
 * Fees and the open or closed switch are read live, never written here.
 */

const title = "Long stays: rent a home by the month in Tanzania";
const description = "Homes for 3 to 24 months with a real lease. Each home is visited first, and NoLSAF holds your first month until you move in.";
const url = `${SITE_URL}/public/long-stays`;
const HOMES = "/public/properties?rental=long-stay";

type About = { open: boolean; rates: Rates | null; terms: number[]; maxMonths: number };

const loadAbout = cache(async (): Promise<About> => {
  try {
    const response = await fetch(new URL("/api/public/long-stay", process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000"), { cache: "no-store" });
    if (response.ok) return (await response.json()) as About;
  } catch {
    // The rules still read well without the live rates.
  }
  return { open: false, rates: null, terms: [3, 6, 12], maxMonths: 24 };
});

export async function generateMetadata(): Promise<Metadata> {
  const { open } = await loadAbout();
  return {
    title, description, alternates: { canonical: url }, ...(open ? {} : { robots: { index: false } }),
    openGraph: { type: "website", siteName: "NoLSAF", title: `NoLSAF | ${title}`, description, url, images: [OG_IMAGE] },
  };
}

const ofAMonth = (months: number) => (months === 0.25 ? "a quarter of one month" : months === 0.5 ? "half of one month" : months === 1 ? "one month" : `${months} months`);

const BACK: { when: string; back: "all" | "part" | "none"; says: string }[] = [
  { when: "The landlord cancels", back: "all", says: "Everything back" },
  { when: "The home is not the one listed", back: "all", says: "Everything back, once we confirm it" },
  { when: "You cancel more than 14 days before", back: "part", says: "First month back, not the fee" },
  { when: "You cancel 14 days before or less", back: "none", says: "Nothing back" },
];

const LIVING: [LucideIcon, string, string][] = [
  [Hammer, "Repairs", "The landlord looks after the roof, structure, water and electricity."],
  [DoorClosed, "Your privacy", "24 hours' notice before coming in, except in an emergency."],
  [PiggyBank, "Your deposit", "Back within 14 days of leaving, less any real damage."],
];

export default async function LongStaysPage() {
  const { open, rates, terms, maxMonths } = await loadAbout();
  const month = Number(new Date().toLocaleDateString("en-US", { timeZone: "Africa/Dar_es_Salaam", month: "numeric" })) - 1;

  const questions: [string, string][] = [
    ["What do I need?", "To be 18 or older, one valid document and a selfie holding it. A passport from any country works, and so does a national ID from Tanzania, Kenya, Uganda, Rwanda or Burundi, or a Tanzania residence permit. We check it once."],
    ["Who visits the home?", "A NoLSAF partner visits and photographs it before anyone can reserve it, and again every 12 months."],
    ["How long can I stay?", `From ${terms[0]} to ${maxMonths} months. Some landlords ask for at least 6 or 12.`],
    ["Is there a deposit?", "Each landlord decides: none, half a month, one or two months of rent, or a fixed TZS amount. You see the amount before reserving and pay it to the landlord on move-in day, after walking through the home."],
    ["Are bills included?", "Every home says which bills are in the rent and which you pay, and whether it is furnished."],
    ["Can I leave early or stay longer?", "To leave, give the notice written in your lease, from 14 to 90 days. To stay, ask from 60 days before the lease ends."],
    ...(rates ? [["What does NoLSAF charge?", `${rates.tenantPercent}% of the rent for your lease, never more than ${ofAMonth(rates.tenantCapMonths)}. You pay it once.`] as [string, string]] : []),
  ];

  return (
    <main className={`header-offset ${css.page}`}>
      <div className="public-container">
        <MonthPlan rates={rates} terms={terms} from={month}>
          <h1>Stay for months, not nights.</h1>
          <p>A real home with a real lease. We hold your first month until you have moved in.</p>
          <div className={css.ways}>
            {open
              ? <Link href={HOMES} className={css.main}>See homes<ArrowRight aria-hidden /></Link>
              : <><span className={css.closed}>Not open for booking yet</span><Link href="/public/properties" className={css.main}>Stays by the night<ArrowRight aria-hidden /></Link></>}
            <Link href="/account/register?role=owner" className={css.side}>I have a home to rent</Link>
          </div>
        </MonthPlan>

        <section aria-labelledby="kinds"><h2 id="kinds">Choose how much you bring</h2><KindLinks open={open} /></section>

        <section aria-labelledby="journey"><h2 id="journey">From choosing to the keys</h2><MoneyJourney /></section>

        <section aria-labelledby="back"><h2 id="back">If plans change after you pay</h2>
          <ul className={css.back}>
            {BACK.map(({ when, back, says }) => <li key={when} data-back={back}><span>{when}</span><i aria-hidden /><b>{says}</b></li>)}
          </ul></section>

        <section aria-labelledby="living"><h2 id="living">While you live there</h2>
          <ul className={css.living}>{LIVING.map(([Icon, name, text]) => <li key={name}><Icon aria-hidden /><b>{name}</b><span>{text}</span></li>)}</ul></section>

        <section aria-labelledby="questions"><h2 id="questions">Good to know</h2>
          <div className={css.questions}>{questions.map(([ask, answer]) => <details key={ask} name="long-stay"><summary>{ask}<ChevronDown aria-hidden /></summary><p>{answer}</p></details>)}</div></section>

        <section id="landlords" aria-labelledby="landlord" className={css.landlord}>
          <div><h2 id="landlord">Have a home to rent?</h2><p>You keep the last word on every tenant.</p>
            <Link href="/account/register?role=owner" className={css.main}>List your home<ArrowRight aria-hidden /></Link></div>
          <ul>
            <li><Camera aria-hidden /><span><b>Free visit and photos</b>We come to the home.</span></li>
            <li><House aria-hidden /><span><b>You set the terms</b>Rent, months, deposit and bills.</span></li>
            <li><PiggyBank aria-hidden /><span><b>{rates ? `${rates.landlordPercent}% once` : "One commission"}</b>{rates ? `Never more than ${ofAMonth(rates.landlordCapMonths)}. ` : ""}Later rent is all yours.</span></li>
          </ul>
        </section>
      </div>
    </main>
  );
}
