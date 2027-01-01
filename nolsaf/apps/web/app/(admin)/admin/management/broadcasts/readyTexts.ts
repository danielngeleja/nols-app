// Ready greetings for the days Tanzania marks, nearest first. Easter is worked
// out; the Islamic days follow the moon, so their dates are close, not certain.

export type Language = "sw" | "en" | "both";
type Text = { title: string; body: string; sms: string };
export type Ready = { key: string; name: string; /** YYYY-MM-DD, East Africa Time. */ date: string; about: boolean; sw: Text; en: Text };
type Day = { key: string; name: string; on: [month: number, day: number] | "easter" | { moon: [month: number, day: number] }; sw: (year: number) => Text; en: (year: number) => Text };

const same = (title: string, sms: string, more: string): Text => ({ title, sms, body: `${sms} ${more}` });

const DAYS: Day[] = [
  { key: "new-year", name: "New Year", on: [1, 1],
    sw: (year) => same(`Heri ya Mwaka Mpya ${year}`, `NoLSAF inakutakia heri ya Mwaka Mpya ${year}. Asante kwa kuwa pamoja nasi.`, "Uwe mwaka wa afya, amani na safari njema."),
    en: (year) => same(`Happy New Year ${year}`, `NoLSAF wishes you a happy New Year ${year}. Thank you for being with us.`, "May it bring you health, peace and good journeys.") },
  { key: "zanzibar-revolution", name: "Zanzibar Revolution", on: [1, 12],
    sw: () => same("Heri ya Siku ya Mapinduzi", "NoLSAF inakutakia heri ya Siku ya Mapinduzi ya Zanzibar.", "Tuendelee kudumisha amani na umoja wetu."),
    en: () => same("Zanzibar Revolution Day", "NoLSAF wishes you a good Zanzibar Revolution Day.", "May we keep our peace and unity.") },
  { key: "womens-day", name: "Women's Day", on: [3, 8],
    sw: () => same("Heri ya Siku ya Wanawake", "NoLSAF inawatakia wanawake wote heri ya Siku ya Wanawake Duniani.", "Asanteni kwa kazi yenu kubwa kila siku."),
    en: () => same("Happy Women's Day", "NoLSAF wishes all women a happy International Women's Day.", "Thank you for all you do every day.") },
  { key: "ramadan", name: "Ramadan", on: { moon: [9, 1] },
    sw: () => same("Ramadhan Kareem", "NoLSAF inakutakia mfungo mwema wa mwezi mtukufu wa Ramadhani.", "Uwe mwezi wa amani, rehema na baraka."),
    en: () => same("Ramadan Kareem", "NoLSAF wishes you a blessed month of Ramadan.", "May it be a month of peace, mercy and blessings.") },
  { key: "eid-fitr", name: "Eid al-Fitr", on: { moon: [10, 1] },
    sw: () => same("Eid Mubarak", "NoLSAF inakutakia Eid el-Fitr njema wewe na familia yako. Eid Mubarak.", "Iwe sikukuu ya amani, furaha na upendo."),
    en: () => same("Eid Mubarak", "NoLSAF wishes you and your family a happy Eid al-Fitr. Eid Mubarak.", "May the day bring peace, joy and love.") },
  { key: "easter", name: "Easter", on: "easter",
    sw: () => same("Heri ya Pasaka", "NoLSAF inakutakia Pasaka njema wewe na familia yako.", "Iwe sikukuu ya matumaini, amani na furaha."),
    en: () => same("Happy Easter", "NoLSAF wishes you and your family a happy Easter.", "May it bring you hope, peace and joy.") },
  { key: "karume", name: "Karume Day", on: [4, 7],
    sw: () => same("Siku ya Karume", "Leo tunamkumbuka Sheikh Abeid Amani Karume.", "NoLSAF inakutakia siku njema ya kumbukumbu na umoja."),
    en: () => same("Karume Day", "Today we remember Sheikh Abeid Amani Karume.", "NoLSAF wishes you a peaceful day of remembrance and unity.") },
  { key: "union", name: "Union Day", on: [4, 26],
    sw: () => same("Heri ya Siku ya Muungano", "NoLSAF inakutakia heri ya Siku ya Muungano wa Tanzania.", "Umoja wetu ndiyo nguvu yetu."),
    en: () => same("Happy Union Day", "NoLSAF wishes you a happy Union Day.", "Our unity is our strength.") },
  { key: "workers", name: "Workers' Day", on: [5, 1],
    sw: () => same("Heri ya Mei Mosi", "NoLSAF inakutakia heri ya Siku ya Wafanyakazi, Mei Mosi.", "Asante kwa bidii yako kila siku."),
    en: () => same("Happy Workers' Day", "NoLSAF wishes you a happy Workers' Day.", "Thank you for your hard work every day.") },
  { key: "eid-adha", name: "Eid al-Adha", on: { moon: [12, 10] },
    sw: () => same("Eid Mubarak", "NoLSAF inakutakia Eid el-Adha njema wewe na familia yako. Eid Mubarak.", "Iwe sikukuu ya amani, upendo na kushirikiana."),
    en: () => same("Eid Mubarak", "NoLSAF wishes you and your family a happy Eid al-Adha. Eid Mubarak.", "May it be a day of peace, love and sharing.") },
  { key: "saba-saba", name: "Saba Saba", on: [7, 7],
    sw: () => same("Heri ya Saba Saba", "NoLSAF inakutakia heri ya Saba Saba.", "Tunajivunia kufanya kazi pamoja nawe kila siku."),
    en: () => same("Happy Saba Saba", "NoLSAF wishes you a happy Saba Saba.", "We are proud to work with you every day.") },
  { key: "nane-nane", name: "Nane Nane", on: [8, 8],
    sw: () => same("Heri ya Nane Nane", "NoLSAF inakutakia heri ya Nane Nane.", "Asanteni wakulima kwa kulilisha taifa letu."),
    en: () => same("Happy Nane Nane", "NoLSAF wishes you a happy Nane Nane, Farmers' Day.", "Thank you to the farmers who feed our nation.") },
  { key: "maulid", name: "Maulid", on: { moon: [3, 12] },
    sw: () => same("Heri ya Maulid", "NoLSAF inakutakia heri ya Maulid wewe na familia yako.", "Iwe siku ya amani na baraka."),
    en: () => same("Maulid", "NoLSAF wishes you and your family a blessed Maulid.", "May it be a day of peace and blessings.") },
  { key: "tourism", name: "Tourism Day", on: [9, 27],
    sw: () => same("Siku ya Utalii Duniani", "NoLSAF inakutakia heri ya Siku ya Utalii Duniani.", "Asante kwa kuifanya Tanzania iwe nyumbani kwa kila mgeni."),
    en: () => same("World Tourism Day", "NoLSAF wishes you a happy World Tourism Day.", "Thank you for making Tanzania a home for every visitor.") },
  { key: "nyerere", name: "Nyerere Day", on: [10, 14],
    sw: () => same("Siku ya Nyerere", "Leo tunamkumbuka Baba wa Taifa, Mwalimu Julius Kambarage Nyerere.", "NoLSAF inakutakia siku njema ya kumbukumbu, amani na umoja."),
    en: () => same("Nyerere Day", "Today we remember the Father of the Nation, Mwalimu Julius Kambarage Nyerere.", "NoLSAF wishes you a peaceful day of remembrance and unity.") },
  { key: "independence", name: "Independence Day", on: [12, 9],
    sw: () => same("Heri ya Siku ya Uhuru", "NoLSAF inakutakia heri ya Siku ya Uhuru.", "Mungu ibariki Tanzania."),
    en: () => same("Happy Independence Day", "NoLSAF wishes you a happy Independence Day.", "God bless Tanzania.") },
  { key: "christmas", name: "Christmas", on: [12, 25],
    sw: () => same("Heri ya Krismasi", "NoLSAF inakutakia Krismasi njema wewe na familia yako.", "Iwe sikukuu ya amani na furaha."),
    en: () => same("Merry Christmas", "NoLSAF wishes you and your family a merry Christmas.", "May it be full of peace and joy.") },
];

const DAY = 86_400_000;
const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** Easter Sunday in the Gregorian calendar (the Meeus sum). */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return iso(year, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}

/** The next time each Islamic day comes, by the calculated calendar. */
function moonDays(today: string): Map<string, string> {
  const format = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { month: "numeric", day: "numeric", timeZone: "UTC" }), found = new Map<string, string>(), start = Date.parse(today);
  for (let n = 0; n < 356; n += 1) {
    const date = new Date(start + n * DAY), parts = format.formatToParts(date), part = (type: string) => Number(parts.find((one) => one.type === type)?.value);
    const key = `${part("month")}-${part("day")}`;
    if (!found.has(key)) found.set(key, date.toISOString().slice(0, 10));
  }
  return found;
}

/** Every ready text, nearest day first. Today counts as the nearest. */
export function readyTexts(now = new Date()): Ready[] {
  const today = new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10), year = Number(today.slice(0, 4)), moon = moonDays(today);
  const next = (at: (year: number) => string) => (at(year) >= today ? at(year) : at(year + 1));
  return DAYS.flatMap(({ key, name, on, sw, en }) => {
    const date = on === "easter" ? next(easter) : Array.isArray(on) ? next((y) => iso(y, on[0], on[1])) : moon.get(on.moon.join("-"));
    if (!date) return [];
    const of = Number(date.slice(0, 4));
    return [{ key, name, date, about: typeof on === "object" && !Array.isArray(on), sw: sw(of), en: en(of) }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export const dayName = ({ date, about }: Ready, now = new Date()): string => date === new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10) ? "Today"
  : `${about ? "About " : ""}${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;

export const inLanguage = (ready: Ready, language: Language): Text => language !== "both" ? ready[language]
  : { title: ready.sw.title === ready.en.title ? ready.sw.title : `${ready.sw.title} / ${ready.en.title}`, body: `${ready.sw.body}\n\n${ready.en.body}`, sms: `${ready.sw.sms}\n${ready.en.sms}` };
