export type AgreementBlock = { title: string | null; paragraphs: string[] };
/** Group the exact supplied agreement into sections without summarising or omitting clauses. */
export function agreementBlocks(content: string): AgreementBlock[] {
  const blocks: AgreementBlock[] = [];
  let current: AgreementBlock = { title: null, paragraphs: [] }, lines: string[] = [];
  const paragraph = () => { const text = lines.join("\n").trim(); if (text) current.paragraphs.push(text); lines = []; };
  const section = () => { paragraph(); if (current.title || current.paragraphs.length) blocks.push(current); };
  for (const line of content.replace(/\r\n/g, "\n").split("\n")) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (heading) { section(); current = { title: heading[1], paragraphs: [] }; }
    else if (!line.trim()) paragraph();
    else lines.push(line);
  }
  section(); return blocks;
}
