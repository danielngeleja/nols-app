import type { Metadata } from "next";
import type { ReactNode } from "react";

type Props = { params: Promise<{ code: string }>; children: ReactNode };
const site = process.env.NEXT_PUBLIC_APP_URL || "https://nolsaf.com";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const fallback: Metadata = { title: "Explore stays", description: "Explore stays on NoLSAF." };
  if (!/^[a-f0-9]{20}$/.test(code)) return fallback;
  try {
    const api = (process.env.API_ORIGIN || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");
    const response = await fetch(`${api}/api/public/sales-portfolios/${encodeURIComponent(code)}`, { cache: "no-store" });
    if (!response.ok) return fallback;
    const data = await response.json();
    const name = String(data?.partner?.name || "NoLSAF Sales Partner");
    const total = Number(data?.total || 0);
    const title = `Explore stays with ${name}`;
    const socialTitle = `${title} | NoLSAF`;
    const description = total > 0 ? `Explore ${total} NoLSAF ${total === 1 ? "stay" : "stays"} with ${name}.` : `Explore NoLSAF stays with ${name}.`;
    const image = data?.properties?.find((p: any) => typeof p.primaryImage === "string" && /^https:\/\//i.test(p.primaryImage))?.primaryImage;
    const url = `${site.replace(/\/+$/, "")}/public/sales-partner/${encodeURIComponent(code)}`;
    return { title, description, alternates: { canonical: url }, openGraph: { title: socialTitle, description, url, type: "website", ...(image ? { images: [{ url: image, alt: socialTitle }] } : {}) }, twitter: { card: image ? "summary_large_image" : "summary", title: socialTitle, description, ...(image ? { images: [image] } : {}) } };
  } catch { return fallback; }
}

export default function Layout({ children }: Props) { return children; }
