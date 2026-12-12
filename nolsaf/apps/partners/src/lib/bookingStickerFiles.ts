import * as FileSystem from "expo-file-system/legacy";
import { requireOptionalNativeModule } from "expo";
import { Platform, Share } from "react-native";
import { bookingStickerSvg,type BookingSticker } from "../bookingSticker";
type StickerPrintModule = { print: (options: {html:string}) => Promise<unknown> };
function stickerPrintModule():StickerPrintModule|null {
  if(Platform.OS === "web")return null;
  try { const native=requireOptionalNativeModule<StickerPrintModule>("ExpoPrint"); return native && typeof native.print === "function" ? native : null; } catch { return null; }
}
export function stickerPrintAvailable(){return stickerPrintModule() !== null;}
export async function printBookingSticker(sticker:BookingSticker){
  const print=stickerPrintModule();
  if(!print)throw new Error("Printing is unavailable in this app build. Save the printable sticker instead.");
  const svg=bookingStickerSvg(sticker);
  await print.print({html:`<!doctype html><html><head><meta charset="utf-8"/><style>@page{size:105mm 148mm;margin:0}body{margin:0;width:105mm;height:148mm;display:flex;align-items:center;justify-content:center;-webkit-print-color-adjust:exact;print-color-adjust:exact}svg{width:95mm;height:95mm}</style></head><body>${svg}</body></html>`});
}
export async function saveBookingSticker(sticker:BookingSticker){
  const filename=`NoLSAF-booking-sticker-${sticker.title.replace(/[^a-zA-Z0-9]+/g,"-").slice(0,70)}.svg`,content=bookingStickerSvg(sticker);
  if(Platform.OS==="web"){const url=URL.createObjectURL(new Blob([content],{type:"image/svg+xml"}));const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return true;}
  if(Platform.OS==="android"){const permission=await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();if(!permission.granted)return false;const uri=await FileSystem.StorageAccessFramework.createFileAsync(permission.directoryUri,filename,"image/svg+xml");await FileSystem.writeAsStringAsync(uri,content,{encoding:FileSystem.EncodingType.UTF8});return true;}
  if(!FileSystem.cacheDirectory)throw new Error("Sticker storage is unavailable.");
  const uri=FileSystem.cacheDirectory+filename;await FileSystem.writeAsStringAsync(uri,content,{encoding:FileSystem.EncodingType.UTF8});const result=await Share.share({url:uri,title:"NoLSAF booking sticker"});return result.action!==Share.dismissedAction;
}
