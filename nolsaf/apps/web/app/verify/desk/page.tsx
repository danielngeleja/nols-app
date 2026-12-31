import type { Metadata } from "next";
import Desk from "./Desk";

/** The event team's scanner. Its key is after the # and never reaches a server log. */
export const metadata: Metadata = { title: "Scan tickets", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function DeskPage() {
  return <Desk />;
}
