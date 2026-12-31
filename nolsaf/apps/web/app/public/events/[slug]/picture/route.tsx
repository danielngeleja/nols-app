/* eslint-disable @next/next/no-img-element */
import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { logoOf, topBackers, type Backer } from "@/lib/backers";
import { kindOf, landOf } from "@/lib/eventScene";
import { namedYear } from "@/lib/eventSeo";
import { eventDays, inWords, placesLine, readEventPage } from "@/lib/eventStays";
import { OG_IMAGE } from "@/lib/seo";
import { svgText } from "@/lib/svgText";
import { Ground, Heart, WAY } from "../sceneParts";

export const runtime = "nodejs";

/** A sponsor's logo, drawn into the picture. One that cannot be read in time is written as a name. */
async function logoIn(b: Backer): Promise<string | null> {
  const src = logoOf(b);
  if (!src) return null;
  try {
    if (src.startsWith("/")) return `data:image/png;base64,${fs.readFileSync(path.join(process.cwd(), "public", src)).toString("base64")}`;
    const answer = await fetch(src.replace("/upload/", "/upload/f_png,h_160/"), { signal: AbortSignal.timeout(2500) });
    return answer.ok ? `data:image/png;base64,${Buffer.from(await answer.arrayBuffer()).toString("base64")}` : null;
  } catch { return null; }
}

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
    const off = page.programme?.stage === "OFF", programme = event.ended || off ? null : page.programme ?? null, sells = programme?.stage === "SELLING" && !programme.soldOut;
    const backers = programme ? await Promise.all(topBackers(programme.backers ?? []).slice(0, 3).map(async (b) => ({ name: b.name, src: await logoIn(b) }))) : [];
    const says = !programme ? "Places to stay for" : sells ? "Race number and bed, one payment" : programme.stage === "COMING" ? "Entries open soon, with your bed" : "Come and support";
    const logo = fs.readFileSync(path.join(process.cwd(), "public", "assets", "NoLS2025-04.png")).toString("base64");
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "52px 64px", background: "linear-gradient(#d3ebe3, #f1faf7 80%)", color: "#10221f" }}>
          <img src={`data:image/svg+xml;base64,${Buffer.from(scene).toString("base64")}`} alt="" width={1200} height={630} style={{ position: "absolute", left: 0, top: 0 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, color: "#02665e" }}><img src={`data:image/png;base64,${logo}`} alt="" width={104} height={104} style={{ margin: "-27px -26px" }} />NoLSAF</div>
          {programme ? (
            <div style={{ display: "flex", alignSelf: "flex-start", alignItems: "center", marginTop: 26, padding: "12px 24px", borderRadius: 10, background: "#063f3a", color: "#ffffff", fontSize: 30 }}>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#f4b740" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 16 }}><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" /><path d="M13 5v2" /><path d="M13 17v2" /><path d="M13 11v2" /></svg>
              {says}
            </div>
          ) : <div style={{ display: "flex", marginTop: 34, fontSize: 32, color: "#02665e" }}>{event.ended ? "This event was held" : page.programme?.calledOff ? "Called off" : off ? "Coming to NoLSAF" : says}</div>}
          <div style={{ display: "block", width: 1060, marginTop: 4, fontSize: name.length <= 26 ? 76 : name.length <= 44 ? 60 : 46, lineHeight: 1.12, letterSpacing: -2, lineClamp: 2 }}>{name}</div>
          <div style={{ display: "flex", marginTop: 16, fontSize: 34, color: "#334944" }}>{eventDays(event)}</div>
          <div style={{ display: "flex", position: "absolute", left: 64, bottom: 38, fontSize: 28, color: "#ffffff" }}>{where}</div>
          {backers.length ? (
            <div style={{ display: "flex", position: "absolute", right: 56, top: 44, alignItems: "center", padding: "14px 26px", borderRadius: 12, background: "#ffffff" }}>
              <div style={{ display: "flex", marginRight: 22, fontSize: 24, color: "#566b65" }}>With</div>
              {backers.map((b, i) => <div key={b.name} style={{ display: "flex", alignItems: "center", marginLeft: i ? 26 : 0, height: 58, fontSize: 28, color: "#063f3a" }}>{b.src ? <img src={b.src} alt="" height={58} style={{ height: 58, maxWidth: 170, objectFit: "contain" }} /> : b.name}</div>)}
            </div>
          ) : null}
        </div>
      ),
      { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400" } },
    );
  } catch {
    return new Response(null, { status: 307, headers: { Location: OG_IMAGE.url, "Cache-Control": "no-store" } });
  }
}
