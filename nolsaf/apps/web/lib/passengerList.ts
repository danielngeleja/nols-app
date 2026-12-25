/**
 * A guest's list of people, pasted from a spreadsheet or read from a CSV file.
 *
 * The file is a stranger's: it is read as plain text in the guest's own browser, never opened as a workbook and
 * never uploaded. Only the columns below are kept, each cleaned and cut to length. The server cleans them again.
 */
export type Passenger = { firstname: string; lastname: string; phone?: string; age?: string; gender?: string; nationality?: string };
type Column = keyof Passenger | "fullname";

export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_PEOPLE = 1000;
export const PASSENGER_COLUMNS = ["First name", "Last name", "Phone", "Age", "Gender", "Nationality"];
const EXAMPLE = ["Example", "Person", "+255700000000", "29", "F", "Tanzanian"];
export const TEMPLATE_CSV = `${PASSENGER_COLUMNS.join(",")}\n${EXAMPLE.join(",")}\n`;

const COLUMN_NAMES: Record<Column, string[]> = {
  firstname: ["firstname", "first", "givenname", "forename", "jinalakwanza"],
  lastname: ["lastname", "last", "surname", "familyname", "jinalamwisho", "ukoo"],
  fullname: ["name", "fullname", "guest", "guestname", "passenger", "passengername", "jina", "jinakamili"],
  phone: ["phone", "phonenumber", "mobile", "mobilenumber", "telephone", "simu", "nambayasimu"],
  age: ["age", "umri"],
  gender: ["gender", "sex", "jinsia"],
  nationality: ["nationality", "country", "uraia"],
};
const ORDER: Column[] = ["firstname", "lastname", "phone", "age", "gender", "nationality"];

// Control characters, zero-width marks and the marks that reverse the reading order of text.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Short plain text: nothing hidden, no tags, and nothing a spreadsheet would run as a formula later. */
export function plainText(value: string, max: number): string {
  return value.replace(HIDDEN, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim()
    .replace(/^[=+\-@\uff1d\uff0b\uff0d\uff20\s]+(?=.)/u, "").slice(0, max).trim();
}

const phoneOf = (value: string) => {
  const phone = value.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  // Excel turns long numbers into 2.557E+11: the digits are gone, so nothing is better than a wrong number.
  return !/e\+?\d/i.test(value) && /^\+?\d{9,15}$/.test(phone) ? phone : "";
};
const ageOf = (value: string) => (/^\d{1,3}$/.test(value.trim()) && Number(value) <= 120 ? String(Number(value)) : "");
const genderOf = (value: string) => {
  const v = value.trim().toLowerCase();
  if (/^(m|male|man|boy|me|mwanaume)$/.test(v)) return "Male";
  if (/^(f|female|woman|girl|ke|mwanamke)$/.test(v)) return "Female";
  return plainText(value, 20);
};

/** Splits comma, semicolon or tab separated text, with quoted cells. Stops at `maxRows`. */
export function splitCells(text: string, maxRows = MAX_PEOPLE + 2): string[][] {
  const first = text.slice(0, 2000).split(/\r?\n/).find((line) => line.trim()) ?? "";
  const count = (ch: string) => first.split(ch).length;
  const sep = ["\t", ";", ","].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endRow = () => { row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") endRow();
    else cell += ch;
  }
  if (rows.length < maxRows) endRow();
  return rows;
}

export type PassengerList = { people: Passenger[]; /** Rows without a name. */ skipped: number; /** Phone numbers that could not be read. */ badPhones: number; tooMany: boolean };

export function parsePassengers(text: string): PassengerList {
  const rows = splitCells(text.slice(0, MAX_FILE_BYTES));
  const head = (rows[0] ?? []).map((cell) => cell.toLowerCase().replace(/[^a-z]/g, ""));
  const named = head.map((h) => (Object.keys(COLUMN_NAMES) as Column[]).find((column) => COLUMN_NAMES[column].includes(h)) ?? null);
  const hasHead = named.some((c) => c === "firstname" || c === "fullname");
  const body = hasHead ? rows.slice(1) : rows;
  const wide = Math.max(0, ...body.slice(0, 20).map((r) => r.filter((c) => c.trim()).length));
  // No headings: one or two columns are a name and a phone, more are the template's own order.
  const plain: (Column | null)[] = wide <= 2 && body.every((r) => !r[1]?.trim() || /\d{5}/.test(r[1])) ? ["fullname", "phone"] : ORDER;
  const columns = hasHead ? named : plain;

  const people: Passenger[] = [];
  let skipped = 0, badPhones = 0;
  for (const row of body) {
    const at = (column: Column) => { const i = columns.indexOf(column); return i < 0 ? "" : (row[i] ?? "").slice(0, 500); };
    if (at("phone") === EXAMPLE[2] && at("firstname") === EXAMPLE[0]) continue;
    let firstname = plainText(at("firstname"), 100), lastname = plainText(at("lastname"), 100);
    if (!firstname && !lastname) {
      const [first = "", ...rest] = plainText(at("fullname").replace(/^\s*\d+[.)]\s*/, ""), 200).split(" ");
      firstname = first.slice(0, 100); lastname = rest.join(" ").slice(0, 100);
    }
    if (!firstname) { firstname = lastname; lastname = ""; }
    if (!/\p{L}/u.test(firstname)) { skipped++; continue; }
    if (people.length === MAX_PEOPLE) return { people, skipped, badPhones, tooMany: true };
    const phone = phoneOf(at("phone"));
    if (!phone && at("phone").trim()) badPhones++;
    const more = { phone, age: ageOf(at("age")), gender: genderOf(at("gender")), nationality: plainText(at("nationality"), 100) };
    people.push({ firstname, lastname: lastname || "-", ...Object.fromEntries(Object.entries(more).filter(([, v]) => v)) });
  }
  return { people, skipped, badPhones, tooMany: false };
}

const EXCEL = "This is an Excel workbook. In Excel, select the names and copy them, then paste them here.";

/** The text of a list file, or an Error whose message is for the guest. The file's first bytes decide, not its name. */
export async function readListFile(file: File, excelHelp = EXCEL): Promise<string> {
  if (file.size === 0) throw new Error("This file is empty.");
  if (/\.(xls|xlsx|xlsm|xlsb|ods|numbers)$/i.test(file.name)) throw new Error(excelHelp);
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is too large for a list of names. Use a CSV under 500 KB, or paste the names.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0x50, 0x4b) || starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Error(excelHelp);
  const wide = starts(0xff, 0xfe) ? "utf-16le" : starts(0xfe, 0xff) ? "utf-16be" : null;
  if (!/\.(csv|tsv|txt)$/i.test(file.name) || (!wide && bytes.includes(0)) || starts(0x25, 0x50, 0x44, 0x46)) throw new Error("We can only read a CSV file. You can also copy the names and paste them.");
  if (wide) return new TextDecoder(wide).decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

export const passengerName = (p: Passenger) => [p.firstname, p.lastname].filter((v) => v && v !== "-").join(" ");
