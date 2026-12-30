/** The listing an owner just sent for approval, carried from the wizard to Awaiting approval without an id in the address. */
export type SentListing = { id: number; note: string };
const KEY = "nolsaf.sentListing";

export function rememberSentListing(sent: SentListing) {
  try { sessionStorage.setItem(KEY, JSON.stringify(sent)); } catch { /* The page still opens, only without the mark. */ }
}

/** Read once: a refresh shows the page as usual. */
export function takeSentListing(): SentListing | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const sent = raw ? JSON.parse(raw) : null;
    return Number.isInteger(sent?.id) ? { id: sent.id, note: typeof sent.note === "string" ? sent.note : "" } : null;
  } catch {
    return null;
  }
}
