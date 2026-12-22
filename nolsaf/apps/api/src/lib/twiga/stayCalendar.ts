/*
 * The time of year, as Twiga sees it.
 *
 * Every date Twiga suggests comes from here, worked out from today in East
 * Africa Time, so an example is never a month that has gone and Christmas is
 * offered when Christmas is near.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far ahead a holiday starts being offered. */
const SOON_DAYS = 35;

export type Festive = "christmas" | "newYear" | "holidays" | "easter";
type Range = { checkIn: Date; checkOut: Date };

const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** Easter Sunday (Gregorian, Meeus). */
export function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function rangeIn(festive: Festive, year: number): Range {
  if (festive === "christmas") return { checkIn: utc(year, 11, 24), checkOut: utc(year, 11, 27) };
  if (festive === "newYear") return { checkIn: utc(year, 11, 30), checkOut: utc(year + 1, 0, 2) };
  if (festive === "holidays") return { checkIn: utc(year, 11, 24), checkOut: utc(year + 1, 0, 2) };
  const sunday = easterSunday(year);
  return { checkIn: addDays(sunday, -2), checkOut: addDays(sunday, 1) };
}

/** The next time this holiday comes, starting today when it has already begun. */
export function nextFestive(festive: Festive, today: Date): Range {
  for (let year = today.getUTCFullYear() - 1; ; year++) {
    const { checkIn, checkOut } = rangeIn(festive, year);
    if (checkOut.getTime() > today.getTime()) return { checkIn: checkIn < today ? today : checkIn, checkOut };
  }
}

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  sw: ["Januari", "Februari", "Machi", "Aprili", "Mei", "Juni", "Julai", "Agosti", "Septemba", "Oktoba", "Novemba", "Desemba"],
};
const NAMES = {
  en: { christmas: "Christmas", newYear: "New Year", easter: "Easter" },
  sw: { christmas: "Krismasi", newYear: "Mwaka Mpya", easter: "Pasaka" },
};

/** "24 to 27 December", written so that parseStay reads it back. */
export function spokenRange({ checkIn, checkOut }: Range, lang: "en" | "sw"): string {
  const month = (date: Date) => MONTHS[lang][date.getUTCMonth()];
  const start = checkIn.getUTCMonth() === checkOut.getUTCMonth() ? `${checkIn.getUTCDate()}` : `${checkIn.getUTCDate()} ${month(checkIn)}`;
  return `${start} ${lang === "sw" ? "hadi" : "to"} ${checkOut.getUTCDate()} ${month(checkOut)}`;
}

/** Dates to tap: the holidays that are near, then the everyday ones. */
export function dateChoices(today: Date, lang: "en" | "sw"): string[] {
  const near = (["christmas", "newYear", "easter"] as const)
    .map((festive) => ({ festive, range: nextFestive(festive, today) }))
    .filter(({ range }) => range.checkIn.getTime() - today.getTime() <= SOON_DAYS * DAY_MS)
    .map(({ festive, range }) => `${NAMES[lang][festive]}, ${spokenRange(range, lang)}`);
  const everyday = lang === "sw"
    ? ["Wikendi hii", "Kesho usiku 1", "Ijumaa ijayo usiku 2"]
    : ["This weekend", "Tomorrow for 1 night", "Next Friday for 2 nights"];
  return [...near, ...everyday].slice(0, 4);
}

/** Example dates for a question: a Friday to Monday about two weeks from now. */
export function exampleDates(today: Date, lang: "en" | "sw"): string {
  const friday = addDays(today, 10 + ((5 - addDays(today, 10).getUTCDay() + 7) % 7));
  return spokenRange({ checkIn: friday, checkOut: addDays(friday, 3) }, lang);
}
