import type { ReactNode } from "react";
import EventsWorkspace from "./EventsWorkspace";

export default function EventManagementLayout({ children }: { children: ReactNode }) {
  return <EventsWorkspace>{children}</EventsWorkspace>;
}
