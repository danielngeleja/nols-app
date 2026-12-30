"use client";

/*
 * Moving in, once: the tenant walks through the door, what they bring takes its
 * place, and they sit down with the newspaper. Only things the owner listed (or
 * the tenant brings) are drawn. The person is the one from the app's AtHome.tsx.
 */
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { furnitureInWords, type MainItems } from "@/lib/furnishingView";
import type { Furnishing, SupplyKey } from "@/lib/listingInventory";
import { useLively } from "@/lib/useLively";
import css from "./home-scene.module.css";

const SKIN = "#8a5738", HAIR = "#2a1a12";
/** AtHome is drawn 200 by 100; this puts its floor on ours. */
const SEATED = "translate(150 68.4) scale(1.2)";

const SHAPES: Record<SupplyKey, ReactNode> = {
  SEATING: (
    <g transform={SEATED}>
      <path className={css.line} d="M60 86V93M102 86V93M144 87V93M162 87V93" strokeWidth={2.4} />
      <path className={css.mid} d="M50 37Q49 29 57 29H63Q69 29 70 36L75 66H104Q108 66 108 70V82Q108 87 103 87H61Q56 87 55 82Z" />
      <rect className={css.mid} x="139" y="78" width="28" height="9" rx="3.5" />
    </g>
  ),
  TABLE: <g transform={SEATED}><path className={css.line} d="M176 70V93M168 93H184M162 70H190" strokeWidth={2.6} /></g>,
  COOKING: (
    <>
      <rect className={css.light} x="24" y="118" width="54" height="62" rx="3" />
      <path className={css.line} d="M24 131H78M34 124.5h.1M44 124.5h.1M54 124.5h.1M64 124.5h.1" strokeWidth={2.6} />
      <rect className={css.mid} x="33" y="140" width="36" height="28" rx="3" /><path className={css.line} d="M38 145H64" strokeWidth={2} />
    </>
  ),
  FRIDGE: (
    <>
      <rect className={css.light} x="104" y="86" width="50" height="94" rx="5" />
      <path className={css.line} d="M104 118H154M111 100V110M111 126V144" strokeWidth={2.4} />
    </>
  ),
  BED: (
    <>
      <path className={css.line} d="M18 112V180M150 138V180" strokeWidth={6} />
      <rect className={css.mid} x="20" y="157" width="128" height="12" rx="2" />
      <rect className={css.paper} x="21" y="142" width="126" height="16" rx="6" />
      <rect className={css.light} x="25" y="129" width="34" height="14" rx="7" />
      <path className={css.deep} d="M66 144Q66 137 74 137H138Q147 137 147 146V162H66Z" />
    </>
  ),
  WARDROBE: (
    <>
      <rect className={css.light} x="166" y="62" width="52" height="115" rx="3" />
      <path className={css.line} d="M192 62V177M186 112V126M198 112V126M172 177V180M212 177V180" strokeWidth={2.4} />
    </>
  ),
};

/** Standing, and on the way in with a suitcase or a box. */
function Standing({ carry }: { carry: "case" | "box" | null }) {
  return (
    <>
      <path className={css.leg} d="M-1 142L-5 176" stroke="#013a35" strokeWidth="8.5" strokeLinecap="round" /><path className={css.leg} d="M1 142L6 176" stroke="#013a35" strokeWidth="8.5" strokeLinecap="round" />
      {carry === "case" ? <><path d="M20 152V143H30V152" fill="none" stroke="#7a4a30" strokeWidth="2.4" /><rect x="11" y="151" width="29" height="24" rx="3.5" fill="#d99a5b" /><path d="M18 151V175M33 151V175" stroke="#7a4a30" strokeWidth="2" /></> : null}
      <rect x="-10.5" y="104" width="21" height="43" rx="9" fill="#028a7a" />
      <path d="M-4 100H5V108H-4Z" fill="#7a4a30" /><circle cx="1" cy="92" r="10.2" fill={SKIN} />
      <path d="M-8.6 95.5Q-13 80 .4 79.4Q10 79.4 11.2 87.2Q3 88.4 0 87.2Q-2 92 -4.2 92.6Q-5.6 96.8 -8.6 95.5Z" fill={HAIR} />
      <path d="M7 92.6h2M5 98Q7.6 99.2 9.4 97.8" fill="none" stroke={HAIR} strokeWidth="1.3" strokeLinecap="round" />
      {carry === "box" ? <><rect x="13" y="106" width="34" height="27" rx="2" fill="#e8c696" /><path d="M13 114H47M30 106V114" stroke="#b98a52" strokeWidth="2.2" /></> : null}
      <path d={carry === "box" ? "M-1 113L9 129L22 130" : carry === "case" ? "M0 113L12 128L24 142" : "M0 113L10 126L17 116"} fill="none" stroke="#02665e" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

function Seated() {
  const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <g transform={SEATED}>
      <path d="M84 66L119 63L145 74" stroke="#013a35" strokeWidth="10" {...line} />
      <path d="M72 44Q74 37 82 38Q89 39 91 46L95 66Q95 71 90 71H80Q76 71 75 66Z" fill="#028a7a" />
      <path d="M79 40L80 31L87 32V40Z" fill="#7a4a30" /><circle cx="84.5" cy="25" r="8.5" fill={SKIN} />
      <path d="M76.5 28Q73 15 84 14.5Q92 14.5 93 21Q86 22 83.5 21Q82 25 80 25.5Q79 29 76.5 28Z" fill={HAIR} />
      <path d="M89.5 25.5h1.8" stroke={HAIR} strokeWidth="1.2" {...line} /><path d="M88 30Q90 31 91.5 29.8" stroke={HAIR} strokeWidth="1" {...line} />
      <rect className={css.arm} x="70" y="60" width="37" height="9" rx="4.5" />
      <path className={css.foot} d="M145 74L149 65" stroke="#02665e" strokeWidth="7" {...line} />
      <g className={css.news}>
        <path d="M106 24L124 20V49L106 53ZM124 20L138 26V54L124 49Z" fill="#fff" stroke="#02665e" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M109 28.5L121 25.8" stroke="#02665e" strokeWidth="2.2" /><path d="M109 33.5L121 30.8M109 37.5L121 34.8M109 41.5L121 38.8M109 45.5L117 43.7M127 39L135 42.5M127 43L135 46.5" stroke="#a4d7d0" strokeWidth="1.4" />
        <path d="M127 26.5L135 30V38L127 34.5Z" fill="#76c2b7" />
      </g>
      <path d="M82 45L93 57L107 48" stroke="#02665e" strokeWidth="6" {...line} /><circle cx="108" cy="47" r="3.4" fill={SKIN} />
    </g>
  );
}

const Cup = () => (
  <g transform={SEATED}>
    <path d="M171 60H180V65Q180 68.5 176.5 68.5H174.5Q171 68.5 171 65ZM180 61.5Q184 61.5 183.5 64Q183 66 180 66" fill="#fff" stroke="#02665e" strokeWidth="1.5" strokeLinejoin="round" />
    <path className={css.steam} d="M174 57Q172.5 55 174 53T174 49M177.5 57Q176 55 177.5 53T177.5 49" fill="none" stroke="#76c2b7" strokeWidth="1.4" strokeLinecap="round" />
  </g>
);

export default function HomeScene({ kind, items, fittings }: { kind: Furnishing; items: MainItems; /** Fixed things listed for the home, any wording. */ fittings: string[] }) {
  const box = useRef<HTMLDivElement>(null), [turn, setTurn] = useState(0);
  useLively(box, turn, 16);

  const at = (key: SupplyKey) => items.find((item) => item.key === key)?.at;
  const coming = items.filter((item) => item.at === "BRING").map(({ key }) => key);
  const has = (match: RegExp) => fittings.some((item) => match.test(item));
  const kitchen = Boolean(at("COOKING") || at("FRIDGE")), sofa = at("SEATING");
  const item = (key: SupplyKey) => {
    const now = at(key);
    if (!now) return null;
    if (now !== "BRING") return <g className={css.here} data-part={now === "PART" || undefined}>{SHAPES[key]}</g>;
    return <><g className={css.place}>{SHAPES[key]}</g><g className={css.mine} style={{ "--n": coming.indexOf(key) } as CSSProperties}>{SHAPES[key]}</g></>;
  };

  return (
    <div ref={box} className={css.scene} data-rest="" style={{ "--sit": `${2.1 + coming.length * 0.5}s` } as CSSProperties}>
      <div key={turn} className={css.rooms} data-kitchen={kitchen || undefined} role="img" aria-label={`Someone moves in and relaxes at home. ${furnitureInWords(items)}`}>
        <svg viewBox="0 0 400 200" aria-hidden><rect y="180" width="400" height="20" fill="#cfe6de" />
          <rect x="96" y="34" width="70" height="62" rx="4" fill="#dcf0f7" /><circle className={css.sun} cx="148" cy="53" r="9" fill="#f5c451" />
          <path d="M96 84Q112 72 128 82T166 78V92Q166 96 162 96H100Q96 96 96 92Z" fill="#a4d7d0" /><path d="M131 34V96M96 65H166" stroke="#fff" strokeWidth="3" /><rect x="96" y="34" width="70" height="62" rx="4" fill="none" stroke="#45aa99" strokeWidth="3" />
          {has(/ceiling fan/i) ? <><path d="M262 0V22" stroke="#45aa99" strokeWidth="3" /><g className={css.fan}><rect x="222" y="20" width="80" height="5" rx="2.5" fill="#45aa99" /></g><circle cx="262" cy="23" r="6" fill="#02665e" /></> : null}
          <rect x="16" y="68" width="50" height="112" fill="#fff" /><g className={css.door}><rect x="17" y="69" width="48" height="111" fill="#76c2b7" /><circle cx="57" cy="126" r="3" fill="#02665e" /></g><path d="M16 180V68H66V180" fill="none" stroke="#02665e" strokeWidth="3" />
          {item("TABLE")}{item("SEATING")}
          <g className={css.arrive}><g className={css.walk}><Standing carry={kind === "FURNISHED" ? "case" : "box"} /></g></g>
          <g className={css.rest}>{sofa ? <Seated /> : <g transform="translate(140 0)"><Standing carry={null} /></g>}{sofa && at("TABLE") ? <Cup /> : null}</g>
        </svg>
        {kitchen ? (
          <svg viewBox="0 0 180 200" aria-hidden><rect y="180" width="180" height="20" fill="#cfe6de" />
            {has(/cupboard|cabinet/i) ? <><rect x="24" y="32" width="130" height="36" rx="3" fill="#e9f5f4" stroke="#45aa99" strokeWidth="2.6" /><path d="M67 32V68M111 32V68M61 50v7M73 50v7M117 50v7" stroke="#45aa99" strokeWidth="2.6" strokeLinecap="round" /></> : null}
            {item("COOKING")}{item("FRIDGE")}
            {at("COOKING") ? <g className={css.rest}><path d="M38 106H64V114Q64 118 60 118H42Q38 118 38 114ZM33 109H38M64 109H69" fill="#d99a5b" stroke="#7a4a30" strokeWidth="2" strokeLinejoin="round" /><path className={css.steam} d="M46 101Q43 97 46 93T46 85M56 101Q53 97 56 93T56 85" fill="none" stroke="#76c2b7" strokeWidth="2" strokeLinecap="round" /></g> : null}
          </svg>
        ) : null}
        <svg viewBox="0 0 230 200" aria-hidden><rect y="180" width="230" height="20" fill="#cfe6de" />
          {has(/air condition/i) ? <><rect x="46" y="28" width="68" height="20" rx="5" fill="#fff" stroke="#45aa99" strokeWidth="2.6" /><path d="M54 42H106" stroke="#45aa99" strokeWidth="2.4" /><path className={css.breeze} d="M60 56Q56 62 60 68M80 56Q76 62 80 68M100 56Q96 62 100 68" fill="none" stroke="#8fbccb" strokeWidth="2.4" strokeLinecap="round" /></> : null}
          {item("BED")}{item("WARDROBE")}
        </svg>
      </div>
      <button type="button" className={css.again} onClick={() => setTurn(turn + 1)} aria-label="Play the move-in again" title="Play again"><RotateCcw aria-hidden /></button>
    </div>
  );
}
