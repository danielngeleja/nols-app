import type { Metadata } from "next";
import Tickets from "./Tickets";

/** The address is the key to the tickets, so it is never listed, and never passed on to another site. */
export const metadata: Metadata = { title: "Your tickets", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function EntriesPage({ params }: { params: Promise<{ key: string }> }) {
  return <Tickets link={(await params).key} />;
}
