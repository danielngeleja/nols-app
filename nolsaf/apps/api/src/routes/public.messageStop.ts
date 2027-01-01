// The page behind "Acha/Stop" in an offer SMS. Opening the link changes
// nothing (phones open links by themselves); only the button does. It never says whose it is.
//
//   GET  /api/public/message-stop/:code   { stopped }
//   POST /api/public/message-stop/:code   { stop: true | false }

import { Router, type RequestHandler } from "express";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { limitMessageStop } from "../middleware/rateLimit.js";
import { mergeNotificationPrefs } from "../lib/notificationPrefs.js";
import { STOP_CODE } from "../lib/userMessages.js";

const router = Router();

async function personOf(code: unknown) {
  if (typeof code !== "string" || !STOP_CODE.test(code)) return null;
  const row = await prisma.userMessageRecipient.findUnique({ where: { stopCode: code }, select: { userId: true } });
  return row ? prisma.user.findFirst({ where: { id: row.userId, deletedAt: null }, select: { id: true, notificationPrefs: true } }) : null;
}

const look: RequestHandler = async (req, res) => {
  try {
    const person = await personOf(req.params.code);
    if (!person) return void res.status(404).json({ error: "This link is not right." });
    res.set("Cache-Control", "no-store").json({ stopped: !mergeNotificationPrefs(person.notificationPrefs).greetings });
  } catch {
    res.status(503).json({ error: "Please try again." });
  }
};

const choose: RequestHandler = async (req, res) => {
  try {
    const body = z.object({ stop: z.boolean() }).strict().safeParse(req.body), person = body.success ? await personOf(req.params.code) : null;
    if (!body.success || !person) return void res.status(404).json({ error: "This link is not right." });
    const now = mergeNotificationPrefs(person.notificationPrefs);
    // Stopping ends offers too. Coming back turns on greetings only: offers need a yes in the account.
    await prisma.user.update({ where: { id: person.id }, data: { notificationPrefs: { ...now, ...(body.data.stop ? { greetings: false, promotions: false } : { greetings: true }) } } });
    res.json({ stopped: body.data.stop });
  } catch {
    res.status(503).json({ error: "Please try again." });
  }
};

router.get("/:code", limitMessageStop, look);
router.post("/:code", limitMessageStop, choose);

export default router;
