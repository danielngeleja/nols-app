import { apiRequest } from "@nolsaf/native-ui";
export type BookingSticker={title:string;place:string|null;rentalMode:"NIGHTLY"|"LONG_STAY";url:string;qrSvg:string};
export async function fetchBookingSticker(token:string,id:number):Promise<BookingSticker>{
  if(!Number.isSafeInteger(id)||id<1)throw new Error("This property has no valid identifier.");
  const response=await apiRequest<{sticker?:BookingSticker}>(`/api/owner/properties/${id}/booking-sticker`,{token});
  const s=response?.sticker;
  if(!s||typeof s.title!=="string"||!s.title.trim()||!["NIGHTLY","LONG_STAY"].includes(s.rentalMode)||typeof s.url!=="string"||typeof s.qrSvg!=="string"||!/^\s*<svg\b/.test(s.qrSvg)||/<(?:script|foreignObject|image|use|iframe|style)\b|\son\w+\s*=|\b(?:href|src)\s*=/i.test(s.qrSvg))throw new Error("The sticker could not be prepared. Please refresh.");
  let url:URL;try{url=new URL(s.url);}catch{throw new Error("The sticker booking link is invalid.");}
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password||!url.pathname.startsWith("/public/properties/")||url.searchParams.get("src")!=="qr"||url.searchParams.get("qr")!=="sticker")throw new Error("The sticker booking link is invalid.");
  stickerQrParts(s.qrSvg);
  return {...s,place:typeof s.place==="string"?s.place:null};
}
function stickerQrParts(svg:string){
  const root=svg.match(/^\s*<svg\b([^>]*)>([\s\S]*?)<\/svg>\s*$/);
  const box=root?.[1].match(/\bviewBox\s*=\s*["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number);
  if(!root||!box||box.length!==4||box.some(value=>!Number.isFinite(value))||box[2]<=0||box[3]<=0)throw new Error("The sticker QR layout is invalid. Please refresh.");
  return {content:root[2],x:box[0],y:box[1],width:box[2],height:box[3]};
}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
/** A sharp, printable 95 mm sticker using the web API's exact QR image. */
export function bookingStickerSvg(sticker:BookingSticker){
  const code=stickerQrParts(sticker.qrSvg);
  // A single SVG viewport keeps native preview and exported artwork in the same coordinate system.
  const qr=`<g shape-rendering="crispEdges" transform="translate(240 223) scale(${80/code.width} ${80/code.height}) translate(${-code.x} ${-code.y})">${code.content}</g>`;
  const call=sticker.rentalMode==="LONG_STAY"?["Rent, Pay","this home"]:["Book, Pay","this property"];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="95mm" height="95mm" viewBox="0 0 380 380"><title>${escape(sticker.title)} — NoLSAF booking sticker</title><defs><clipPath id="stickerEdge"><circle cx="190" cy="190" r="184"/></clipPath></defs><circle cx="190" cy="190" r="186" fill="#ffffff" stroke="#02665e" stroke-width="8"/><g clip-path="url(#stickerEdge)"><rect x="0" y="188" width="380" height="192" fill="#02665e"/><text x="190" y="68" text-anchor="middle" font-family="Arial,sans-serif" font-size="35" fill="#02665e">NoLSAF</text><path d="M110 88h65m15 0h6m15 0h59" stroke="#02665e" stroke-width="2"/><text x="190" y="125" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#014d47">Available via</text><text x="190" y="163" text-anchor="middle" font-family="Arial,sans-serif" font-size="32" fill="#02665e">NoLSAF</text><text x="37" y="239" font-family="Arial,sans-serif" font-size="23" font-weight="700" fill="#ffffff"><tspan x="37">${call[0]}</tspan><tspan x="37" dy="29">${call[1]}</tspan><tspan x="37" dy="29">via NoLSAF.</tspan></text><circle cx="280" cy="263" r="65" fill="#ffffff" stroke="#77c0b5" stroke-width="3"/>${qr}<text x="190" y="350" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" fill="#ffffff">${escape(new URL(sticker.url).hostname.replace(/^www\./,""))}</text></g></svg>`;
}
