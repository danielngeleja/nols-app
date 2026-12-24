"use client";

import { useRouter } from "next/navigation";
import { Quiet, useEvents } from "./EventsWorkspace";
import Insights from "./Insights";
import Needs from "./Needs";

/** The year ahead is in the heading; here is what the events brought, and what waits for a person. */
export default function EventsOverviewPage() {
  const { coverage, starters, openEvent, start, list, findOwners } = useEvents();
  const router = useRouter();
  return (
    <Insights>
      {coverage && coverage !== "failed" ? <Needs needs={coverage.needs} onOpen={(event) => { const known = starters.find((s) => s.key === event); if (!known) openEvent(event); else if (known.startsOn) start(known); else list(known); }} onOwners={findOwners} onGroups={(event) => router.push(`/admin/sales/events/groups#${event}`)} /> : <Quiet title="" />}
    </Insights>
  );
}
