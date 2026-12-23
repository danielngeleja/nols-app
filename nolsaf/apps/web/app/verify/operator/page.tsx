"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, MapPin } from "lucide-react";
import { CardBody, CheckCard, CheckStates, Facts, Note, Verdict, VerifyFrame, eatDate, useVerification } from "@/components/verify/VerifyFrame";

type Certificate = {
  issuer: string;
  /** Signed reference, e.g. NLS-TO-7K3Q-9XMD-F. Never a row id. */
  reference: string;
  /** When the server re-checked this certificate: it is live, not a printed claim. */
  checkedAt?: string;
  /** What NoLSAF approved, by kind only. */
  checks?: string[];
  /** The operator's own NoLSAF page, to compare with whoever is selling the tour. */
  profilePath?: string | null;
  operator: { companyName: string; location: string };
  verification: { status: "VERIFIED"; verifiedAt: string; method: string; note: string };
};

export default function OperatorVerificationPage() {
  const { state, retry } = useVerification<Certificate>({
    endpoint: (token) => `/api/public/agents/verification?t=${encodeURIComponent(token)}`,
    interpret: (payload) =>
      payload?.ok && payload?.valid && payload?.certificate
        ? { kind: "valid", data: payload.certificate as Certificate }
        : { kind: "rejected", title: "Not an active NoLSAF tour operator", message: "This certificate is not active, or the code was changed." },
  });

  return (
    <VerifyFrame label="Tour operator check" question="Is this tour operator verified by NoLSAF?" intro="Check before you pay for a tour. NoLSAF answers from its own records, live.">
      <CheckStates state={state} retry={retry} what="certificate" where="on the operator's certificate">
        {(certificate, checkedAt) => <CertificateView certificate={certificate} checkedAt={checkedAt} />}
      </CheckStates>
    </VerifyFrame>
  );
}

/** "ARUSHA-TANZANIA" → "Arusha, Tanzania"; "DAR ES SALAAM" → "Dar es Salaam". */
function placeCase(value: string) {
  const small = new Set(["es", "wa", "ya", "na", "la"]);
  return value
    .split(/\s*[-,]\s*/)
    .filter(Boolean)
    .map((part) => part
      .toLocaleLowerCase("en")
      .split(/\s+/)
      .map((word, i) => (i > 0 && small.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
      .join(" "))
    .join(", ");
}

function CertificateView({ certificate, checkedAt }: { certificate: Certificate; checkedAt: Date }) {
  const { operator, verification } = certificate;
  const id = certificate.reference;
  const [copied, setCopied] = useState(false);
  const checks = certificate.checks?.length ? certificate.checks : [verification.method];
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <CheckCard>
      <Verdict tone="genuine" title="Verified and active on NoLSAF" detail="This company passed NoLSAF's checks and is trading today." checkedAt={certificate.checkedAt || checkedAt} />
      <CardBody>
        <div>
          <p className="m-0 break-words text-[22px] font-bold leading-tight text-slate-900">{operator.companyName}</p>
          {operator.location ? (
            <p className="m-0 mt-1 flex items-center gap-1.5 text-[13px] text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />{placeCase(operator.location)}
            </p>
          ) : null}
        </div>

        <div>
          <p className="m-0 text-[12px] font-semibold text-slate-500">What NoLSAF checked</p>
          <ul className="m-0 mt-2.5 list-none space-y-2 p-0">
            {checks.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[13.5px] text-slate-800">
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[#02665e]">
                  <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.2} aria-hidden />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <Facts
          items={[
            { label: "Verified since", value: eatDate(verification.verifiedAt, "Not available") },
            { label: "Issued by", value: certificate.issuer },
            {
              label: "Reference",
              wide: true,
              value: (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono tracking-wide text-[#02665e]">{id}</span>
                  <button
                    type="button"
                    onClick={copy}
                    aria-label="Copy reference"
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-solid border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                </span>
              ),
            },
          ]}
        />

        <Note tone="caution">
          Book and pay through NoLSAF to keep your payment protected. If someone shows you this certificate and asks you to pay them directly, first check their offer is on the operator&apos;s NoLSAF page.
        </Note>

        {certificate.profilePath ? (
          <Link
            href={certificate.profilePath}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#02665e] text-[14px] font-semibold text-white no-underline hover:bg-[#014e47]"
          >
            View {operator.companyName} on NoLSAF
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : null}
      </CardBody>
    </CheckCard>
  );
}
