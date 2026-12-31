import { behind, type ProgrammeShort } from "./eventStays";

/** A page to print: a guest or an owner reads it on a wall and opens the event from its QR code. */
export async function downloadPoster({ event, days, region, link, guests = false, programme = null }: { programme?: ProgrammeShort | null; event: string; days: string; region: string; link: string; guests?: boolean }): Promise<void> {
  const QR: any = await import("qrcode");
  const code = document.createElement("canvas");
  await (QR.toCanvas ?? QR.default.toCanvas)(code, link, { width: 520, margin: 1, color: { dark: "#10221f", light: "#ffffff" } });
  const page = document.createElement("canvas");
  page.width = 1240; page.height = 1754;
  const pen = page.getContext("2d")!;
  const write = (text: string, size: number, y: number, color: string, weight = 700) => {
    pen.fillStyle = color; pen.textAlign = "center"; pen.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
    const lines: string[] = [];
    for (const word of text.split(" ")) {
      const last = lines[lines.length - 1];
      if (last !== undefined && pen.measureText(`${last} ${word}`).width <= 1040) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
    }
    lines.forEach((line, i) => pen.fillText(line, 620, y + i * size * 1.22, 1100));
    return y + lines.length * size * 1.22;
  };
  pen.fillStyle = "#fff"; pen.fillRect(0, 0, 1240, 1754);
  pen.fillStyle = "#0b3a35"; pen.fillRect(0, 0, 1240, 620);
  write("NoLSAF", 46, 110, "#7fe0c8");
  const y = write(guests ? `Going to ${event}?` : `${event} is coming to ${region}`, 78, 250, "#ffffff");
  write(days, 38, y + 10, "#c9ecdf", 500);
  const next = write(guests ? programme?.stage === "SELLING" ? "Your bed and your race number" : "Find your bed close by" : "Is your place near the venue?", 60, 750, "#10221f");
  write(guests ? programme?.stage === "SELLING" ? "Scan, choose your place and pay once" : programme?.stage === "COMING" ? "Entries open soon. Scan to see the places" : "Scan, choose your nights and book" : "Scan, see how far it is, and list it for guests", 38, next + 4, "#40564f", 500);
  pen.drawImage(code, 360, 900);
  write(link.replace(/^https?:\/\/(www\.)?|\?.*$/g, ""), 27, 1490, "#02665e", 600);
  write(programme?.stage === "OFF" ? "" : programme ? behind(programme) : "NoLSAF is not the organiser or an official partner of this event", 25, 1690, "#566b65", 400);
  const a = document.createElement("a");
  a.href = page.toDataURL("image/png");
  a.download = `NoLSAF ${event} ${region}${guests ? " guests" : ""}.png`.replace(/[\\/:*?"<>|]/g, "");
  a.click();
}
