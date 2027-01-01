"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import top from "../owner-top-bar.module.css";

/** Our photo host can centre a picture on the face, so a full-length photo still shows who it is. */
export function facePhoto(url: string, pixels: number): string {
  try {
    const at = new URL(url);
    if (at.hostname !== "res.cloudinary.com" || !at.pathname.includes("/image/upload/")) return url;
    at.pathname = at.pathname.replace("/image/upload/", `/image/upload/c_thumb,g_face,z_0.8,w_${pixels},h_${pixels},f_auto,q_auto/`);
    return at.toString();
  } catch {
    return url;
  }
}

/** The owner's face, then the photo as it was uploaded, then their initial: whichever loads first. */
export default function OwnerPhoto({ url, name, large }: { url: string | null; name: string; large?: boolean }) {
  const [failed, setFailed] = useState<string[]>([]);
  useEffect(() => setFailed([]), [url]);
  const src = url ? [facePhoto(url, 120), url].find((option) => !failed.includes(option)) : undefined;
  return (
    <span className={top.photo} data-large={large || undefined}>
      {src ? <img src={src} alt="" decoding="async" onError={() => setFailed((before) => [...before, src])} /> : (name.trim().charAt(0) || "O").toUpperCase()}
    </span>
  );
}
