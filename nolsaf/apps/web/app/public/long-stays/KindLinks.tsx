"use client";

import FurnishingKinds from "@/components/longStay/FurnishingKinds";

/** The three kinds, each opening its own homes. While long stays are closed they only explain. */
export default function KindLinks({ open }: { open: boolean }) {
  return <FurnishingKinds href={open ? (kind) => `/public/properties?rental=long-stay&furnishing=${kind}` : null} />;
}
