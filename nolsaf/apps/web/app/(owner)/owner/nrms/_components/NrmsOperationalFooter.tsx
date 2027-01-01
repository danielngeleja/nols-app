import { FileText } from "lucide-react";
import WorkspaceFooter from "@/components/WorkspaceFooter";

export default function NrmsOperationalFooter() {
  return <WorkspaceFooter label="NRMS workspace resources" page={{ href: "/owner/nrms/policy", label: "Policies", Icon: FileText }} helpHref="/owner/nrms/help" />;
}
