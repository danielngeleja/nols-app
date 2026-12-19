import SecurityShell from "@/components/security-centre/SecurityShell";

export default function SecurityLayout({ children }: { children: React.ReactNode }) {
  return <SecurityShell>{children}</SecurityShell>;
}
