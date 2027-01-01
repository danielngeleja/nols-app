// The printed cost estimate: one A4 page. It is mounted straight under <body> only to be
// printed. The site's own print rule (styles/globals.css) hides everything that is not an
// invoice or a ticket, so this page turns itself visible again, with !important, on purpose.
import { BedDouble, DoorClosed, Globe, Mail, MoonStar, Phone, UsersRound } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import { MONTH, nrmsYear, type NrmsPrice, type nrmsMonth } from "@/lib/nrmsCost";
import css from "./estimate-paper.module.css";

export type Contact = { phone: string; email: string };
type Props = { name: string; price: NrmsPrice; rooms: number; full: number; ours: number; earns: number; share: string; month: ReturnType<typeof nrmsMonth>; contact: Contact; qr: string | null };

const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });
const day = (at: string | Date) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });

export default function EstimatePaper({ name, price, rooms, full, ours, earns, share, month, contact, qr }: Props) {
  const cash = (n: number) => `${price.currency} ${count(n)}`;
  const firstYear = nrmsYear(month.cost, price.freeDays);
  return (
    <div className={css.paper} data-nrms-estimate>
      <style>{"@media print { @page { size: A4 portrait; margin: 0; } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; } body > *:not([data-nrms-estimate]) { display: none !important; } }"}</style>

      <div className={css.top}>
        <p><BrandMark size={34} /><span><b>NRMS</b><small>NoLSAF Rooms Management System</small></span></p>
        <p><b>Cost estimate</b><small>{day(new Date())}</small></p>
      </div>

      <div className={css.hero}>
        <div>
          <small>{name ? "Prepared for" : "Pay as you go"}</small>
          <h1>{name || "Your hotel"}</h1>
          <p><b>{cash(month.cost)}</b><span>for {MONTH} days</span></p>
        </div>
        <dl>
          <div><dt>{share}%</dt><dd>of the {cash(month.sold * earns)} your rooms would earn</dd></div>
          <div><dt>{cash(firstYear)}</dt><dd>your first year{price.freeDays ? `, with ${price.freeDays} days free` : ""}</dd></div>
          <div><dt>{cash(nrmsYear(month.cost))}</dt><dd>each year after</dd></div>
        </dl>
      </div>

      <h2>How it is counted</h2>
      <ol className={css.road}>
        <li><i><BedDouble /></i><b>{count(rooms * MONTH)}</b><span>room nights</span><small>{count(rooms)} {rooms === 1 ? "room" : "rooms"}, {MONTH} days</small></li>
        <li><i><DoorClosed /></i><b>{count(month.empty)}</b><span>stay empty</span><small>{cash(0)}</small></li>
        <li data-kind="ours"><i><BrandMark size={22} /></i><b>{count(month.ours)}</b><span>from NoLSAF</span><small>{cash(0)}</small></li>
        <li data-kind="paid"><i><UsersRound /></i><b>{count(month.paid)}</b><span>from elsewhere</span><small>{cash(price.roomNight)} each</small></li>
        <li data-kind="total"><i><MoonStar /></i><b>{cash(month.cost)}</b><span>to pay</span><small>no monthly fee</small></li>
      </ol>

      <h2>The month, day by day</h2>
      <div className={css.bars}>
        {month.days.map((one, i) => <div key={i}><p><u style={{ flexGrow: one.empty }} /><u data-kind="paid" style={{ flexGrow: one.paid }} /><u data-kind="ours" style={{ flexGrow: one.ours }} /></p><small>{i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}</small></div>)}
      </div>
      <p className={css.key}><span><i data-kind="paid" />From elsewhere</span><span><i data-kind="ours" />From NoLSAF, nothing to pay</span><span><i />Empty, nothing to pay</span></p>

      <div className={css.pair}>
        <div><h2>Your hotel</h2><dl><div><dt>Rooms</dt><dd>{count(rooms)}</dd></div><div><dt>Slept in, on a usual night</dt><dd>{full}%</dd></div><div><dt>Guests who come from NoLSAF</dt><dd>{ours}%</dd></div><div><dt>What you charge for a room</dt><dd>{cash(earns)}</dd></div></dl></div>
        <div><h2>How you pay</h2><dl><div><dt>One room, one night</dt><dd>{cash(price.roomNight)}</dd></div><div><dt>Monthly fee</dt><dd>None</dd></div><div><dt>Free days to begin</dt><dd>{price.freeDays || "None"}</dd></div><div><dt>A bill opens when you reach</dt><dd>{cash(price.billAt)}</dd></div></dl></div>
      </div>

      <div className={css.foot}>
        <p>An estimate, not a bill: you pay only for nights that really happen. Price approved by NoLSAF, in use since {day(price.since)}. NoLSAF bookings keep their normal commission, which is not counted here.</p>
        <div className={css.reach}>
          <ul>
            <li><i><Phone /></i><span><small>Call us</small><b>{contact.phone}</b></span></li>
            <li><i><Mail /></i><span><small>Write to us</small><b><a href={`mailto:${contact.email}`}>{contact.email}</a></b></span></li>
            <li><i><Globe /></i><span><small>Visit us</small><b><a href="https://www.nolsaf.com">www.nolsaf.com</a></b></span></li>
          </ul>
          {qr ? <p><svg viewBox={`0 0 ${qr.split(",")[0]} ${qr.split(",")[0]}`} shapeRendering="crispEdges"><path d={qr.slice(qr.indexOf(",") + 1)} fill="#0b2b26" /></svg><small>Scan to start</small></p> : null}
        </div>
      </div>
    </div>
  );
}
