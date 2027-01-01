"use client";

import { useEffect, useRef, useState } from "react";

export type CameraView = "opening" | "looking" | "cannot" | "blocked";

/** The back camera, open for as long as the desk is. `hold` keeps it from reading while an answer is on the screen. */
export function useQrCamera({ on, hold, onText }: { on: boolean; hold: boolean; onText: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), latest = useRef({ hold, onText });
  const [view, setView] = useState<CameraView>("opening"), [turn, setTurn] = useState(0);
  useEffect(() => { latest.current = { hold, onText }; }, [hold, onText]);
  useEffect(() => {
    if (!on) return;
    let here = true, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    const start = async () => {
      const Detector = (globalThis as any).BarcodeDetector;
      const formats: string[] = await Promise.resolve(Detector?.getSupportedFormats?.()).then((f) => f ?? [], () => []);
      if (!here) return;
      if (!formats.includes("qr_code") || !navigator.mediaDevices?.getUserMedia) return setView("cannot");
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }); } catch { if (here) setView("blocked"); return; }
      if (!here || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      await video.current.play().catch(() => {});
      if (!here) return;
      setView("looking");
      const detector = new Detector({ formats: ["qr_code"] });
      // About seven looks a second is quick enough, and saves the battery of a phone that scans all day.
      const look = async () => {
        if (!here) return;
        if (video.current && !latest.current.hold && !document.hidden) {
          const seen = await detector.detect(video.current).catch(() => []);
          if (here && seen[0]?.rawValue && !latest.current.hold) latest.current.onText(String(seen[0].rawValue));
        }
        timer = setTimeout(look, 140);
      };
      void look();
    };
    void start();
    return () => { here = false; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on, turn]);
  return { video, view, again: () => { setView("opening"); setTurn((n) => n + 1); } };
}
