"use client";

// What owners fear, answered plainly. Every line was checked on 2027-01-01; change the system or
// the policy and the words here must change too:
// - internet: only stock counts (stock/counts/[countId]) and service cases (controls) wait on the device
// - numbers: nrmsStaffRoles + nrmsPropertyAccess; NoLSAF admins do see NRMS records (admin.nrms*.ts)
// - late bill: nrmsDunning + NrmsBillingBlockModal, only NEW outside stays pause; prices: NRMS policy 7.5
// - stopping: NRMS policy 8.4 and 8.5, nrmsRetention.ts. There is no stop button for the owner yet.
import { useState } from "react";
import { Ban, BedDouble, BellRing, Check, CircleAlert, ClipboardCheck, CloudOff, Clock3, DoorOpen, FileDown, Hand, Headset, Hotel, MonitorSmartphone, QrCode, ReceiptText, ShieldCheck, Smartphone, Tag, UserRound, UsersRound, UtensilsCrossed, WalletCards, Wifi, Wrench, type LucideIcon } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import css from "./owners-ask.module.css";

type Kind = "yes" | "wait" | "some" | "no";
type Line = { Icon: LucideIcon | "mark"; what: string; then: string; kind: Kind };
const ASKED: Array<{ Icon: LucideIcon; asks: string; short: string; lines: Line[] }> = [
  { Icon: CloudOff, asks: "What if the internet goes off?", short: "You need internet, but mobile data is enough.", lines: [
    { Icon: Smartphone, what: "Hotel internet is down", then: "Open NRMS on a phone with data", kind: "yes" },
    { Icon: ClipboardCheck, what: "Counting the store", then: "Kept on the phone, sent when it returns", kind: "yes" },
    { Icon: Wrench, what: "Reporting a broken thing", then: "Kept on the phone, sent when it returns", kind: "yes" },
    { Icon: BedDouble, what: "Bookings, orders and money", then: "Wait until you are connected", kind: "wait" },
  ] },
  { Icon: UsersRound, asks: "Who can see my hotel's numbers?", short: "You, and the people you choose.", lines: [
    { Icon: UserRound, what: "You", then: "Everything", kind: "yes" },
    { Icon: ShieldCheck, what: "Your manager", then: "The daily work and its money", kind: "yes" },
    { Icon: UtensilsCrossed, what: "Reception, bar, kitchen, store", then: "Only their own part", kind: "yes" },
    { Icon: Headset, what: "NoLSAF's team", then: "To help you, or to check a bill", kind: "some" },
    { Icon: Hotel, what: "Another hotel", then: "Never", kind: "no" },
  ] },
  { Icon: WalletCards, asks: "Does NoLSAF hold my money?", short: "No. What guests pay at your hotel is yours at once.", lines: [
    { Icon: DoorOpen, what: "Walk-in and phone guests", then: "They pay you. NRMS writes it down", kind: "yes" },
    { Icon: UtensilsCrossed, what: "Bar and restaurant", then: "They pay you. NRMS writes it down", kind: "yes" },
    { Icon: "mark", what: "Guests who booked on NoLSAF", then: "Paid out to you, the same as today", kind: "yes" },
  ] },
  { Icon: MonitorSmartphone, asks: "What must I buy, and who teaches us?", short: "Nothing new to buy. Start with the phone you have.", lines: [
    { Icon: Wifi, what: "Phone, tablet or computer", then: "It opens like a web page", kind: "yes" },
    { Icon: QrCode, what: "Codes for rooms and tables", then: "You print them yourself", kind: "yes" },
    { Icon: UsersRound, what: "Each worker", then: "Learns only their own screens", kind: "yes" },
    { Icon: Hand, what: "A guide, and a free visit", then: "We show you at your hotel", kind: "yes" },
  ] },
  { Icon: ReceiptText, asks: "What if I pay the bill late?", short: "Your hotel keeps working while you settle it.", lines: [
    { Icon: BellRing, what: "Before the limit", then: "You are reminded, then warned", kind: "yes" },
    { Icon: DoorOpen, what: "Guests already booked", then: "Check in, eat and leave as normal", kind: "yes" },
    { Icon: Clock3, what: "New outside bookings", then: "Wait until the bill is paid", kind: "wait" },
    { Icon: Tag, what: "Your price", then: "Stays as agreed. If it changes, you are told", kind: "yes" },
  ] },
  { Icon: DoorOpen, asks: "Can I stop, and keep my records?", short: "Yes. Tell us, and take your records with you.", lines: [
    { Icon: FileDown, what: "First, save your reports", then: "PDF and Excel", kind: "yes" },
    { Icon: ReceiptText, what: "What you pay", then: "Only nights already used", kind: "yes" },
    { Icon: UserRound, what: "Your guests' names and phones", then: "Erased after 24 months", kind: "yes" },
    { Icon: Tag, what: "A fee for leaving", then: "None", kind: "yes" },
  ] },
];
const MARK: Record<Kind, LucideIcon> = { yes: Check, wait: Clock3, some: CircleAlert, no: Ban };

export default function OwnersAsk() {
  const [open, setOpen] = useState(0);
  return (
    <ul className={css.ask}>
      {ASKED.map(({ Icon, asks, short, lines }, i) => (
        <li key={asks}>
          <h3><button type="button" aria-expanded={i === open} aria-controls={`nrms-ask-${i}`} onClick={() => setOpen(i)}><span><Icon size={20} aria-hidden /></span>{asks}<i aria-hidden /></button></h3>
          <div id={`nrms-ask-${i}`} className={css.answer} hidden={i !== open}>
            <p>{short}</p>
            <dl>
              {lines.map((line) => {
                const Mark = MARK[line.kind];
                return <div key={line.what} data-kind={line.kind}><span>{line.Icon === "mark" ? <BrandMark size={22} /> : <line.Icon size={20} aria-hidden />}</span><dt>{line.what}</dt><dd><Mark size={16} aria-hidden />{line.then}</dd></div>;
              })}
            </dl>
          </div>
        </li>
      ))}
    </ul>
  );
}
