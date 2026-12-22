import type { Request } from "express";

export const CHAT_COOKIE = "chatbot_session_id";
const OURS = /^anon_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The signed-out visitor's chat, from the cookie we gave this browser.
 *
 * Only ids in the exact form we issue are accepted. Account chats ("user_5")
 * and operator requests live in the same table, so a cookie naming one of those
 * would otherwise let a stranger write to support as that person.
 */
export function chatCookie(req: Pick<Request, "headers">): string | null {
  for (const part of String(req.headers.cookie ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at < 0 || part.slice(0, at).trim() !== CHAT_COOKIE) continue;
    const value = part.slice(at + 1).trim();
    return OURS.test(value) ? value : null;
  }
  return null;
}
