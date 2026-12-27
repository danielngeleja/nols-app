"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { BadgeCheck, Download, KeyRound, Power, Smartphone } from "lucide-react";
import { StoreBadge, type StoreLink } from "@/components/app-distribution/AppDownloadPromotion";
import { DRIVER_APP_ANDROID_URL, DRIVER_APP_IOS_URL, detectDriverDevice, type DriverDevice } from "@/lib/driverApp";

const ANDROID: StoreLink = { href: DRIVER_APP_ANDROID_URL, platform: "Android", store: "Google Play", kind: "android" };
const IOS: StoreLink | null = DRIVER_APP_IOS_URL ? { href: DRIVER_APP_IOS_URL, platform: "iPhone", store: "App Store", kind: "ios" } : null;

/**
 * Shown to an approved driver on the website: the work happens in the Driver app.
 * On a phone it offers that phone's store; on a computer, a code to scan.
 */
export default function DriverGetAppScreen({
  firstName,
  secondary,
}: {
  firstName?: string | null;
  secondary?: { label: string; onClick: () => void; busy?: boolean };
}) {
  const [device, setDevice] = useState<DriverDevice>("desktop");
  const [qrSvg, setQrSvg] = useState<string | null>(null);

  useEffect(() => {
    const found = detectDriverDevice();
    setDevice(found);
    if (found !== "desktop") return;
    // The code opens a NoLSAF page that picks the right store for the phone that scans it.
    QRCode.toString(`${window.location.origin}/get-driver-app`, {
      type: "svg",
      margin: 0,
      errorCorrectionLevel: "M",
      color: { dark: "#012a26", light: "#ffffff" },
    }).then(setQrSvg).catch(() => setQrSvg(null));
  }, []);

  const name = String(firstName ?? "").trim();
  const displayFirst = name ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() : "";
  const phoneStore = device === "android" ? ANDROID : device === "ios" ? IOS : null;

  const steps = [
    { Icon: Download, text: "Install the NoLSAF Driver app" },
    { Icon: KeyRound, text: "Sign in with the same email and password" },
    { Icon: Power, text: "Go online and start taking trips" },
  ];

  return (
    <div className="dga w-full">
      <style>{`
        @keyframes dgaRise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        .dga-card { animation: dgaRise .35s cubic-bezier(.2,.8,.2,1) both; }
        .dga-steps > li { animation: dgaRise .35s cubic-bezier(.2,.8,.2,1) both; }
        .dga-steps > li:nth-child(2) { animation-delay: .06s; } .dga-steps > li:nth-child(3) { animation-delay: .12s; }
        @media (prefers-reduced-motion: reduce) { .dga-card, .dga-steps > li { animation: none !important; } }
        .dga, .dga * { box-sizing: border-box; }
      `}</style>

      <div className="dga-card mx-auto w-full max-w-[26rem] overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-[0_18px_40px_-24px_rgba(1,42,38,0.35)]">
        <div className="p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-[#02665e] text-white" aria-hidden>
              <Smartphone className="h-5 w-5" />
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden /> Approved driver
            </span>
          </div>

          <h2 className="m-0 mt-4 text-[20px] font-bold leading-tight tracking-tight text-slate-950">
            {displayFirst ? `${displayFirst}, you're ready to drive` : "You're ready to drive"}
          </h2>
          <p className="m-0 mt-1.5 text-[13.5px] leading-relaxed text-slate-500">
            Trips, earnings and payouts are in the NoLSAF Driver app.
          </p>

          {/* Install: the store for this phone, or a code to scan from a computer */}
          <div className="mt-5">
            {device === "desktop" ? (
              <div className="flex items-center gap-4 rounded-md border border-solid border-slate-200 bg-slate-50/70 p-3">
                <div
                  className="h-[92px] w-[92px] flex-shrink-0 rounded bg-white p-1.5 ring-1 ring-slate-200 [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
                  role="img"
                  aria-label="QR code to get the NoLSAF Driver app"
                  dangerouslySetInnerHTML={qrSvg ? { __html: qrSvg } : undefined}
                />
                <div className="min-w-0">
                  <p className="m-0 text-[13px] font-semibold text-slate-900">Scan with your phone</p>
                  <p className="m-0 mt-0.5 text-[12px] leading-snug text-slate-500">Opens the right store for Android or iPhone.</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <StoreBadge item={ANDROID} compact />
                    {IOS ? <StoreBadge item={IOS} compact /> : null}
                  </div>
                </div>
              </div>
            ) : phoneStore ? (
              <StoreBadge item={phoneStore} compact={false} dark />
            ) : (
              <p className="m-0 rounded-md border border-solid border-amber-200 bg-amber-50 px-3 py-2.5 text-[12.5px] leading-snug text-amber-900">
                The iPhone app is almost ready. Use an Android phone for now, or contact support and we will help you start.
              </p>
            )}
          </div>

          <ol className="dga-steps m-0 mt-5 list-none space-y-2 p-0">
            {steps.map(({ Icon, text }, i) => (
              <li key={text} className="flex items-center gap-3 text-[13px] text-slate-700">
                <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-[#02665e]/[0.08] text-[#02665e]" aria-hidden>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span><span className="mr-1 tabular-nums text-slate-400">{i + 1}.</span>{text}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-5 py-3 sm:px-6">
          <a href="mailto:support@nolsaf.com" className="text-[12.5px] font-semibold text-[#02665e] no-underline hover:underline">
            Need help?
          </a>
          {secondary ? (
            <button
              type="button"
              onClick={secondary.onClick}
              disabled={secondary.busy}
              className="cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-50"
            >
              {secondary.label}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
