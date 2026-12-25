"use client";

import { CardBody, CheckCard, CheckStates, Facts, Figure, Note, Verdict, VerifyFrame, eatDateTime, useVerification } from "@/components/verify/VerifyFrame";

type VerifiedReceipt = {
  /** OWNER (property payout) or SALES (sales partner payout). */
  kind?: "OWNER" | "SALES";
  issuer: string;
  documentType: string;
  receiptNumber: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  provider: string;
  providerReference: string;
  nolsafReference: string;
  maskedDestination: string;
  propertyName: string;
  settledAt: string;
  issuedAt: string;
  timeZone: string;
  verificationId: string;
  disclaimer: string;
};

export default function VerifyPayoutReceiptPage() {
  const { state, retry } = useVerification<VerifiedReceipt>({
    endpoint: (token) => `/api/public/owner-payout-receipts/verify?token=${encodeURIComponent(token)}`,
    interpret: (payload) => (payload?.ok && payload?.valid && payload?.receipt ? { kind: "valid", data: payload.receipt as VerifiedReceipt } : { kind: "rejected" }),
  });

  return (
    <VerifyFrame label="Payout receipt check" question="Was this payout really made by NoLSAF?" intro="NoLSAF shows the settlement it recorded. Compare the amount and references with the receipt.">
      <CheckStates state={state} retry={retry} what="receipt" where="on the payout receipt">
        {(receipt, checkedAt) => <Genuine receipt={receipt} checkedAt={checkedAt} />}
      </CheckStates>
    </VerifyFrame>
  );
}

function Genuine({ receipt, checkedAt }: { receipt: VerifiedReceipt; checkedAt: Date }) {
  const sales = receipt.kind === "SALES";
  return (
    <CheckCard>
      <Verdict tone="genuine" title="Genuine NoLSAF payout receipt" detail="NoLSAF recorded this settlement exactly as below." checkedAt={checkedAt} />
      <CardBody>
        <Figure label="Net amount paid out" value={`${receipt.currency} ${Number(receipt.amount).toLocaleString("en-US")}`} />
        <Facts
          items={[
            { label: "Receipt", value: receipt.receiptNumber, mono: true },
            { label: sales ? "Withdrawal" : "Invoice", value: receipt.invoiceNumber, mono: true },
            { label: sales ? "Paid to (sales partner)" : "Property", value: receipt.propertyName, wide: true },
            { label: "Settled", value: eatDateTime(receipt.settledAt) },
            { label: "Paid through", value: receipt.provider },
            { label: "Destination", value: receipt.maskedDestination, mono: true },
            { label: "Provider reference", value: receipt.providerReference, mono: true },
            { label: "NoLSAF reference", value: receipt.nolsafReference, mono: true },
            { label: "Verification ID", value: receipt.verificationId, mono: true },
          ]}
        />
        {receipt.disclaimer ? <Note tone="caution">{receipt.disclaimer}</Note> : null}
      </CardBody>
    </CheckCard>
  );
}
