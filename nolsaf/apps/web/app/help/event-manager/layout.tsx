import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Group Stays and Event Managers",
  description: "How to manage group stays, events and local activities on NoLSAF.",
  alternates: { canonical: `${SITE_URL}/help/event-manager` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
