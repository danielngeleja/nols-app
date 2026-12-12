import { beforeEach,expect,it,vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import QRCode from "qrcode";
import { bookingStickerSvg,fetchBookingSticker } from "./bookingSticker";
const url="https://www.nolsaf.com/public/properties/test-public-key?src=qr&qr=sticker";
const sticker={title:"Ocean & Garden",place:"Dar es Salaam",rentalMode:"NIGHTLY" as const,url,qrSvg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path fill="#fff" d="M0 0h21v21H0z"/></svg>'};
beforeEach(()=>{request.mockReset();request.mockResolvedValue({sticker});});
it("loads the exact authenticated sticker API used by web",async()=>{
 expect(await fetchBookingSticker("session",7)).toEqual(sticker);expect(request).toHaveBeenCalledWith("/api/owner/properties/7/booking-sticker",{token:"session"});
});
it("keeps the server's booking destination, tracking and QR unchanged",async()=>{
 const qrSvg=await QRCode.toString(url,{type:"svg",margin:0,errorCorrectionLevel:"H"});const svg=bookingStickerSvg({...sticker,qrSvg});
 expect(svg).toContain(qrSvg.match(/<path[^>]+d="[^"]+"[^>]*\/?\>/)![0]);expect(svg).toContain('width="95mm"');expect(svg).toContain('transform="translate(240 223) scale(');expect(svg.match(/<svg\b/g)).toHaveLength(1);expect(svg).toContain("Ocean &amp; Garden");
});
it("uses rent wording only for long stays and safely escapes property names",()=>{
 const svg=bookingStickerSvg({...sticker,rentalMode:"LONG_STAY",title:'<script>unsafe</script>'});expect(svg).toContain("Rent, Pay");expect(svg).toContain("this home");expect(svg).not.toContain("<script>");expect(svg).toContain("&lt;script&gt;");
});
it("does not substitute a guessed property URL or a fake QR on an invalid response",async()=>{
 for(const changed of [{url:"https://evil.test/"},{url:"javascript:alert(1)"},{qrSvg:'<svg onload="alert(1)"></svg>'},{qrSvg:'<svg><image href="https://evil.test"/></svg>'}]){
  request.mockResolvedValue({sticker:{...sticker,...changed}});await expect(fetchBookingSticker("session",7)).rejects.toThrow();
 }
 await expect(fetchBookingSticker("session",0)).rejects.toThrow("identifier");
});
it("surfaces the real approval or unavailable error without falling back to a website",async()=>{
 request.mockRejectedValue(new Error("This property must be approved"));await expect(fetchBookingSticker("session",7)).rejects.toThrow("must be approved");expect(request).toHaveBeenCalledTimes(1);
});

it("positions the real QR paths in one transformed group rather than a nested SVG viewport",()=>{
 const svg=bookingStickerSvg({...sticker,qrSvg:'<svg width="21" height="21" viewBox="0 0 21 21"><path d="M0 0h21v21H0z"/></svg>'});
 expect(svg).toContain('transform="translate(240 223) scale('+80/21+' '+80/21+') translate(0 0)"');expect(svg).toContain('<path d="M0 0h21v21H0z"/>');expect(svg.match(/<svg\b/g)).toHaveLength(1);
});
it("rejects a malformed QR viewport before exposing it to the native preview",async()=>{
 request.mockResolvedValue({sticker:{...sticker,qrSvg:'<svg viewBox="0 0 0 0"><path d="M0 0"/></svg>'}});await expect(fetchBookingSticker("session",7)).rejects.toThrow("QR layout is invalid");
});
