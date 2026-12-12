import { payoutWalletNumber } from "./payoutPhone";
export function companyContactUrl(kind: "email" | "phone" | "website", value: string): string | null {
  const text = value.trim();
  if (kind === "email") return /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(text) ? `mailto:${encodeURIComponent(text)}` : null;
  if (kind === "phone") { if (!/^[+\d\s().-]+$/.test(text)) return null; const normalized = text.replace(/[\s().-]/g, ""); return /^\+?\d{6,15}$/.test(normalized) ? `tel:${normalized}` : null; }
  if (!text || /[\s\x00-\x1F]/.test(text) || text.startsWith("/") || /^[a-z][a-z\d+.-]*:/i.test(text) && !/^https?:\/\//i.test(text)) return null;
  try { const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); return ["https:","http:"].includes(url.protocol) && !url.username && !url.password && url.hostname.includes(".") ? url.toString() : null; } catch { return null; }
}

export function companyWhatsAppUrl(value: string): string | null {
  const phone = companyContactUrl("phone", value); if (!phone) return null;
  const number = phone.slice(4);
  const international = payoutWalletNumber(number) ?? ( /^\+?[1-9]\d{8,14}$/.test(number) ? number.replace(/^\+/, "") : null );
  return international ? `https://wa.me/${international}` : null;
}
