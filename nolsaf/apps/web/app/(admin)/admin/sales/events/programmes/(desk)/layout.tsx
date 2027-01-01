import type { ReactNode } from "react";
import Desk from "../Desk";

/** One programme stays open while its pages change, so nothing loads twice. */
export default function ProgrammeLayout({ children }: { children: ReactNode }) {
  return <><Desk />{children}</>;
}
