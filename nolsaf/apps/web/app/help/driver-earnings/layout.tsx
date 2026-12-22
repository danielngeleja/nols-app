import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How Driver Earnings Work",
  description: "How drivers earn on NoLSAF, from an accepted trip to the money in your account.",
  alternates: { canonical: `${SITE_URL}/help/driver-earnings` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
