import { PROGRAMMES, PROGRAMME_PAGES } from "./programmes/parts";
import { CalendarRange, Compass, Flag, HandHeart, HousePlus, LayoutDashboard, Users } from "lucide-react";

const ROOT = "/admin/sales/events";
/** Event Management, one job to a page. The side menu and the page heading both read this. */
export const EVENT_SECTIONS = [
  { href: ROOT, label: "Overview", title: "Event Management", note: "What is coming, and what needs you", icon: LayoutDashboard },
  { href: `${ROOT}/pages`, label: "Event pages", title: "Event pages", note: "Every event guests can find, and what it brought", icon: CalendarRange },
  // Its card carries its own heading.
  { href: PROGRAMMES, label: "Strategic Programmes", title: "Strategic Programmes", note: "Events run with a sponsor", icon: HandHeart, ownHeading: true, pages: PROGRAMME_PAGES },
  { href: `${ROOT}/places`, label: "Places to sleep", title: "Places to sleep", note: "Ready against the goal, city by city", icon: HousePlus },
  { href: `${ROOT}/groups`, label: "Groups", title: "Groups", note: "People travelling together, and who has answered them", icon: Users },
  { href: `${ROOT}/coming`, label: "Coming next", title: "Coming next", note: "Known events that have no page yet", icon: Compass },
  { href: `${ROOT}/results`, label: "Results", title: "Results", note: "What each finished event brought", icon: Flag },
];
