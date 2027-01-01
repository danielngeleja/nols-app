/** "TSh 180,000". Another currency keeps its code. */
export const payMoney = (amount: number, currency: string) => `${currency === "TZS" ? "TSh" : currency} ${Number(amount || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** "3:07" */
export function clock(seconds: number): string {
  const left = Math.max(0, Math.floor(seconds));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The day in Tanzania, "6 Feb". Empty when the date cannot be read. */
export function payDay(iso?: string | null): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return "";
  const day = new Date(at + 3 * 3_600_000);
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}
/** "6 to 8 Feb", or "30 Jan to 2 Feb". */
export function payDays(from?: string | null, to?: string | null): string {
  const a = payDay(from), b = payDay(to);
  if (!a || !b) return a || b;
  return a.split(" ")[1] === b.split(" ")[1] ? `${a.split(" ")[0]} to ${b}` : `${a} to ${b}`;
}

/** A step of the bank's menu, cut so each code to dial, such as *150*66#, can be touched. */
export const dialParts = (step: string) => step.split(/(\*[\d*]+#)/g).filter(Boolean).map((text) => ({ text, dial: /^\*[\d*]+#$/.test(text) }));

/** "3 hours 20 minutes", for the time left on an offer. */
export function timeLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000)), hours = Math.floor(minutes / 60);
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  return [hours ? `${hours} h` : "", minutes % 60 || !hours ? `${minutes % 60} min` : ""].filter(Boolean).join(" ");
}
