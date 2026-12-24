import { useEffect, useState, type CSSProperties } from "react";
import { HEAT, daysLeft, landOf, runsOut, sunOf, type EventKind, type Land } from "@/lib/eventScene";
import { shortDay } from "@/lib/eventStays";
import css from "./story.module.css";

/** Drawn 460 wide from the right edge; the land runs on to the left, under the words. */
function Ground({ land, city, sea }: { land: Land; city: boolean; sea: boolean }) {
  return (
    <>
      <g className={css.clouds} fill="#fff"><path d="M-306 84 C-306 74 -292 70 -284 75 C-278 60 -254 60 -248 73 C-238 67 -224 73 -224 84Z" /><path d="M-96 56 C-96 48 -86 45 -80 49 C-75 38 -57 38 -53 48 C-45 44 -35 48 -35 56Z" /><path d="M-590 62 C-590 54 -580 51 -574 55 C-569 44 -551 44 -547 54 C-539 50 -529 54 -529 62Z" /></g>
      <path className={css.far} d="M-1600 208 C-1300 196 -1120 206 -900 200 C-700 194 -560 206 -400 198 C-250 190 -140 200 -20 184 C80 170 150 186 260 176 C340 168 400 180 470 172 C620 160 800 180 900 176 V240 H-1600Z" fill="#d6ece5" />
      {land === "MOUNTAIN" ? <g className={css.far}><path d="M-1600 214 C-900 196 -420 214 -180 204 C-40 196 66 150 134 100 C150 88 162 86 176 87 L216 85 C232 84 244 92 258 104 C314 152 390 190 900 204 V240 H-1600Z" fill="#a3d0c5" /><path d="M126 107 C146 90 160 86 176 87 L216 85 C232 84 244 92 258 104 L242 103 L230 114 L214 101 L198 118 L180 102 L163 116 L146 104Z" fill="#fff" /></g> : null}
      {land === "HILLS" ? <g className={css.far}><path d="M-1600 206 C-1100 176 -700 210 -360 186 C-160 172 -40 202 90 164 C190 136 270 150 350 170 C450 194 600 170 900 180 V240 H-1600Z" fill="#cfe8e1" /><path d="M-1600 216 C-1000 204 -500 214 -140 202 C40 194 130 180 240 182 C360 186 460 200 900 196 V240 H-1600Z" fill="#b5dbd1" /></g> : null}
      {land === "WATER" ? <g className={css.far}><defs><linearGradient id="event-sea" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b9dfd5" stopOpacity=".25" /><stop offset="1" stopColor="#a5d5c8" /></linearGradient></defs><path d="M-1600 198 C-900 196 -300 192 60 188 C300 185 600 186 900 186 V240 H-1600Z" fill="url(#event-sea)" /><g className={css.waves} stroke="#fff" strokeWidth="2" strokeLinecap="round"><path d="M-820 206h40M-610 203h28M-430 205h44M-240 202h30M-110 204h36M-20 198h26M216 194h30M396 195h34" /></g></g> : null}
      {city ? <g className={css.mid}><path d="M-34 212V178H-14V168H4V212ZM12 212V160H34V212ZM98 212V142H114V212ZM206 212V158H226V212ZM232 212V172H252V164H266V212Z" fill="#bcdfd6" /><g fill="#97cabd"><path d="M60 206V160H82V146H104V206ZM110 206V126H120V116H132V126H142V206ZM148 206V152H172V206ZM178 206V138L200 130V206Z" /><path d="M116 136h20M116 146h20M116 156h20M116 166h20M66 170h32M153 162h14M153 172h14M183 148h12M183 158h12M183 168h12" stroke="#cfe8e1" strokeWidth="3" /></g></g> : null}
      <path className={css.mid} d="M-1600 214 C-1200 206 -1000 214 -760 209 C-520 204 -380 214 -160 206 C20 199 120 204 230 194 C330 186 460 200 900 194 V240 H-1600Z" fill="#4fa392" />
      <path className={css.near} d="M-1600 220 C-900 210 -400 222 -60 212 C80 208 180 198 280 200 C360 202 460 206 900 202 V400 H-1600Z" fill="#063f3a" />
      {sea ? <g className={css.waves} stroke="#2b8f7d" strokeWidth="2" strokeLinecap="round"><path d="M196 230h34M250 246h44M176 252h22M322 240h30M388 232h40M372 252h28M432 246h36" /></g> : null}
      {land === "WATER"
        ? <g className={css.near}><path d="M34 214 C36 190 34 172 28 154 L32 152 C40 172 42 192 41 214Z" fill="#052f2b" /><g fill="#07564d"><path d="M30 154 C20 140 4 140 -6 150 C8 148 20 150 30 154Z" /><path d="M30 154 C40 138 56 138 66 148 C52 146 42 149 30 154Z" /><path d="M30 154 C16 152 4 162 0 174 C10 164 20 158 30 154Z" /><path d="M30 154 C46 152 56 162 60 174 C50 164 42 158 30 154Z" /><path d="M30 154 C26 142 30 130 40 124 C38 136 36 146 30 154Z" /></g></g>
        : <g className={css.near} fill="#07564d"><path d="M34 214 L37 176 L26 166 L39 171 L42 162 L44 171 L57 164 L43 178 L43 214Z" /><path d="M-4 168 C2 152 26 148 42 148 C62 148 80 154 85 167 C68 161 56 166 42 163 C26 167 14 162 -4 168Z" /></g>}
    </>
  );
}

// The way from the city's name, on the left edge of the card, to where it happens.
const WAY: Record<EventKind, string> = (() => {
  const from = "M-1060 241 H120 C";
  const door = `${from}210 241 214 226 262 226 C306 226 318 220 335 208`;
  return { ROAD: `${from}220 241 222 225 280 225 C322 225 332 216 351 204`, MOTOR: `${from}140 241 150 241 170 241`, STAGE: `${from}170 241 188 236 222 228`, STADIUM: door, HALL: door, GATHERING: door, SAIL: `${from}200 241 230 232 300 222` };
})();

/** What people come for. */
function Heart({ kind }: { kind: EventKind }) {
  switch (kind) {
    case "ROAD": return (
      <>
        <g className={css.heart}><path d="M316 206V150M386 206V150" stroke="#02665e" strokeWidth="5" strokeLinecap="round" /><rect x="310" y="142" width="82" height="20" rx="3" fill="#02665e" /><path d="M318 147h6v5h-6zM330 147h6v5h-6zM342 147h6v5h-6zM354 147h6v5h-6zM366 147h6v5h-6zM378 147h6v5h-6zM324 152h6v5h-6zM336 152h6v5h-6zM348 152h6v5h-6zM360 152h6v5h-6zM372 152h6v5h-6z" fill="#fff" /></g>
      </>
    );
    case "MOTOR": return (
      <>
        <path className={css.road} pathLength={100} d="M170 241 C250 241 424 268 416 238 C408 214 254 236 254 219 C254 207 330 209 470 207" fill="none" stroke="#2b8f7d" strokeWidth="13" strokeLinecap="round" />
        <path className={css.lane} d="M170 241 C250 241 424 268 416 238 C408 214 254 236 254 219 C254 207 330 209 470 207" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="10 12" />
        <g className={css.heart}><path d="M342 206V122" stroke="#02665e" strokeWidth="4" strokeLinecap="round" /><g className={css.flag}><path d="M344 124H404V164H344Z" fill="#fff" stroke="#02665e" strokeWidth="1.5" /><path d="M344 124h12v10h-12zM368 124h12v10h-12zM392 124h12v10h-12zM356 134h12v10h-12zM380 134h12v10h-12zM344 144h12v10h-12zM368 144h12v10h-12zM392 144h12v10h-12zM356 154h12v10h-12zM380 154h12v10h-12z" fill="#02665e" /></g></g>
      </>
    );
    case "STADIUM": return (
      <g className={css.heart}>
        <path className={css.beam} d="M238 124 L286 176 L322 164Z M432 124 L384 176 L348 164Z" fill="#7fe0c8" />
        <path d="M236 206V126M434 206V126" stroke="#07564d" strokeWidth="4" strokeLinecap="round" /><rect x="224" y="114" width="24" height="13" rx="2" fill="#07564d" /><rect x="422" y="114" width="24" height="13" rx="2" fill="#07564d" /><path d="M229 118h4v5h-4zM238 118h4v5h-4zM427 118h4v5h-4zM436 118h4v5h-4z" fill="#fff" />
        <path d="M250 208 C246 190 250 176 258 166 H412 C420 176 424 190 420 208Z" fill="#02665e" /><ellipse cx="335" cy="167" rx="77" ry="13" fill="#0f7d70" /><ellipse cx="335" cy="168" rx="58" ry="8" fill="#7fe0c8" />
        <path d="M268 183V206M290 187V207M312 189V207M335 190V207M358 189V207M380 187V207M402 183V206" stroke="#7fe0c8" strokeWidth="2.5" strokeLinecap="round" />
        <g className={css.flag}><path d="M335 154V132L352 138L335 144" fill="#02665e" stroke="#02665e" strokeWidth="2" strokeLinejoin="round" /></g>
      </g>
    );
    case "STAGE": return (
      <g className={css.heart}>
        <g fill="#7fe0c8" className={css.beams}><path d="M286 140 L262 204 H302Z" /><path d="M335 140 L314 204 H356Z" /><path d="M384 140 L368 204 H408Z" /></g>
        <path d="M262 208V136H408V208" fill="none" stroke="#02665e" strokeWidth="6" strokeLinejoin="round" /><path d="M252 138 L335 112 L418 138Z" fill="#02665e" /><rect x="252" y="198" width="166" height="12" rx="2" fill="#07564d" />
        <path d="M270 198V176h12v22zM388 198V176h12v22z" fill="#02665e" />
        <g fill="#0a5a51" className={css.crowd}><circle cx="236" cy="224" r="7" /><circle cx="258" cy="229" r="7" /><circle cx="281" cy="224" r="7" /><circle cx="304" cy="229" r="7" /><circle cx="327" cy="224" r="7" /><circle cx="350" cy="229" r="7" /><circle cx="373" cy="224" r="7" /><circle cx="396" cy="229" r="7" /><circle cx="419" cy="224" r="7" /><circle cx="440" cy="229" r="7" /></g>
      </g>
    );
    case "HALL": return (
      <g className={css.heart}>
        <path d="M244 156 L262 136 H408 L426 156Z" fill="#02665e" /><rect x="250" y="156" width="170" height="8" fill="#07564d" /><rect x="256" y="164" width="158" height="44" fill="#0f7d70" />
        <path d="M262 164h5v44h-5zM278 164h5v44h-5zM294 164h5v44h-5zM371 164h5v44h-5zM387 164h5v44h-5zM403 164h5v44h-5z" fill="#7fe0c8" /><rect className={css.beam} x="316" y="174" width="38" height="34" fill="#7fe0c8" /><path d="M335 174V208" stroke="#02665e" strokeWidth="2" /><path d="M240 208h190" stroke="#07564d" strokeWidth="5" strokeLinecap="round" />
        <g className={css.flag}><path d="M335 136V106L354 112L335 119" fill="#02665e" stroke="#02665e" strokeWidth="2" strokeLinejoin="round" /></g>
      </g>
    );
    case "SAIL": return (
      <g className={css.heart}>
        <g className={css.boat}><path d="M296 208 H392 C386 222 374 226 360 226 H322 C308 226 300 220 296 208Z" fill="#7fe0c8" /><path d="M340 208V150" stroke="#02665e" strokeWidth="4" strokeLinecap="round" /><path d="M306 202 C314 160 340 126 394 112 C392 150 390 180 382 202Z" fill="#fff" stroke="#02665e" strokeWidth="2" /></g>
        <g className={css.boat} style={{ animationDelay: "-2s" }}><path d="M212 204 H262 C258 212 252 215 244 215 H228 C220 215 215 211 212 204Z" fill="#2b8f7d" /><path d="M218 200 C222 178 236 160 264 152 C263 172 262 188 258 200Z" fill="#fff" stroke="#02665e" strokeWidth="1.5" /></g>
      </g>
    );
    default: return (
      <g className={css.heart}>
        <path d="M262 208 V168 C296 160 318 144 335 122 C352 144 374 160 408 168 V206Z" fill="#02665e" /><path d="M300 206 V158 C316 150 328 138 335 122 C342 138 354 150 370 158 V206Z" fill="#7fe0c8" /><path d="M322 206 C324 188 330 174 335 164 C340 174 346 188 348 206Z" fill="#07564d" />
        <g className={css.flag}><path d="M335 122V100L353 106L335 112" fill="#02665e" stroke="#02665e" strokeWidth="2" strokeLinejoin="round" /></g>
        <path d="M200 206V150M446 206V150" stroke="#07564d" strokeWidth="3" strokeLinecap="round" /><path d="M200 152 C222 172 246 176 262 168M408 168 C424 176 436 170 446 152" fill="none" stroke="#07564d" strokeWidth="1.5" />
        <path d="M208 159l9 6-8 6zM222 167l9 4-6 7zM238 172l10 0-5 9zM416 172l9 0-4 9zM430 168l8-5-1 11z" fill="#2b8f7d" />
      </g>
    );
  }
}

/** A real clock, on East Africa Time. Its hands are set once the page is open and then run by themselves. */
/** `part`: how much of its rim is left, once the event is running out. */
function Clock({ part, color }: { part: number | null; color: string }) {
  const [second, setSecond] = useState<number | null>(null);
  useEffect(() => { setSecond(Math.floor(Date.now() / 1000 + 3 * 3600) % 43_200); }, []);
  // Ten past ten until then, as a clock in a shop window.
  const at = second ?? 36_600;
  const hand = (turn: number) => ({ animationDuration: `${turn}s`, animationDelay: `-${at % turn}s` });
  return (
    <g strokeLinecap="round" key={at}>
      <circle r="27" fill="#fff" stroke={part == null ? color : "#cfe2dc"} strokeWidth="4" />
      {part == null ? null : <circle className={css.runs} r="27" fill="none" stroke={color} strokeWidth="5" pathLength={100} strokeDasharray={`${part * 100} 100`} transform="rotate(-90)" />}
      <path d="M0 -21V-18M0 21V18M21 0H18M-21 0H-18" stroke="#02665e" strokeWidth="2.5" />
      {[30, 60, 120, 150, 210, 240, 300, 330].map((turn) => <circle key={turn} cy="-20" r="1.1" fill="#7fbfb0" transform={`rotate(${turn})`} />)}
      <path className={css.hand} style={hand(43_200)} d="M0 2V-10" stroke="#063f3a" strokeWidth="3.5" />
      <path className={css.hand} style={hand(3600)} d="M0 3V-15.5" stroke="#063f3a" strokeWidth="2.5" />
      <path className={css.hand} style={hand(60)} d="M0 5V-17" stroke="#19a68c" strokeWidth="1.4" />
      <circle r="2.6" fill="#02665e" />
    </g>
  );
}

// The clock's way over the land, from its first light to the event.
const FROM = [24, 188], BEND = [104, 44], TO = [340, 46];
const along = (t: number) => [0, 1].map((i) => (1 - t) ** 2 * FROM[i] + 2 * t * (1 - t) * BEND[i] + t * t * TO[i]);

/** The place, what happens there, and a clock that climbs to its day like the sun, with the days left under it. */
export default function EventScene({ kind, region, today, startsOn, endsOn }: { kind: EventKind; region: string | null; today: string; startsOn: string | null; endsOn: string | null }) {
  const sun = sunOf(today, startsOn, endsOn);
  const [x, y] = along(sun.at);
  const close = TO[0] - x < 46;
  const inSun = sun.state === "ON" ? daysLeft(today, startsOn, endsOn) ?? "Now" : sun.days != null ? `${sun.days} ${sun.days === 1 ? "day" : "days"}` : null;
  const ending = runsOut(today, startsOn, endsOn), color = HEAT[ending?.heat ?? 0];
  const wide = (inSun?.length ?? 0) > 8 ? 84 : 66;
  return (
    <svg viewBox="0 0 460 262" preserveAspectRatio="xMaxYMax meet" aria-hidden focusable="false" data-kind={kind}>
      <path className={css.arc} d={`M${FROM} Q${BEND} ${TO}`} fill="none" stroke="#7fbfb0" strokeWidth="1.5" strokeDasharray="2 6" strokeLinecap="round" />
      {sun.state === "OVER" || sun.state === "ON" ? null : <g className={css.day}>{close ? null : <circle cx={TO[0]} cy={TO[1]} r="5" fill="#fff" stroke="#02665e" strokeWidth="2.5" />}<text x={close ? x + 34 : TO[0] + 12} y={(close ? y : TO[1]) + 5} fontSize="14" fontWeight="650" fill="#02665e">{startsOn ? shortDay(startsOn) : "Dates to come"}</text></g>}
      {inSun || sun.state === "OVER" ? null : <circle className={css.day} cx="92" cy="166" r="30" fill="#7fe0c8" opacity=".7" />}
      <Ground {...landOf(region, kind)} sea={kind === "SAIL"} />
      <path className={css.road} pathLength={100} d={WAY[kind]} fill="none" stroke="#7fe0c8" strokeWidth="3" strokeLinecap="round" />
      <path className={css.runner} pathLength={100} d={WAY[kind]} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <Heart kind={kind} />
      {inSun ? <g className={css.sunX} style={{ "--dx": `${FROM[0] - x}px` } as CSSProperties}><g className={css.sunY} style={{ "--dy": `${FROM[1] - y}px` } as CSSProperties}>
        <circle className={css.glow} cx={x} cy={y} r="27" fill={color} />
        <g transform={`translate(${x} ${y})`}><Clock part={ending?.part ?? null} color={color} /></g>
        <rect x={x - wide / 2} y={y + 24} width={wide} height="21" rx="4" fill={color} stroke="#fff" strokeWidth="1.5" />
        <text x={x} y={y + 39.5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">{inSun}</text>
      </g></g> : null}
    </svg>
  );
}
