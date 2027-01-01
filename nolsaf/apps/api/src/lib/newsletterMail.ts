import { prisma } from "@nolsaf/prisma";
import { sendMail } from "./mailer.js";
import { proButton, proEmail } from "./emailBase.js";
import { esc } from "./proEmailParts.js";
import { CONFIRM_TOKEN_TTL_MS, NEWSLETTER_STATUS, hashToken, newToken } from "./newsletter.js";

const db = prisma as any;

export function newsletterOrigin(): string {
  const raw = process.env.FRONTEND_URL || process.env.WEB_ORIGIN || process.env.APP_ORIGIN || "https://www.nolsaf.com";
  return String(raw).split(",")[0].trim().replace(/\/+$/, "");
}

/** The link every newsletter must carry. It opens a page with a button; opening it changes nothing. */
export const unsubscribeUrl = (token: string): string => `${newsletterOrigin()}/api/public/newsletter/unsubscribe?token=${token}`;

/** The NoLSAF pages a newsletter's button can open. */
export const ISSUE_BUTTONS = {
  UPDATES: { label: "Read more on NoLSAF", path: "/updates" },
  STAYS: { label: "Find a stay", path: "/public/properties" },
  TOURS: { label: "See the tours", path: "/public/tour-packages" },
} as const;
export type IssueButton = keyof typeof ISSUE_BUTTONS;
export type IssueText = { subject: string; body: string; photoUrl: string | null; button: string | null };

/** A width and a format every email program shows. */
const emailPhoto = (url: string): string => url.replace("/image/upload/", "/image/upload/f_jpg,q_auto,c_limit,w_1072/");

export function issueEmail(issue: IssueText, unsubscribeToken: string): string {
  const button = ISSUE_BUTTONS[issue.button as IssueButton];
  const paragraphs = issue.body.trim().split(/\n\s*\n/).map((part) => `<p style="margin:0 0 16px;">${esc(part.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  const photo = issue.photoUrl ? `<img src="${esc(emailPhoto(issue.photoUrl))}" alt="" width="536" style="display:block;width:100%;height:auto;margin:0 0 20px;border-radius:10px;">` : "";
  return proEmail(esc(issue.subject), `${photo}${paragraphs}${button ? proButton(`${newsletterOrigin()}${button.path}`, button.label) : ""}`,
    `You asked for NoLSAF updates at this address. <a href="${unsubscribeUrl(unsubscribeToken)}" style="color:#b8e0d6;">Unsubscribe</a>`);
}

export const sendIssue = (email: string, issue: IssueText, unsubscribeToken: string) =>
  sendMail(email, issue.subject, issueEmail(issue, unsubscribeToken), undefined, {
    sensitiveContent: true,
    headers: { "List-Unsubscribe": `<${unsubscribeUrl(unsubscribeToken)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  });

/**
 * Saves the signup with a fresh link and sends it. False when the email did not
 * leave: the signup stays, and the person may ask again at once.
 */
export async function sendConfirmation(email: string, existingId: number | null, now = new Date()): Promise<boolean> {
  const token = newToken();
  const fields = { confirmTokenHash: hashToken(token), confirmTokenExpiresAt: new Date(now.getTime() + CONFIRM_TOKEN_TTL_MS), lastConfirmationSentAt: now };
  // Signing up again after leaving goes back to PENDING until it is confirmed again.
  if (existingId) await db.newsletterSubscriber.update({ where: { id: existingId }, data: { ...fields, status: NEWSLETTER_STATUS.PENDING } });
  else await db.newsletterSubscriber.create({ data: { email, source: "footer", unsubscribeToken: newToken(), ...fields } });

  // The web app proxies /api/* to this API, so links stay on the nolsaf.com domain.
  const html = proEmail(
    "Confirm your NoLSAF updates",
    `<p style="margin:0 0 16px;">Someone, hopefully you, asked to receive NoLSAF travel updates at this address: new stays, destinations and features, about once a month.</p>
     <p style="margin:0 0 22px;">Confirm to start receiving them. The link is valid for 48 hours.</p>
     ${proButton(`${newsletterOrigin()}/api/public/newsletter/confirm?token=${token}`, "Confirm my email")}
     <p style="margin:22px 0 0;font-size:13px;color:#6b7280;">Didn't ask for this? Ignore this email and you won't hear from us.</p>`,
    "You are receiving this email because this address was given in the newsletter form on nolsaf.com.",
  );
  try {
    await sendMail(email, "Confirm your NoLSAF updates", html, undefined, { sensitiveContent: true });
    return true;
  } catch (error) {
    console.error("newsletter.confirmation.send_failed", error);
    await db.newsletterSubscriber.updateMany({ where: { email }, data: { lastConfirmationSentAt: null } });
    return false;
  }
}
