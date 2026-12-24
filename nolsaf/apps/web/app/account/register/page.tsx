"use client";

import { useState, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import apiClient, { saveAuthToken } from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import {
  normalizeAccountRole,
  roleHomePath,
  shouldResolveWorkspaceSelection,
  validatedPostAuthTarget,
} from "@/lib/postAuthRouting";
import { AlertCircle, Check, Copy, KeyRound, UserPlus, Lock, LogIn, User, Truck, Building2, Mail, ArrowLeft, ArrowRight, Phone, Eye, EyeOff, Shield, Fingerprint, ShieldX, AlertTriangle, MessageSquareText, Compass } from 'lucide-react';
import { useRouter, useSearchParams } from "next/navigation";
import LogoSpinner from "@/components/LogoSpinner";
import AdminMfaLoginGate, { type AdminMfaStart } from "@/components/security/AdminMfaLoginGate";
import AccountMfaLoginGate, { type AccountMfaStart } from "@/components/security/AccountMfaLoginGate";
import DriverGetAppScreen from "@/components/driver/DriverGetAppScreen";
import ResetSteps from "@/components/auth/ResetSteps";
import SignInSecurityPrompt, { type SecurityPromptKind } from "@/components/auth/SignInSecurityPrompt";
import { formatOtpCountdown, getOtpRetryAfterSeconds, getOtpSendErrorMessage } from "@/lib/otpRateLimit";
import { CountryCodePicker, joinPhoneByCountry, stripTrunkZero, getPhoneLengthHint, getPhoneMaxLength, getPhonePlaceholder, isPhoneLengthValid, sanitizePhoneInput, splitPhoneByCountry } from "@/components/auth/phoneCountry";
import { isBookingReturn, linkBookingTabs, readBookingDetails, secureAccountHref } from "@/lib/bookingDetails";

function useSecondCountdown() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  return [seconds, setSeconds] as const;
}

/** Animated header mark for the auth card: sign in walks an arrow into a door,
 *  register pops a plus beside a person, message pulses while a code is on its way.
 *  Still for anyone who asked their device for reduced motion. */
function AuthMarkIcon({ kind }: { kind: 'signin' | 'register' | 'message' }) {
  return (
    <span className="relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#02665e]/[0.08] text-[#02665e]" aria-hidden>
      <style>{`
        @keyframes nolsafMarkArrow{0%{transform:translateX(-7px);opacity:0}22%{opacity:1}50%,78%{transform:translateX(0);opacity:1}100%{transform:translateX(0);opacity:0}}
        @keyframes nolsafMarkPlus{0%,12%{transform:scale(0) rotate(-90deg);opacity:0}38%,80%{transform:scale(1) rotate(0);opacity:1}100%{transform:scale(1) rotate(0);opacity:0}}
        @keyframes nolsafMarkHalo{0%,45%{transform:scale(1);opacity:0}55%{opacity:.45}100%{transform:scale(1.35);opacity:0}}
        .nolsaf-mark-arrow{animation:nolsafMarkArrow 2.4s cubic-bezier(.22,1,.36,1) infinite}
        .nolsaf-mark-plus{transform-box:fill-box;transform-origin:center;animation:nolsafMarkPlus 2.4s cubic-bezier(.34,1.56,.64,1) infinite}
        .nolsaf-mark-halo{animation:nolsafMarkHalo 2.4s ease-out infinite}
        @media (prefers-reduced-motion: reduce){.nolsaf-mark-arrow,.nolsaf-mark-plus,.nolsaf-mark-halo{animation:none}.nolsaf-mark-halo{opacity:0}}
      `}</style>
      <span className="nolsaf-mark-halo absolute inset-0 rounded-xl ring-2 ring-[#02665e]/40" />
      {kind === 'message' ? (
        <MessageSquareText className="h-[22px] w-[22px]" strokeWidth={2} />
      ) : (
        <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          {kind === 'signin' ? (
            <>
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <g className="nolsaf-mark-arrow">
                <path d="m10 17 5-5-5-5" />
                <path d="M15 12H3" />
              </g>
            </>
          ) : (
            <>
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <g className="nolsaf-mark-plus">
                <path d="M19 8v6" />
                <path d="M22 11h-6" />
              </g>
            </>
          )}
        </svg>
      )}
    </span>
  );
}

export default function RegisterPage() {
  const searchParams = useSearchParams();
  const referralCode = searchParams?.get('ref') || null;
  const roleParam = (searchParams?.get('role') || '').toLowerCase();
  const modeParam = (searchParams?.get('mode') || '').toLowerCase();
  // Prefilled when someone is invited to create an account for a specific
  // address, e.g. an NRMS property owner adding a staff member. It only
  // seeds the form; the address is still verified by OTP like any other.
  const emailParam = (searchParams?.get('email') || '').trim().toLowerCase();
  const nextParamRaw = searchParams?.get('next');
  const api = apiClient;

  // This page is the shared web login gate for every account role. The role
  // query parameter controls registration presentation and redirect context;
  // it must never be sent as a native-app login restriction.
  const safeNextPath = (raw: unknown): string | undefined => {
    if (typeof raw !== 'string') return undefined;
    const v = raw.trim();
    if (!v) return undefined;
    if (!v.startsWith('/') || v.startsWith('//')) return undefined;
    return v;
  };

  /** A new password keeps the way back too. */
  const withNext = (link: string) => {
    const back = safeNextPath(nextParamRaw);
    return back ? `${link}${link.includes('?') ? '&' : '?'}next=${encodeURIComponent(back)}` : link;
  };

  // Register state
  const [role, setRole] = useState<'traveller' | 'driver' | 'owner'>('traveller');
  const [registerMethod, setRegisterMethod] = useState<'phone' | 'email'>('phone');
  const [countryCode, setCountryCode] = useState<string>('+255');
  const [phone, setPhone] = useState<string>('');
  const [registerEmail, setRegisterEmail] = useState<string>('');
  const [otp, setOtp] = useState<string>('');
  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [countdown, setCountdown] = useSecondCountdown();
  const otpRef = useRef<HTMLInputElement | null>(null);
  
  // Login state
  const [authMode, setAuthMode] = useState<'register' | 'login' | 'forgot'>('register');
  const [loginPhone, setLoginPhone] = useState<string>('');
  const [loginCountryCode, setLoginCountryCode] = useState<string>('+255');
  const [loginIdentifier, setLoginIdentifier] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginOtp, setLoginOtp] = useState<string>('');
  const [loginSent, setLoginSent] = useState<boolean>(false);
  const [loginLoading, setLoginLoading] = useState<boolean>(false);
  const [loginOtpCountdown, setLoginOtpCountdown] = useSecondCountdown();
  const [loginMethod, setLoginMethod] = useState<'phone' | 'credentials'>('credentials');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [capsLockOn, setCapsLockOn] = useState<boolean>(false);
  const loginOtpInputRef = useRef<HTMLInputElement | null>(null);
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  const [lockoutTotalSeconds, setLockoutTotalSeconds] = useState<number>(0);
  const [lockoutRemainingSeconds, setLockoutRemainingSeconds] = useState<number>(0);
  // The server's lockout text names a fixed duration ("30 minutes") that goes
  // stale as the timer runs, so the panel shows its own live wording instead.
  const [, setLockoutMessage] = useState<string | null>(null);
  const [passkeyLoading, setPasskeyLoading] = useState<boolean>(false);
  const [adminMfa, setAdminMfa] = useState<AdminMfaStart | null>(null);
  const [accountMfa, setAccountMfa] = useState<AccountMfaStart | null>(null);
  /** Another account typed this phone or email in but never confirmed it. */
  const [claimOffer, setClaimOffer] = useState(false);
  const [claimContact, setClaimContact] = useState(false);
  const [resetByText, setResetByText] = useState(false);
  /** Account has the authenticator on but nothing to verify against: needs a support reset. */
  const [mfaResetNeeded, setMfaResetNeeded] = useState(false);
  const [securityPrompt, setSecurityPrompt] = useState<SecurityPromptKind | null>(null);
  const [blockedAccount, setBlockedAccount] = useState<null | { name: string; email?: string | null; caseRef?: string | null; reason: string; nextSteps: string; payoutMessage: string }>(null);
  const [blockedRefCopied, setBlockedRefCopied] = useState(false);
  // An approved driver signed in on the website: show the Driver app, no session was made.
  const [driverAppOnly, setDriverAppOnly] = useState<null | { firstName: string | null }>(null);
  const isDriverAppOnly = (status: number | undefined, data: any) => status === 403 && data?.code === 'DRIVER_APP_ONLY';

  // Returning visitors land on the sign-in method they used last (per browser only).
  useEffect(() => {
    if (roleParam === 'admin') return;
    try {
      const saved = window.localStorage.getItem('nolsaf.loginMethod');
      if (saved === 'phone' || saved === 'credentials') setLoginMethod(saved);
    } catch {}
  }, [roleParam]);

  // Passkey sign-in helper
  const handlePasskeySignIn = async () => {
    setPasskeyLoading(true);
    setError(null);
    try {
      if (typeof PublicKeyCredential === 'undefined') {
        throw new Error('Passkeys are not supported in this browser. Try Chrome, Edge, or Safari.');
      }

      const optRes = await fetch('/api/auth/passkeys/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginApp: roleParam === 'admin' ? 'ADMIN' : undefined }),
        credentials: 'include',
      });
      if (!optRes.ok) {
        const d = await optRes.json().catch(() => ({}));
        throw new Error((d as any)?.error || 'Failed to get passkey options');
      }
      const { sessionId, publicKey } = await optRes.json();

      const b64urlToUint8 = (s: string): Uint8Array<ArrayBuffer> => {
        let str = s.replace(/-/g, '+').replace(/_/g, '/');
        const pad = (4 - (str.length % 4)) % 4;
        if (pad) str += '='.repeat(pad);
        const bin = atob(str);
        const buf = new ArrayBuffer(bin.length);
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      };

      const arrToB64Url = (buf: ArrayBuffer): string => {
        const bytes = new Uint8Array(buf);
        let str = '';
        for (let i = 0; i < bytes.byteLength; i++) str += String.fromCharCode(bytes[i]);
        return btoa(str).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      };

      const credential = await navigator.credentials.get({
        publicKey: {
          challenge: b64urlToUint8(publicKey.challenge),
          rpId: publicKey.rpId,
          timeout: publicKey.timeout ?? 60000,
          userVerification: publicKey.userVerification ?? 'preferred',
          allowCredentials: (publicKey.allowCredentials ?? []).map((c: any) => ({
            ...c,
            id: b64urlToUint8(c.id),
          })),
        },
      });

      if (!credential) throw new Error('No credential returned');
      const credAny = credential as any;

      const assertion = {
        id: credAny.id,
        rawId: arrToB64Url(credAny.rawId),
        type: credAny.type,
        response: {
          authenticatorData: arrToB64Url(credAny.response.authenticatorData),
          clientDataJSON: arrToB64Url(credAny.response.clientDataJSON),
          signature: arrToB64Url(credAny.response.signature),
          userHandle: credAny.response.userHandle ? arrToB64Url(credAny.response.userHandle) : null,
        },
        clientExtensionResults: credAny.getClientExtensionResults ? credAny.getClientExtensionResults() : {},
      };

      const verifyRes = await fetch('/api/auth/passkeys/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, response: assertion, loginApp: roleParam === 'admin' ? 'ADMIN' : undefined }),
        credentials: 'include',
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (isDriverAppOnly(verifyRes.status, verifyData)) {
        setDriverAppOnly({ firstName: (verifyData as any)?.firstName ?? null });
        return;
      }
      if (!verifyRes.ok) {
        const serverError = (verifyData as any)?.error;
        const serverDetails = (verifyData as any)?.details;
        const composed = [serverError, serverDetails].filter(Boolean).join(': ');
        throw new Error(composed || 'Passkey verification failed');
      }

      if ((verifyData as any)?.mfaRequired) {
        setAccountMfa(verifyData as AccountMfaStart);
        return;
      }
      await redirectAfterAuth((verifyData as any)?.user?.role);
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') {
        setError('No passkey used. Sign in another way, then add one in your security settings.');
      } else {
        setError(e?.message || 'Passkey sign-in failed');
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState<string>('');
  const [forgotPhone, setForgotPhone] = useState<string>('');
  const [forgotCountryCode, setForgotCountryCode] = useState<string>('+255');
  const [forgotOtp, setForgotOtp] = useState<string>('');
  const [forgotMethod, setForgotMethod] = useState<'email' | 'otp'>('email');
  const [forgotStep, setForgotStep] = useState<'input' | 'otp' | 'sent'>('input');
  const [forgotLoading, setForgotLoading] = useState<boolean>(false);
  const [forgotSent, setForgotSent] = useState<boolean>(false);
  const [forgotCountdown, setForgotCountdown] = useSecondCountdown();
  const [, setForgotResetToken] = useState<string | null>(null);
  const forgotOtpRef = useRef<HTMLInputElement | null>(null);
  
  const router = useRouter();
  const [visible, setVisible] = useState<boolean>(true);

  const normalizeLoginPhone = (raw: string, code: string = '+255') => joinPhoneByCountry(code, raw);

  const isLockedOut = lockoutRemainingSeconds > 0;

  const formatRemaining = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    if (hrs > 0) return `${hrs}:${mm}:${ss}`;
    return `${mm}:${ss}`;
  };

  const resolveRoleHome = async (authenticatedRole: unknown) => {
    const roleHome = roleHomePath(authenticatedRole);
    if (roleHome !== '/account') return roleHome;

    // Preserve the existing NRMS staff chooser for accounts assigned to one
    // or more property workspaces.
    try {
      const nrms = await apiClient.get<any>('/api/nrms/operations/me');
      if (Array.isArray(nrms.data?.properties) && nrms.data.properties.length > 0) return '/nrms/choose';
    } catch {
      // Not NRMS staff or the check failed.
    }
    return '/account';
  };

  const resolvePostAuthDestination = async (loginResponseRole?: unknown) => {
    // Password, OTP, and passkey responses all return the database role. Keep
    // it as a fallback in case the cookie-backed session endpoint is delayed.
    let authenticatedRole = normalizeAccountRole(loginResponseRole);
    try {
      const session = await fetchAccountSession({ cache: 'no-store' });
      authenticatedRole = normalizeAccountRole(session.data?.role) || authenticatedRole;
    } catch {
      // A missing session must never make a protected URL hint authoritative.
    }

    const safeNext = validatedPostAuthTarget(nextParamRaw, roleParam, authenticatedRole);
    if (safeNext) return safeNext;
    // Workspace selection belongs to ordinary partner/customer accounts. It
    // must not pull an Admin, Owner, Driver, or Agent away from its role home.
    if (shouldResolveWorkspaceSelection(authenticatedRole)) {
      try {
        const workspaces = await apiClient.get('/api/me/workspaces');
        if (workspaces.data?.requiresSelection) return '/workspace/select';
      } catch {
        // Preserve the existing role-based login destination if discovery fails.
      }
    }
    return await resolveRoleHome(authenticatedRole);
  };

  const redirectAfterAuth = async (loginResponseRole?: unknown) => {
    // Give the browser a moment to persist the httpOnly cookie
    await new Promise((r) => setTimeout(r, 100));
    const dest = await resolvePostAuthDestination(loginResponseRole);
    window.location.href = dest;
  };

  useEffect(() => {
    if (modeParam === 'login') setAuthMode('login');
    else if (modeParam === 'forgot') setAuthMode('forgot');
    else if (modeParam === 'register') setAuthMode('register');
  }, [modeParam]);

  useEffect(() => {
    if (roleParam === 'admin') setLoginMethod('credentials');
  }, [roleParam]);

  // An invited address arrives as a link, so open on the email path with it
  // filled rather than on the phone path the visitor would have to abandon.
  useEffect(() => {
    if (!emailParam || !emailParam.includes('@')) return;
    setRegisterEmail(emailParam);
    setRegisterMethod('email');
  }, [emailParam]);

  // A password link from an email opens in another tab: the tab left behind hands over what was typed.
  useEffect(() => (isBookingReturn(nextParamRaw) ? linkBookingTabs(nextParamRaw) : undefined), [nextParamRaw]);

  // Sent here from a booking: the number and email typed there are offered, so they are not typed twice.
  useEffect(() => {
    if (!isBookingReturn(nextParamRaw)) return;
    const guest = readBookingDetails()?.guest;
    if (guest?.email) {
      setRegisterEmail((v) => v || guest.email);
      setForgotEmail((v) => v || guest.email);
      setLoginIdentifier((v) => v || guest.email);
    }
    if (!guest?.phone) return;
    const { code, national } = splitPhoneByCountry(guest.phone);
    setCountryCode(code);
    setPhone((v) => v || national);
    setLoginCountryCode(code);
    setLoginPhone((v) => v || national);
  }, [nextParamRaw]);

  useEffect(() => {
    setBlockedAccount(null);
  }, [authMode, loginMethod]);

  useEffect(() => {
    if (!lockoutUntil) {
      setLockoutRemainingSeconds(0);
      return;
    }

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setLockoutRemainingSeconds(remaining);
      if (remaining <= 0) {
        setLockoutUntil(null);
        setLockoutTotalSeconds(0);
        setLockoutMessage(null);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockoutUntil]);

  useEffect(() => {
    if (roleParam === 'driver') setRole('driver');
    else if (roleParam === 'owner') setRole('owner');
    else if (roleParam === 'traveller' || roleParam === 'customer' || roleParam === 'user') setRole('traveller');
  }, [roleParam]);

  // Consent to claim covers one contact and one role only.
  useEffect(() => {
    setClaimOffer(false);
    setClaimContact(false);
  }, [phone, countryCode, registerEmail, registerMethod, role]);

  const sendOtp = async (claim = claimContact) => {
    setError(null);
    setSuccess(null);
    setClaimOffer(false);
    if (registerMethod === 'phone' && !isPhoneLengthValid(phone, countryCode)) {
      setError(getPhoneLengthHint(countryCode));
      return;
    }
    if (registerMethod === 'email' && !isValidEmail(registerEmail)) {
      setError('Please enter a valid email address');
      return;
    }
    setLoading(true);
    try {
      const destination =
        registerMethod === 'phone'
          ? { phone: joinPhoneByCountry(countryCode, phone) }
          : { email: registerEmail.trim().toLowerCase() };
      const resp = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-NoLSAF-Client': 'WEB' },
        body: JSON.stringify({ ...destination, role, registrationSource: 'WEB', ...(claim ? { claimContact: true } : {}) }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const retryAfterSeconds = getOtpRetryAfterSeconds(data, resp.headers.get('Retry-After'));
        if (resp.status === 429 && retryAfterSeconds > 0) setCountdown(retryAfterSeconds);
        setClaimOffer(data?.code === 'CONTACT_CLAIMABLE');
        throw new Error(getOtpSendErrorMessage(data, resp.status, retryAfterSeconds));
      }
      setClaimContact(claim);
      setSuccess(
        registerMethod === 'phone'
          ? 'Verification code sent to your phone.'
          : 'Verification code sent to your email.'
      );
      setStep('otp');
      setCountdown(60);
    } catch (err: any) {
      setError(err?.message || 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async () => {
    setError(null);
    if (!otp || otp.trim().length < 3) {
      setError('Enter the OTP you received');
      return;
    }
    if (!agreed) {
      setError('You must agree to the terms and conditions');
      return;
    }
    setLoading(true);
    try {
      const destination =
        registerMethod === 'phone'
          ? { phone: joinPhoneByCountry(countryCode, phone) }
          : { email: registerEmail.trim().toLowerCase() };
      // Verify OTP with API
      const resp = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-NoLSAF-Client': 'WEB' },
        body: JSON.stringify({ ...destination, otp, role, registrationSource: 'WEB', ...(claimContact ? { claimContact: true } : {}) }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.message || 'OTP verification failed');
      }
      const data = await resp.json().catch(() => ({}));
      saveAuthToken(data.token);
      setStep('done');
      const nextPath = safeNextPath(nextParamRaw);
      // OTP verification creates an authenticated, incomplete account. Always
      // finish identity onboarding before checkout or any role dashboard.
      const onboardParams = new URLSearchParams();
      if (referralCode) onboardParams.set('ref', referralCode);
      if (nextPath) onboardParams.set('next', nextPath);
      const query = onboardParams.toString();
      const onboardUrl = `/account/onboard/${role}${query ? `?${query}` : ''}`;
      setTimeout(() => router.push(onboardUrl), 900);
    } catch (err: any) {
      setError(err?.message || 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (countdown > 0) return;
    await sendOtp();
  };

  useEffect(() => {
    setVisible(false);
    const t = setTimeout(() => {
      setVisible(true);
      if (step === 'otp' && otpRef.current) {
        try { otpRef.current.focus(); } catch (e) {}
      }
    }, 20);
    return () => clearTimeout(t);
  }, [step]);

  // Register Page
  const renderRegisterPage = () => {
    // Code step: one compact, centered screen in the same family as "Account
    // created". The destination sits in the heading, so the green "code sent"
    // banner and the big header are not needed here.
    if (step === 'otp') {
      const byEmail = registerMethod === 'email';
      const destination = byEmail ? registerEmail : `${countryCode} ${stripTrunkZero(phone, countryCode)}`;
      const canSubmit = !loading && agreed && otp.length === 6;
      return (
        <div className="relative box-border flex w-full flex-col items-center bg-white px-6 pb-6 pt-8 text-center sm:px-8">
          <span className="relative grid h-14 w-14 place-items-center">
            <span className="absolute inset-0 rounded-full bg-[#02665e]/[0.07]" aria-hidden />
            <span className="relative grid h-10 w-10 place-items-center rounded-full bg-[#02665e]/[0.12] text-[#02665e]">
              {byEmail ? <Mail className="h-5 w-5" strokeWidth={1.9} aria-hidden /> : <MessageSquareText className="h-5 w-5" strokeWidth={1.9} aria-hidden />}
            </span>
          </span>
          <h1 className="m-0 mt-3 text-[20px] font-bold leading-tight tracking-tight text-slate-950">
            {byEmail ? 'Check your email' : 'Check your phone'}
          </h1>
          <p className="m-0 mt-1 max-w-[20rem] text-[13px] leading-relaxed text-slate-500">
            Enter the 6-digit code sent to <span className="font-semibold text-slate-800">{destination}</span>{' '}
            <button
              type="button"
              onClick={() => { setStep('phone'); setOtp(''); setError(null); setSuccess(null); }}
              className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline"
            >
              Change
            </button>
          </p>

          {/* Sign-up steps: details done, verifying now, profile next. */}
          <ol className="m-0 mt-5 flex w-full max-w-[18rem] list-none items-center p-0 text-[10.5px] font-semibold" aria-label="Sign-up steps">
            <li className="flex flex-none items-center gap-1 text-emerald-700">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden /></span>
              Details
            </li>
            <li className="mx-2 h-px flex-1 bg-emerald-300" aria-hidden />
            <li className="flex flex-none items-center gap-1 text-[#02665e]" aria-current="step">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-[#02665e] text-[9px] text-white">2</span>
              Verify
            </li>
            <li className="mx-2 h-px flex-1 bg-slate-200" aria-hidden />
            <li className="flex flex-none items-center gap-1 text-slate-400">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-slate-200 text-[9px] text-slate-500">3</span>
              Profile
            </li>
          </ol>

          <form
            className="m-0 mt-5 w-full"
            noValidate
            onSubmit={(e) => { e.preventDefault(); if (canSubmit) void verifyOtp(); }}
          >
            {error && (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2.5 text-left text-[12.5px] text-rose-800">
                <AlertCircle className="mt-px h-4 w-4 flex-none text-rose-500" aria-hidden />
                <span className="min-w-0 flex-1">{error}</span>
              </div>
            )}

            {/* Six boxes over one real input: typing, paste and SMS autofill
                all go into the input; the boxes only show it. */}
            <label htmlFor="register-otp" className="sr-only">6-digit code</label>
            <div className="relative mx-auto w-full max-w-[19rem]">
              <div className="grid grid-cols-6 gap-2" aria-hidden>
                {Array.from({ length: 6 }).map((_, i) => {
                  const digit = otp[i] ?? '';
                  const active = i === Math.min(otp.length, 5) && otp.length < 6;
                  return (
                    <span
                      key={i}
                      className={`grid h-12 place-items-center rounded-md border border-solid font-mono text-[20px] font-semibold text-slate-900 transition-colors ${
                        active
                          ? 'border-[#02665e] bg-white shadow-[0_0_0_3px_rgba(2,102,94,0.14)]'
                          : digit
                            ? 'border-slate-300 bg-white'
                            : 'border-slate-300 bg-slate-50'
                      }`}
                    >
                      {digit}
                    </span>
                  );
                })}
              </div>
              <input
                id="register-otp"
                ref={otpRef}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                maxLength={6}
                className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 text-transparent caret-transparent outline-none"
                style={{ letterSpacing: '2.4em' }}
              />
            </div>

            <label className="mx-auto mt-4 flex w-fit cursor-pointer items-center gap-2 text-[12.5px] text-slate-600">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="sr-only" />
              <span
                className={`grid h-4 w-4 flex-none place-items-center rounded border border-solid transition-colors ${agreed ? 'border-[#02665e] bg-[#02665e] text-white' : 'border-slate-400 bg-white'}`}
                aria-hidden
              >
                {agreed ? <Check className="h-3 w-3" strokeWidth={3.5} /> : null}
              </span>
              <span>
                I agree to the{' '}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold text-[#02665e] hover:underline"
                >
                  Terms and Conditions
                </a>
              </span>
            </label>

            <button
              type="submit"
              disabled={!canSubmit}
              aria-busy={loading || undefined}
              className="mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-[14.5px] font-semibold text-white transition-colors hover:bg-[#014e47] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? (
                <><span className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-white/40 border-t-white" aria-hidden />Verifying</>
              ) : 'Verify and continue'}
            </button>

            <p className="m-0 mt-3 text-[12px] text-slate-400">
              {countdown > 0 ? (
                <>Didn&apos;t get it? Resend in <span className="tabular-nums text-slate-500">{formatOtpCountdown(countdown)}</span></>
              ) : (
                <>
                  Didn&apos;t get it?{' '}
                  <button type="button" onClick={resend} className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[#02665e] hover:underline">
                    Send a new code
                  </button>
                </>
              )}
            </p>
          </form>
        </div>
      );
    }
    // Done: a compact success state on its own. The sign-up header, progress
    // bar and the stale "code sent" banner no longer apply here.
    if (step === 'done') {
      return (
        <div className="relative box-border flex w-full flex-col items-center bg-white px-6 pb-7 pt-8 text-center sm:px-8" role="status" aria-live="polite">
          <style>{`@keyframes nolsafSlide{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}`}</style>
          <span className="relative grid h-14 w-14 place-items-center">
            <span className="absolute inset-0 rounded-full bg-emerald-500/10" aria-hidden />
            <span className="relative grid h-10 w-10 place-items-center rounded-full bg-[#02665e] text-white shadow-[0_6px_16px_-6px_rgba(2,102,94,0.7)]">
              <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
            </span>
          </span>
          <h2 className="m-0 mt-3 text-[20px] font-bold leading-tight tracking-tight text-slate-950">Account created</h2>
          <p className="m-0 mt-1 text-[13px] text-slate-500">Taking you to set up your profile.</p>

          {/* Where they are: signed up and verified, profile is next. */}
          <ol className="m-0 mt-5 flex w-full max-w-[18rem] list-none items-center p-0 text-[10.5px] font-semibold" aria-label="Sign-up steps">
            <li className="flex flex-none items-center gap-1 text-emerald-700">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden /></span>
              Details
            </li>
            <li className="mx-2 h-px flex-1 bg-emerald-300" aria-hidden />
            <li className="flex flex-none items-center gap-1 text-emerald-700">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden /></span>
              Verified
            </li>
            <li className="mx-2 h-px flex-1 bg-slate-200" aria-hidden />
            <li className="flex flex-none items-center gap-1 text-[#02665e]" aria-current="step">
              <span className="grid h-4 w-4 place-items-center rounded-full bg-[#02665e] text-[9px] text-white">3</span>
              Profile
            </li>
          </ol>

          {/* Slim running bar instead of bouncing dots. */}
          <div className="mt-5 h-1 w-full max-w-[18rem] overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div className="h-full w-2/5 rounded-full bg-[#02665e]" style={{ animation: 'nolsafSlide 1.2s ease-in-out infinite' }} />
          </div>
        </div>
      );
    }
    return (
      <div className="w-full flex flex-col bg-white relative box-border">
        {/* Header: the same calm white header as sign in, with a slim progress bar */}
        <div className="px-6 pt-6 sm:px-8">
          <div className="flex items-center gap-3">
            <AuthMarkIcon kind="register" />
            <div className="min-w-0 flex-1">
              <h1 className="m-0 text-[20px] font-bold leading-tight tracking-tight text-slate-950">Create account</h1>
              <p className="m-0 mt-0.5 text-[13px] leading-snug text-slate-500">Book stays, drive or list your property.</p>
            </div>
          </div>
          {/* Numbered stepper: you are on step 1, verifying comes next. */}
          <ol className="m-0 mt-4 flex list-none items-center gap-2.5 p-0" aria-label="Sign-up progress">
            <li className="flex flex-none items-center gap-2" aria-current="step">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-[#02665e] text-[11.5px] font-bold text-white shadow-[0_0_0_4px_rgba(2,102,94,0.12)]">1</span>
              <span className="text-[12.5px] font-semibold text-slate-900">Your details</span>
            </li>
            <li className="h-0.5 min-w-[1.5rem] flex-1 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <span className="block h-full w-1/2 rounded-full bg-[#02665e]" />
            </li>
            <li className="flex flex-none items-center gap-2">
              <span className="box-border grid h-6 w-6 place-items-center rounded-full border-[1.5px] border-solid border-slate-300 bg-white text-[11.5px] font-bold text-slate-400">2</span>
              <span className="text-[12.5px] font-semibold text-slate-400">Verify</span>
            </li>
          </ol>
        </div>

        <div className="px-6 pb-5 pt-4 sm:px-8">
          {error && (
            <div role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] leading-snug text-rose-800">
              <AlertCircle className="mt-px h-3.5 w-3.5 flex-shrink-0 text-rose-500" />
              <span className="min-w-0 flex-1 break-words">
                {error}
                {claimOffer && (
                  <button
                    type="button"
                    onClick={() => void sendOtp(true)}
                    disabled={loading}
                    className="mt-1.5 block cursor-pointer border-0 bg-transparent p-0 text-left text-[12.5px] font-semibold text-[#02665e] underline [font-family:inherit] disabled:opacity-50"
                  >
                    {registerMethod === 'phone' ? 'This is my number, send me a code' : 'This is my email, send me a code'}
                  </button>
                )}
              </span>
            </div>
          )}

          {success && (
            <div role="status" className="mb-3 flex items-start gap-2 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] leading-snug text-emerald-800">
              <Check className="mt-px h-3.5 w-3.5 flex-shrink-0 text-emerald-600" />
              <span className="min-w-0 flex-1 break-words">{success}</span>
            </div>
          )}

          <div className={`space-y-4 transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}>
            {step === 'phone' && (
              <>
                {/* Where the code goes: a segmented switch */}
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Choose where to receive your verification code">
                  {([
                    { key: 'phone', label: 'Phone', Icon: Phone },
                    { key: 'email', label: 'Email', Icon: Mail },
                  ] as const).map(({ key, label, Icon }) => {
                    const on = registerMethod === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => {
                          setRegisterMethod(key);
                          setError(null);
                          setSuccess(null);
                        }}
                        className={`flex h-8 items-center justify-center gap-1.5 rounded-md border-0 text-[13px] font-semibold [font-family:inherit] transition-colors ${
                          on ? 'bg-white text-[#02665e] shadow-sm ring-1 ring-slate-200' : 'bg-transparent text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                        {label}
                      </button>
                    );
                  })}
                </div>

                {registerMethod === 'phone' ? (
                <div className="min-w-0">
                  <label htmlFor="register-phone" className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">Phone number</label>
                  <div className="flex h-11 w-full min-w-0 items-stretch rounded-lg border border-solid border-slate-300 bg-white transition hover:border-slate-400 focus-within:border-[#02665e] focus-within:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]">
                    <CountryCodePicker value={countryCode} onChange={setCountryCode} embedded />
                    <span className="my-2.5 w-px flex-shrink-0 bg-slate-200" aria-hidden />
                    <input
                      id="register-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      value={phone}
                      onChange={(e) => setPhone(sanitizePhoneInput(e.target.value, countryCode))}
                      placeholder={getPhonePlaceholder(countryCode)}
                      maxLength={getPhoneMaxLength(countryCode)}
                      className="box-border h-full min-w-0 flex-1 rounded-r-lg border-0 bg-transparent px-3.5 text-[14px] font-medium tracking-wide text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
                    />
                  </div>
                  <p className="m-0 mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-500">
                    <MessageSquareText className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                    We&apos;ll text you a 6-digit code.
                  </p>
                  {phone.length > 0 && !isPhoneLengthValid(phone, countryCode) ? (
                    <p className="m-0 mt-1 text-[12px] font-medium text-amber-700">{getPhoneLengthHint(countryCode)}</p>
                  ) : null}
                </div>
                ) : (
                  <div className="min-w-0">
                    <label htmlFor="register-email" className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">Email address</label>
                    <input
                      id="register-email"
                      type="email"
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      className="box-border h-11 w-full max-w-full rounded-lg border border-solid border-slate-300 bg-white px-3.5 text-[14px] text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]"
                    />
                    <p className="m-0 mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-500">
                      <Mail className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                      We&apos;ll email you a 6-digit code.
                    </p>
                    {registerEmail.length > 0 && !isValidEmail(registerEmail) ? (
                      <p className="m-0 mt-1 text-[12px] font-medium text-amber-700">Enter a valid email address</p>
                    ) : null}
                  </div>
                )}

                {/* Who is signing up: one radio card per role */}
                <div>
                  <p id="register-role-label" className="m-0 mb-1.5 text-[12.5px] font-semibold text-slate-700">I am a</p>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="register-role-label">
                    {([
                      { key: 'traveller', label: 'Traveller', sub: 'Stays and tours', Icon: User },
                      { key: 'driver', label: 'Driver', sub: 'Drive and earn', Icon: Truck },
                      { key: 'owner', label: 'Owner', sub: 'List a property', Icon: Building2 },
                    ] as const).map(({ key, label, sub, Icon }) => {
                      const on = role === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setRole(key)}
                          className={`relative flex min-w-0 flex-col items-start gap-1.5 rounded-lg border border-solid px-2.5 py-2.5 text-left [font-family:inherit] transition-all duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/15 ${
                            on ? 'border-[#02665e] bg-[#02665e]/[0.05] shadow-[0_6px_16px_-10px_rgba(2,102,94,0.55)]' : 'border-slate-200 bg-white hover:-translate-y-px hover:border-slate-300 hover:shadow-sm'
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`absolute right-2 top-2 inline-flex h-4 w-4 items-center justify-center rounded-full transition-colors ${on ? 'bg-[#02665e] text-white' : 'border border-solid border-slate-300 bg-white'}`}
                          >
                            {on ? <Check className="h-2.5 w-2.5" strokeWidth={3.5} /> : null}
                          </span>
                          <span className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md transition-colors ${on ? 'bg-[#02665e] text-white' : 'bg-[#02665e]/[0.08] text-[#02665e]'}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 max-w-full">
                            <span className={`block truncate text-[13px] font-semibold ${on ? 'text-[#02665e]' : 'text-slate-900'}`}>{label}</span>
                            <span className="mt-0.5 block truncate text-[11px] leading-tight text-slate-500">{sub}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  onClick={() => void sendOtp()}
                  disabled={
                    loading ||
                    countdown > 0 ||
                    (registerMethod === 'phone'
                      ? !isPhoneLengthValid(phone, countryCode)
                      : !isValidEmail(registerEmail))
                  }
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] px-4 text-[14.5px] font-semibold text-white [font-family:inherit] transition-colors hover:bg-[#014e47] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/25 disabled:cursor-not-allowed disabled:bg-[#02665e]/35"
                >
                  {loading ? (
                    <>
                      <LogoSpinner size="xs" ariaLabel="Sending" className="text-white/90" />
                      <span>Sending...</span>
                    </>
                  ) : countdown > 0 ? (
                    `Try again in ${formatOtpCountdown(countdown)}`
                  ) : (
                    <>
                      {registerMethod === 'phone' ? 'Send code by phone' : 'Send code by email'}
                      <ArrowRight className="h-4 w-4" aria-hidden />
                    </>
                  )}
                </button>
              </>
            )}

          </div>
        </div>

      </div>
    );
  };

  const renderBlockedAccountCard = () => {
    if (!blockedAccount) return null;

    // Same shape as the lockout panel: it takes the form's place, one centered
    // mark, the facts, then a single way forward. The server sends this for
    // any suspended account, so the wording is not driver specific.
    const ref = blockedAccount.caseRef;
    const mailSubject = encodeURIComponent(ref ? `Account review ${ref}` : 'Account review');
    return (
      <div role="alert" className="flex flex-col items-center py-2 text-center">
        <span className="relative grid h-[76px] w-[76px] place-items-center">
          <span className="absolute inset-0 rounded-full border-4 border-solid border-red-100" aria-hidden />
          <span className="grid h-11 w-11 place-items-center rounded-full bg-red-50 text-red-600">
            <ShieldX className="h-5 w-5" strokeWidth={2} aria-hidden />
          </span>
        </span>

        <p className="m-0 mt-3 text-[13px] font-semibold text-slate-500">Access suspended</p>
        <p className="m-0 mt-0.5 max-w-[20rem] truncate text-[20px] font-bold leading-tight tracking-tight text-slate-900">
          {blockedAccount.name}
        </p>
        {blockedAccount.email ? (
          <p className="m-0 mt-0.5 max-w-[20rem] truncate text-[12px] text-slate-400">{blockedAccount.email}</p>
        ) : null}

        <p className="m-0 mt-3 max-w-[20rem] text-[12.5px] leading-relaxed text-slate-600">{blockedAccount.reason}</p>

        {ref ? (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(ref).then(() => {
                setBlockedRefCopied(true);
                window.setTimeout(() => setBlockedRefCopied(false), 1800);
              }).catch(() => {});
            }}
            title="Copy reference"
            className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-full border border-solid border-slate-200 bg-slate-50 px-3 py-1 text-[11.5px] text-slate-500 transition hover:border-slate-300 hover:bg-white"
          >
            Reference
            <span className="font-mono font-semibold text-slate-800">{ref}</span>
            {blockedRefCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-400" aria-hidden />
            )}
            <span className="sr-only" aria-live="polite">{blockedRefCopied ? 'Copied' : ''}</span>
          </button>
        ) : null}

        <p className="m-0 mt-3 max-w-[20rem] text-[11.5px] leading-relaxed text-slate-400">
          {blockedAccount.nextSteps} {blockedAccount.payoutMessage}
        </p>

        <a
          href={`mailto:support@nolsaf.com?subject=${mailSubject}`}
          className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#02665e] px-5 text-[13px] font-semibold text-white no-underline transition-colors hover:bg-[#014e47]"
        >
          <Mail className="h-4 w-4" aria-hidden /> Contact support
        </a>
        <button
          type="button"
          onClick={() => { setBlockedAccount(null); setError(null); }}
          className="mt-2.5 cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline"
        >
          Use another account
        </button>
      </div>
    );
  };

  const selectLoginMethod = (method: 'phone' | 'credentials') => {
    setError(null);
    setLoginSent(false);
    setLoginMethod(method);
    setMfaResetNeeded(false);
    setCapsLockOn(false);
    try { window.localStorage.setItem('nolsaf.loginMethod', method); } catch {}
    // Keep keyboard and screen reader users in flow: land on the field that just appeared.
    setTimeout(() => document.getElementById(method === 'phone' ? 'login-phone' : 'login-email')?.focus(), 50);
  };

  const trackCapsLock = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') setCapsLockOn(e.getModifierState('CapsLock'));
  };

  const sendLoginOtp = async () => {
    setLoginLoading(true);
    setError(null);
    setSuccess(null);
    try {
      if (!isPhoneLengthValid(loginPhone, loginCountryCode)) {
        setError(getPhoneLengthHint(loginCountryCode));
        return;
      }
      const response = await api.post('/api/auth/send-otp', {
        phone: normalizeLoginPhone(loginPhone, loginCountryCode),
      });
      if (response.status === 200) {
        setSuccess('OTP sent to your phone. Please check and enter the code.');
        setLoginOtp('');
        setLoginSent(true);
        setLoginOtpCountdown(60);
        setTimeout(() => loginOtpInputRef.current?.focus(), 150);
      }
    } catch (err: any) {
      const data = err?.response?.data;
      const status = Number(err?.response?.status || 0);
      const retryAfterSeconds = getOtpRetryAfterSeconds(data, err?.response?.headers?.['retry-after']);
      if (status === 429 && retryAfterSeconds > 0) setLoginOtpCountdown(retryAfterSeconds);
      setError(getOtpSendErrorMessage(data, status, retryAfterSeconds));
    } finally {
      setLoginLoading(false);
    }
  };

  const maskedLoginPhone = `${loginCountryCode} ${'•'.repeat(3)} ${loginPhone.replace(/\D/g, '').slice(-3)}`;

  // Login Page
  const renderLoginPage = () => {
    if (driverAppOnly) {
      return (
        <div className="px-4 py-6 sm:px-6">
          <DriverGetAppScreen
            firstName={driverAppOnly.firstName}
            secondary={{
              label: 'Use another account',
              onClick: () => { setDriverAppOnly(null); setLoginPassword(''); setLoginOtp(''); setLoginSent(false); setError(null); },
            }}
          />
        </div>
      );
    }
    if (accountMfa) {
      return <AccountMfaLoginGate initial={accountMfa} onVerified={async (data) => {
        saveAuthToken(data.token);
        await redirectAfterAuth(data.user.role);
      }} onCancel={() => { setAccountMfa(null); setLoginPassword(''); setLoginOtp(''); setError(null); }}
        onDriverAppOnly={(firstName) => { setAccountMfa(null); setLoginPassword(''); setLoginOtp(''); setDriverAppOnly({ firstName }); }} />;
    }
    if (adminMfa) {
      return (
        <AdminMfaLoginGate
          initial={adminMfa}
          onComplete={async (data) => {
            if (data.token) saveAuthToken(data.token);
            await redirectAfterAuth(data.user?.role || 'ADMIN');
          }}
          onCancel={() => {
            setAdminMfa(null);
            setLoginPassword('');
            setError(null);
          }}
        />
      );
    }
    return (
      <div className="relative flex w-full flex-col bg-white">
        {loginSent && !isLockedOut && !blockedAccount ? (
          /* Code step: the same centered mark, heading and step line as the sign-up code step. */
          <div className="flex flex-col items-center px-6 pt-8 text-center sm:px-8">
            <span className="relative grid h-14 w-14 place-items-center">
              <span className="absolute inset-0 rounded-full bg-[#02665e]/[0.07]" aria-hidden />
              <span className="relative grid h-10 w-10 place-items-center rounded-full bg-[#02665e]/[0.12] text-[#02665e]">
                <MessageSquareText className="h-5 w-5" strokeWidth={1.9} aria-hidden />
              </span>
            </span>
            <h1 className="m-0 mt-3 text-[20px] font-bold leading-tight tracking-tight text-slate-950">Check your phone</h1>
            <p className="m-0 mt-1 max-w-[20rem] text-[13px] leading-relaxed text-slate-500">
              Enter the 6-digit code sent to <span className="font-semibold tabular-nums text-slate-800">{maskedLoginPhone}</span>{' '}
              <button
                type="button"
                onClick={() => { setLoginSent(false); setLoginOtp(''); setError(null); }}
                className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] [font-family:inherit] hover:underline"
              >
                Change
              </button>
            </p>
            <ol className="m-0 mt-5 flex w-full max-w-[18rem] list-none items-center p-0 text-[10.5px] font-semibold" aria-label="Sign-in steps">
              <li className="flex flex-none items-center gap-1 text-emerald-700">
                <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-600 text-white"><Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden /></span>
                Phone
              </li>
              <li className="mx-2 h-px flex-1 bg-emerald-300" aria-hidden />
              <li className="flex flex-none items-center gap-1 text-[#02665e]" aria-current="step">
                <span className="grid h-4 w-4 place-items-center rounded-full bg-[#02665e] text-[9px] text-white">2</span>
                Code
              </li>
              <li className="mx-2 h-px flex-1 bg-slate-200" aria-hidden />
              <li className="flex flex-none items-center gap-1 text-slate-400">
                <span className="grid h-4 w-4 place-items-center rounded-full bg-slate-200 text-[9px] text-slate-500">3</span>
                Signed in
              </li>
            </ol>
          </div>
        ) : (
        <div className="flex items-center gap-3 px-6 pb-0 pt-6 sm:px-8">
          <AuthMarkIcon kind={loginSent ? 'message' : 'signin'} />
          <div className="min-w-0">
          <h1 className="m-0 text-[20px] font-bold leading-tight tracking-tight text-slate-950">
            {loginSent ? 'Check your phone' : 'Sign in'}
          </h1>
          <p className="m-0 mt-0.5 text-[13px] leading-snug text-slate-500">
            {loginSent
              ? 'Enter the 6-digit code we just sent. It fills in automatically on most phones.'
              : roleParam === 'owner'
                ? 'Welcome back. Sign in to manage your properties.'
                : roleParam === 'driver'
                  ? 'Welcome back. Sign in to see your trips.'
                  : 'Welcome back. Good to see you again.'}
          </p>
          </div>
        </div>
        )}

        <div className="min-w-0 px-6 pb-5 pt-4 sm:px-8">
          {renderBlockedAccountCard()}

          {/* Locked out: every field is disabled anyway, so the countdown takes
              the form's place instead of stacking a banner on top of it. The
              form returns by itself when the timer ends. */}
          {isLockedOut && !blockedAccount && (() => {
            const fraction = lockoutTotalSeconds > 0 ? Math.max(0, Math.min(1, lockoutRemainingSeconds / lockoutTotalSeconds)) : 1;
            const radius = 30;
            const circumference = 2 * Math.PI * radius;
            return (
              <div role="status" aria-live="polite" className="flex flex-col items-center py-2 text-center">
                <div
                  className="relative grid h-[76px] w-[76px] place-items-center"
                  role="progressbar"
                  aria-label="Time until you can try again"
                  aria-valuemin={0}
                  aria-valuemax={Math.max(1, lockoutTotalSeconds)}
                  aria-valuenow={lockoutRemainingSeconds}
                  aria-valuetext={formatRemaining(lockoutRemainingSeconds)}
                >
                  <svg viewBox="0 0 76 76" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
                    <circle cx="38" cy="38" r={radius} fill="none" stroke="#fde68a" strokeWidth="4" />
                    <circle
                      cx="38"
                      cy="38"
                      r={radius}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={circumference * (1 - fraction)}
                      style={{ transition: 'stroke-dashoffset 1s linear' }}
                    />
                  </svg>
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-amber-50 text-amber-600">
                    <Lock className="h-5 w-5" strokeWidth={2} aria-hidden />
                  </span>
                </div>

                <p className="m-0 mt-3 text-[13px] font-semibold text-slate-500">Sign-in paused</p>
                <p className="m-0 mt-0.5 font-mono text-[28px] font-bold leading-none tracking-tight text-slate-900 tabular-nums" aria-live="off">
                  {formatRemaining(lockoutRemainingSeconds)}
                </p>
                <p className="m-0 mt-2.5 max-w-[19rem] text-[12.5px] leading-relaxed text-slate-500">
                  Too many failed attempts, so we paused sign-in to protect this account. You can try again when the timer ends.
                </p>

                <p className="m-0 mt-4 text-xs text-slate-400">
                  Forgot your password?{' '}
                  <button
                    type="button"
                    onClick={() => setAuthMode('forgot')}
                    className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[#02665e] hover:underline"
                  >
                    Reset it
                  </button>
                </p>
              </div>
            );
          })()}

          {securityPrompt && (
            <SignInSecurityPrompt
              kind={securityPrompt}
              identifier={loginIdentifier}
              onClose={() => setSecurityPrompt(null)}
              onUseCode={() => { setSecurityPrompt(null); selectLoginMethod('phone'); }}
              onOpenForgot={() => { setSecurityPrompt(null); setAuthMode('forgot'); }}
            />
          )}

          {isLockedOut || blockedAccount ? null : mfaResetNeeded ? (
            <div className="mb-4 overflow-hidden rounded-lg border border-solid border-amber-200 bg-amber-50">
              <div className="flex items-start gap-3 p-3.5">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-400 text-amber-950">
                  <Shield className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold text-amber-950">Two-step verification needs a reset</p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-amber-900/85">
                    Your password was accepted, but this account has an authenticator turned on with no code set up behind it,
                    so we cannot verify the second step. For your security we will not skip it.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-0 border-t border-solid border-amber-200/80 bg-white/60 px-3.5 py-2.5">
                <span className="text-[12px] text-amber-900/80">Contact NoLSAF support to reset it.</span>
                <button
                  type="button"
                  onClick={() => { setMfaResetNeeded(false); setError(null); }}
                  className="border-0 bg-transparent p-0 text-[12px] font-semibold text-amber-900 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : error ? (
            <div id="login-error" role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12.5px] leading-snug text-rose-800">
              <AlertCircle className="mt-px h-3.5 w-3.5 flex-shrink-0 text-rose-500" />
              <span className="min-w-0 flex-1 break-words">{error}</span>
            </div>
          ) : null}

          <div className={`min-w-0 space-y-4 transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'} ${isLockedOut || blockedAccount ? 'hidden' : ''}`}>
            {!loginSent ? (
              <>


                <div
                  id="login-panel"
                  className="min-w-0"
                >
                {loginMethod === 'phone' ? (
                  <form
                    className="min-w-0 space-y-4"
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (loginLoading || loginOtpCountdown > 0 || !isPhoneLengthValid(loginPhone, loginCountryCode)) return;
                      void sendLoginOtp();
                    }}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <label htmlFor="login-phone" className="block text-[12.5px] font-semibold text-slate-700">Phone number</label>
                      <div className="flex h-11 min-w-0 items-stretch rounded-lg border border-solid border-slate-300 bg-white transition hover:border-slate-400 focus-within:border-[#02665e] focus-within:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]">
                        <CountryCodePicker value={loginCountryCode} onChange={setLoginCountryCode} embedded />
                        <span className="my-2.5 w-px flex-shrink-0 bg-slate-200" aria-hidden />
                        <input
                          id="login-phone"
                          type="tel"
                          value={loginPhone}
                          onChange={(e) => setLoginPhone(sanitizePhoneInput(e.target.value, loginCountryCode))}
                          placeholder={getPhonePlaceholder(loginCountryCode)}
                          maxLength={getPhoneMaxLength(loginCountryCode)}
                          autoComplete="tel-national"
                          inputMode="tel"
                          aria-describedby={`login-phone-help${loginPhone.length > 0 && !isPhoneLengthValid(loginPhone, loginCountryCode) ? ' login-phone-hint' : ''}${error ? ' login-error' : ''}`}
                          aria-invalid={loginPhone.length > 0 && !isPhoneLengthValid(loginPhone, loginCountryCode) ? true : undefined}
                          className="box-border h-full min-w-0 flex-1 rounded-r-xl border-0 bg-transparent px-3.5 text-[15px] font-medium tracking-wide text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#ffffff]"
                        />
                      </div>
                      <p id="login-phone-help" className="m-0 flex items-center gap-1.5 text-[12px] text-slate-500">
                        <MessageSquareText className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                        <span>We&apos;ll text you a 6-digit code. No password needed.</span>
                      </p>
                      <div aria-live="polite">
                        {loginPhone.length > 0 && !isPhoneLengthValid(loginPhone, loginCountryCode) ? (
                          <p id="login-phone-hint" className="m-0 text-[12px] font-medium text-amber-800">{getPhoneLengthHint(loginCountryCode)}</p>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="submit"
                      aria-busy={loginLoading || undefined}
                      disabled={loginLoading || loginOtpCountdown > 0 || !isPhoneLengthValid(loginPhone, loginCountryCode)}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] px-4 text-[14.5px] font-semibold text-white transition hover:bg-[#014e47] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                    >
                      {loginLoading ? (
                        <><span className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-white/40 border-t-white" />Sending code</>
                      ) : loginOtpCountdown > 0 ? (
                        `Try again in ${formatOtpCountdown(loginOtpCountdown)}`
                      ) : (
                        <>Send code<ArrowRight className="h-4 w-4" aria-hidden /></>
                      )}
                    </button>
                  </form>
                ) : (
                  <>
                    {/* A real form, so Enter signs in and password managers recognise it. */}
                    <form className="min-w-0 space-y-4" onSubmit={(e) => e.preventDefault()} noValidate>
                    <div className="space-y-3 min-w-0">
                      <div className="space-y-1.5 min-w-0">
                        <label htmlFor="login-email" className="block text-[12.5px] font-semibold text-slate-700">Email address</label>
                        <div className="relative">
                          <input
                            id="login-email"
                            type="email"
                            autoComplete="username email"
                            inputMode="email"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            required
                            aria-required="true"
                            aria-invalid={error && !loginIdentifier.trim() ? true : undefined}
                            aria-describedby={error ? 'login-error' : undefined}
                            value={loginIdentifier}
                            onChange={(e) => setLoginIdentifier(e.target.value)}
                            placeholder="you@example.com"
                            disabled={isLockedOut}
                            className="box-border h-11 w-full max-w-full rounded-lg border border-solid border-slate-300 bg-white pl-3.5 text-[14px] text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)] disabled:cursor-not-allowed disabled:bg-slate-50 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#ffffff] [&:-webkit-autofill]:[-webkit-text-fill-color:#0f172a] pr-4"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between">
                          <label htmlFor="login-password" className="block text-[12.5px] font-semibold text-slate-700">Password</label>
                          <button
                            type="button"
                            onClick={() => setAuthMode('forgot')}
                            className="-my-1 inline-flex min-h-[24px] items-center rounded-md border-0 bg-transparent px-1 text-[12px] font-semibold text-[#02665e] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/30"
                          >
                            Forgot password?
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            id="login-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            onKeyDown={trackCapsLock}
                            onKeyUp={trackCapsLock}
                            onBlur={() => setCapsLockOn(false)}
                            placeholder="Your password"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            required
                            aria-required="true"
                            aria-invalid={error && !loginPassword ? true : undefined}
                            aria-describedby={[capsLockOn ? 'login-capslock' : '', error ? 'login-error' : ''].filter(Boolean).join(' ') || undefined}
                            disabled={isLockedOut}
                            className="box-border h-11 w-full max-w-full rounded-lg border border-solid border-slate-300 bg-white pl-3.5 text-[14px] text-slate-900 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-[#02665e] focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)] disabled:cursor-not-allowed disabled:bg-slate-50 [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#ffffff] [&:-webkit-autofill]:[-webkit-text-fill-color:#0f172a] pr-12"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            disabled={isLockedOut}
                            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg border-0 bg-transparent text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/20"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            aria-pressed={showPassword}
                            aria-controls="login-password"
                          >
                            {showPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden />
                            )}
                          </button>
                        </div>
                        <div aria-live="polite">
                          {capsLockOn ? (
                            <p id="login-capslock" className="m-0 flex items-center gap-1.5 text-[12px] font-medium text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
                              Caps Lock is on
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      onClick={async () => {
                        if (isLockedOut) return;
                        setLoginLoading(true);
                        setError(null);
                        setMfaResetNeeded(false);
                        setBlockedAccount(null);
                        try {
                          const email = loginIdentifier.trim();
                          if (!email || !loginPassword) {
                            setError('Please enter your email and password');
                            return;
                          }

                          const r = await fetch('/api/auth/login-password', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              email,
                              password: loginPassword,
                              loginApp: roleParam === 'admin' ? 'ADMIN' : undefined,
                            }),
                          });
                          const data = await r.json().catch(() => ({}));
                          if (!r.ok) {
                            const lockedUntil = Number((data as any)?.lockedUntil);
                            const code = String((data as any)?.code || '');
                            if (r.status === 423 || code === 'ACCOUNT_LOCKED' || (Number.isFinite(lockedUntil) && lockedUntil > Date.now())) {
                              const until = Number.isFinite(lockedUntil) ? lockedUntil : Date.now() + 5 * 60 * 1000;
                              const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
                              setLockoutUntil(until);
                              setLockoutTotalSeconds(remaining);
                              setLockoutMessage(String((data as any)?.message || (data as any)?.error || 'Too many failed login attempts.'));
                              setError(null);
                              return;
                            }

                            if (r.status === 403 && code === 'ACCOUNT_SUSPENDED' && (data as any)?.blockedAccount) {
                              setBlockedAccount((data as any).blockedAccount);
                              setError(null);
                              return;
                            }

                            if (isDriverAppOnly(r.status, data)) {
                              setLoginPassword('');
                              setDriverAppOnly({ firstName: (data as any)?.firstName ?? null });
                              setError(null);
                              return;
                            }

                            // Security Centre control on the account: a calm popup with the way forward.
                            if (r.status === 403 && (code === 'PASSWORD_RESET_REQUIRED' || code === 'STEP_UP_REQUIRED')) {
                              setLoginPassword('');
                              setSecurityPrompt(code === 'PASSWORD_RESET_REQUIRED' ? 'reset' : 'stepUp');
                              setError(null);
                              return;
                            }

                            // Enabled authenticator with nothing behind it: explain, do not just shout.
                            if (code === 'MFA_UNAVAILABLE' && r.status === 403) {
                              setMfaResetNeeded(true);
                              setError(null);
                              return;
                            }

                            const errorCode = String((data as any)?.error || '');
                            const errorMsg = String((data as any)?.message || '');

                            // DB / service unavailable
                            if (r.status === 503 || errorCode === 'database_unavailable' || (data as any)?.code === 'DATABASE_UNAVAILABLE') {
                              setError('Service temporarily unavailable. Please try again in a moment.');
                              return;
                            }

                            const remainingAttempts = (data as any)?.remainingAttempts;
                            if (r.status === 401 && typeof remainingAttempts === 'number') {
                              const attemptsText = remainingAttempts > 0
                                ? ` ${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} remaining before temporary lock.`
                                : '';
                              setError(`Incorrect email or password.${attemptsText}`);
                              return;
                            }

                            // Always prefer human message over error code
                            const msg = errorMsg || (errorCode.includes(' ') ? errorCode : null) || `Login failed. Please try again.`;
                            setError(msg);
                            return;
                          }
                          setLockoutUntil(null);
                          setLockoutTotalSeconds(0);
                          setLockoutMessage(null);
                          if ((data as any)?.mfaRequired) {
                            setLoginPassword('');
                            setAccountMfa(data as AccountMfaStart);
                            return;
                          }
                          if ((data as any)?.adminMfaRequired) {
                            setLoginPassword('');
                            setAdminMfa(data as AdminMfaStart);
                            return;
                          }
                          saveAuthToken(data.token);
                          if ((data as any)?.mfaSetupRequired) {
                            window.location.replace(secureAccountHref(nextParamRaw));
                            return;
                          }
                          await redirectAfterAuth((data as any)?.user?.role);
                        } catch (e: any) {
                          setError(e?.message || 'Failed to sign in');
                        } finally {
                          setLoginLoading(false);
                        }
                      }}
                      disabled={loginLoading || isLockedOut}
                      aria-busy={loginLoading || undefined}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] px-4 text-[14.5px] font-semibold text-white transition-colors hover:bg-[#014e47] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                    >
                      {isLockedOut ? (
                        <><Lock className="h-4 w-4" aria-hidden />Locked ({formatRemaining(lockoutRemainingSeconds)})</>
                      ) : loginLoading ? (
                        <><span className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-white/40 border-t-white" />Signing in</>
                      ) : (
                        'Sign in'
                      )}
                    </button>
                    </form>
                  </>
                )}
                </div>

                <div className="flex items-center gap-3" aria-hidden>
                  <span className="h-px flex-1 bg-slate-200" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">or</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>

                <div className={`grid gap-2.5 ${roleParam !== 'admin' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    onClick={handlePasskeySignIn}
                    disabled={passkeyLoading || isLockedOut}
                    className="inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-3 text-[13.5px] font-semibold text-slate-800 outline-none transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:border-[#02665e] focus-visible:shadow-[0_0_0_4px_rgba(2,102,94,0.12)] disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Sign in with a passkey using face, fingerprint or screen lock"
                    aria-busy={passkeyLoading || undefined}
                  >
                    {passkeyLoading ? (
                      <span className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-solid border-[#02665e]/25 border-t-[#02665e]" aria-hidden />
                    ) : (
                      <Fingerprint className="h-[18px] w-[18px] flex-none text-[#02665e]" strokeWidth={1.9} aria-hidden />
                    )}
                    <span className="truncate">Passkey</span>
                  </button>
                  {roleParam !== 'admin' ? (
                    <button
                      type="button"
                      onClick={() => selectLoginMethod(loginMethod === 'phone' ? 'credentials' : 'phone')}
                      disabled={isLockedOut}
                      className="order-first inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border border-solid border-slate-300 bg-white px-3 text-[13.5px] font-semibold text-slate-800 outline-none transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:border-[#02665e] focus-visible:shadow-[0_0_0_4px_rgba(2,102,94,0.12)] disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label={loginMethod === 'phone' ? 'Sign in with email instead' : 'Sign in with phone instead'}
                    >
                      {loginMethod === 'phone' ? (
                        <Mail className="h-[18px] w-[18px] flex-none text-[#02665e]" aria-hidden />
                      ) : (
                        <Phone className="h-[18px] w-[18px] flex-none text-[#02665e]" aria-hidden />
                      )}
                      <span className="truncate">{loginMethod === 'phone' ? 'Email' : 'Phone'}</span>
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <form
                className="min-w-0 space-y-4"
                noValidate
                onSubmit={async (e) => {
                        e.preventDefault();
                        if (loginLoading || loginOtp.length !== 6) return;
                        setLoginLoading(true);
                        setError(null);
                        setBlockedAccount(null);
                        // Verify login OTP with API
                        try {
                          const response = await api.post('/api/auth/verify-otp', {
                            phone: normalizeLoginPhone(loginPhone, loginCountryCode),
                            otp: loginOtp.trim(),
                          });
                          
                          if (response.data?.mfaRequired) {
                            setLoginOtp('');
                            setAccountMfa(response.data as AccountMfaStart);
                            return;
                          }
                          if (response.status === 200) {
                            saveAuthToken(response.data?.token);
                            if (response.data?.mfaSetupRequired) {
                              window.location.replace(secureAccountHref(nextParamRaw));
                              return;
                            }
                            // Auth cookie is set httpOnly by the API; redirect to authenticated area.
                            await redirectAfterAuth(response.data?.user?.role);
                          }
                        } catch (err: any) {
                          const data = err?.response?.data;
                          if (err?.response?.status === 403 && data?.code === 'ACCOUNT_SUSPENDED' && data?.blockedAccount) {
                            setBlockedAccount(data.blockedAccount);
                            setError(null);
                          } else if (isDriverAppOnly(err?.response?.status, data)) {
                            setLoginOtp('');
                            setDriverAppOnly({ firstName: data?.firstName ?? null });
                            setError(null);
                          } else {
                            setError(data?.code === 'OWNER_PASSKEY_SIGNIN_REQUIRED' ? data.message : (data?.error || 'That code did not work. Check it and try again.'));
                            setTimeout(() => loginOtpInputRef.current?.select(), 50);
                          }
                      } finally {
                        setLoginLoading(false);
                      }
                }}
              >
                {/* Six boxes over one real input: typing, paste and SMS autofill
                    all go into the input; the boxes only show it. */}
                <label htmlFor="login-otp" className="sr-only">6-digit code</label>
                <div className="relative mx-auto w-full max-w-[19rem]">
                  <div className="grid grid-cols-6 gap-2" aria-hidden>
                    {Array.from({ length: 6 }).map((_, i) => {
                      const digit = loginOtp[i] ?? '';
                      const active = i === Math.min(loginOtp.length, 5) && loginOtp.length < 6;
                      return (
                        <span
                          key={i}
                          className={`grid h-12 place-items-center rounded-md border border-solid font-mono text-[20px] font-semibold text-slate-900 transition-colors ${
                            error
                              ? 'border-rose-300 bg-rose-50/40'
                              : active
                                ? 'border-[#02665e] bg-white shadow-[0_0_0_3px_rgba(2,102,94,0.14)]'
                                : digit
                                  ? 'border-slate-300 bg-white'
                                  : 'border-slate-300 bg-slate-50'
                          }`}
                        >
                          {digit}
                        </span>
                      );
                    })}
                  </div>
                  <input
                    ref={loginOtpInputRef}
                    id="login-otp"
                    name="one-time-code"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={loginOtp}
                    onChange={(e) => { setLoginOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6)); if (error) setError(null); }}
                    maxLength={6}
                    autoComplete="one-time-code"
                    autoFocus
                    required
                    aria-required="true"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'login-error' : undefined}
                    className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 text-transparent caret-transparent outline-none"
                    style={{ letterSpacing: '2.4em' }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loginLoading || loginOtp.length !== 6}
                  aria-busy={loginLoading || undefined}
                  className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-[14.5px] font-semibold text-white transition-colors [font-family:inherit] hover:bg-[#014e47] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {loginLoading ? (
                    <><span className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-white/40 border-t-white" aria-hidden />Verifying</>
                  ) : 'Verify and sign in'}
                </button>
                <div className="flex items-center justify-center text-[12.5px] text-slate-500" aria-live="polite">
                  {loginOtpCountdown > 0 ? (
                    <span className="tabular-nums">Resend code in {formatOtpCountdown(loginOtpCountdown)}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void sendLoginOtp()}
                      disabled={loginLoading}
                      className="inline-flex min-h-[24px] items-center rounded-md border-0 bg-transparent px-1 font-semibold text-[#02665e] hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/30"
                    >
                      Didn&apos;t get it? Resend code
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>

      </div>
    );
  };

  const renderModeToggleFooter = () => {
    // The admin security gate is a sign-in in progress, not a place to sign up.
    if (adminMfa) return null;
    if (authMode === 'register') {
      if (step !== 'phone') return null;
      return (
        <div className="shrink-0 border-t border-slate-100 bg-white px-6 py-4">
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-700">
            <span className="font-medium text-slate-600">Already have an account?</span>
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#02665e]/20 bg-[#02665e]/5 px-3 py-1.5 font-semibold text-[#02665e] shadow-sm transition-colors hover:bg-[#02665e]/10"
            >
              <span>Sign in</span>
              <LogIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      );
    }

    if (authMode === 'login') {
      return (
        <div className="shrink-0 border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-6 py-3 sm:px-8">
          <div className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-slate-600">
            <span>New to NoLSAF?</span>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className="inline-flex items-center gap-1 border-0 bg-transparent p-0 font-bold text-[#02665e] outline-none hover:underline"
            >
              <span>Create an account</span>
              <UserPlus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  // Email validation helper
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const isValidEmail = (email: string) => {
    return email.trim().length > 0 && email.includes('@') && emailRe.test(email.trim());
  };

  // Forgot Password Helper Functions
  const sendForgotOtp = async () => {
    setError(null);
    if (!isPhoneLengthValid(forgotPhone, forgotCountryCode)) {
      setError(getPhoneLengthHint(forgotCountryCode));
      return;
    }
    setForgotLoading(true);
    try {
      // Send OTP code (not reset link) for phone-based password reset
      const resp = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: joinPhoneByCountry(forgotCountryCode, forgotPhone), role: 'RESET' }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const retryAfterSeconds = getOtpRetryAfterSeconds(data, resp.headers.get('Retry-After'));
        if (resp.status === 429 && retryAfterSeconds > 0) setForgotCountdown(retryAfterSeconds);
        throw new Error(getOtpSendErrorMessage(data, resp.status, retryAfterSeconds));
      }
      setSuccess('OTP sent to your phone. Please check and enter the code.');
      setForgotStep('otp');
      setForgotCountdown(60);
      setTimeout(() => {
        if (forgotOtpRef.current) {
          try { forgotOtpRef.current.focus(); } catch (e) {}
        }
      }, 200);
    } catch (err: any) {
      setError(err?.message || 'Failed to send OTP');
    } finally {
      setForgotLoading(false);
    }
  };

  const verifyForgotOtp = async () => {
    setError(null);
    if (!forgotOtp || forgotOtp.trim().length < 3) {
      setError('Enter the OTP you received');
      return;
    }
    setForgotLoading(true);
    try {

      const resp = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: joinPhoneByCountry(forgotCountryCode, forgotPhone), otp: forgotOtp, role: 'RESET' }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.message || 'Invalid OTP');
      }
      const data = await resp.json();
      // The API returns a link with both token and id, or we can extract from the response
      if (data.link) {
        setForgotResetToken(data.resetToken || '');
        setForgotStep('sent');
        // Use the link from API which includes both token and id
        router.push(withNext(data.link));
      } else if (data.resetToken && data.user && data.user.id) {
        // Fallback: construct the link ourselves if API doesn't provide it
        router.push(withNext(`/account/reset-password?token=${data.resetToken}&id=${data.user.id}&method=otp`));
      } else {
        throw new Error('Failed to get reset token');
      }
    } catch (err: any) {
      setError(err?.message || 'Invalid OTP');
    } finally {
      setForgotLoading(false);
    }
  };

  const sendForgotEmail = async () => {
    setError(null);
    if (!isValidEmail(forgotEmail)) {
      setError('Please enter a valid email address');
      return;
    }
    setForgotLoading(true);
    try {
      const resp = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail, ...(isBookingReturn(nextParamRaw) ? { next: nextParamRaw } : {}) }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.message || 'Failed to send reset email');
      }
      const data = await resp.json().catch(() => ({}));
      const msg = data?.message || 'If an account exists, an email has been sent.';
      setResetByText(data?.channel === 'PHONE');
      setForgotSent(true);
      setForgotStep('sent');
      setSuccess(msg);
    } catch (err: any) {
      setError(err?.message || 'Failed to send reset email');
    } finally {
      setForgotLoading(false);
    }
  };

  // Forgot Password Page
  // Same language as the sign-in card: logo tile, plain heading, one input,
  // one green action, and a quiet way back. No coloured header band.
  const renderForgotPasswordPage = () => {
    const backToSignIn = () => {
      setAuthMode('login');
      setForgotStep('input');
      setForgotMethod('email');
      setForgotEmail('');
      setForgotPhone('');
      setForgotOtp('');
      setForgotSent(false);
      setError(null);
      setSuccess(null);
    };
    const emailInvalid = forgotEmail.length > 0 && !isValidEmail(forgotEmail);
    const phoneInvalid = forgotPhone.length > 0 && !isPhoneLengthValid(forgotPhone, forgotCountryCode);
    const primaryBtn =
      'inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border-0 bg-[#02665e] px-4 text-[15px] font-semibold text-white transition-colors hover:bg-[#014e47] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#02665e]/25 disabled:cursor-not-allowed disabled:opacity-40';
    const spinner = <span className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-white/40 border-t-white" aria-hidden />;

    const title =
      forgotStep === 'sent' && forgotMethod === 'email'
        ? (resetByText ? 'Check your phone' : 'Check your email')
        : forgotStep === 'otp'
          ? 'Check your phone'
          : 'Reset password';
    const subtitle =
      forgotStep === 'sent' && forgotMethod === 'email'
        ? (resetByText
            ? 'We texted the reset link to the confirmed phone number on your account.'
            : 'If an account uses this email, a reset link is on its way.')
        : forgotStep === 'otp'
          ? `Enter the 6-digit code we sent to ${forgotCountryCode} ${stripTrunkZero(forgotPhone, forgotCountryCode)}.`
          : forgotMethod === 'email'
            ? "Enter your account email and we'll send you a reset link."
            : "Enter your phone number and we'll text you a code.";

    // Three steps: find the account here, verify (link or code) here, then
    // choose the new password on /account/reset-password.
    const currentStep = forgotStep === 'input' && !forgotSent ? 1 : 2;
    const HeaderIcon = currentStep === 1 ? KeyRound : forgotMethod === 'email' ? Mail : MessageSquareText;

    return (
      <div className="relative flex w-full flex-col bg-white">
        <div className="flex flex-col items-center px-6 pb-2 pt-8 text-center sm:px-8">
          <span className="relative grid h-14 w-14 place-items-center">
            <span className="absolute inset-0 rounded-full bg-[#02665e]/[0.07]" aria-hidden />
            <span className="relative grid h-10 w-10 place-items-center rounded-full bg-[#02665e]/[0.12] text-[#02665e]">
              <HeaderIcon className="h-5 w-5" strokeWidth={1.9} aria-hidden />
            </span>
          </span>
          <h1 className="m-0 mt-3 text-[22px] font-bold leading-tight tracking-tight text-slate-950">{title}</h1>
          <p className="m-0 mt-1.5 max-w-[21rem] text-[13px] leading-relaxed text-slate-500">{subtitle}</p>

          {/* Step tracker: done steps get a tick, the current one is filled. */}
          <ResetSteps current={currentStep} className="mt-5" />
        </div>

        <div className="min-w-0 px-6 pb-6 pt-5 sm:px-8">
          {error && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-lg border border-solid border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] leading-snug text-rose-800">
              <AlertCircle className="mt-px h-4 w-4 flex-shrink-0 text-rose-500" aria-hidden />
              <span className="min-w-0 flex-1 break-words">{error}</span>
            </div>
          )}

          {/* Method switch: a small centered pill, so it reads as an option of
              step 1 rather than competing with the step tracker. */}
          {forgotStep === 'input' && !forgotSent && (
            <div className="mb-5 flex justify-center">
              <div role="tablist" aria-label="Reset method" className="inline-flex rounded-full bg-slate-100 p-1">
                {([
                  { key: 'email', label: 'Email', icon: Mail },
                  { key: 'otp', label: 'Phone', icon: Phone },
                ] as const).map(({ key, label, icon: Icon }) => {
                  const active = forgotMethod === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => { setForgotMethod(key); setError(null); }}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 px-4 py-1.5 text-[12.5px] font-semibold transition ${
                        active ? 'bg-white text-[#02665e] shadow-[0_1px_3px_rgba(15,23,42,0.12)]' : 'bg-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {forgotStep === 'sent' && forgotMethod === 'email' ? (
            <div className="flex flex-col items-center py-1 text-center">
              <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-solid border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[13px] font-semibold text-slate-800">
                {resetByText
                  ? <MessageSquareText className="h-3.5 w-3.5 flex-none text-[#02665e]" aria-hidden />
                  : <Mail className="h-3.5 w-3.5 flex-none text-[#02665e]" aria-hidden />}
                <span className="truncate">{resetByText ? 'Text message' : forgotEmail}</span>
              </span>
              <p className="m-0 mt-3 max-w-[20rem] text-[12.5px] leading-relaxed text-slate-500">
                {resetByText
                  ? 'Open the link in the text to choose a new password. Your email is not confirmed yet, so we used your phone.'
                  : 'Open the link in the email to choose a new password. Check spam if it does not arrive in a few minutes.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setForgotSent(false);
                  setForgotStep('input');
                  setSuccess(null);
                }}
                className="mt-4 cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[#02665e] hover:underline"
              >
                Use a different email or send again
              </button>
            </div>
          ) : forgotStep === 'otp' ? (
            <form
              className="m-0 min-w-0 space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!forgotLoading && forgotOtp.length === 6) void verifyForgotOtp();
              }}
            >
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="forgot-otp" className="block text-[12.5px] font-semibold text-slate-700">Verification code</label>
                <input
                  id="forgot-otp"
                  ref={forgotOtpRef}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="000000"
                  maxLength={6}
                  className="box-border h-12 w-full rounded-lg border border-solid border-slate-300 bg-white px-4 text-center font-mono text-lg tracking-[0.4em] text-slate-900 outline-none transition placeholder:text-slate-300 hover:border-slate-400 focus:border-[#02665e] focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]"
                />
              </div>
              <button type="submit" disabled={forgotLoading || forgotOtp.length < 6} aria-busy={forgotLoading || undefined} className={primaryBtn}>
                {forgotLoading ? <>{spinner}Verifying</> : 'Verify code'}
              </button>
              <div className="flex items-center justify-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => { setForgotStep('input'); setForgotOtp(''); setError(null); }}
                  className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-slate-500 hover:text-slate-800 hover:underline"
                >
                  Change number
                </button>
                <span className="text-slate-300" aria-hidden>&middot;</span>
                {forgotCountdown > 0 ? (
                  <span className="text-slate-400">Resend in <span className="tabular-nums">{formatOtpCountdown(forgotCountdown)}</span></span>
                ) : (
                  <button
                    type="button"
                    onClick={sendForgotOtp}
                    disabled={forgotLoading}
                    className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[#02665e] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Resend code
                  </button>
                )}
              </div>
            </form>
          ) : forgotMethod === 'email' ? (
            <form
              className="m-0 min-w-0 space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!forgotLoading && isValidEmail(forgotEmail)) void sendForgotEmail();
              }}
            >
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="forgot-email" className="block text-[12.5px] font-semibold text-slate-700">Email address</label>
                <input
                  id="forgot-email"
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => { setForgotEmail(e.target.value); setError(null); }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  aria-invalid={emailInvalid || undefined}
                  className={`box-border h-12 w-full max-w-full rounded-lg border border-solid bg-white px-4 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:shadow-[0_0_0_4px_rgba(2,102,94,0.12)] ${
                    emailInvalid ? 'border-rose-300 focus:border-rose-500' : 'border-slate-300 hover:border-slate-400 focus:border-[#02665e]'
                  }`}
                />
                {emailInvalid && (
                  <p className="m-0 text-[12px] font-medium text-rose-600">Enter a valid email address.</p>
                )}
              </div>
              <button type="submit" disabled={forgotLoading || !isValidEmail(forgotEmail)} aria-busy={forgotLoading || undefined} className={primaryBtn}>
                {forgotLoading ? <>{spinner}Sending link</> : 'Send reset link'}
              </button>
            </form>
          ) : (
            <form
              className="m-0 min-w-0 space-y-4"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!forgotLoading && forgotCountdown === 0 && isPhoneLengthValid(forgotPhone, forgotCountryCode)) void sendForgotOtp();
              }}
            >
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="forgot-phone" className="block text-[12.5px] font-semibold text-slate-700">Phone number</label>
                <div className="flex h-12 min-w-0 items-stretch rounded-lg border border-solid border-slate-300 bg-white transition hover:border-slate-400 focus-within:border-[#02665e] focus-within:shadow-[0_0_0_4px_rgba(2,102,94,0.12)]">
                  <CountryCodePicker value={forgotCountryCode} onChange={setForgotCountryCode} embedded />
                  <span className="my-2.5 w-px flex-shrink-0 bg-slate-200" aria-hidden />
                  <input
                    id="forgot-phone"
                    type="tel"
                    value={forgotPhone}
                    onChange={(e) => setForgotPhone(sanitizePhoneInput(e.target.value, forgotCountryCode))}
                    placeholder={getPhonePlaceholder(forgotCountryCode)}
                    maxLength={getPhoneMaxLength(forgotCountryCode)}
                    autoComplete="tel-national"
                    inputMode="tel"
                    aria-invalid={phoneInvalid || undefined}
                    className="box-border h-full min-w-0 flex-1 rounded-r-xl border-0 bg-transparent px-3.5 text-[15px] font-medium tracking-wide text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
                  />
                </div>
                {phoneInvalid ? (
                  <p className="m-0 text-[12px] font-medium text-amber-800">{getPhoneLengthHint(forgotCountryCode)}</p>
                ) : null}
              </div>
              <button
                type="submit"
                disabled={forgotLoading || forgotCountdown > 0 || !isPhoneLengthValid(forgotPhone, forgotCountryCode)}
                aria-busy={forgotLoading || undefined}
                className={primaryBtn}
              >
                {forgotLoading ? <>{spinner}Sending code</> : forgotCountdown > 0 ? `Try again in ${formatOtpCountdown(forgotCountdown)}` : 'Send code'}
              </button>
            </form>
          )}

          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={backToSignIn}
              className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-slate-500 transition-colors hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              Back to sign in
            </button>
          </div>
        </div>
      </div>
    );
  };

    return (
    <main
      className="relative flex min-h-screen items-center justify-center overflow-hidden px-3 py-4 sm:px-4 sm:py-8"
      style={{ background: 'radial-gradient(ellipse at 50% 40%, #038a80 0%, #02665e 50%, #014e47 100%)' }}
    >
      <style>{`
        #nolsaf-auth-card,
        #nolsaf-auth-card * {
          box-sizing: border-box;
        }
      `}</style>
      {/* ── Compass rose — large ornamental mandala behind card ── */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <svg
          viewBox="0 0 520 520"
          fill="none"
          className="w-[min(90vw,640px)] h-[min(90vw,640px)] opacity-[0.22]"
          style={{ color: '#fff' }}
        >
          {/* concentric rings */}
          <circle cx="260" cy="260" r="250" stroke="currentColor" strokeWidth="0.6" strokeDasharray="10 6"/>
          <circle cx="260" cy="260" r="218" stroke="currentColor" strokeWidth="1"/>
          <circle cx="260" cy="260" r="185" stroke="currentColor" strokeWidth="0.4" strokeDasharray="4 9"/>
          <circle cx="260" cy="260" r="150" stroke="currentColor" strokeWidth="0.8"/>
          <circle cx="260" cy="260" r="115" stroke="currentColor" strokeWidth="0.4" strokeDasharray="3 8"/>
          <circle cx="260" cy="260" r="82"  stroke="currentColor" strokeWidth="0.7"/>
          <circle cx="260" cy="260" r="50"  stroke="currentColor" strokeWidth="0.4" strokeDasharray="2 6"/>
          <circle cx="260" cy="260" r="22"  stroke="currentColor" strokeWidth="0.8"/>
          {/* 16 radial tick lines */}
          {Array.from({ length: 16 }).map((_, i) => {
            const angle = (i * 22.5 * Math.PI) / 180;
            const x1 = 260 + 50 * Math.cos(angle);
            const y1 = 260 + 50 * Math.sin(angle);
            const x2 = 260 + 218 * Math.cos(angle);
            const y2 = 260 + 218 * Math.sin(angle);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={i % 4 === 0 ? 0.9 : 0.3}/>;
          })}
          {/* rounded N petal */}
          <path d="M260 240 C248 200 248 60 260 20 C272 60 272 200 260 240Z" fill="currentColor" fillOpacity="0.55"/>
          {/* rounded S petal */}
          <path d="M260 280 C248 320 248 460 260 500 C272 460 272 320 260 280Z" fill="currentColor" fillOpacity="0.28"/>
          {/* rounded E petal */}
          <path d="M280 260 C320 248 460 248 500 260 C460 272 320 272 280 260Z" fill="currentColor" fillOpacity="0.28"/>
          {/* rounded W petal */}
          <path d="M240 260 C200 248 60 248 20 260 C60 272 200 272 240 260Z" fill="currentColor" fillOpacity="0.28"/>
          {/* diagonal minor petals */}
          <path d="M260 240 C270 235 320 205 338 188 C321 206 291 256 280 260Z" fill="currentColor" fillOpacity="0.15"/>
          <path d="M260 240 C250 235 200 205 182 188 C199 206 229 256 240 260Z" fill="currentColor" fillOpacity="0.15"/>
          <path d="M260 280 C270 285 320 315 338 332 C321 314 291 264 280 260Z" fill="currentColor" fillOpacity="0.15"/>
          <path d="M260 280 C250 285 200 315 182 332 C199 314 229 264 240 260Z" fill="currentColor" fillOpacity="0.15"/>
          {/* center circle */}
          <circle cx="260" cy="260" r="8" fill="currentColor" fillOpacity="0.6"/>
          <circle cx="260" cy="260" r="4" fill="currentColor" fillOpacity="0.9"/>
        </svg>
      </div>

      {/* ── Corner arc ornaments ── */}
      <svg className="pointer-events-none absolute top-0 left-0 w-64 h-64 opacity-[0.08]" viewBox="0 0 256 256" fill="none" aria-hidden="true">
        <path d="M0 200 Q0 0 200 0" stroke="white" strokeWidth="1" strokeDasharray="6 6"/>
        <path d="M0 140 Q0 0 140 0" stroke="white" strokeWidth="0.7" strokeDasharray="4 8"/>
        <path d="M0 80  Q0 0 80  0" stroke="white" strokeWidth="0.5" strokeDasharray="3 10"/>
      </svg>
      <svg className="pointer-events-none absolute bottom-0 right-0 w-64 h-64 opacity-[0.08]" viewBox="0 0 256 256" fill="none" aria-hidden="true">
        <path d="M256 56 Q256 256 56 256" stroke="white" strokeWidth="1" strokeDasharray="6 6"/>
        <path d="M256 116 Q256 256 116 256" stroke="white" strokeWidth="0.7" strokeDasharray="4 8"/>
        <path d="M256 176 Q256 256 176 256" stroke="white" strokeWidth="0.5" strokeDasharray="3 10"/>
      </svg>
      <svg className="pointer-events-none absolute top-0 right-0 w-48 h-48 opacity-[0.05]" viewBox="0 0 192 192" fill="none" aria-hidden="true">
        <path d="M192 160 Q192 0 32 0" stroke="white" strokeWidth="1" strokeDasharray="5 7"/>
        <path d="M192 100 Q192 0 92 0" stroke="white" strokeWidth="0.6" strokeDasharray="3 9"/>
      </svg>
      <svg className="pointer-events-none absolute bottom-0 left-0 w-48 h-48 opacity-[0.05]" viewBox="0 0 192 192" fill="none" aria-hidden="true">
        <path d="M0 32 Q0 192 160 192" stroke="white" strokeWidth="1" strokeDasharray="5 7"/>
        <path d="M0 92  Q0 192 100 192" stroke="white" strokeWidth="0.6" strokeDasharray="3 9"/>
      </svg>

      {/* ── Card ── */}
      <div
        id="nolsaf-auth-card"
        className="relative z-10 w-full max-w-[440px]"
      >
        <div className="overflow-hidden rounded-xl bg-white shadow-[0_24px_64px_-12px_rgba(0,30,27,0.4)] ring-1 ring-white/40">
          <div>
            <div className="flex min-w-0 flex-col bg-white">
              <div className="flex-1">
                {authMode === 'register'
                  ? renderRegisterPage()
                  : authMode === 'login'
                    ? renderLoginPage()
                    : renderForgotPasswordPage()}
              </div>
              {renderModeToggleFooter()}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
