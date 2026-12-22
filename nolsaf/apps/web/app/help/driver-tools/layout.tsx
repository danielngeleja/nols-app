import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Tools for Drivers",
  description: "The tools NoLSAF drivers use for trips, scheduled transfers and guests.",
  alternates: { canonical: `${SITE_URL}/help/driver-tools` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
