import { redirect } from "next/navigation";

/** The password is changed on My profile, beside the other ways in. */
export default function AdminPasswordPage() {
  redirect("/admin/profile?open=password");
}
