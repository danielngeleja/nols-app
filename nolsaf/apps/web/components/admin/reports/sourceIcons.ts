import { BedDouble, Car, Compass, KeyRound, LayoutGrid, PartyPopper, Users, type LucideIcon } from "lucide-react";
import type { SourceKey } from "@/lib/reportMoney";

/** One icon per source, the same on the reports and the admin home. */
export const SOURCE_ICONS: Record<SourceKey, LucideIcon> = { stays: BedDouble, tours: Compass, transport: Car, groupStays: Users, longStays: KeyRound, eventHire: PartyPopper, plans: LayoutGrid };
