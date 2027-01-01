/** The home being asked for, drawn from the answers: its kind, a bed for each bedroom, and what stands in the living room. Dashed is not said yet. */
import type { HomeNeed } from "@/lib/homeRequest";
import css from "./home-drawing.module.css";

const LEFT = 70, WIDE = 180;

export default function HomeDrawing({ need }: { need: HomeNeed }) {
  const { kind, bedrooms, furnishing, per } = need, tall = kind === "APARTMENT" || kind === "HOTEL";
  const rooms = Number(bedrooms) || 2, room = WIDE / rooms, any = !bedrooms;
  return (
    <svg className={css.home} viewBox="0 0 320 236" aria-hidden>
      {per === "month"
        ? <g key="sun" className={css.up}><circle cx="282" cy="44" r="15" fill="#f4b740" /><path d="M282 18v-7M282 77v-7M308 44h7M249 44h7M300 26l5-5M259 67l5-5M300 62l5 5M259 21l5 5" stroke="#f4b740" strokeWidth="3" strokeLinecap="round" /></g>
        : <g key="moon" className={css.up}><path d="M290 28a18 18 0 1 0 8 27 15 15 0 0 1-8-27z" fill="#02665e" /><path d="M306 24v6M303 27h6M258 24v5M255.500 26.500h5" stroke="#02665e" strokeWidth="2" strokeLinecap="round" /></g>}
      <path d="M58-34a11 11 0 0 1 21-6 14 14 0 0 1 26 5 9 9 0 0 1 1 18H60a9 9 0 0 1-2-17zM206-62a9 9 0 0 1 17-5 11 11 0 0 1 21 4 7 7 0 0 1 1 14h-37a7 7 0 0 1-2-13z" fill="#fff" />
      <path d="M0 214c60-12 120-9 180-7s100-2 140-8v37H0z" fill="#a8d8cb" />
      <path d="M150 215h20c4 9 16 14 34 21h-58c4-7 6-13 4-21z" fill="#fff" opacity=".85" />
      <path d="M34 214v-26" stroke="#4f9486" strokeWidth="4" strokeLinecap="round" /><circle cx="34" cy="176" r="18" fill="#6fb5a6" /><circle cx="281" cy="196" r="13" fill="#6fb5a6" /><path d="M281 212v-12" stroke="#4f9486" strokeWidth="3.500" strokeLinecap="round" />

      {/* What stands over the bedrooms: a pitched roof, or more floors. */}
      {tall ? (
        <g key={kind} className={css.up}>
          <path d="M70 38h180v82H70z" fill="#fff" stroke="#063f3a" strokeWidth="3" /><path d="M62 38h196" stroke="#063f3a" strokeWidth="6" strokeLinecap="round" /><path d="M70 79h180" stroke="#063f3a" strokeWidth="2" />
          {[50, 90].map((y) => [84, 126, 168, 210].map((x, i) => <rect key={`${x}-${y}`} x={x} y={y} width="26" height="19" rx="2" fill={(i + y) % 3 ? "#cfeae1" : "#f8d98f"} stroke="#02665e" strokeWidth="1.800" />))}
          {kind === "HOTEL" ? <g><path d="M126 38v-7M194 38v-7" stroke="#063f3a" strokeWidth="3" /><rect x="112" y="8" width="96" height="24" rx="4" fill="#02665e" /><text x="160" y="25" textAnchor="middle" fontSize="14" fontWeight="700" letterSpacing="3" fill="#fff">HOTEL</text></g> : null}
        </g>
      ) : (
        <g key="roof" className={css.up}>
          {kind ? <path d="M204 82V58h18v36" fill="#fff" stroke="#063f3a" strokeWidth="3" /> : null}
          <path d="M54 121 160 54l106 67z" fill={kind ? "#02665e" : "#fff"} stroke={kind ? "#063f3a" : "#5fa294"} strokeWidth="3" strokeLinejoin="round" strokeDasharray={kind ? undefined : "7 6"} />
          {kind ? <circle cx="160" cy="95" r="9" fill="#f8d98f" stroke="#063f3a" strokeWidth="2.500" /> : null}
        </g>
      )}

      <path d={`M${LEFT} 120h${WIDE}v95h-${WIDE}z`} fill="#fff" stroke="#063f3a" strokeWidth="3" strokeLinejoin="round" />
      <path d={`M${LEFT} 163h${WIDE}`} stroke="#063f3a" strokeWidth="2.500" />
      <g key={`beds-${bedrooms}`} className={css.up}>
        {Array.from({ length: rooms }, (_, i) => {
          const middle = LEFT + room * (i + 0.5), line = any ? { fill: "none", stroke: "#5fa294", strokeDasharray: "4 3.500" } : { fill: "#02665e", stroke: "#02665e" };
          return (
            <g key={i}>
              {i ? <path d={`M${LEFT + room * i} 120v43`} stroke="#063f3a" strokeWidth="2" /> : null}
              <path d={`M${middle - 20} 160v-19M${middle + 20} 160v-9`} stroke={line.stroke} strokeWidth="3" strokeLinecap="round" />
              <rect x={middle - 19} y="149" width="38" height="8" rx="2" strokeWidth="1.500" {...line} /><rect x={middle - 17} y="143" width="12" height="6" rx="2.500" fill={any ? "none" : "#f4b740"} stroke={any ? "#5fa294" : "none"} strokeWidth="1.500" strokeDasharray={any ? "3 3" : undefined} />
            </g>
          );
        })}
        {bedrooms === "3" ? <g><circle cx="250" cy="141" r="11" fill="#f4b740" stroke="#fff" strokeWidth="2.500" /><path d="M250 136v10M245 141h10" stroke="#063f3a" strokeWidth="2.500" strokeLinecap="round" /></g> : null}
      </g>

      {/* The living room, and the way in. */}
      <path d="M146 215v-37h28v37" fill="#02665e" stroke="#063f3a" strokeWidth="2.500" /><circle cx="168" cy="198" r="2" fill="#f8d98f" />
      {kind === "HOTEL" ? <path d="M136 176h48l5 9h-58z" fill="#f4b740" stroke="#063f3a" strokeWidth="2" strokeLinejoin="round" /> : null}
      <g key={`in-${furnishing}-${per}`} className={css.up}>
        {per === "night" || furnishing === "FURNISHED" ? <Living full /> : furnishing === "SEMI" ? <Living /> : furnishing === "UNFURNISHED" ? null : <path d="M84 211v-15a5 5 0 0 1 5-5h36a5 5 0 0 1 5 5v15z" fill="none" stroke="#5fa294" strokeWidth="2" strokeDasharray="4 3.500" />}
      </g>
    </svg>
  );
}

function Living({ full }: { full?: boolean }) {
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      {full ? <><path d="M86 200v-7a5 5 0 0 1 5-5h32a5 5 0 0 1 5 5v7" fill="#7cc5b6" stroke="#02665e" strokeWidth="2" /><path d="M82 211v-11h50v11z" fill="#7cc5b6" stroke="#02665e" strokeWidth="2" /></> : null}
      <path d="M192 211h22M196 211v-10h14v10" fill="none" stroke="#02665e" strokeWidth="2.500" />
      {full ? <><rect x="190" y="180" width="26" height="16" rx="2" fill="#063f3a" /><path d="M236 211v-24" stroke="#02665e" strokeWidth="2.500" /><path d="M228 187l4-11h8l4 11z" fill="#f4b740" /></> : <path d="M94 212v-8h26v8M107 204v-14M100 190h14" fill="none" stroke="#02665e" strokeWidth="2.500" />}
    </g>
  );
}
