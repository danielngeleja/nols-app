"use client"

import React, { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react"
import AuthStatusCard from "@/components/auth/AuthStatusCard"

type State = "idle" | "working" | "done" | "already" | "error"

/**
 * Opened from the "Sign out that device" button in the new sign-in email.
 * Mail scanners open links on their own, so nothing happens until the person
 * presses the button here. Works signed out: the link itself is the proof.
 */
function SignOutDevice() {
  const token = useSearchParams()?.get("t") || ""
  const [state, setState] = useState<State>(token ? "idle" : "error")
  const [message, setMessage] = useState(token ? "" : "This link is incomplete. Sign in and review your devices instead.")

  const signOut = async () => {
    setState("working")
    try {
      const res = await fetch("/api/auth/sign-in-alert/sign-out", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setState("error")
        setMessage(body?.message || "We could not sign that device out. Sign in and review your devices instead.")
        return
      }
      setState(body?.alreadySignedOut ? "already" : "done")
    } catch {
      setState("error")
      setMessage("We could not reach NoLSAF. Check your connection and try again.")
    }
  }

  if (state === "done" || state === "already") {
    // Signed out, but whoever signed in may know the password: the next step is to change it.
    return (
      <AuthStatusCard
        key="finished"
        icon={CheckCircle2}
        title="Device signed out"
        line={state === "already" ? "It was signed out already." : "It can no longer use your account."}
        primary={{ label: "Change my password", href: "/account/forgot-password" }}
        secondary={{ label: "It was me. Sign in", href: "/account/login" }}
      >
        <p className="m-0 rounded-md bg-amber-50 px-3 py-2 text-center text-[12.5px] text-amber-900">Not you? Someone may know your password.</p>
      </AuthStatusCard>
    )
  }

  if (state === "error") {
    return (
      <AuthStatusCard
        key="error"
        tone="amber"
        icon={AlertCircle}
        title="Couldn't sign it out"
        line={message}
        primary={{ label: "Sign in to review devices", href: "/account/login" }}
        secondary={{ label: "Reset password", href: "/account/forgot-password" }}
      />
    )
  }

  return (
    <AuthStatusCard
      key="ask"
      tone="rose"
      icon={ShieldAlert}
      title="Sign out the new device"
      line="Only that device. Your others stay signed in."
      primary={{ label: state === "working" ? "Signing out" : "Sign out that device", onClick: () => void signOut(), busy: state === "working" }}
    />
  )
}

export default function SignOutDevicePage() {
  return (
    <main className="public-container w-full py-10 sm:py-16" style={{ boxSizing: "border-box" }}>
      <Suspense fallback={null}>
        <SignOutDevice />
      </Suspense>
    </main>
  )
}
