import type { Land } from "@/lib/eventScene";

const ROAD = ["M60 184C100 174 140 177 180 176", "M180 176C220 175 262 172 300 164"];
/** The way from the bed to the start line, over the land the event is held on. The done part is green. Same drawing in the app and on the website. */
export default function TicketScene({ land, stop, off }: { land: Land; stop: number; off: boolean }) {
  const far = off ? "#6d837d" : "#0b7f75", near = off ? "#7b908a" : "#2b9484";
  return (
    <svg viewBox="0 0 360 206" aria-hidden="true">
      <rect width="360" height="190" fill={off ? "#5d736d" : "#02665e"} />
      {land === "MOUNTAIN" ? <><path d="M0 172C62 162 122 142 176 106 190 96 202 92 214 93L252 92C266 92 276 98 288 108 318 134 340 146 360 152V190H0Z" fill={far} /><path d="M170 110C188 97 202 92 214 93L252 92C266 92 278 99 292 111L276 109 264 121 250 107 234 125 218 108 202 121 188 107Z" fill="#fff" /></> : null}
      {land === "HILLS" ? <><path d="M0 152C60 122 118 118 176 142 232 110 300 104 360 132V190H0Z" fill={far} /><path d="M0 172C80 140 150 150 210 156 270 134 320 138 360 150V190H0Z" fill={near} /></> : null}
      {land === "WATER" ? <><path d="M0 134H360V190H0Z" fill={far} /><path d="M18 146h34M84 154h24M150 144h40M318 145h28M296 154h20" stroke="#8fd6c5" strokeWidth="2" strokeLinecap="round" /><path d="M232 146H284C280 154 274 157 266 157H248C240 157 235 154 232 146Z" fill="#8fd6c5" /><path d="M238 142C242 118 256 102 286 96 285 114 284 130 280 142Z" fill="#fff" /></> : null}
      <path d="M0 172C90 150 150 156 200 163S300 158 360 148V206H0Z" fill="#eef8f5" />
      <path d={`${ROAD[0]} ${ROAD[1]}`} fill="none" stroke="#dba96a" strokeWidth="3" strokeDasharray="7 5" />
      {ROAD.map((way, n) => (stop > n && !off ? <path key={way} d={way} fill="none" stroke="#02665e" strokeWidth="3" /> : null))}
    </svg>
  );
}
