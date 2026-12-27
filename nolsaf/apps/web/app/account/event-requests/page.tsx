"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import EventHireWorkspace from "@/components/events/EventHireWorkspace";
import EventRequestForm from "@/components/events/EventRequestForm";
import BookingTypeNav from "@/components/longStay/BookingTypeNav";

export default function EventRequestsPage() {
  return <Suspense fallback={<p role="status">Opening event hire…</p>}><EventRequestsContent /></Suspense>;
}

function EventRequestsContent() {
  const params = useSearchParams();
  const venue = params.get("venue");
  const pack = params.get("package");
  if (params.get("tab") === "requests" && venue) {
    return <div className="w-full max-w-[76rem] py-2 sm:py-4">
      <EventRequestForm key={`${venue}:${pack ?? ""}`} source={{ venue, package: pack }} />
    </div>;
  }
  return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6"><BookingTypeNav current="events" /><EventHireWorkspace audience="customer" /></main>;
}
