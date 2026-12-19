"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { KeyRound, Loader2, MailCheck, ShieldCheck, X } from "lucide-react";

/**
 * Shown when the API refuses a correct password because Security Centre put a
 * control on the account (forced reset or step-up). Only someone who typed the
 * right password ever sees it, so it reveals nothing to a guesser.
 */
export type SecurityPromptKind = "reset" | "stepUp";

function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  if (!user || !domain) return email;
  return `${user.slice(0, 2)}***@${domain}`;
}

export default function SignInSecurityPrompt({
  kind,
  identifier,
  onClose,
  onUseCode,
  onOpenForgot,
}: {
  kind: SecurityPromptKind;
  identifier: string;
  onClose: () => void;
  onUseCode: () => void;
  onOpenForgot: () => void;
}) {
  const [stage, setStage] = useState<"ask" | "sending" | "sent">("ask");
  const [error, setError] = useState<string | null>(null);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier.trim()) ? identifier.trim() : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sendLink = async () => {
    if (!email) return onOpenForgot();
    setStage("sending");
    setError(null);
    try {
      const r = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!r.ok) throw new Error();
      setStage("sent");
    } catch {
      setStage("ask");
      setError("The link could not be sent. Try again.");
    }
  };

  if (typeof document === "undefined") return null;

  const Icon = stage === "sent" ? MailCheck : kind === "reset" ? KeyRound : ShieldCheck;
  const title = stage === "sent" ? "Check your email" : kind === "reset" ? "New password needed" : "Confirm it's you";
  const line =
    stage === "sent"
      ? "Open the link to set a new password."
      : kind === "reset"
        ? email ? `We'll email ${maskEmail(email)} a link.` : "Set a new password to continue."
        : "Sign in with a one-time code this time.";

  return createPortal(
    <div id="signin-security-prompt" className="fixed inset-0 z-[90] grid place-items-center p-4">
      <style>{`
        #signin-security-prompt, #signin-security-prompt * { box-sizing: border-box; }
        @keyframes ssp-pop { from { transform: scale(.94); opacity: 0 } to { transform: none; opacity: 1 } }
        @keyframes ssp-ring { from { box-shadow: 0 0 0 0 rgba(2,102,94,.35) } to { box-shadow: 0 0 0 10px rgba(2,102,94,0) } }
        @keyframes ssp-wig { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-14deg) } 40% { transform: rotate(10deg) } 60% { transform: rotate(-6deg) } }
        @keyframes ssp-in { from { transform: translateX(-6px); opacity: 0 } to { transform: none; opacity: 1 } }
        .ssp-card { animation: ssp-pop .26s ease-out both }
        .ssp-badge { animation: ssp-ring 1.6s ease-out infinite }
        .ssp-badge svg { animation: ssp-wig 1.8s ease-in-out .3s infinite }
        .ssp-sent svg { animation: ssp-in .35s ease-out both }
        @media (prefers-reduced-motion: reduce) { .ssp-card, .ssp-badge, .ssp-badge svg, .ssp-sent svg { animation: none } }
      `}</style>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default border-0 bg-slate-950/45" />
      <section key={stage === "sent" ? "sent" : "ask"} role="dialog" aria-modal="true" aria-labelledby="ssp-title" className="ssp-card relative w-full max-w-[300px] rounded-lg bg-white p-5 text-center shadow-2xl">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-2 grid h-7 w-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" aria-hidden />
        </button>
        <div className={`${stage === "sent" ? "ssp-sent" : "ssp-badge"} mx-auto mb-2.5 grid h-[42px] w-[42px] place-items-center rounded-md bg-[#02665e]/10 text-[#02665e]`}>
          <Icon className="h-5 w-5" aria-hidden />
        </div>
        <h2 id="ssp-title" className="m-0 text-[16px] font-semibold text-slate-900">{title}</h2>
        <p className="m-0 mb-3.5 mt-1 text-[13px] text-slate-500">{line}</p>
        {error && <p className="m-0 mb-2.5 text-[12.5px] text-rose-700">{error}</p>}

        {stage === "sent" ? (
          <button type="button" onClick={onClose} className="h-[38px] w-full cursor-pointer rounded-md border border-solid border-slate-300 bg-white text-[14px] font-semibold text-slate-800 hover:bg-slate-50">
            Back to sign in
          </button>
        ) : kind === "reset" ? (
          <>
            <button type="button" onClick={sendLink} disabled={stage === "sending"} className="inline-flex h-[38px] w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] text-[14px] font-semibold text-white hover:bg-[#014f49] disabled:opacity-70">
              {stage === "sending" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {email ? "Send reset link" : "Reset password"}
            </button>
            <button type="button" onClick={onUseCode} className="mt-2.5 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-semibold text-[#02665e] no-underline hover:text-[#014f49]">
              Use a code instead
            </button>
          </>
        ) : (
          <button type="button" onClick={onUseCode} className="h-[38px] w-full cursor-pointer rounded-md border-0 bg-[#02665e] text-[14px] font-semibold text-white hover:bg-[#014f49]">
            Sign in with a code
          </button>
        )}
      </section>
    </div>,
    document.body,
  );
}
