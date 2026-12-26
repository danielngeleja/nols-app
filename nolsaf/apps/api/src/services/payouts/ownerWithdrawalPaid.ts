/** Tells the owner their withdrawal was paid: a notice in the app, and an email. */
import { prisma } from "@nolsaf/prisma";
import type { Disbursement } from "@prisma/client";
import { proButton, proEmail, proNoteCard, proReferenceCard } from "../../lib/emailBase.js";
import { esc } from "../../lib/proEmailParts.js";
import { sendMail } from "../../lib/mailer.js";
import { notifyOwner } from "../../lib/notifications.js";

const NAMES: Record<string, string> = {
  vodacom: "M-Pesa", mpesa: "M-Pesa", airtel: "Airtel Money", yas: "Mixx by Yas", tigo: "Mixx by Yas",
  halotel: "HaloPesa", halopesa: "HaloPesa", azampesa: "AzamPesa",
};

/** "vodacom ***846" becomes "M-Pesa ***846". */
export function readableDestination(masked: string): string {
  const [provider, ...rest] = masked.split(" ");
  return [NAMES[provider.toLowerCase()] ?? provider, ...rest].join(" ");
}

const eat = (at: Date) => `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Dar_es_Salaam" }).format(at)} EAT`;

export async function notifyOwnerWithdrawalPaid(transfer: Pick<Disbursement, "sourceType" | "sourceId" | "amount" | "paidAt">): Promise<void> {
  if (transfer.sourceType !== "OWNER_WITHDRAWAL") return;
  const withdrawal = await prisma.payoutWithdrawalChallenge.findUnique({
    where: { id: transfer.sourceId },
    select: { userId: true, destinationMasked: true, user: { select: { name: true, fullName: true, email: true } } },
  });
  if (!withdrawal) return;
  const amountText = `TZS ${Math.round(Number(transfer.amount)).toLocaleString("en-US")}`;
  const destination = readableDestination(withdrawal.destinationMasked);
  const paidAt = eat(transfer.paidAt ?? new Date());
  await notifyOwner(withdrawal.userId, "owner_payout_withdrawal_paid", { amountText, destination, paidAt, href: "/owner/payouts/history" });

  const { email } = withdrawal.user;
  if (!email) return;
  const name = (withdrawal.user.fullName || withdrawal.user.name || "").trim();
  const web = (process.env.WEB_ORIGIN || "https://www.nolsaf.com").replace(/\/+$/, "");
  await sendMail(email, `${amountText} sent to your account`, proEmail("Your money has been sent", `
    <p style="margin:0 0 16px;color:#374151;line-height:1.7;">${name ? `Hello ${esc(name)}, your` : "Your"} NoLSAF withdrawal is complete.</p>
    ${proReferenceCard("Sent to you", amountText, `${esc(destination)}, ${paidAt}`, "#02665e", "#eaf7f4")}
    <div style="height:16px;font-size:0;line-height:0;">&nbsp;</div>
    ${proButton(`${web}/owner/payouts/history`, "See my payouts")}
    ${proNoteCard("#92400e", "Not you?", "If you did not ask for this withdrawal, contact NoLSAF support now and change your password.", "#fdf2ea")}
  `), undefined, { replyTo: "support@nolsaf.com" });
}
