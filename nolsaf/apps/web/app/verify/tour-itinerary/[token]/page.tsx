"use client";

import { useParams } from "next/navigation";
import { CheckCircle2, MapPin, UserRound, Users } from "lucide-react";
import { CardBody, CheckCard, CheckStates, Note, Verdict, VerifyFrame, useVerification } from "@/components/verify/VerifyFrame";

type Itinerary = {
  verified: boolean;
  documentStatus?: string;
  documentNumber?: string;
  documentTitle?: string;
  bookingCode?: string;
  title?: string;
  destination?: string | null;
  arrival?: string;
  departure?: string;
  departurePlanned?: boolean;
  duration?: string;
  travelerCount?: number;
  leadTraveller?: string | null;
  nationality?: string | null;
  operatorName?: string;
  travellers?: Array<{ name: string; nationality: string | null }>;
  checkedAt?: string;
  error?: string;
};

export default function VerifyTourItineraryPage() {
  const params = useParams<{ token?: string | string[] }>();
  const token = Array.isArray(params?.token) ? params.token[0] : String(params?.token || "");

  const { state, retry } = useVerification<Itinerary>({
    token,
    endpoint: (value) => `/api/public/tour-visa-itineraries/${encodeURIComponent(value)}`,
    interpret: (payload) => {
      const result = payload as Itinerary | null;
      if (result?.documentStatus === "CANCELLED") {
        return { kind: "rejected", title: "Booking cancelled", message: "This booking was cancelled. The itinerary no longer describes planned travel." };
      }
      if (!result?.verified || !result.documentNumber) return { kind: "rejected", title: "Not a NoLSAF itinerary", message: "NoLSAF has no paid tour booking matching this link." };
      if (result.documentStatus === "UNDER_REVIEW") {
        return { kind: "warning", data: result, title: "Booking under review", message: "The booking is paid, but a change or cancellation request is open. Confirm the dates before relying on them." };
      }
      return { kind: "valid", data: result };
    },
  });

  return (
    <VerifyFrame wide label="Itinerary check" question="Is this travel itinerary genuine?" intro="For embassies and immigration officers: NoLSAF shows the paid booking it holds. Names and dates must match the printout.">
      <CheckStates state={state} retry={retry} what="itinerary" where="on the itinerary">
        {(itinerary, checkedAt, warning) => <ItineraryView result={itinerary} checkedAt={checkedAt} warning={warning} />}
      </CheckStates>
    </VerifyFrame>
  );
}

function ItineraryView({ result, checkedAt, warning }: { result: Itinerary; checkedAt: Date; warning?: { title: string; message: string } }) {
  const travellers = result.travellers || [];
  return (
    <CheckCard>
      {warning ? (
        <Verdict tone="warning" title={warning.title} detail={warning.message} checkedAt={result.checkedAt || checkedAt} />
      ) : (
        <Verdict tone="genuine" title="Verified itinerary" detail="These details match a paid tour booking recorded by NoLSAF." checkedAt={result.checkedAt || checkedAt} />
      )}
      <CardBody>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="m-0 text-[12px] font-semibold text-[#02665e]">{result.documentTitle || "Travel itinerary"}</p>
            <p className="m-0 mt-0.5 text-[21px] font-bold leading-tight text-slate-900">{result.title || "Tour itinerary"}</p>
            <p className="m-0 mt-1 inline-flex items-center gap-1.5 text-[13px] text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
              {result.destination || "Tanzania"}
            </p>
          </div>
          <div className="shrink-0 rounded-lg border border-dashed border-[#02665e]/40 bg-[#f7fbfa] px-4 py-2.5 sm:text-right">
            <p className="m-0 text-[11px] text-slate-500">Document number</p>
            <p className="m-0 mt-0.5 break-all font-mono text-[13px] font-bold text-slate-900">{result.documentNumber}</p>
            {result.bookingCode ? <p className="m-0 mt-0.5 font-mono text-[11px] text-slate-400">{result.bookingCode}</p> : null}
          </div>
        </div>

        <dl className="m-0 grid grid-cols-3 overflow-hidden rounded-lg bg-[#0b2420] text-white">
          {[
            { label: "Arrival", value: result.arrival || "To be confirmed" },
            { label: result.departurePlanned ? "Departure (planned)" : "Departure", value: result.departure || "To be confirmed" },
            { label: "Duration", value: result.duration || "To be confirmed" },
          ].map((fact, index) => (
            <div key={fact.label} className={`min-w-0 px-4 py-3.5 ${index < 2 ? "border-0 border-r border-solid border-white/15" : ""}`}>
              <dt className="truncate text-[11px] text-emerald-200/80">{fact.label}</dt>
              <dd className="m-0 mt-1 text-[14px] font-bold leading-snug">{fact.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-3 rounded-lg border border-solid border-slate-200 p-4">
            <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
            <div className="min-w-0">
              <p className="m-0 text-[11.5px] text-slate-500">Lead traveller</p>
              <p className="m-0 mt-0.5 break-words text-[14px] font-bold text-slate-900">{result.leadTraveller || "Not recorded"}</p>
              {result.nationality ? <p className="m-0 text-[12.5px] text-slate-500">{result.nationality}</p> : null}
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-solid border-slate-200 p-4">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" aria-hidden />
            <div className="min-w-0">
              <p className="m-0 text-[11.5px] text-slate-500">Tour operator</p>
              <p className="m-0 mt-0.5 break-words text-[14px] font-bold text-slate-900">{result.operatorName || "NoLSAF tour operator"}</p>
              <p className="m-0 text-[12.5px] text-slate-500">Booked and paid through NoLSAF</p>
            </div>
          </div>
        </div>

        {travellers.length ? (
          <div>
            <p className="m-0 mb-2 flex items-center gap-2 text-[12px] font-semibold text-slate-600">
              <Users className="h-3.5 w-3.5 text-[#02665e]" aria-hidden />
              Travelling party ({travellers.length})
            </p>
            <ol className="m-0 list-none overflow-hidden rounded-lg border border-solid border-slate-200 p-0">
              {travellers.map((traveller, index) => (
                <li key={`${traveller.name}-${index}`} className={`flex items-center gap-3 px-4 py-3 text-[13.5px] ${index > 0 ? "border-0 border-t border-solid border-slate-100" : ""}`}>
                  <span className="w-5 shrink-0 text-[12px] font-bold text-slate-300">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-bold text-slate-900">{traveller.name}</span>
                  <span className="shrink-0 text-slate-500">{traveller.nationality || "Not recorded"}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <Note>
          Names, dates and the document number must match the printed itinerary exactly. Passport numbers are not shown, for privacy: compare them with the passport itself.
          This confirms the NoLSAF booking only. It is not a visa, an immigration decision, an airline ticket or a guarantee of entry.
        </Note>
      </CardBody>
    </CheckCard>
  );
}
