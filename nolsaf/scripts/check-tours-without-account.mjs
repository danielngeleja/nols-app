/**
 * READ ONLY. Finds tours that were paid but belong to no account.
 *
 * Until 2026-12-23 a tour could be booked signed out. It was saved without an owner and nothing linked it
 * later, so the guest could not open the voucher in their account. This only counts and lists them: it
 * sends SELECT statements inside a read-only transaction and prints no name, email or phone number.
 *
 *   node scripts/check-tours-without-account.mjs
 *
 * Database: DATABASE_URL. Through a tunnel with TLS, set DB_TLS_CA (CA file) and DB_TLS_SERVERNAME.
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const digits = (value) => String(value ?? "").replace(/\D/g, "");

/** The ways one number may be saved on an account: +255..., 255..., 0... */
export function phoneForms(value) {
  const all = digits(value);
  if (all.length < 9) return [];
  const local = /^255\d{9}$/.test(all) ? all.slice(3) : /^0\d{9}$/.test(all) ? all.slice(1) : null;
  return local ? [`+255${local}`, `255${local}`, `0${local}`] : [`+${all}`, all];
}

/**
 * Whose tour it looks like. Only a contact the account holder has proved counts as a safe match:
 * anyone can type somebody else's number on a booking.
 */
export function matchOf(byEmail, byPhone) {
  const proved = new Set([...byEmail.filter((u) => u.emailVerifiedAt), ...byPhone.filter((u) => u.phoneVerifiedAt)].map((u) => u.id));
  if (proved.size === 1) return "ONE_ACCOUNT";
  if (proved.size > 1) return "TWO_ACCOUNTS";
  return byEmail.length || byPhone.length ? "NOT_PROVED" : "NO_ACCOUNT";
}

export const TOURS = `SELECT id, bookingCode, status, paymentStatus, startDate, paidAt, guestEmail, guestPhone
  FROM tour_bookings
  WHERE customerId IS NULL AND (paymentStatus = 'PAID' OR paidAt IS NOT NULL)
  ORDER BY startDate, id`;
export const TOTALS = `SELECT COUNT(*) AS paid, SUM(CASE WHEN customerId IS NULL THEN 1 ELSE 0 END) AS ownerless
  FROM tour_bookings WHERE paymentStatus = 'PAID' OR paidAt IS NOT NULL`;
const BY_EMAIL = "SELECT id, emailVerifiedAt, phoneVerifiedAt FROM `user` WHERE LOWER(email) = ?";
const byPhoneSql = (n) => `SELECT id, emailVerifiedAt, phoneVerifiedAt FROM \`user\` WHERE phone IN (${Array(n).fill("?").join(", ")})`;

const OVER = new Set(["CANCELED", "CANCELLED", "REFUNDED"]);
const day = (value) => (value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" }) : "no date");

/** `query(sql, values)` returns rows. Kept apart from the connection so it can be tested. */
export async function check(query, now = new Date()) {
  const [totals] = await query(TOTALS, []);
  const list = [];
  for (const tour of await query(TOURS, [])) {
    const email = String(tour.guestEmail ?? "").trim().toLowerCase(), forms = phoneForms(tour.guestPhone);
    const byEmail = email ? await query(BY_EMAIL, [email]) : [];
    const byPhone = forms.length ? await query(byPhoneSql(forms.length), forms) : [];
    const over = OVER.has(tour.status) || tour.paymentStatus === "REFUNDED";
    const when = over ? "CANCELLED" : tour.startDate && day(tour.startDate) >= day(now) ? "COMING" : "PAST";
    list.push({ tour: tour.bookingCode, paid: day(tour.paidAt), travel: day(tour.startDate), when, account: matchOf(byEmail, byPhone) });
  }
  return { paid: Number(totals?.paid ?? 0), ownerless: Number(totals?.ownerless ?? 0), list };
}

async function main() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const target = new URL(raw.replace(/^mysql2?:/i, "http:"));
  const { DB_TLS_CA: ca, DB_TLS_SERVERNAME: name } = process.env;
  const { default: mysql } = await import("mysql2/promise");
  const { default: net } = await import("node:net");
  const port = Number(target.port || 3306);
  const db = await mysql.createConnection({
    // Through a tunnel the socket goes to this computer, while the certificate must still name the real host.
    host: name || target.hostname, port, database: target.pathname.slice(1), timezone: "Z",
    ...(name ? { stream: () => net.connect(port, target.hostname) } : {}),
    user: decodeURIComponent(target.username), password: decodeURIComponent(target.password),
    ...(ca ? { ssl: { ca: fs.readFileSync(ca), rejectUnauthorized: true, verifyIdentity: true } } : {}),
  });
  try {
    // The database itself refuses any change from here on.
    await db.query("SET SESSION TRANSACTION READ ONLY");
    await db.query("START TRANSACTION READ ONLY");
    const result = await check(async (sql, values) => (await db.query(sql, values))[0]);
    await db.query("ROLLBACK");
    console.log(`Database host: ${name || target.hostname} (read only)\n`);
    console.log(`Paid tours: ${result.paid}\nPaid tours with no account: ${result.ownerless}\n`);
    if (!result.list.length) return console.log("Nothing to fix.");
    console.table(result.list);
    const count = (key, value) => result.list.filter((row) => row[key] === value).length;
    console.log(`Still to travel: ${count("when", "COMING")}   Past: ${count("when", "PAST")}   Cancelled or refunded: ${count("when", "CANCELLED")}`);
    console.log(`ONE_ACCOUNT  ${count("account", "ONE_ACCOUNT")}  one account has proved this email or phone: safe to link`);
    console.log(`TWO_ACCOUNTS ${count("account", "TWO_ACCOUNTS")}  the email and the phone belong to different accounts: ask the guest`);
    console.log(`NOT_PROVED   ${count("account", "NOT_PROVED")}  an account has it but never proved it: ask the guest`);
    console.log(`NO_ACCOUNT   ${count("account", "NO_ACCOUNT")}  the guest never registered: invite them`);
  } finally {
    await db.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(`Check failed: ${error.code || error.message}`); process.exit(1); });
}
