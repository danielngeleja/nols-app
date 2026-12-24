import type { ReactNode } from "react";
import DistributionWorkspace from "./DistributionWorkspace";

export default function DistributionLayout({ children }: { children: ReactNode }) {
  return <DistributionWorkspace>{children}</DistributionWorkspace>;
}
