"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CameraOff, Keyboard, QrCode, RotateCcw, ScanLine, X, type LucideIcon } from "lucide-react";
import { codeFrom } from "./checkIn";
import css from "./check-in.module.css";

type View = "opening" | "looking" | "cannot" | "blocked" | "other";

const SAYS: Record<Exclude<View, "opening" | "looking">, { Icon: LucideIcon; title: string; note: string; again: boolean }> = {
  cannot: { Icon: ScanLine, title: "This browser cannot scan", note: "Type the 8 characters, or scan with Chrome on an Android phone.", again: false },
  blocked: { Icon: CameraOff, title: "The camera did not open", note: "Allow the camera for this site, or type the code.", again: true },
  other: { Icon: QrCode, title: "This QR has no booking code", note: "Ask the guest for the QR on their booking receipt.", again: true },
};

/** Reads a guest's QR with the camera. Only one that holds the check-in code counts. */
export default function CodeScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<() => void>(() => {});
  const [view, setView] = useState<View>("opening");
  const [turn, setTurn] = useState(0);
  const found = useRef(onCode);
  useEffect(() => { found.current = onCode; }, [onCode]);

  const start = useCallback(async (alive: () => boolean) => {
    const Detector = (globalThis as any).BarcodeDetector;
    const formats: string[] = await Promise.resolve(Detector?.getSupportedFormats?.()).then((f) => f ?? [], () => []);
    if (!alive()) return;
    // Chrome on a laptop can have the reader but no format it can read.
    if (!formats.includes("qr_code") || !navigator.mediaDevices?.getUserMedia) return setView("cannot");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    } catch {
      if (alive()) setView("blocked");
      return;
    }
    let frame = 0;
    stop.current = () => { cancelAnimationFrame(frame); stream.getTracks().forEach((t) => t.stop()); };
    if (!alive() || !video.current) return stop.current();
    video.current.srcObject = stream;
    await video.current.play().catch(() => {});
    if (!alive()) return;
    setView("looking");
    const detector = new Detector({ formats: ["qr_code"] });
    const look = async () => {
      if (!alive() || !video.current) return;
      const seen = await detector.detect(video.current).catch(() => []);
      if (!alive()) return;
      if (seen[0]?.rawValue) {
        stop.current();
        const code = codeFrom(String(seen[0].rawValue));
        return code ? found.current(code) : setView("other");
      }
      frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
  }, []);

  useEffect(() => {
    let here = true;
    void start(() => here);
    return () => { here = false; stop.current(); };
  }, [start, turn]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const says = view === "opening" || view === "looking" ? null : SAYS[view];

  return createPortal(
    <div className={css.cover} onClick={onClose}>
      <div className={css.scan} role="dialog" aria-modal="true" aria-label="Scan the guest's code" onClick={(e) => e.stopPropagation()}>
        <button type="button" className={css.shut} onClick={onClose} aria-label="Close"><X aria-hidden /></button>
        {says ? (
          <span className={css.mark} aria-hidden><says.Icon /></span>
        ) : (
          <div className={css.lens} data-on={view === "looking" || undefined}><video ref={video} playsInline muted /><i aria-hidden /></div>
        )}
        <div role="status">
          <b>{says ? says.title : view === "opening" ? "Opening the camera" : "Hold the QR in the frame"}</b>
          <p>{says ? says.note : "It is on the guest's booking receipt."}</p>
        </div>
        <div className={css.scanDo}>
          <button type="button" className={says && !says.again ? css.main : undefined} onClick={onClose} autoFocus><Keyboard aria-hidden /> Type the code</button>
          {says?.again && <button type="button" className={css.main} onClick={() => { setView("opening"); setTurn((n) => n + 1); }}><RotateCcw aria-hidden /> Scan again</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
