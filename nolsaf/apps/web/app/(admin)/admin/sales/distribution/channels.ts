import { Copy, Facebook, Globe, Instagram, Link2, MessageCircle, Music2, QrCode, Search, type LucideIcon } from "lucide-react";

/** The sign of each channel a link can travel on. */
export const CHANNEL: Record<string, LucideIcon> = { whatsapp: MessageCircle, instagram: Instagram, facebook: Facebook, tiktok: Music2, qr: QrCode, copy: Copy, search: Search, website: Globe, direct: Link2 };
