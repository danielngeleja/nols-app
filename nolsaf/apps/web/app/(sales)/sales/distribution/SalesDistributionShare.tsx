"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink, Globe2, Instagram, Link2, MessageCircle, QrCode, Share2, Smartphone } from "lucide-react";

export default function SalesDistributionShare({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tracked = (channel: string) => `${url}${url.includes("?") ? "&" : "?"}channel=${channel}`;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => { document.removeEventListener("mousedown", closeOutside); document.removeEventListener("keydown", closeEscape); };
  }, [open]);

  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"); }, []);
  const nativeShare = async () => {
    try { await navigator.share({ title: "NoLSAF collection", text: "Explore my NoLSAF collection", url: tracked("other") }); } catch { /* Cancelled. */ }
  };
  // Print it on cards, flyers or a front desk sign; scans are reported as "QR code".
  const downloadQr = async () => {
    try {
      const QRCode = (await import("qrcode")).default;
      const data = await QRCode.toDataURL(tracked("qr"), { width: 1024, margin: 2, color: { dark: "#073f35", light: "#ffffff" } });
      const link = document.createElement("a");
      link.href = data;
      link.download = "NoLSAF-collection-qr.png";
      link.click();
    } catch { /* The menu stays usable. */ }
  };

  const copy = async (channel: string) => {
    try {
      await navigator.clipboard.writeText(tracked(channel));
      setCopied(channel);
      window.setTimeout(() => setCopied((current) => current === channel ? null : current), 1800);
    } catch { setCopied(null); }
  };

  return <div ref={root} className="relative flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-solid border-slate-200 bg-white px-3 py-2.5 shadow-sm sm:flex-nowrap">
    <div className="flex min-w-0 flex-1 items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-[#02665e]"><Link2 className="h-4 w-4" /></span><div className="min-w-0"><p className="m-0 text-xs font-bold text-slate-900">Your collection link</p><p className="m-0 max-w-[44rem] truncate text-xs text-slate-500" title={url}>{url.replace(/^https?:\/\//, "")}</p></div></div>
    <button type="button" onClick={() => void copy("copy")} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-[#02665e] hover:bg-emerald-100">{copied === "copy" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied === "copy" ? "Copied" : "Copy link"}</button>
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="menu" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-solid border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"><Share2 className="h-3.5 w-3.5" />Share<ChevronDown className="h-3 w-3" /></button>
    {open ? <div role="menu" aria-label="Share collection" className="absolute right-2 top-[calc(100%+6px)] z-30 w-52 rounded-lg border border-solid border-slate-200 bg-white p-1.5 shadow-xl">
      <button role="menuitem" type="button" onClick={() => { void copy("instagram"); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md border-0 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"><Instagram className="h-4 w-4" />Copy for Instagram</button>
      <button role="menuitem" type="button" onClick={() => { void copy("tiktok"); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md border-0 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"><Share2 className="h-4 w-4" />Copy for TikTok</button>
      <button role="menuitem" type="button" onClick={() => { void copy("website"); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md border-0 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"><Globe2 className="h-4 w-4" />Copy for website</button>
      <a role="menuitem" href={`https://wa.me/?text=${encodeURIComponent(`Explore my NoLSAF collection: ${tracked("whatsapp")}`)}`} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-slate-700 no-underline hover:bg-slate-50"><MessageCircle className="h-4 w-4" />WhatsApp</a>
      <a role="menuitem" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(tracked("facebook"))}`} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-slate-700 no-underline hover:bg-slate-50"><Share2 className="h-4 w-4" />Facebook</a>
      {canShare ? <button role="menuitem" type="button" onClick={() => { void nativeShare(); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md border-0 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"><Smartphone className="h-4 w-4" />Share from this phone</button> : null}
      <button role="menuitem" type="button" onClick={() => { void downloadQr(); setOpen(false); }} className="flex w-full items-center gap-2 rounded-md border-0 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"><QrCode className="h-4 w-4" />Download QR code</button>
      <a role="menuitem" href={url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md border-0 border-t border-solid border-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 no-underline hover:bg-slate-50"><ExternalLink className="h-4 w-4" />Preview page</a>
    </div> : null}
  </div>;
}
