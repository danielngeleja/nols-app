/* eslint-disable @next/next/no-img-element */
import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { kindOf, landOf } from "@/lib/eventScene";
import { namedYear } from "@/lib/eventSeo";
import { eventDays, inWords, placesLine, readEventPage } from "@/lib/eventStays";
import { OG_IMAGE } from "@/lib/seo";
import { svgText } from "@/lib/svgText";
import { Ground, Heart, WAY } from "../sceneParts";

export const runtime = "nodejs";

/** The picture an event is shared with: its name, days and city over the same land its page shows. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, city = new URL(request.url).searchParams.get("city") ?? "";
  try {
    const page = await readEventPage(slug, "", /^[a-z0-9-]{1,60}$/.test(city) ? city : "");
    if (!page) return new Response("Not found", { status: 404 });
    const { event } = page, place = event.places.find((p) => p.slug === page.city), one = Boolean(place) && (Boolean(city) || event.places.length === 1);
    const name = namedYear(event), kind = kindOf(event.name, inWords(event.story)), land = landOf(place?.region ?? event.places[0]?.region ?? null, kind);
    const where = one ? `${place!.region}, ${place!.countryName}` : placesLine(event.places);
    const scene = svgText(
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-340 -158 800 420" width="1200" height="630">
        <Ground {...land} sea={kind === "SAIL"} />
        <path d={WAY[kind]} fill="none" stroke="#7fe0c8" strokeWidth="3" strokeLinecap="round" />
        <Heart kind={kind} />
      </svg>,
    );
    const logo = fs.readFileSync(path.join(process.cwd(), "public", "assets", "NoLS2025-04.png")).toString("base64");
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "52px 64px", background: "linear-gradient(#d3ebe3, #f1faf7 80%)", color: "#10221f" }}>
          <img src={`data:image/svg+xml;base64,${Buffer.from(scene).toString("base64")}`} alt="" width={1200} height={630} style={{ position: "absolute", left: 0, top: 0 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, color: "#02665e" }}><img src={`data:image/png;base64,${logo}`} alt="" width={104} height={104} style={{ margin: "-27px -26px" }} />NoLSAF</div>
          <div style={{ display: "flex", marginTop: 34, fontSize: 32, color: "#02665e" }}>{event.ended ? "This event was held" : "Places to stay for"}</div>
          <div style={{ display: "block", width: 1060, marginTop: 4, fontSize: name.length <= 26 ? 76 : name.length <= 44 ? 60 : 46, lineHeight: 1.12, letterSpacing: -2, lineClamp: 2 }}>{name}</div>
          <div style={{ display: "flex", marginTop: 16, fontSize: 34, color: "#334944" }}>{eventDays(event)}</div>
          <div style={{ display: "flex", position: "absolute", left: 64, bottom: 38, fontSize: 28, color: "#ffffff" }}>{where}</div>
        </div>
      ),
      { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" } },
    );
  } catch {
    return new Response(null, { status: 307, headers: { Location: OG_IMAGE.url, "Cache-Control": "no-store" } });
  }
}
