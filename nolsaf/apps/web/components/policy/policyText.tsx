import React from "react";

/**
 * Reads the text of a policy (paragraphs, line breaks and bold headings) and
 * sorts it into numbered parts, clauses, lists, notes and examples, so every
 * policy is laid out the same way. The words themselves are never changed.
 */
export type PolicySection = { title: string; content: React.ReactNode };

export type PolicyBlock =
  /** A clause heading on its own line. */
  | { kind: "head"; num: string; title: React.ReactNode; level: number }
  /** A numbered clause whose text follows on the same line. */
  | { kind: "clause"; num: string; nodes: React.ReactNode[]; level: number }
  | { kind: "text" | "note" | "example" | "summary"; nodes: React.ReactNode[]; tight?: boolean }
  | { kind: "list"; items: Array<{ mark: string; sub: boolean; nodes: React.ReactNode[] }>; short: boolean };

export type PolicyPart = { id: string; num: string; title: React.ReactNode; blocks: PolicyBlock[] };

type Line = { nodes: React.ReactNode[]; box?: boolean; joined?: boolean };
type AnyElement = React.ReactElement<{ children?: React.ReactNode; className?: string }>;

const NUMBER = /^\s*(\d+[A-Z]?(?:\.\d+[A-Z]?)*)\.?(?:\s+|$)/;
const DOTTED = /^\s*(\d+[A-Z]?(?:\.\d+[A-Z]?)+)\.?\s+/;
const LETTER = /^\s*([a-z])\.\s+/;
const ROMAN = /^\s*(i{1,3}|iv|v|vi{1,3}|ix|x)\.\s+/;
const BLOCKS = new Set(["p", "div", "ul", "ol", "li", "section"]);

const isElement = (node: React.ReactNode): node is AnyElement => React.isValidElement(node);

export function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isElement(node) ? textOf(node.props.children) : "";
}

/** The nodes without their first `length` characters, which sit in the opening string. */
function drop(nodes: React.ReactNode[], length: number): React.ReactNode[] {
  let left = length;
  return nodes.map((node) => {
    if (!left || (typeof node !== "string" && typeof node !== "number")) return node;
    const text = String(node), cut = Math.min(left, text.length);
    left -= cut;
    return text.slice(cut);
  });
}

function toLines(content: React.ReactNode): Line[] {
  const lines: Line[] = [];
  let open: React.ReactNode[] = [], joined = false;
  const close = (byBreak: boolean, box = false) => {
    if (textOf(open).trim()) lines.push({ nodes: open, joined, box });
    open = [];
    joined = byBreak;
  };
  const walk = (node: React.ReactNode, box: boolean) => {
    if (node == null || typeof node === "boolean") return;
    if (Array.isArray(node)) { node.forEach((child) => walk(child, box)); return; }
    if (isElement(node)) {
      if (node.type === React.Fragment) { walk(node.props.children, box); return; }
      if (node.type === "br") { close(true, box); return; }
      // The "Summary" label of an opening box: the box itself says it.
      if (node.type === "h3") { close(false, box); return; }
      if (typeof node.type === "string" && BLOCKS.has(node.type)) {
        const inner = box || String(node.props.className ?? "").includes("bg-blue-50");
        close(false, box);
        walk(node.props.children, inner);
        close(false, inner);
        return;
      }
    }
    open.push(node);
  };
  walk(content, false);
  close(false);
  return lines;
}

const level = (num: string) => num.split(".").length;

function readLine({ nodes, box, joined }: Line): PolicyBlock | { kind: "item"; mark: string; nodes: React.ReactNode[] } {
  if (box) return { kind: "summary", nodes };
  const start = nodes.findIndex((node) => textOf(node).trim());
  const first = nodes[start], rest = nodes.slice(start + 1);

  if (isElement(first) && first.type === "strong") {
    const inside = React.Children.toArray(first.props.children);
    const found = NUMBER.exec(textOf(inside));
    if (found) {
      // "{1}.{2} Heading" arrives as separate strings, so join plain text first.
      const plain = inside.every((node) => typeof node === "string" || typeof node === "number");
      const title = drop(plain ? [textOf(inside)] : inside, found[0].length);
      if (!textOf(rest).trim()) return { kind: "head", num: found[1], title, level: level(found[1]) };
      return { kind: "clause", num: found[1], level: level(found[1]), nodes: textOf(title).trim() ? [<strong key="title">{title}</strong>, ...rest] : rest };
    }
  } else if (typeof first === "string") {
    const clause = DOTTED.exec(first);
    if (clause) return { kind: "clause", num: clause[1], level: level(clause[1]), nodes: drop(nodes.slice(start), clause[0].length) };
    const item = ROMAN.exec(first) ?? LETTER.exec(first);
    if (item) return { kind: "item", mark: item[1], nodes: drop(nodes.slice(start), item[0].length) };
    if (/^\s*NB:/.test(first)) return { kind: "note", nodes };
  } else if (isElement(first) && first.type === "em" && /^\s*Example/.test(textOf(first)) && !textOf(rest).trim()) {
    return { kind: "example", nodes: React.Children.toArray(first.props.children) };
  }
  return { kind: "text", nodes, tight: joined };
}

function readBlocks(content: React.ReactNode): PolicyBlock[] {
  const blocks: PolicyBlock[] = [];
  let letter = "";
  for (const line of toLines(content)) {
    const block = readLine(line);
    const last = blocks[blocks.length - 1];
    if (block.kind !== "item") {
      // "1.1 Heading. Text" becomes a heading with its text below, like the other policies.
      if (block.kind === "clause" && block.level === 2 && isElement(block.nodes[0]) && /[.:]\s*$/.test(textOf(block.nodes[0]))) {
        const title = textOf(block.nodes[0]).replace(/[.:]\s*$/, "");
        blocks.push({ kind: "head", num: block.num, title, level: 2 }, { kind: "text", nodes: block.nodes.slice(1) });
      } else {
        blocks.push(block.kind === "text" && block.tight && last?.kind !== "text" ? { ...block, tight: false } : block);
      }
      continue;
    }
    // "i." after "h." is a letter; otherwise it opens a list under the letter above it.
    const next = letter ? String.fromCharCode(letter.charCodeAt(0) + 1) : "a";
    const open = last?.kind === "list" ? last : null;
    const sub = ROMAN.test(`${block.mark}. x`) && !(open && block.mark === next);
    if (!sub) letter = block.mark;
    const item = { mark: block.mark, sub: sub && Boolean(open), nodes: block.nodes };
    if (open) open.items.push(item);
    else blocks.push({ kind: "list", items: [item], short: false });
  }
  for (const block of blocks) {
    if (block.kind === "list") block.short = block.items.length > 3 && block.items.every((item) => !item.sub && textOf(item.nodes).trim().length <= 62);
  }
  return blocks;
}

const anchor = (num: string, order: number) => (num ? `part-${num.toLowerCase().replace(/\./g, "-")}` : `part-start-${order}`);

export function readPolicy(sections: PolicySection[]): PolicyPart[] {
  return sections.flatMap((section, order): PolicyPart[] => {
    const blocks = readBlocks(section.content);
    const found = NUMBER.exec(`${section.title} `);
    if (found && section.title.length > found[0].length) {
      return [{ id: anchor(found[1], order), num: found[1], title: section.title.slice(found[0].length), blocks }];
    }
    // One long section ("Overview"): its own main headings are the parts, 1.0, 2.0 and so on,
    // or 1.0, 1.1, 1.2 where the whole document is numbered under 1.
    const heads = blocks.flatMap((block) => (block.kind === "head" && block.level === 2 ? [block.num] : []));
    const mains = heads.filter((num) => num.endsWith(".0"));
    const isMain = (num: string) => (mains.length > 1 ? num.endsWith(".0") : heads.includes(num));
    if (!mains.length) return [{ id: anchor("", order), num: "", title: section.title, blocks }];
    const parts: PolicyPart[] = [];
    for (const block of blocks) {
      if (block.kind === "head" && isMain(block.num)) {
        const num = mains.length > 1 ? block.num.replace(/\.0$/, "") : block.num;
        parts.push({ id: anchor(num, order), num, title: block.title, blocks: [] });
      } else {
        if (!parts.length) parts.push({ id: anchor("", order), num: "", title: "", blocks: [] });
        parts[parts.length - 1].blocks.push(block);
      }
    }
    return parts;
  });
}
