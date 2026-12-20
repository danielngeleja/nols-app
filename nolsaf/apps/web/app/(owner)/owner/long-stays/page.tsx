"use client";

import TenancyList from "@/components/longStay/TenancyList";

export default function OwnerLongStaysPage() {
  return (
    <TenancyList
      side="LANDLORD"
      ownerActions
      detailBase="/owner/long-stays"
      intro="Review bookings that need your response, signature or handover confirmation."
    />
  );
}
