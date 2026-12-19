import { Suspense } from "react";
import SecurityIncidents from "@/components/security-centre/SecurityIncidents";

export default function AdminSecurityIncidentsPage() {
  return (
    <Suspense>
      <SecurityIncidents />
    </Suspense>
  );
}
