import { redirect } from "next/navigation"

// Signing out other devices lives in Sign-in history; this keeps old addresses working.
export default function OwnerSessionsPage() {
  redirect("/owner/settings/login-history")
}
