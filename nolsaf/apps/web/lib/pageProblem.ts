/** missing: there is no such record. closed: it is not for this person. offline: it could not be read. */
export type ProblemKind = "missing" | "closed" | "offline";

const answerOf = (cause: unknown) => (cause as { response?: { status?: number; data?: { error?: unknown; message?: unknown } } } | null | undefined)?.response;

export function problemKind(cause: unknown): ProblemKind {
  // No error and no record: the server answered that there is nothing.
  if (cause === null || cause === undefined) return "missing";
  const status = Number(answerOf(cause)?.status ?? 0);
  return [400, 404, 410].includes(status) ? "missing" : status === 401 || status === 403 ? "closed" : "offline";
}

/** Words that only repeat "it did not open", or a code meant for machines. */
const SAYS_NOTHING = /^(failed|unable|error|request failed|network error|http \d|could not (load|open)|internal server|not ?found|\w+ not found\.?$|invalid id|[a-z]+(_[a-z]+)+$)|could not be (loaded|read)|status code \d/i;

/** What the server said, when it helps the reader. */
export function problemNote(cause: unknown, note?: string | null): string | null {
  const answer = answerOf(cause);
  const said = note ?? (Number(answer?.status ?? 0) < 500 ? answer?.data?.error ?? answer?.data?.message : null);
  const words = typeof said === "string" ? said.trim() : "";
  return words && words.length <= 220 && !SAYS_NOTHING.test(words) ? words : null;
}
