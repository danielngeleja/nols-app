import { prisma } from "@nolsaf/prisma";

/**
 * Why a payment did not go through, in words a guest can act on. Providers
 * answer in their own language, and sometimes in ours ("not configured"), so
 * nothing they or our set-up say is ever shown as it came.
 */
const WORDS = {
  NO_MONEY: "There was not enough money. Top up, or pay another way.",
  WRONG_PIN: "The PIN was not right. Try again and check it.",
  WRONG_OTP: "The bank code was not right, or it had run out. Get a new one from your bank menu.",
  CANCELLED: "The payment was cancelled before it was approved. You can try again.",
  EXPIRED: "The request ran out of time before it was approved. Send it again and approve it on your phone.",
  OVER_LIMIT: "This is over the limit of your account. Pay another way, or ask your bank or network.",
  WRONG_NUMBER: "This number or account cannot pay. Check it, or use another one.",
  CARD_PROBLEM: "The card cannot be used. Check its number and date, or use another card.",
  DECLINED: "Your bank or network refused it. Ask them, or pay another way.",
  WAY_CLOSED: "This way to pay is not open right now, and nothing was taken. Choose another way, or try again later.",
  SERVICE_DOWN: "The payment service is not answering, and nothing was taken. Try again in a few minutes.",
  OTHER: "Try again, or pay another way.",
} as const;
export type RefusalCode = keyof typeof WORDS;

/** In this order: "card expired" is not a request that ran out, and a wrong OTP is not a wrong PIN. */
const SAID: Array<[RefusalCode, RegExp]> = [
  ["NO_MONEY", /insufficient|not enough|low balance|balance is (low|not)/i],
  ["CARD_PROBLEM", /(expired|invalid|lost|stolen) card|card (has |is )?(expired|invalid|not valid)|card number/i],
  ["WRONG_OTP", /\botp\b|one.?time/i],
  ["WRONG_PIN", /\bpin\b|initiator information/i],
  ["CANCELLED", /cancel|abort/i],
  ["EXPIRED", /time[d]?.?out|expired|no response from (the )?user|cannot be reached/i],
  ["OVER_LIMIT", /limit/i],
  ["WRONG_NUMBER", /(invalid|wrong|unknown).{0,20}(msisdn|phone|number|account|subscriber)|not registered|does not exist/i],
  ["DECLINED", /declin|reject|do not hono|not permitted|refused/i],
];
/** The card networks' own numbers. */
const ISO: Record<string, RefusalCode> = { "51": "NO_MONEY", "54": "CARD_PROBLEM", "14": "CARD_PROBLEM", "41": "CARD_PROBLEM", "43": "CARD_PROBLEM", "55": "WRONG_PIN", "75": "WRONG_PIN", "61": "OVER_LIMIT", "65": "OVER_LIMIT", "05": "DECLINED", "57": "DECLINED", "62": "DECLINED", "17": "CANCELLED", "68": "EXPIRED", "91": "SERVICE_DOWN", "96": "SERVICE_DOWN" };

export function refusalCode(said: unknown, iso?: unknown): RefusalCode {
  const text = typeof said === "string" ? said : "";
  return ISO[String(iso ?? "")] ?? SAID.find(([, pattern]) => pattern.test(text))?.[0] ?? "OTHER";
}

/** For an answer that says no: `res.json({ error, ...notPaid(code) })`. */
export const notPaid = (reason: RefusalCode) => ({ reason, message: WORDS[reason] });
/** The same, from what the provider said. */
export const providerRefused = (said: unknown, iso?: unknown) => notPaid(refusalCode(said, iso));

/** Everything a card checkout needs. Without it the card is not offered at all. */
export const cardReady = () => ["CORAL_UCF_USERNAME", "CORAL_UCF_PASSWORD", "CORAL_UCF_ALIAS", "CORAL_UCF_CALLBACK_URL", "CORAL_UCF_POSTBACK_SUCCESS_URL"].every((key) => Boolean(process.env[key]));

const WAITING_MS = 5 * 60_000;
/**
 * The newest try, if it failed, so a page that waits stops waiting. Silent when
 * a later try is still open, or when it is not clear which of two tries failed:
 * telling someone it failed while the other can still be approved invites a second payment.
 */
export async function lastRefusal(of: { invoiceId: number } | { tourBookingId: number } | { groupBookingId: number }): Promise<{ at: string; reason: RefusalCode; message: string } | null> {
  try {
    const tries = await prisma.paymentEvent.findMany({ where: of, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 6, select: { status: true, createdAt: true, updatedAt: true, rawStatus: true, payload: true } });
    const last = tries[0];
    if (last?.status !== "FAILED" || tries.some((one) => one.status === "SUCCESS")) return null;
    if (tries.filter((one) => one.status === "PENDING" && Date.now() - one.createdAt.getTime() < WAITING_MS).length > 1) return null;
    const kept = (last.payload as { refusal?: unknown } | null)?.refusal;
    return { at: last.updatedAt.toISOString(), ...notPaid(typeof kept === "string" && kept in WORDS ? kept as RefusalCode : refusalCode(last.rawStatus)) };
  } catch (error) {
    console.error("[payments] last refusal not read:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}
