import { redirect } from "next/navigation";

/** The claim page is the one place an owner reads an invoice. Kept for old links. */
export default async function OwnerRevenueInvoiceRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/owner/invoices/${encodeURIComponent(id)}`);
}
