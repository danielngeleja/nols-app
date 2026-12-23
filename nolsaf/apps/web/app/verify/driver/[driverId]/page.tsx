"use client";

import Image from "next/image";
import { useParams } from "next/navigation";
import { CardBody, CheckCard, CheckStates, Facts, Note, Verdict, VerifyFrame, eatDate, useVerification } from "@/components/verify/VerifyFrame";

type Driver = {
  id: string;
  name: string;
  avatarUrl: string | null;
  certification: string;
  status: "ACTIVE" | "NOT_ACTIVE";
  reason?: "LICENCE_REVIEW" | null;
  vehiclePlate: string | null;
  vehicleType: string | null;
  vehicleMake: string | null;
  operatingArea: string;
  validUntil: string | null;
  verifiedAt: string;
};

export default function DriverVerificationPage() {
  const params = useParams<{ driverId?: string | string[] }>();
  const driverId = Array.isArray(params?.driverId) ? params.driverId[0] : String(params?.driverId || "");

  const { state, retry } = useVerification<Driver>({
    token: driverId,
    endpoint: (id) => `/api/public/driver-verification/${encodeURIComponent(id)}`,
    interpret: (payload) => {
      const driver = payload?.ok ? (payload.driver as Driver | undefined) : undefined;
      if (!driver) return { kind: "rejected", title: "Not a NoLSAF driver", message: "NoLSAF has no driver matching this ID card." };
      if (driver.status !== "ACTIVE" && driver.reason === "LICENCE_REVIEW") {
        return { kind: "warning", data: driver, title: "Not cleared yet", message: "NoLSAF is still checking this driver's new licence. Call us before you start this trip." };
      }
      if (driver.status !== "ACTIVE") {
        return { kind: "warning", data: driver, title: "Do not start this trip", message: "This person is not cleared to drive for NoLSAF right now." };
      }
      return { kind: "valid", data: driver };
    },
  });

  return (
    <VerifyFrame label="Driver check" question="Is this your NoLSAF driver?" intro="Match the face, name and plate below with the driver and car in front of you before you get in.">
      <CheckStates state={state} retry={retry} what="driver ID" where="on the driver's ID card">
        {(driver, checkedAt, warning) => <DriverCard driver={driver} checkedAt={checkedAt} warning={warning} />}
      </CheckStates>
    </VerifyFrame>
  );
}

function DriverCard({ driver, checkedAt, warning }: { driver: Driver; checkedAt: Date; warning?: { title: string; message: string } }) {
  const vehicle = [driver.vehicleMake, driver.vehicleType].filter(Boolean).join(" · ") || "Not listed";
  return (
    <CheckCard>
      {warning ? (
        <Verdict tone={driver.reason === "LICENCE_REVIEW" ? "warning" : "failed"} title={warning.title} detail={warning.message} checkedAt={checkedAt} />
      ) : (
        <Verdict tone="genuine" title="Active NoLSAF driver" detail="Cleared to drive for NoLSAF today." checkedAt={checkedAt} />
      )}
      <CardBody>
        <div className="flex items-center gap-4">
          <div className={`relative h-24 w-24 shrink-0 overflow-hidden rounded-lg border-2 border-solid bg-slate-100 ${warning ? "border-slate-200 grayscale" : "border-emerald-200"}`}>
            {driver.avatarUrl ? (
              <Image src={driver.avatarUrl} alt={`Photo of ${driver.name}`} fill sizes="96px" unoptimized={/^https?:\/\//i.test(driver.avatarUrl)} className="object-cover" />
            ) : (
              <span className="grid h-full w-full place-items-center text-3xl font-bold text-slate-400">{(driver.name[0] || "D").toUpperCase()}</span>
            )}
          </div>
          <div className="min-w-0">
            <p className="m-0 break-words text-[21px] font-bold leading-tight text-slate-900">{driver.name}</p>
            <p className="m-0 mt-1 text-[13px] font-semibold text-[#02665e]">{driver.certification}</p>
            <p className="m-0 mt-1 font-mono text-[12px] text-slate-500">{driver.id}</p>
          </div>
        </div>

        {/* The plate is what a passenger can check from the kerb: make it the biggest fact. */}
        <div className="flex items-center justify-between gap-3 rounded-lg bg-[#0b2420] px-5 py-4 text-white">
          <div className="min-w-0">
            <p className="m-0 text-[12px] font-semibold text-emerald-200/80">Number plate</p>
            <p className="m-0 mt-1 font-mono text-[26px] font-bold leading-none tracking-wider">{driver.vehiclePlate || "Not listed"}</p>
          </div>
          <p className="m-0 text-right text-[12.5px] text-white/70">{vehicle}</p>
        </div>

        <Facts
          items={[
            { label: "Operating area", value: driver.operatingArea || "Tanzania" },
            { label: "Valid until", value: eatDate(driver.validUntil, "Not set") },
          ]}
        />
        <Note tone="caution">If the face, name or plate does not match, do not start the trip. Call NoLSAF using the number below.</Note>
      </CardBody>
    </CheckCard>
  );
}
