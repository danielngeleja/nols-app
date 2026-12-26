import { Suspense } from "react";
import RoomBoard from "@/components/owner/RoomBoard";

export default function RoomAvailabilityPage() {
  return <div className="w-full pb-6"><Suspense><RoomBoard /></Suspense></div>;
}
