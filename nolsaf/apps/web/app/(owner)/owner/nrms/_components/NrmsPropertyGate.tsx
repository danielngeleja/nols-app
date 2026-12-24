"use client";

import { CircleAlert, Hourglass, House, Plus, ListChecks, PencilLine, RefreshCw } from "lucide-react";
import { ProblemLine } from "@/components/ui/PageProblem";
import { useNrms, type NrmsProperty } from "./NrmsProvider";

type Kind = "none" | "pending" | "rejected";

const COPY = {
  none: { Icon: House, title: "Add your property first", note: "NRMS works on a place listed on NoLSAF.", go: { label: "Add property", Icon: Plus, href: "/owner/properties/add" } },
  pending: { Icon: Hourglass, title: "NoLSAF is checking your property", note: "NRMS opens by itself once it is approved.", go: { label: "See status", Icon: ListChecks, href: "/owner/properties/pending" } },
  rejected: { Icon: CircleAlert, title: "Your property needs a change", note: "See what to fix, then send it again.", go: { label: "Fix it", Icon: PencilLine, href: "/owner/properties/pending" } },
} as const;

function classifyProperties(properties: NrmsProperty[]): Kind | null {
  if (properties.length === 0) return "none";
  if (properties.some((p) => p.status === "APPROVED")) return null;
  if (properties.some((p) => p.status === "REJECTED")) return "rejected";
  return "pending"; // PENDING or DRAFT-only
}

/** What an owner sees before any property can run on NRMS. */
export function NrmsNoProperty({ compact, onRefresh }: { compact?: boolean; onRefresh?: () => void }) {
  const { properties, refresh } = useNrms();
  const { Icon, title, note, go } = COPY[classifyProperties(properties) ?? "none"];
  return <ProblemLine Icon={Icon} move="nudge" compact={compact} title={title} note={note} left={{ label: "Check again", Icon: RefreshCw, onClick: onRefresh ?? refresh }} right={go} />;
}

export default function NrmsPropertyGate({ loading, onRefresh }: { loading?: boolean; onRefresh: () => void }) {
  const { properties } = useNrms();
  if (!classifyProperties(properties)) return null;
  return (
    <div aria-busy={loading} className="box-border w-full max-w-md rounded-[10px] border border-solid border-[#cfe2dc] bg-white px-3 py-2 shadow-[0_20px_46px_-26px_rgba(6,78,59,0.35)]">
      <NrmsNoProperty compact onRefresh={onRefresh} />
    </div>
  );
}
