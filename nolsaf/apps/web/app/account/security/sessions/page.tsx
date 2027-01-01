import { redirect } from "next/navigation"

/** Signing out other devices now lives on Sign-in history. */
export default function AccountSessionsPage() {
  redirect("/account/security/login-history")
}
