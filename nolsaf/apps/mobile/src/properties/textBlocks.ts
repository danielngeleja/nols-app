const CODES: Array<[RegExp, string]> = [[/&amp;/gi, "&"], [/&#x27;|&#39;/gi, "'"], [/&quot;/gi, '"'], [/&lt;/gi, "<"], [/&gt;/gi, ">"], [/&nbsp;/gi, " "]];

/** Old listings can hold "&amp;amp;#x27;" where the owner wrote an apostrophe. */
function clean(text: string): string {
  let out = text;
  for (let i = 0; i < 6 && out.includes("&"); i++) for (const [code, letter] of CODES) out = out.replace(code, letter);
  return out;
}

/**
 * A description as short blocks to read one at a time, the same as the website
 * (web lib/stayOffer.ts). The owner's own line breaks are kept; a long run of text
 * is parted between sentences, never inside one.
 */
export function textBlocks(text: unknown, most = 180): string[] {
  const blocks: string[] = [];
  for (const line of clean(String(text ?? "")).split(/\n+/)) {
    const words = line.replace(/\s+/g, " ").trim();
    if (!words) continue;
    let block = "";
    for (const sentence of words.replace(/([a-z0-9)]{3}[.!?]["'”’]?) (?=["'“‘]?[A-Z])/g, "$1\n").split("\n")) {
      if (block && block.length + sentence.length > most) { blocks.push(block); block = ""; }
      block = block ? `${block} ${sentence}` : sentence;
    }
    if (block) blocks.push(block);
  }
  return blocks;
}

/** The same words twice, whatever the spaces, lines or capitals: a room copying its place's description. */
export function sameText(a: unknown, b: unknown): boolean {
  const plain = (text: unknown) => textBlocks(text).join(" ").toLowerCase();
  return plain(a) === plain(b);
}
