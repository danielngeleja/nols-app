"use client";
import { Suspense } from "react";
import SalesShell from "@/components/SalesShell";
import PartnerEventWorkspace from "@/components/events/PartnerEventWorkspace";

export default function SalesEventRequestsPage() {
  return <SalesShell><Suspense fallback={<p role="status">Loading Hired events…</p>}><PartnerEventWorkspace /></Suspense></SalesShell>;
}
