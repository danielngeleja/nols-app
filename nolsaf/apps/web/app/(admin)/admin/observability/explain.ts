import type { Problem } from "./model";

/** What happened, why, and what to do. A part we do not know is null, never guessed. */
export type Explained = { title: string; why: string | null; hint: string | null; broke: string };
type Rule = [test: RegExp, broke: string, title: (place: string) => string, why: string, hint: string, localHint?: string];

const RELOAD = "Seen only on localhost. It often happens while a file is being saved. Reload the page.";
const BROWSER: Rule[] = [
  [/chunkloaderror|loading (css )?chunk|dynamically imported module|importing a module script/i, "File not found", (at) => `${at} could not load one of its files`,
    "It happens when NoLSAF is updated while the page is open, or when the connection drops.", "A reload fixes it. Look deeper only if new people keep meeting it.", RELOAD],
  [/syntaxerror|unexpected (token|end of)|invalid or unexpected/i, "Broken file", (at) => `${at} could not open`,
    "Part of the page arrived broken, so the browser could not read it.", "Open the page yourself. If it breaks for you too, check the last release.", RELOAD],
  [/failed to fetch|networkerror|network error|load failed/i, "No connection", (at) => `${at} lost its connection`,
    "The page asked NoLSAF for something and no answer came back.", "One person: usually their internet. Many people: check the API."],
  [/hydrat|did not match|server.rendered html|react error #(418|422|423|425)/i, "Two versions", (at) => `${at} did not match itself`,
    "The page sent by the server and the page in the browser were different.", "The browser usually draws it again. A developer should make both the same."],
  [/resizeobserver loop/i, "Size warning", (at) => `${at} gave a small warning`, "The browser was slow to measure a part of the page.", "Harmless. You can mark it as fixed."],
  [/^script error\.?$/i, "Hidden error", (at) => `Another website's script failed on ${at}`, "The browser hides the details of scripts that are not ours.", "Check the map, chat or payment script used on this page."],
  [/(undefined|null)\b.*(propert|read|object|function)|(propert|read|reading).*\b(undefined|null)\b|is (undefined|null)$/i, "Missing information", (at) => `${at} stopped because something was missing`,
    "The page expected information that was not there.", "Send this to the developer. The missing name is in the message."],
  [/is not defined/i, "Missing name", (at) => `${at} stopped with a code mistake`, "The page used a name that does not exist.", "Send this to the developer.", RELOAD],
];
const APP: Rule[] = [
  [/(undefined|null)\b.*(propert|read|object|function)|(propert|read|reading).*\b(undefined|null)\b|is (undefined|null)$|is not a function/i, "Missing information", (at) => `${at} stopped because something was missing`,
    "The screen expected information that was not there.", "Send this to the developer. The fix needs a new app version."],
  [/out of memory|allocation failed/i, "Phone full", (at) => `${at} ran out of memory`, "The phone had no memory left for the screen.", "Often large photos or very long lists. Send this to the developer."],
];
const DATABASE_HINT = "Check that the database is running and still has free connections.";
const SERVER: Rule[] = [
  [/^P2(021|022)\b|does not exist in the current database/, "Database is behind", (at) => `${at} needs a database update`,
    "The code asked for a table or column the database does not have yet.", "A migration is probably waiting. Check the migration status before anything else."],
  [/^(P1\d{3}|P2024)\b/, "Database silent", () => "The database did not answer", "NoLSAF asked the database and got no answer in time.", DATABASE_HINT],
  [/^P2002\b/, "Saved twice", (at) => `${at} tried to save the same record twice`, "The database accepts this record only once.", "Send this to the developer. Nothing was saved twice."],
  [/econnrefused|etimedout|enotfound|econnreset|socket hang up|fetch failed|timed? ?out|did not (answer|respond)/i, "No answer", (at) => `${at} got no answer from another service`,
    "NoLSAF asked another service and it did not answer in time.", "Check that service first."],
];


export function explain(problem: Problem, place: string): Explained {
  const evidence = problem.evidence, message = evidence?.message ?? "";
  const rule = (problem.kind === "browser" ? BROWSER : problem.kind === "app" ? APP : SERVER).find(([test]) => test.test(message) || (evidence?.code != null && test.test(evidence.code)));
  if (rule) {
    const [, broke, title, why, hint, localHint] = rule;
    return { title: title(place), why, hint: (problem.local && localHint) || hint, broke };
  }
  const broke = evidence?.statusCode ? `Error ${evidence.statusCode}` : "Error";
  return { title: problem.kind !== "server" ? `${place} stopped with an error` : `${place} failed`, why: message || null, hint: evidence?.requestId && problem.kind === "server" ? "Search the request id in the server log." : problem.kind === "app" ? "A fix for the phone apps needs a new app version." : null, broke };
}

/** "events/layout.js" out of a long address. */
export const shortFile = (file: string) => file.split(/[?#]/)[0].split(/[\\/]/).filter(Boolean).slice(-2).join("/");
