// The page is long and an owner comes with one worry. They choose it, and go straight to its answer.
import { ArrowDown, BedDouble, CarFront, Inbox, MessageSquareText, Replace, WalletCards, type LucideIcon } from "lucide-react";
import css from "./nrms.module.css";

const WORRIES: Array<{ Icon: LucideIcon; says: string; goes: string; to: string }> = [
  { Icon: Inbox, says: "Too many inboxes", goes: "One reception", to: "nrms-doors" },
  { Icon: BedDouble, says: "News comes late", goes: "One team", to: "nrms-team" },
  { Icon: MessageSquareText, says: "Guests ask what we cook", goes: "A live menu", to: "nrms-menu" },
  { Icon: WalletCards, says: "Cash does not match", goes: "Follow the money", to: "nrms-trail" },
  { Icon: CarFront, says: "I am often away", goes: "Hotel in your hand", to: "nrms-owner" },
  { Icon: Replace, says: "I have a system", goes: "Keep it or move", to: "nrms-have" },
];

export default function FindYours() {
  return (
    <nav className={css.find} aria-labelledby="nrms-find">
      <h2 id="nrms-find">What troubles you most?</h2>
      <ul>{WORRIES.map(({ Icon, says, goes, to }) => <li key={to}><a href={`#${to}`}><i><Icon size={22} aria-hidden /></i><b>{says}</b><small>{goes}<ArrowDown size={14} aria-hidden /></small></a></li>)}</ul>
    </nav>
  );
}
