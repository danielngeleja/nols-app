"use client";

import { useParams } from "next/navigation";
import FloorPlan from "@/components/owner/FloorPlan";

export default function OwnerFloorPlanPage() {
  const id = useParams<{ id: string }>()?.id ?? "";
  return <div className="w-full pb-6"><FloorPlan key={id} home={decodeURIComponent(id)} /></div>;
}
