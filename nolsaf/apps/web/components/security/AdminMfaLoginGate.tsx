"use client"

import { useEffect, useState, type ReactNode } from "react"
import { AlertCircle, Check, Clock, Fingerprint, KeyRound, LockKeyhole, MessageSquareText, ShieldCheck } from "lucide-react"

export type AdminMfaStart = {
  adminMfaRequired: true
  code: "ADMIN_MFA_REQUIRED"
  expiresInSeconds: number
  enrollmentRequired: boolean
  methods: {
    passkey: boolean
    totp: boolean
    smsBootstrap: boolean
  }
  maskedPhone?: string | null
}

type Props = {
  initial: AdminMfaStart
  onComplete: (data: { token?: string; user?: { role?: string } }) => Promise<void> | void
  onCancel: () => void
}

function b64urlToUint8(value: string): Uint8Array<ArrayBuffer> {
  let normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/")
  while (normalized.length % 4) normalized += "="
  const binary = atob(normalized)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function arrayBufferToB64url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value)
  let binary = ""
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index])
  return btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")
}

function utf8ToUint8(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(String(value))
  const buffer = new ArrayBuffer(encoded.byteLength)
  const bytes = new Uint8Array(buffer)
  bytes.set(encoded)
  return bytes
}

function assertRpIdMatchesCurrentHost(rpId: unknown) {
  const rp = String(rpId || "").trim().toLowerCase()
  const host = window.location.hostname.toLowerCase()
  if (!rp || host === rp || host.endsWith(`.${rp}`)) return
  throw new Error(
    `Passkeys are configured for ${rp}, but this page is running on ${host}. Update the staging WebAuthn RP ID or open the configured domain.`,
  )
}

async function postJson(path: string, body: unknown = {}) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(String(data?.error || data?.message || "Verification failed")) as Error & { code?: string }
    error.code = data?.code
    throw error
  }
  return data
}

function browserPasskeyError(error: unknown, action: "use" | "create"): string {
  const cause = error as { name?: string; message?: string }
  if (cause?.name === "NotAllowedError") {
    return action === "create"
      ? "Passkey registration was cancelled or this device could not verify you."
      : "Passkey verification was cancelled or no matching passkey is available on this device."
  }
  if (cause?.name === "SecurityError") return "Passkeys require HTTPS and the correct NoLSAF domain."
  return cause?.message || "Passkey verification failed."
}

export default function AdminMfaLoginGate({ initial, onComplete, onCancel }: Props) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [smsSent, setSmsSent] = useState(false)
  const [bootstrapVerified, setBootstrapVerified] = useState(false)
  const [showTotp, setShowTotp] = useState(initial.enrollmentRequired && initial.methods.totp)
  const [now, setNow] = useState(() => Date.now())
  const [smsExpiresAt, setSmsExpiresAt] = useState<number | null>(null)
  const [smsResendAt, setSmsResendAt] = useState<number | null>(null)
  // The server gives this step a short window; show it so an admin who
  // stepped away knows to start again rather than hitting a vague error.
  const [gateExpiresAt] = useState(() => Date.now() + Math.max(0, Number(initial.expiresInSeconds) || 0) * 1000)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const formatCountdown = (milliseconds: number) => {
    const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = String(totalSeconds % 60).padStart(2, "0")
    return `${minutes}:${seconds}`
  }

  const smsRemainingMs = smsExpiresAt ? Math.max(0, smsExpiresAt - now) : 0
  const resendRemainingMs = smsResendAt ? Math.max(0, smsResendAt - now) : 0
  const gateRemainingMs = initial.expiresInSeconds > 0 ? Math.max(0, gateExpiresAt - now) : null
  const gateExpired = gateRemainingMs === 0

  const ensurePasskeysAvailable = () => {
    if (typeof window === "undefined" || typeof PublicKeyCredential === "undefined" || !navigator.credentials) {
      throw new Error("Passkeys are not supported in this browser. Use a recent version of Chrome, Edge or Safari.")
    }
    if (!window.isSecureContext && window.location.hostname !== "localhost") {
      throw new Error("Passkeys require a secure HTTPS connection.")
    }
  }

  const usePasskey = async () => {
    setLoading(true)
    setError(null)
    try {
      ensurePasskeysAvailable()
      const optionsBody = await postJson("/api/auth/admin-mfa/passkey/options")
      const source = optionsBody.publicKey
      assertRpIdMatchesCurrentHost(source?.rpId)
      const credential = await navigator.credentials.get({
        publicKey: {
          challenge: b64urlToUint8(source.challenge),
          rpId: source.rpId,
          timeout: source.timeout ?? 60_000,
          userVerification: "required",
          allowCredentials: (source.allowCredentials || []).map((item: { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }) => ({
            ...item,
            id: b64urlToUint8(item.id),
          })),
        },
      }) as PublicKeyCredential | null
      if (!credential) throw new Error("No passkey response was returned.")
      const assertion = credential.response as AuthenticatorAssertionResponse
      const result = await postJson("/api/auth/admin-mfa/passkey/verify", {
        response: {
          id: credential.id,
          rawId: arrayBufferToB64url(credential.rawId),
          type: credential.type,
          response: {
            authenticatorData: arrayBufferToB64url(assertion.authenticatorData),
            clientDataJSON: arrayBufferToB64url(assertion.clientDataJSON),
            signature: arrayBufferToB64url(assertion.signature),
            userHandle: assertion.userHandle ? arrayBufferToB64url(assertion.userHandle) : null,
          },
          clientExtensionResults: credential.getClientExtensionResults(),
        },
      })
      await onComplete(result)
    } catch (cause) {
      setError(browserPasskeyError(cause, "use"))
    } finally {
      setLoading(false)
    }
  }

  const verifyTotp = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await postJson("/api/auth/admin-mfa/totp/verify", { code })
      setCode("")
      if (result.enrollmentRequired) {
        setBootstrapVerified(true)
        return
      }
      await onComplete(result)
    } catch (cause) {
      setError((cause as Error)?.message || "Authenticator verification failed.")
    } finally {
      setLoading(false)
    }
  }

  const sendBootstrapSms = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await postJson("/api/auth/admin-mfa/bootstrap/send")
      const expiresInSeconds = Number(result?.expiresInSeconds) || 180
      setSmsSent(true)
      setCode("")
      setNow(Date.now())
      setSmsExpiresAt(Date.now() + expiresInSeconds * 1000)
      setSmsResendAt(Date.now() + 60_000)
    } catch (cause) {
      setError((cause as Error)?.message || "The security code could not be sent.")
    } finally {
      setLoading(false)
    }
  }

  const verifyBootstrapSms = async () => {
    setLoading(true)
    setError(null)
    try {
      await postJson("/api/auth/admin-mfa/bootstrap/verify", { code })
      setCode("")
      setBootstrapVerified(true)
    } catch (cause) {
      setError((cause as Error)?.message || "The security code is invalid.")
    } finally {
      setLoading(false)
    }
  }

  const registerPasskey = async () => {
    setLoading(true)
    setError(null)
    try {
      ensurePasskeysAvailable()
      const optionsBody = await postJson("/api/auth/admin-mfa/passkey/register/options")
      const source = optionsBody.publicKey
      assertRpIdMatchesCurrentHost(source?.rp?.id || source?.rpId)
      if (!source?.challenge || !source?.user?.id) {
        throw new Error("The server returned incomplete passkey registration options.")
      }
      const credential = await navigator.credentials.create({
        publicKey: {
          ...source,
          challenge: b64urlToUint8(source.challenge),
          // @simplewebauthn/server v8 returns the configured userID verbatim.
          // It is an opaque UTF-8 identifier, not a Base64URL value. Treating
          // numeric IDs as Base64 made registration depend on their length and
          // caused "String contains an invalid character" in staging.
          user: { ...source.user, id: utf8ToUint8(source.user.id) },
          excludeCredentials: (source.excludeCredentials || []).map((item: { id: string }) => ({
            ...item,
            id: b64urlToUint8(item.id),
          })),
          authenticatorSelection: {
            ...source.authenticatorSelection,
            residentKey: "required",
            userVerification: "required",
          },
        },
      }) as PublicKeyCredential | null
      if (!credential) throw new Error("No passkey was created.")
      const attestation = credential.response as AuthenticatorAttestationResponse
      const result = await postJson("/api/auth/admin-mfa/passkey/register/verify", {
        response: {
          id: credential.id,
          rawId: arrayBufferToB64url(credential.rawId),
          type: credential.type,
          response: {
            attestationObject: arrayBufferToB64url(attestation.attestationObject),
            clientDataJSON: arrayBufferToB64url(attestation.clientDataJSON),
            transports: typeof attestation.getTransports === "function" ? attestation.getTransports() : [],
          },
          clientExtensionResults: credential.getClientExtensionResults(),
        },
      })
      await onComplete(result)
    } catch (cause) {
      setError(browserPasskeyError(cause, "create"))
    } finally {
      setLoading(false)
    }
  }

  const cancel = async () => {
    try {
      await postJson("/api/auth/admin-mfa/cancel")
    } catch {
      // Returning to the password screen is still safe; the challenge expires quickly.
    }
    onCancel()
  }

  const codeInput = (label: string) => (
    <div className="space-y-2">
      <label className="block text-xs font-semibold text-slate-700">{label}</label>
      <input
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        className="box-border w-full rounded-xl border border-solid border-slate-200 bg-white px-4 py-3 text-center font-mono text-lg tracking-[0.35em] text-slate-900 outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
      />
    </div>
  )

  const passkeyStep = initial.methods.passkey && !showTotp
  const codeStep = showTotp && !bootstrapVerified
  // Steps whose action is a round icon button instead of a wide bar; the
  // header mark is hidden there so the icon appears once.
  const iconActionStep = passkeyStep || codeStep

  const roundAction = (props: { onClick: () => void; disabled: boolean; label: string; icon: ReactNode; hint: string }) => (
    <div className="flex flex-col items-center pt-1">
      <button
        type="button"
        onClick={props.onClick}
        disabled={props.disabled}
        aria-busy={loading || undefined}
        aria-label={props.label}
        title={props.label}
        className="group relative grid h-16 w-16 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 outline-none disabled:cursor-not-allowed"
      >
        <span className={`absolute inset-0 rounded-full bg-[#02665e]/15 ${loading ? "animate-ping" : "transition group-hover:scale-110 group-disabled:scale-100"}`} aria-hidden />
        <span className="relative grid h-14 w-14 place-items-center rounded-full bg-[#02665e] text-white shadow-[0_8px_20px_-8px_rgba(2,102,94,0.8)] transition group-hover:bg-[#014e47] group-focus-visible:ring-4 group-focus-visible:ring-[#02665e]/20 group-disabled:bg-[#02665e] group-disabled:opacity-50">
          {props.icon}
        </span>
      </button>
      <span className="mt-2 text-[11px] font-medium text-slate-500" aria-live="polite">{props.hint}</span>
    </div>
  )

  // Where the admin is in sign-in; the middle step names the method in use.
  const stepsLine = (current: string) => (
    <ol className="m-0 flex list-none items-center p-0 pt-1 text-[10.5px] font-semibold" aria-label="Sign-in steps">
      <li className="flex flex-none items-center gap-1 text-emerald-700">
        <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white">
          <Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden />
        </span>
        Password
      </li>
      <li className="mx-2 h-px flex-1 bg-emerald-300" aria-hidden />
      <li className="flex flex-none items-center gap-1 text-[#02665e]" aria-current="step">
        <span className="grid h-4 w-4 place-items-center rounded-full bg-[#02665e] text-[9px] text-white">2</span>
        {current}
      </li>
      <li className="mx-2 h-px flex-1 bg-slate-200" aria-hidden />
      <li className="flex flex-none items-center gap-1 text-slate-400">
        <span className="grid h-4 w-4 place-items-center rounded-full bg-slate-200 text-[9px] text-slate-500">3</span>
        Dashboard
      </li>
    </ol>
  )

  return (
    <div className="relative flex w-full flex-col overflow-hidden bg-white">
      {/* Centered header: a quiet mark that reflects the method, then the ask.
          On the passkey step the fingerprint itself is the button, below. */}
      <div className="flex flex-col items-center px-6 pb-4 pt-7 text-center">
        <span className={`relative h-14 w-14 place-items-center ${iconActionStep ? "hidden" : "grid"}`}>
          {loading && <span className="absolute inset-0 animate-ping rounded-full bg-[#02665e]/15" aria-hidden />}
          <span className="absolute inset-0 rounded-full bg-[#02665e]/[0.07]" aria-hidden />
          <span className="relative grid h-10 w-10 place-items-center rounded-full bg-[#02665e]/[0.12] text-[#02665e]">
            {showTotp ? (
              <KeyRound className="h-5 w-5" strokeWidth={1.9} aria-hidden />
            ) : passkeyStep || bootstrapVerified ? (
              <Fingerprint className="h-5 w-5" strokeWidth={1.9} aria-hidden />
            ) : (
              <ShieldCheck className="h-5 w-5" strokeWidth={1.9} aria-hidden />
            )}
          </span>
        </span>
        <h1 className={`m-0 text-lg font-bold tracking-tight text-slate-950 ${iconActionStep ? "" : "mt-3"}`}>Verify it&apos;s you</h1>
        <p className="m-0 mt-1 max-w-[19rem] text-[12.5px] leading-relaxed text-slate-500" aria-live="polite">
          {loading && passkeyStep
            ? "Confirm on the prompt your browser shows."
            : showTotp
              ? "Password accepted. Enter the code from your authenticator app."
              : passkeyStep
                ? "Password accepted. Confirm with your passkey to continue."
                : "Password accepted. Finish the security check to continue."}
        </p>
      </div>

      <div className="space-y-3 px-6 pb-5">
        {initial.enrollmentRequired && (
          <div aria-label="Admin security setup progress" className="rounded-xl border border-solid border-slate-200 bg-slate-50 px-3.5 py-3">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">
              <span className={`grid h-6 w-6 place-items-center rounded-full ${bootstrapVerified ? "bg-emerald-100 text-emerald-700" : "bg-[#02665e] text-white"}`}>1</span>
              <span className={bootstrapVerified ? "text-emerald-700" : "text-slate-800"}>Verify identity</span>
              <span className="h-px min-w-4 flex-1 bg-slate-300" />
              <span className={`grid h-6 w-6 place-items-center rounded-full ${bootstrapVerified ? "bg-[#02665e] text-white" : "bg-slate-200 text-slate-500"}`}>2</span>
              <span className={bootstrapVerified ? "text-slate-800" : "text-slate-500"}>Create passkey</span>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-[13px] leading-relaxed text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-none text-red-500" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        {passkeyStep && (
          <>
            {/* The fingerprint is the action: one round target, no wide bar. */}
            {roundAction({
              onClick: usePasskey,
              disabled: loading || gateExpired,
              label: loading ? "Waiting for your passkey" : "Continue with passkey",
              icon: <Fingerprint className="h-7 w-7" strokeWidth={1.7} aria-hidden />,
              hint: loading ? "Waiting for your device" : "Tap to verify",
            })}
            {!initial.enrollmentRequired && stepsLine("Passkey")}
          </>
        )}

        {codeStep && (
          <form
            className="m-0 space-y-3"
            onSubmit={(event) => { event.preventDefault(); if (!loading && code.length === 6 && !gateExpired) void verifyTotp() }}
          >
            <label className="sr-only" htmlFor="admin-mfa-code">Six-digit authenticator code</label>
            <input
              id="admin-mfa-code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="000000"
              aria-label="Six-digit authenticator code"
              className="box-border w-full rounded-xl border border-solid border-slate-200 bg-white px-4 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-slate-900 outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
            />
            {roundAction({
              onClick: () => { void verifyTotp() },
              disabled: loading || code.length !== 6 || gateExpired,
              label: loading ? "Checking your code" : "Verify code",
              icon: loading
                ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-solid border-white/30 border-t-white" aria-hidden />
                : <KeyRound className="h-7 w-7" strokeWidth={1.7} aria-hidden />,
              hint: loading ? "Checking your code" : code.length === 6 ? "Tap to verify" : `${6 - code.length} digit${6 - code.length === 1 ? "" : "s"} to go`,
            })}
            {!initial.enrollmentRequired && stepsLine("Code")}
          </form>
        )}

        {initial.enrollmentRequired && !bootstrapVerified && !showTotp && (
          <>
            <div className="rounded-xl border border-solid border-amber-200 bg-amber-50 p-4">
              <div className="flex items-start gap-3">
                <LockKeyhole className="mt-0.5 h-5 w-5 flex-none text-amber-700" />
                <div>
                  <p className="text-sm font-semibold text-amber-950">Passkey setup required</p>
                  <p className="mt-1 text-xs leading-relaxed text-amber-800">Verify the registered administrator phone, then create a passkey before entering the dashboard.</p>
                </div>
              </div>
            </div>
            {initial.methods.smsBootstrap ? (
              !smsSent ? (
                <button onClick={sendBootstrapSms} disabled={loading} className="flex min-h-11 w-full items-center justify-center gap-2 cursor-pointer rounded-xl border-0 bg-[#02665e] px-4 text-sm font-semibold text-white disabled:opacity-50">
                  <MessageSquareText className="h-4 w-4" /> {loading ? "Sending…" : `Send code to ${initial.maskedPhone || "verified phone"}`}
                </button>
              ) : (
                <>
                  {codeInput(`Security code sent to ${initial.maskedPhone || "your verified phone"}`)}
                  <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500">
                    <span>{smsRemainingMs > 0 ? `Code expires in ${formatCountdown(smsRemainingMs)}` : "Code expired. Request a new one."}</span>
                    <span className="font-medium text-slate-600">Never share this code</span>
                  </div>
                  <button onClick={verifyBootstrapSms} disabled={loading || code.length !== 6 || smsRemainingMs <= 0} className="min-h-11 w-full cursor-pointer rounded-xl border-0 bg-[#02665e] px-4 text-sm font-semibold text-white disabled:opacity-50">
                    {loading ? "Checking…" : "Verify phone"}
                  </button>
                  <button
                    onClick={sendBootstrapSms}
                    disabled={loading || resendRemainingMs > 0}
                    className="min-h-10 w-full cursor-pointer rounded-xl border border-solid border-slate-200 bg-white px-4 text-xs font-semibold text-[#02665e] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    {resendRemainingMs > 0 ? `Send a new code in ${formatCountdown(resendRemainingMs)}` : "Send a new code"}
                  </button>
                </>
              )
            ) : (
              <div className="rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-700">No verified bootstrap method is available. Contact security support to restore administrator access.</div>
            )}
          </>
        )}

        {bootstrapVerified && (
          <>
            <div className="rounded-xl border border-solid border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              Identity verified. Register a passkey on this device to finish securing the administrator account.
            </div>
            <button onClick={registerPasskey} disabled={loading} className="flex min-h-12 w-full items-center justify-center gap-2 cursor-pointer rounded-xl border-0 bg-[#02665e] px-4 font-semibold text-white hover:bg-[#014e47] disabled:opacity-50">
              <Fingerprint className="h-5 w-5" /> {loading ? "Registering…" : "Register passkey and continue"}
            </button>
          </>
        )}

        {gateExpired && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-solid border-amber-200 bg-amber-50 p-3 text-[13px] leading-relaxed text-amber-900">
            <Clock className="mt-0.5 h-4 w-4 flex-none text-amber-600" aria-hidden />
            <span>This check timed out. Return to sign in and enter your password again.</span>
          </div>
        )}
      </div>

      {/* Quiet links, centered: switch method, leave, and the time left. */}
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-6 pb-6 text-xs">
        {passkeyStep && initial.methods.totp && (
          <>
            <button
              type="button"
              onClick={() => { setShowTotp(true); setError(null) }}
              disabled={loading}
              className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#02665e] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              Use a code
            </button>
            <span className="text-slate-300" aria-hidden>&middot;</span>
          </>
        )}
        {codeStep && initial.methods.passkey && (
          <>
            <button
              type="button"
              onClick={() => { setShowTotp(false); setCode(""); setError(null) }}
              disabled={loading}
              className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#02665e] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              Use passkey
            </button>
            <span className="text-slate-300" aria-hidden>&middot;</span>
          </>
        )}
        <button
          type="button"
          onClick={cancel}
          disabled={loading}
          className={`cursor-pointer border-0 bg-transparent p-0 font-semibold hover:underline disabled:cursor-not-allowed disabled:opacity-50 ${gateExpired ? "text-[#02665e]" : "text-slate-500 hover:text-slate-800"}`}
        >
          {gateExpired ? "Back to sign in" : "Cancel"}
        </button>
        {gateRemainingMs !== null && !gateExpired && (
          <>
            <span className="text-slate-300" aria-hidden>&middot;</span>
            <span className="text-slate-400">
              Expires in <span className="tabular-nums text-slate-500">{formatCountdown(gateRemainingMs)}</span>
            </span>
          </>
        )}
      </div>
    </div>
  )
}
