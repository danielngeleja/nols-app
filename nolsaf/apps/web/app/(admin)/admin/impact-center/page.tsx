import { redirect } from "next/navigation";

export default function Page() {
  // Its problems now hang from the platform line; old links and alerts still work.
  redirect("/admin/observability");
}
