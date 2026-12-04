import { redirect } from "next/navigation";

/** Retired: the driver overview and the driver file cover this now. Old links land on the overview. */
export default function RetiredDriverPage() {
  redirect("/admin/drivers");
}
