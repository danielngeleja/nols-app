"use client";

import { CardBody, CheckCard, CheckStates, Facts, Figure, Note, Verdict, VerifyFrame, eatDate, useVerification } from "@/components/verify/VerifyFrame";

/**
 * Public check behind the QR code on a NoLSAF payslip. Shows NoLSAF's own
 * figures for the slip so whoever holds the printout can compare them.
 * API: GET /api/public/payslips/verify (apps/api/src/routes/public.payslips.ts).
 */

type VerifiedPayslip = {
  issuer: string;
  payslipNumber: string;
  periodMonth: string;
  employeeName: string;
  employeeNo: string | null;
  jobTitle: string | null;
  gross: number;
  totalDeductions: number;
  net: number;
  currency: string;
  paidOn: string | null;
};

const money = (currency: string, amount: number) => `${currency} ${Math.round(Number(amount) || 0).toLocaleString("en-US")}`;
const monthName = (periodMonth: string) => new Date(`${periodMonth}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default function VerifyPayslipPage() {
  const { state, retry } = useVerification<VerifiedPayslip>({
    endpoint: (token) => `/api/public/payslips/verify?t=${encodeURIComponent(token)}`,
    interpret: (payload) => {
      if (payload?.ok && payload?.valid && payload?.payslip) return { kind: "valid", data: payload.payslip as VerifiedPayslip };
      if (payload?.reason === "NOT_ISSUED") {
        return { kind: "warning", title: "Payslip not issued yet", message: "It belongs to a pay run that has not been paid, so it is not proof of income." };
      }
      return { kind: "rejected" };
    },
  });

  return (
    <VerifyFrame label="Payslip check" question="Is this payslip genuine?" intro="Figures come straight from NoLSAF payroll, not from the printout. They must match.">
      <CheckStates state={state} retry={retry} what="payslip" where="on the payslip">
        {(payslip, checkedAt) => <Genuine payslip={payslip} checkedAt={checkedAt} />}
      </CheckStates>
    </VerifyFrame>
  );
}

function Genuine({ payslip: p, checkedAt }: { payslip: VerifiedPayslip; checkedAt: Date }) {
  return (
    <CheckCard>
      <Verdict tone="genuine" title="Genuine NoLSAF payslip" detail={`Issued and paid for ${monthName(p.periodMonth)}.`} checkedAt={checkedAt} />
      <CardBody>
        <Figure
          label={`Net pay, ${monthName(p.periodMonth)}`}
          value={money(p.currency, p.net)}
          parts={[
            { label: "Gross pay", value: money(p.currency, p.gross) },
            { label: "Deductions", value: money(p.currency, p.totalDeductions) },
          ]}
        />
        <Facts
          items={[
            { label: "Employee", value: p.employeeName },
            { label: "Employee no.", value: p.employeeNo || "Not recorded", mono: true },
            { label: "Position", value: p.jobTitle || "Not recorded" },
            { label: "Paid on", value: eatDate(p.paidOn) },
            { label: "Payslip", value: p.payslipNumber, mono: true, wide: true },
          ]}
        />
        <Note>The name is shortened for privacy. Tax and social security numbers are never shown here. For anything else, contact NoLSAF directly.</Note>
      </CardBody>
    </CheckCard>
  );
}
