import TenancyList from "@/components/longStay/TenancyList";

export default function OwnerLongStayBookingsPage() {
  return <TenancyList side="LANDLORD" detailBase="/owner/long-stays" intro="Track open and closed long-stay bookings." />;
}
