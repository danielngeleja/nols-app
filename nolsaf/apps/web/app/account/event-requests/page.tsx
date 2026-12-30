"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import MyEvents from "@/components/events/MyEvents";
import EventRequestForm from "@/components/events/EventRequestForm";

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
  return <MyEvents />;
}
