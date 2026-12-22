import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = {
  title: "How to Pay: M-Pesa, Card or Bank",
  description: "Pay on NoLSAF by M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, card or bank transfer.",
  alternates: { canonical: `${SITE_URL}/help/payments` },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
