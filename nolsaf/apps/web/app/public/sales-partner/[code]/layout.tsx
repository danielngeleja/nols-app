import type { Metadata } from "next";
import type { ReactNode } from "react";

type Props = { params: Promise<{ code: string }>; children: ReactNode };
const site = process.env.NEXT_PUBLIC_APP_URL || "https://nolsaf.com";

/** WhatsApp and Facebook want a wide JPEG; Cloudinary cuts one from the stored photo. */
function socialImage(url: string): string {
  return /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/v\d+\//.test(url) ? url.replace("/image/upload/", "/image/upload/f_jpg,q_auto,w_1200,h_630,c_fill,g_auto/") : url;
}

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
    const tours: any[] = Array.isArray(data?.tours) ? data.tours : [];
    const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
    const what = tours.length && total ? "stays and tours" : tours.length ? "tours" : "stays";
    const amount = [total > 0 ? count(total, "stay") : null, tours.length ? count(tours.length, "tour") : null].filter(Boolean).join(" and ");
    const title = `Explore ${what} with ${name}`;
    const socialTitle = `NoLSAF | ${title}`;
    const description = amount ? `Explore ${amount} on NoLSAF with ${name}.` : `Explore NoLSAF stays with ${name}.`;
    const photo = [...(data?.properties || []).map((p: any) => p?.primaryImage), ...tours.map((t: any) => t?.photo)].find((url) => typeof url === "string" && /^https:\/\//i.test(url)) as string | undefined;
    const image = photo ? socialImage(photo) : undefined;
    const url = `${site.replace(/\/+$/, "")}/public/sales-partner/${encodeURIComponent(code)}`;
    return { title, description, alternates: { canonical: url }, openGraph: { title: socialTitle, description, url, type: "website", ...(image ? { images: [{ url: image, alt: socialTitle }] } : {}) }, twitter: { card: image ? "summary_large_image" : "summary", title: socialTitle, description, ...(image ? { images: [image] } : {}) } };
  } catch { return fallback; }
}

export default function Layout({ children }: Props) { return children; }
