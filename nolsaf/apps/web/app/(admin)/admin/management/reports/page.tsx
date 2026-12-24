import LivePerformancePulse from "./LivePerformancePulse";
import NoLSAFReportsFrame from "@/components/admin/reports/NoLSAFReportsFrame";

export default function ManagementReportsHubPage() {
  return (
    <NoLSAFReportsFrame>
      <LivePerformancePulse />
    </NoLSAFReportsFrame>
  );
}
