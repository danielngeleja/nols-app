"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import RoomBoard from "@/components/owner/RoomBoard";

/** The same board, opened on one home. */
export default function HomeAvailabilityPage() {
  const id = useParams<{ id: string }>()?.id;
  return <div className="w-full pb-6"><Suspense><RoomBoard key={id} home={id ? decodeURIComponent(id) : undefined} /></Suspense></div>;
}
