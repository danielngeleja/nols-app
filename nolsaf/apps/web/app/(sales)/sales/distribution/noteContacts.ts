const NUMBER_WORDS: Record<string, string> = {
  zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16", seventeen: "17", eighteen: "18", nineteen: "19",
  twenty: "2", thirty: "3", forty: "4", fifty: "5", sixty: "6", seventy: "7", eighty: "8", ninety: "9", hundred: "", thousand: "",
  sifuri: "0", sufuri: "0", ziro: "0", moja: "1", mbili: "2", tatu: "3", nne: "4", tano: "5", sita: "6", saba: "7", nane: "8", tisa: "9",
  kumi: "1", ishirini: "2", thelathini: "3", arobaini: "4", hamsini: "5", sitini: "6", sabini: "7", themanini: "8", tisini: "9", mia: "", elfu: "",
};
const WORD = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join("|");
const JOINED = new RegExp(`^(?:${WORD})+$`);

/**
 * Number words in English and Swahili turned into digits ("zero seven one two",
 * "sifuri saba moja mbili", "double five"), so a phone number spelled out is
 * found like a typed one. Digits a person typed keep their own separators, so
 * prices and years are not run together. Tens count one digit: this only finds
 * long numbers, it does not read them.
 */
export function spelledDigits(text: string): string {
  let out = "";
  let end = 0;
  let last: "word" | "digits" | null = null;
  let times = 1;
  const parts = text.toLowerCase().matchAll(/[a-z]+|\d+/g);
  for (const part of parts) {
    const token = part[0];
    const gap = text.slice(end, part.index);
    const word = JOINED.test(token);
    // "kumi na mbili", "twenty and one", "double seven": part of the same number.
    if (last === "word" && (token === "na" || token === "and")) { end = part.index! + token.length; continue; }
    if (token === "double" || token === "triple") { times = token === "double" ? 2 : 3; end = part.index! + token.length; if (!last) out += gap; continue; }
    if (!word && !/^\d+$/.test(token)) { out += `${gap}${token}`; last = null; times = 1; end = part.index! + token.length; continue; }
    const digits = word ? token.replace(new RegExp(WORD, "g"), (w) => NUMBER_WORDS[w]) : token;
    // Between a spelled number and its neighbour, only spaces and punctuation: one number.
    out += `${last && (word || last === "word") ? "" : gap}${digits.repeat(times)}`;
    last = word ? "word" : "digits";
    times = 1;
    end = part.index! + token.length;
  }
  return out + text.slice(end);
}

const MAILBOX = /(?:\b|at)(g[\s._-]*mail|hotmail|yahoo|icloud|proton[\s._-]*mail)(?=\b|dot)/i;
const SPELLED_DOT = /(dot|nukta|doti)[\s()[\]{}._-]*(com|co|tz|net|org|me|ly|link)\b|\.\s+com\b/i;

/**
 * An email or link written in words: "asha at gmail dot com", "asha (at)
 * example", "asha kwenye example nukta com". A mailbox name is enough, because
 * "my gmail is asha.m" gives the address away. "outlook" is an ordinary word,
 * so it counts only with its "dot com".
 */
export function spelledContact(note: string): "email" | "link" | null {
  if (MAILBOX.test(note) || /[([{]\s*at\s*[)\]}]/i.test(note)) return "email";
  if (!SPELLED_DOT.test(note)) return null;
  return /\b(at|kwenye)\s+\S+?[\s()[\]{}._-]*(dot|nukta|doti|\.)/i.test(note) ? "email" : "link";
}

/**
 * What a public welcome note may not carry, named so the page can say it while
 * the partner types. Same rule as checkCollectionNote in the API
 * (lib/salesDistribution.ts), which has the final word.
 */
export function contactsInNote(input: string): string[] {
  const note = input.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  const email = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
  const rest = note.replace(new RegExp(email, "gi"), " ");
  const found: string[] = [];
  if (/\d{7,}/.test(spelledDigits(note).replace(/[\s().+-]/g, ""))) found.push("phone number");
  const spelled = spelledContact(rest);
  if (email.test(note) || spelled === "email") found.push("email");
  if (/@/.test(rest)) found.push("handle");
  if (/https?:|www\.|\.(com|co|tz|net|org|me|ly|link)\b/i.test(rest) || spelled === "link") found.push("link");
  return found;
}
