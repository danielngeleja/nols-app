/** A word by email to the partner who looks for a home: they are rarely in their workspace when it comes. Never who asked. */
import { proEmail } from "./emailBase.js";
import { sendMail } from "./mailer.js";
import { esc, para, signOff } from "./proEmailParts.js";

/** Never fails what it tells about. */
export async function mailHomePartner(db: any, userId: number, { title, body, path, button = "Open the request" }: { title: string; body: string; path: string; button?: string }): Promise<void> {
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, fullName: true, name: true } });
    if (!user?.email) return;
    const first = String(user.fullName || user.name || "").trim().split(/\s+/)[0], web = (process.env.WEB_ORIGIN || "https://www.nolsaf.com").replace(/\/+$/, "");
    await sendMail(user.email, title, proEmail(esc(title), [
      para(`Hello${first ? ` ${esc(first)}` : ""},`),
      para(esc(body)),
      para(`<a href="${esc(web + path)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#02665e;color:#ffffff;text-decoration:none;font-weight:bold;">${esc(button)}</a>`),
      signOff(),
    ].join("")));
  } catch (error: any) { console.warn("[home-request] the partner was not emailed:", error?.message); }
}
