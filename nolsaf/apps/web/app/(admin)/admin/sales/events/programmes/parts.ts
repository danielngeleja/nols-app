/** The pages of one programme. The side menu is the only way between them, in the order the work happens. */
export const PROGRAMMES = "/admin/sales/events/programmes";
const PARTS = ["owners", "sponsors", "entries", "money", "result", "community", "route", "setup", "meeting"] as const;
export type Part = (typeof PARTS)[number];
export const isPart = (text: string): text is Part => (PARTS as readonly string[]).includes(text);
export const partOf = (pathname: string): Part => { const last = pathname.split("/").filter(Boolean).pop() ?? ""; return isPart(last) ? last : "owners"; };
export const PROGRAMME_PAGES = [
  { href: PROGRAMMES, label: "Overview" },
  { href: `${PROGRAMMES}/owners`, label: "Owners" },
  { href: `${PROGRAMMES}/setup`, label: "Set up" },
  { href: `${PROGRAMMES}/meeting`, label: "For the meeting" },
  { href: `${PROGRAMMES}/sponsors`, label: "Sponsors" },
  { href: `${PROGRAMMES}/route`, label: "Route" },
  { href: `${PROGRAMMES}/entries`, label: "Entries" },
  { href: `${PROGRAMMES}/money`, label: "Money" },
  { href: `${PROGRAMMES}/result`, label: "Results" },
  { href: `${PROGRAMMES}/community`, label: "Community" },
  { href: `${PROGRAMMES}/reports`, label: "Reports" },
];

const KEPT = "admin-programme-open";
/** The programme last opened, so another page of the menu shows the same one. */
export const keptProgramme = () => { try { return localStorage.getItem(KEPT) ?? undefined; } catch { return undefined; } };
export const keepProgramme = (key: string) => { try { localStorage.setItem(KEPT, key); } catch { /* Storage blocked: the newest one opens. */ } };
