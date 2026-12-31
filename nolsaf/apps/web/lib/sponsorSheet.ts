/** The A4 page handed to a sponsor. One sheet, so its foot names who printed it and carries the seal. */
import { escapeAttr, escapeHtml as e } from "@/utils/html";
import type { Rank } from "./backers";
import type { PrintDetails } from "./eventReport";

/** Lucide shapes, drawn in the page because a print window loads nothing of the app. */
const ICON = {
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  bed: '<path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  wallet: '<path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v3M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-3"/><path d="M18 12h4v4h-4a2 2 0 0 1 0-4Z"/>',
  heart: '<path d="M20.4 5.6a5.4 5.4 0 0 0-7.7 0L12 6.3l-.7-.7a5.4 5.4 0 1 0-7.7 7.7L12 21l8.4-7.7a5.4 5.4 0 0 0 0-7.7Z"/>',
  flag: '<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
  gift: '<path d="M3 8h18v4H3zM5 12v9h14v-9M12 8v13"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  medal: '<circle cx="12" cy="8" r="6"/><path d="M15.5 12.9 17 22l-5-3-5 3 1.5-9.1"/>',
} as const;
export type SheetIcon = keyof typeof ICON;
const icon = (name: SheetIcon) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

export type SheetStop = { icon: SheetIcon; figure: string; label: string; note?: string };
export type SheetLine = { icon: SheetIcon; label: string; note: string; amount: string };
export type Sheet = {
  title: string; days: string; /** Under the title. */ says: string; sponsor?: { name: string; logo: string | null; rank: Rank; word: string };
  reach: SheetStop[]; gave?: { received: string; agreed: string; percent: number; goods: { what: string; value: string } | null };
  /** Where the sponsor's name stood. */ shown?: string[]; moved: { title: string; lines: SheetLine[] } | null; community: { figure: string; text: string } | null; audience: string;
};

const BADGE: Record<Rank, [string, string]> = { PLATINUM: ["#cfe0e8", "#234657"], GOLD: ["#f8e2a6", "#674600"], SILVER: ["#e0e5e8", "#455057"], BRONZE: ["#f1d5bf", "#74401a"], SUPPORTER: ["#dcece6", "#2f564c"] };

export function sheetHtml(s: Sheet, print: PrintDetails): string {
  const p = s.sponsor, [paper, ink] = p ? BADGE[p.rank] : ["", ""];
  const moved = s.moved ? `<section class="part"><h2>${e(s.moved.title)}</h2><ul class="lines">${s.moved.lines.map((l) => `<li><i>${icon(l.icon)}</i><p><b>${e(l.label)}</b><small>${e(l.note)}</small></p><strong>${e(l.amount)}</strong></li>`).join("")}</ul></section>` : "";
  const gave = p && s.gave ? `<section class="part"><h2>What ${e(p.name)} gave</h2><p class="sum">${e(s.gave.received)}</p><div class="meter"><i style="width:${Math.max(0, Math.min(100, s.gave.percent))}%"></i></div><p class="of">${s.gave.percent >= 100 ? "All of the agreed" : "Of the agreed"} ${e(s.gave.agreed)}, without VAT</p>${s.gave.goods ? `<ul class="lines"><li><i>${icon("gift")}</i><p><b>${e(s.gave.goods.what)}</b><small>Goods, at their agreed value</small></p><strong>${e(s.gave.goods.value)}</strong></li></ul>` : ""}</section>` : "";
  const shown = p && s.shown?.length ? `<section class="part shown"><h2>Where ${e(p.name)} stood</h2><ul>${s.shown.map((x) => `<li><i>${icon("check")}</i>${e(x)}</li>`).join("")}</ul></section>` : "";
  // A short report has fewer parts: they stand together at the top instead of drifting apart.
  const light = !s.community, pair = gave && !moved ? shown : moved;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${e(print.ref)}</title><style>${STYLE}</style></head><body><main class="sheet${light ? " light" : ""}">
    <header class="head">
      <div class="names"><img src="${escapeAttr(print.logoUrl)}" alt="" /><b>NoLSAF</b>${p ? `<span class="join"></span>${p.logo ? `<img class="their" src="${escapeAttr(p.logo)}" alt="" />` : ""}<b>${e(p.name)}</b>` : ""}</div>
      ${p ? `<span class="badge" style="background:${paper};color:${ink}">${icon("medal")}${e(p.word)}</span>` : ""}
    </header>
    <section class="title"><p>${e(s.days)}</p><h1>${e(s.title)}</h1><p class="says">${e(s.says)}</p></section>
    <section class="reach"><ol>${s.reach.map((r) => `<li><i>${icon(r.icon)}</i><strong>${e(r.figure)}</strong><b>${e(r.label)}</b>${r.note ? `<small>${e(r.note)}</small>` : ""}</li>`).join("")}</ol></section>
    ${gave || pair ? `<div class="${gave && pair ? "two" : "one"}">${gave}${pair}</div>` : ""}
    ${s.community ? `<section class="community"><i>${icon("heart")}</i><strong>${e(s.community.figure)}</strong><p>${e(s.community.text)}</p></section>` : ""}
    ${pair === shown ? "" : shown}
    <footer class="foot">
      <div class="seal">${print.qr ? `<img src="${escapeAttr(print.qr)}" alt="" />` : ""}<p><b>Scan to check these figures</b><span>${e(print.ref)}</span><small>From NoLSAF records. No owner or guest is named.</small></p></div>
      <div class="sign"><i></i><small>For NoLSAF: name, signature and date</small></div>
      <p class="last"><span>Private to ${e(s.audience)}</span><span>Printed by ${e(print.printedBy)}, ${e(print.printedAt)}</span><span>NoLS Africa Co Ltd</span></p>
    </footer>
  </main></body></html>`;
}

const STYLE = `
  * { box-sizing: border-box; } html, body { margin: 0; padding: 0; background: #fff; } h1, h2, p, ul, ol { margin: 0; padding: 0; } ul, ol { list-style: none; } i { font-style: normal; }
  body { color: #063f3a; font: 13px/1.45 "Trebuchet MS", Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  svg { display: block; width: 100%; height: 100%; } small, .says, .of { color: #4f655f; }
  .sheet { display: flex; flex-direction: column; justify-content: space-between; gap: 20px; width: calc(100% - 2px); height: 276mm; } .light { justify-content: flex-start; gap: 44px; } .light .foot { margin-top: auto; } .light .reach { padding: 36px 12px 34px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 20px; } .names { display: flex; align-items: center; gap: 10px; min-width: 0; font-size: 17px; } .names img { width: 54px; height: 54px; margin: -9px -8px -9px -14px; object-fit: contain; } .names .their { width: 62px; height: 44px; margin: 0; } .join { width: 46px; margin: 0 6px; border-top: 2px solid #8cc4b5; }
  .badge { display: inline-flex; flex: none; align-items: center; gap: 7px; padding: 8px 16px 8px 12px; border-radius: 20px; font-size: 14px; font-weight: 700; } .badge svg { width: 18px; height: 18px; }
  .title { padding-top: 6px; } .title > p:first-child { color: #02665e; font-size: 14px; font-weight: 700; } h1 { margin: 2px 0 4px; font-size: 40px; line-height: 1.1; letter-spacing: -.02em; overflow-wrap: anywhere; } .says { font-size: 15.5px; }
  .reach { padding: 26px 12px 24px; border-radius: 14px; background: #eef8f5; } .reach ol { display: flex; } .reach li { position: relative; flex: 1 1 0; min-width: 0; padding: 0 6px; text-align: center; } .reach i { position: relative; display: block; width: 46px; height: 46px; margin: 0 auto 12px; padding: 12px; border-radius: 50%; background: #02665e; color: #fff; } .reach li + li::before { position: absolute; top: 22px; right: calc(50% + 31px); left: calc(-50% + 31px); border-top: 2px solid #8cc4b5; content: ""; }
  .reach strong { display: block; font-size: 30px; line-height: 1.1; letter-spacing: -.02em; } .reach b { display: block; margin-top: 3px; font-size: 13.5px; } .reach small { display: block; font-size: 12px; }
  h2 { margin-bottom: 10px; font-size: 15px; } .two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: 34px; } .part { min-width: 0; } .two .part + .part { padding-left: 34px; border-left: 1px solid #d3e4de; }
  .sum { font-size: 27px; font-weight: 700; line-height: 1.15; letter-spacing: -.02em; } .meter { height: 9px; margin: 10px 0 7px; overflow: hidden; border-radius: 5px; background: #dcebe6; } .meter i { display: block; height: 100%; border-radius: 5px; background: #02665e; } .of { font-size: 12.5px; } .part .of + .lines { margin-top: 14px; }
  .lines li { position: relative; display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; align-items: center; gap: 11px; padding: 7px 0; } .lines i { position: relative; width: 34px; height: 34px; padding: 8px; border: 1.5px solid #8cc4b5; border-radius: 50%; background: #fff; color: #02665e; } .lines li:not(:last-child)::before { position: absolute; top: 50%; left: 16px; height: 100%; border-left: 2px solid #cfe3dc; content: ""; } .lines b { display: block; font-size: 13px; line-height: 1.35; overflow-wrap: anywhere; } .lines small { display: block; font-size: 12px; line-height: 1.35; } .lines strong { white-space: nowrap; font-size: 14.5px; text-align: right; }
  .community { display: flex; align-items: center; gap: 18px; padding: 18px 24px; border: 1.5px solid #a9cfc3; border-radius: 14px; } .community i { flex: none; width: 46px; height: 46px; padding: 12px; border-radius: 50%; background: #dff2ec; color: #02665e; } .community strong { flex: none; font-size: 25px; letter-spacing: -.02em; } .community p { font-size: 14px; line-height: 1.4; }
  .shown h2 { margin-bottom: 8px; } .shown ul { display: flex; flex-wrap: wrap; gap: 8px 26px; } .two .shown ul { display: grid; } .shown li { display: flex; align-items: center; gap: 8px; font-size: 13.5px; } .shown i { width: 20px; height: 20px; padding: 4px; border-radius: 50%; background: #02665e; color: #fff; } .shown svg { stroke-width: 3.5; }
  .foot { display: grid; grid-template-columns: minmax(0, 1fr) 250px; align-items: end; gap: 14px 40px; padding-top: 18px; border-top: 1px solid #d3e4de; } .seal { display: flex; align-items: center; gap: 14px; min-width: 0; } .seal img { width: 78px; height: 78px; } .seal b, .seal span, .seal small { display: block; } .seal span { font-size: 12px; } .seal small, .sign small { font-size: 11.5px; } .sign { text-align: center; } .sign i { display: block; height: 46px; margin-bottom: 5px; border-bottom: 1px solid #8a9c96; }
  .last { display: flex; flex-wrap: wrap; grid-column: 1 / -1; justify-content: space-between; gap: 2px 18px; color: #4f655f; font-size: 11px; }
  @media screen { body { background: #e9f1ee; } .sheet { width: 210mm; height: 297mm; margin: 18px auto; padding: 10mm; background: #fff; box-shadow: 0 18px 50px rgb(6 63 58 / 14%); } }
  @page { size: A4 portrait; margin: 10mm; }
`;
