import { redirect } from "next/navigation";

/** Owners' code requests are now handled with every other guest who waits for a code. */
export default function GuestCodeRequestsPage() {
  redirect("/admin/payment-cases");
}
