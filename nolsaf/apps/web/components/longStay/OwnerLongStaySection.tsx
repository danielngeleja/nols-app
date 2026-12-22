"use client";

import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";
import OwnerProblemDesk, { type SupportBooking } from "./OwnerProblemDesk";
import OwnerPaymentLedger from "./OwnerPaymentLedger";
import OwnerMonthlyHomes from "./OwnerMonthlyHomes";

type Section = "homes" | "payments" | "problems";
type Booking = SupportBooking & {
  currency: string | null;
  landlordMoveInConfirmed?: boolean;
  landlordPayment?: { paidAt: string | null; balanceDue: number | null; payoutStatus: string | null; payoutAmount: number | null; releasedAt: string | null };
};

export default function OwnerLongStaySection({ section }: { section: Section }) {
  return section === "homes" ? <OwnerMonthlyHomes /> : <OwnerBookingSection section={section} />;
}

function OwnerBookingSection({ section }: { section: Exclude<Section, "homes"> }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    async function load() {
      try {
        const { data } = await apiClient.get<{ items: Booking[] }>("/api/owner/long-stay/tenancies", { params: { scope: section }, signal: controller.signal });
        if (!controller.signal.aborted) setBookings(data.items);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [section, refresh]);

  if (section === "payments") {
    return <OwnerPaymentLedger bookings={bookings} loading={loading} error={error}
      refresh={() => { setError(false); setLoading(true); setRefresh(value => value + 1); }} />;
  }

  return <OwnerProblemDesk bookings={bookings} loading={loading} error={error}
    refresh={() => { setError(false); setLoading(true); setRefresh(value => value + 1); }} />;
}
