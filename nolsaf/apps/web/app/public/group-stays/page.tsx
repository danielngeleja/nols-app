import type { Metadata } from "next";
import React from "react";
import GroupStaysCard from "../../../components/GroupStaysCard";
import { OG_IMAGE, SITE_URL, seoKeywords } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Group Stays: Get Offers for Your Group",
  description:
    "Travelling with family, school, church or work? Send one request, owners in Tanzania send you offers, and you choose the one you like.",
  keywords: [
    "group stays Tanzania",
    "group accommodation East Africa",
    "family accommodation Tanzania",
    "corporate stays Tanzania",
    "multi room hotel booking Tanzania",
    ...seoKeywords,
  ],
  alternates: { canonical: `${SITE_URL}/public/group-stays` },
  openGraph: {
    images: [OG_IMAGE],
    title: "NoLSAF | Group Stays: Get Offers for Your Group",
    description: "Travelers share their group stay needs, then eligible property owners can respond with suitable accommodation offers.",
    url: `${SITE_URL}/public/group-stays`,
  },
};

export default function GroupStaysPage() {
  return (
    <main className="min-h-screen bg-[#f3f7f6] pt-20">
      <div className="public-container">
        <GroupStaysCard />
      </div>
    </main>
  );
}
