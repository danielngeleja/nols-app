import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import { prisma } from "@nolsaf/prisma";
import { LOGIN_DEVICE_COOKIE, ensureLoginDeviceCookie, readLoginDeviceId } from "./loginDevice.js";

/**
 * Who made a NoLScope estimate, without naming anybody: a keyed digest of the
 * browser's own random number (the cookie sign-in already uses). It tells one
 * person's five estimates from five people, and lets an estimate made before
 * signing in join the account afterwards.
 */
const KEEP_DAYS = 90;

const digest = (deviceId: string) => {
  const secret = process.env.JWT_SECRET;
  return secret ? createHmac("sha256", secret).update(`nolscope-visitor|${deviceId}`).digest("hex").slice(0, 24) : null;
};

/** The phone app sends this header and keeps no cookies. */
export const isPhoneApp = (req: Request) => String(req.headers["x-nolsaf-client"] ?? "").toUpperCase() === "TRAVELLER_APP";

export function estimateVisitor(req: Request, res: Response): string | null {
  if (isPhoneApp(req)) return null;
  try { return digest(ensureLoginDeviceCookie(req, res)); } catch { return null; }
}

/** The country the request came from, when the network in front of us says so. Never an address. */
export function requestCountry(req: Pick<Request, "headers">): string | null {
  const said = String(req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || req.headers["x-country-code"] || "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(said) && said !== "XX" && said !== "T1" ? said : null;
}

/** On sign-in, this browser's own estimates join the account. */
export async function claimEstimates(req: Request, userId: number): Promise<void> {
  if (!String(req.headers.cookie ?? "").includes(LOGIN_DEVICE_COOKIE)) return;
  const device = readLoginDeviceId(req.headers.cookie), visitor = device && digest(device);
  if (!visitor) return;
  await prisma.tripEstimate.updateMany({ where: { sessionId: visitor, userId: null, createdAt: { gte: new Date(Date.now() - KEEP_DAYS * 86_400_000) } }, data: { userId } });
}
