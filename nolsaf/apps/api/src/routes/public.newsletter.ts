// apps/api/src/routes/public.newsletter.ts
//
// Footer newsletter, double opt-in:
//   POST /api/public/newsletter              { email }  -> sends a confirmation email
//   GET  /api/public/newsletter/confirm?token=...       -> redirects to /newsletter?status=...
//   GET  /api/public/newsletter/unsubscribe?token=...   -> redirects to the page with the button
//   POST /api/public/newsletter/unsubscribe?token=...   -> leaves the list
//
// The POST answers the same way whether the address is new, pending or already
// subscribed, so the endpoint cannot be used to find out who is on the list.

import { Router, type RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { limitMessageStop, limitNewsletterSubscribe } from "../middleware/rateLimit.js";
import { newsletterOrigin, sendConfirmation } from "../lib/newsletterMail.js";
import {
  NEWSLETTER_STATUS,
  hashToken,
  isWellFormedToken,
  normaliseNewsletterEmail,
  shouldSendConfirmation,
} from "../lib/newsletter.js";

const router = Router();
const db = prisma as any;

function statusPage(status: "confirmed" | "unsubscribed" | "invalid" | "unavailable" | "leave"): string {
  return `${newsletterOrigin()}/newsletter?status=${status}`;
}

/** The table ships in a separate migration; answer politely until it exists. */
function isMissingTable(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2021" || error.code === "P2022");
}

const ACCEPTED_MESSAGE = "Almost done. Check your inbox and confirm your email to start receiving updates.";

const subscribe: RequestHandler = async (req, res) => {
  const email = normaliseNewsletterEmail(req.body?.email);
  if (!email) return res.status(400).json({ ok: false, message: "Please enter a valid email address." });

  try {
    const now = new Date();
    const existing = await db.newsletterSubscriber.findUnique({
      where: { email },
      select: { id: true, status: true, lastConfirmationSentAt: true },
    });

    if (!shouldSendConfirmation({ status: existing?.status, lastConfirmationSentAt: existing?.lastConfirmationSentAt, now })) {
      return res.json({ ok: true, message: ACCEPTED_MESSAGE });
    }

    if (!(await sendConfirmation(email, existing?.id ?? null, now))) {
      return res.status(503).json({ ok: false, message: "We could not send the confirmation email. Please try again in a few minutes." });
    }

    return res.json({ ok: true, message: ACCEPTED_MESSAGE });
  } catch (error) {
    if (isMissingTable(error)) {
      return res.status(503).json({ ok: false, message: "Newsletter signups open soon. Please try again later." });
    }
    console.error("newsletter.subscribe.failed", error);
    return res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
  }
};

const confirm: RequestHandler = async (req, res) => {
  const token = req.query.token;
  if (!isWellFormedToken(token)) return res.redirect(302, statusPage("invalid"));
  try {
    const subscriber = await db.newsletterSubscriber.findUnique({
      where: { confirmTokenHash: hashToken(token) },
      select: { id: true, status: true, confirmTokenExpiresAt: true },
    });
    // Mail programs open links to check them, so the person is often the second to
    // open it. The link keeps saying "confirmed"; leaving the list clears it.
    if (subscriber?.status === NEWSLETTER_STATUS.SUBSCRIBED) return res.redirect(302, statusPage("confirmed"));
    if (!subscriber || !subscriber.confirmTokenExpiresAt || subscriber.confirmTokenExpiresAt.getTime() < Date.now()) {
      return res.redirect(302, statusPage("invalid"));
    }
    await db.newsletterSubscriber.update({
      where: { id: subscriber.id },
      data: {
        status: NEWSLETTER_STATUS.SUBSCRIBED,
        confirmedAt: new Date(),
        unsubscribedAt: null,
      },
    });
    return res.redirect(302, statusPage("confirmed"));
  } catch (error) {
    if (isMissingTable(error)) return res.redirect(302, statusPage("unavailable"));
    console.error("newsletter.confirm.failed", error);
    return res.redirect(302, statusPage("invalid"));
  }
};

/** Opening the link only shows the button, or a mail program checking links would unsubscribe people. */
const unsubscribePage: RequestHandler = (req, res) => {
  const token = req.query.token;
  return res.redirect(302, isWellFormedToken(token) ? `${statusPage("leave")}&token=${token}` : statusPage("invalid"));
};

/** The button, and the one-click unsubscribe of mail programs, which post to the same link. */
const unsubscribe: RequestHandler = async (req, res) => {
  const token = req.query.token;
  if (!isWellFormedToken(token)) return res.status(404).json({ ok: false });
  try {
    const result = await db.newsletterSubscriber.updateMany({
      where: { unsubscribeToken: token },
      data: { status: NEWSLETTER_STATUS.UNSUBSCRIBED, unsubscribedAt: new Date(), confirmTokenHash: null, confirmTokenExpiresAt: null },
    });
    return result.count > 0 ? res.json({ ok: true }) : res.status(404).json({ ok: false });
  } catch (error) {
    console.error("newsletter.unsubscribe.failed", error);
    return res.status(503).json({ ok: false });
  }
};

router.post("/", limitNewsletterSubscribe, subscribe);
router.get("/confirm", confirm);
router.get("/unsubscribe", unsubscribePage);
router.post("/unsubscribe", limitMessageStop, unsubscribe);

export default router;
