import type { NextFunction, Request, Response } from "express";

/** House rule: no long dashes in anything a visitor reads. "December–February" reads "December to February". */
export function plainDashes(text: string): string {
  if (!/[\u2012-\u2015]/.test(text)) return text;
  return text
    .replace(/(\d)\s*[\u2012-\u2015]\s*(?=[$\d])/g, "$1 to ")
    .replace(/([\p{L}\d])[\u2012-\u2015](?=[\p{L}\d])/gu, "$1 to ")
    .replace(/^\s*[\u2012-\u2015]+\s*|\s*[\u2012-\u2015]+\s*$/g, "")
    .replace(/\s*[\u2012-\u2015]+\s*/g, ", ");
}

/** Saved rates and old saved estimates keep their own wording, so the answer is cleaned as it leaves. */
export function answerWithoutDashes(_req: Request, res: Response, next: NextFunction) {
  const send = res.json.bind(res);
  res.json = (body: unknown) => send(body === undefined ? body : JSON.parse(JSON.stringify(body, (_key, value) => (typeof value === "string" ? plainDashes(value) : value))));
  next();
}
