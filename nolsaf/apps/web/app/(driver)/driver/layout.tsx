"use client";
// apps/web/app/(driver)/driver/layout.tsx
import "@/styles/globals.css";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import DriverSiteHeader from "@/components/DriverSiteHeader";
import DriverFooter from "@/components/DriverFooter";
import DriverSidebar from "@/components/DriverSidebar";
import LayoutFrame from "@/components/LayoutFrame";
import MobileDriverNav from "@/components/MobileDriverNav";
import DriverGetAppScreen from "@/components/driver/DriverGetAppScreen";
import Link from "next/link";
import { Clock, ShieldX, CheckCircle2, AlertTriangle, RefreshCw, MessageSquare, Edit3, ArrowRight } from "lucide-react";

type KycStatus = 'PENDING_KYC' | 'APPROVED_KYC' | 'REJECTED_KYC' | null;

type DriverAccountSnapshot = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  gender?: string | null;
  nationality?: string | null;
  nin?: string | null;
  region?: string | null;
  district?: string | null;
  operationArea?: string | null;
  vehicleType?: string | null;
  plateNumber?: string | null;
  licenseNumber?: string | null;
  paymentPhone?: string | null;
  paymentVerified?: boolean | null;
  documents?: Array<{ type?: string | null; url?: string | null }> | null;
};

const REQUIRED_DRIVER_DOCUMENT_GROUPS = [
  ['DRIVER_LICENSE', 'DRIVING_LICENSE', 'DRIVER_LICENCE', 'DRIVING_LICENCE', 'LICENSE'],
  ['NATIONAL_ID', 'ID', 'PASSPORT'],
  ['VEHICLE_REGISTRATION', 'LATRA', 'VEHICLE_REG'],
  ['INSURANCE'],
];

function isDriverOnboardingComplete(account: DriverAccountSnapshot | null | undefined): boolean {
  if (!account) return false;
  const requiredTextFields = [
    account.name,
    account.email,
    account.phone,
    account.gender,
    account.nationality,
    account.nin,
    account.region,
    account.district,
    account.operationArea,
    account.vehicleType,
    account.plateNumber,
    account.licenseNumber,
  ];
  if (requiredTextFields.some((value) => !String(value ?? '').trim())) return false;
  // The payout account is set up after approval, so it is not part of onboarding.

  const docs = Array.isArray(account.documents) ? account.documents : [];
  const docTypes = new Set(
    docs
      .filter((doc) => doc?.url)
      .map((doc) => String(doc?.type ?? '').toUpperCase())
  );

  return REQUIRED_DRIVER_DOCUMENT_GROUPS.every((group) => group.some((type) => docTypes.has(type)));
}

function cleanDecisionReason(note: string | null | undefined): string {
  const value = String(note ?? '').trim();
  if (!value) return 'Your access to the NoLSAF driver account is currently inactive.';
  return value
    .replace(/^Rejection reason:\s*/i, '')
    .replace(/^Revocation reason:\s*/i, '')
    .trim();
}

// Shared motion for the driver status screens; matches the onboarding flow.
const STATUS_MOTION = `
  @keyframes dsRise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
  @keyframes dsRing { 0% { box-shadow: 0 0 0 0 rgba(2,102,94,.35); } 100% { box-shadow: 0 0 0 12px rgba(2,102,94,0); } }
  @keyframes dsHand { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
  @keyframes dsFill { from { transform: scaleY(0); } to { transform: scaleY(1); } }
  .ds-card { animation: dsRise .45s cubic-bezier(.2,.8,.2,1) both; }
  .ds-stagger > * { animation: dsRise .45s cubic-bezier(.2,.8,.2,1) both; }
  .ds-stagger > :nth-child(1) { animation-delay: .12s; } .ds-stagger > :nth-child(2) { animation-delay: .2s; }
  .ds-stagger > :nth-child(3) { animation-delay: .28s; } .ds-stagger > :nth-child(4) { animation-delay: .36s; }
  .ds-ring { animation: dsRing 1.8s ease-out infinite; }
  .ds-hand { transform-origin: 12px 12px; animation: dsHand 6s linear infinite; }
  .ds-fill { transform-origin: top; animation: dsFill .6s .3s ease-out both; }
  @media (prefers-reduced-motion: reduce) {
    .ds-card, .ds-stagger > *, .ds-ring, .ds-hand, .ds-fill { animation: none !important; }
  }
`;

function PendingApprovalScreen({ kycNote, driverName }: { kycNote: string | null; driverName: string | null }) {
  const [checking, setChecking] = useState(false);
  const firstName = (String(driverName ?? '').trim().split(/\s+/)[0] || '').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const hasNote = Boolean(String(kycNote ?? '').trim());

  const checkStatus = () => {
    setChecking(true);
    window.location.reload();
  };

  // Admin asked for changes: one clear message and one way forward.
  if (hasNote) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <style>{STATUS_MOTION}</style>
        <div className="ds-card w-full max-w-md overflow-hidden rounded-xl border border-solid border-slate-200 bg-white shadow-[0_24px_60px_-30px_rgba(1,42,38,0.35)]">
          <div className="px-6 pb-5 pt-6 sm:px-7">
            <span className="ds-ring inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700" aria-hidden>
              <Edit3 className="h-5 w-5" />
            </span>
            <p className="m-0 mt-4 text-[12px] font-semibold text-amber-700">Action needed</p>
            <h1 className="m-0 mt-1 text-[22px] font-bold leading-tight tracking-tight text-slate-950">
              {firstName ? `${firstName}, a few changes are needed` : 'A few changes are needed'}
            </h1>
            <p className="m-0 mt-1.5 text-[13.5px] text-slate-500">Update your application, then submit it again.</p>
          </div>

          <div className="ds-stagger space-y-4 px-6 pb-6 sm:px-7">
            <div className="rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3">
              <p className="m-0 flex items-center gap-1.5 text-[12px] font-semibold text-amber-800">
                <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                From the NoLSAF team
              </p>
              <p className="m-0 mt-1.5 whitespace-pre-line text-[13.5px] leading-relaxed text-amber-950">{kycNote}</p>
            </div>

            <Link
              href="/account/onboard/driver"
              className="group flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#02665e] text-[14px] font-semibold text-white no-underline transition-all duration-200 hover:bg-[#014e47] active:scale-[0.98]"
            >
              Update application
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
            </Link>

            <p className="m-0 text-center text-[12px] text-slate-500">
              Questions? <a href="mailto:support@nolsaf.com" className="font-semibold text-[#02665e] no-underline hover:underline">support@nolsaf.com</a>
            </p>
          </div>
        </div>
      </main>
    );
  }

  const steps = [
    { label: 'Application submitted', detail: 'Details and documents received', state: 'done' as const },
    { label: 'Under review', detail: 'Usually 1 to 2 business days', state: 'active' as const },
    { label: 'Start driving', detail: 'Trips open once you are approved', state: 'next' as const },
  ];

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <style>{STATUS_MOTION}</style>
      <div className="ds-card w-full max-w-md overflow-hidden rounded-xl border border-solid border-slate-200 bg-white shadow-[0_24px_60px_-30px_rgba(1,42,38,0.35)]">
        <div className="px-6 pb-5 pt-6 sm:px-7">
          {/* A clock whose hand keeps turning: review is in motion. */}
          <span className="ds-ring inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#02665e]/[0.08] text-[#02665e]" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path className="ds-hand" d="M12 12V7.5" />
              <path d="M12 12l3 2" />
            </svg>
          </span>
          <p className="m-0 mt-4 text-[12px] font-semibold text-[#02665e]">Driver application</p>
          <h1 className="m-0 mt-1 text-[22px] font-bold leading-tight tracking-tight text-slate-950">
            {firstName ? `Thanks, ${firstName}. We're reviewing it.` : "We're reviewing your application"}
          </h1>
          <p className="m-0 mt-1.5 text-[13.5px] text-slate-500">We'll text you as soon as you're approved.</p>
        </div>

        <ol className="ds-stagger m-0 list-none px-6 pb-2 sm:px-7" aria-label="Application progress">
          {steps.map((s, i) => (
            <li key={s.label} className="relative flex gap-3 pb-4 last:pb-0">
              {i < steps.length - 1 && (
                <span aria-hidden className="absolute left-[13px] top-8 h-[calc(100%-2rem)] w-0.5 overflow-hidden rounded-full bg-slate-200">
                  {s.state === 'done' && <span className="ds-fill block h-full w-full bg-[#02665e]" />}
                </span>
              )}
              <span
                aria-hidden
                className={`relative inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${
                  s.state === 'done'
                    ? 'bg-[#02665e] text-white'
                    : s.state === 'active'
                      ? 'ds-ring border-2 border-solid border-[#02665e] bg-white'
                      : 'border-2 border-solid border-slate-200 bg-white'
                }`}
              >
                {s.state === 'done' ? <CheckCircle2 className="h-4 w-4" /> : s.state === 'active' ? <span className="h-2 w-2 rounded-full bg-[#02665e]" /> : null}
              </span>
              <span className="min-w-0 pt-0.5">
                <span className={`block text-[13.5px] font-semibold ${s.state === 'next' ? 'text-slate-400' : 'text-slate-900'}`}>{s.label}</span>
                <span className={`block text-[12px] ${s.state === 'next' ? 'text-slate-400' : 'text-slate-500'}`}>{s.detail}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-4 flex items-center gap-2 border-0 border-t border-solid border-slate-100 bg-slate-50/70 px-6 py-3.5 sm:px-7">
          <a href="mailto:support@nolsaf.com" className="flex-1 text-[12.5px] font-semibold text-slate-500 no-underline transition-colors hover:text-[#02665e]">
            Contact support
          </a>
          <button
            type="button"
            onClick={checkStatus}
            disabled={checking}
            className="group inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border-0 bg-[#02665e] px-4 text-[13.5px] font-semibold text-white transition-all duration-200 hover:bg-[#014e47] active:scale-[0.98] disabled:cursor-default disabled:opacity-80"
          >
            <RefreshCw className={`h-4 w-4 transition-transform duration-500 ${checking ? 'animate-spin' : 'group-hover:rotate-180'}`} aria-hidden />
            {checking ? 'Checking' : 'Check status'}
          </button>
        </div>
      </div>
    </main>
  );
}

// Not approved and suspended share one screen: the reason, what it means, one way to act.
function DriverDecisionScreen({ kind, driverName, kycNote }: { kind: 'rejected' | 'suspended'; driverName: string | null; kycNote: string | null }) {
  const firstName = (String(driverName ?? '').trim().split(/\s+/)[0] || '').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  const reason = cleanDecisionReason(kycNote);
  const rejected = kind === 'rejected';
  const notes = rejected
    ? [
        'Think this is a mistake? Contact support and we will look at it again.',
        'Unpaid payouts recorded before this decision are still processed under NoLSAF payout policy.',
      ]
    : [
        'To appeal, contact support with the reference from your email or sign-in notice.',
        'Unpaid payouts recorded before the suspension are still processed under NoLSAF payout policy.',
      ];

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <style>{STATUS_MOTION}</style>
      <div className="ds-card w-full max-w-md overflow-hidden rounded-xl border border-solid border-slate-200 bg-white shadow-[0_24px_60px_-30px_rgba(1,42,38,0.35)]">
        <div className="px-6 pb-5 pt-6 sm:px-7">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600" aria-hidden>
            <ShieldX className="h-5 w-5" />
          </span>
          <p className="m-0 mt-4 text-[12px] font-semibold text-rose-600">{rejected ? 'Application not approved' : 'Account suspended'}</p>
          <h1 className="m-0 mt-1 text-[22px] font-bold leading-tight tracking-tight text-slate-950">
            {rejected
              ? (firstName ? `${firstName}, we couldn't approve your application` : "We couldn't approve your application")
              : (firstName ? `${firstName}, your driver account is paused` : 'Your driver account is paused')}
          </h1>
          <p className="m-0 mt-1.5 text-[13.5px] text-slate-500">
            {rejected ? 'Driver tools stay closed on this account.' : 'You cannot take trips until this is resolved.'}
          </p>
        </div>

        <div className="ds-stagger space-y-4 px-6 pb-5 sm:px-7">
          <div className="rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3">
            <p className="m-0 flex items-center gap-1.5 text-[12px] font-semibold text-rose-700">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              Reason
            </p>
            <p className="m-0 mt-1.5 whitespace-pre-line text-[13.5px] leading-relaxed text-rose-950">{reason}</p>
          </div>

          <ul className="m-0 list-none space-y-2.5 p-0">
            {notes.map((n) => (
              <li key={n} className="flex items-start gap-2.5 text-[12.5px] leading-snug text-slate-600">
                <span className="mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#02665e]" aria-hidden />
                {n}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center gap-2 border-0 border-t border-solid border-slate-100 bg-slate-50/70 px-6 py-3.5 sm:px-7">
          <Link href="/" className="flex-1 text-[12.5px] font-semibold text-slate-500 no-underline transition-colors hover:text-[#02665e]">
            Go to homepage
          </Link>
          <a
            href="mailto:support@nolsaf.com"
            className="group inline-flex h-10 items-center gap-2 rounded-md bg-[#02665e] px-4 text-[13.5px] font-semibold text-white no-underline transition-all duration-200 hover:bg-[#014e47] active:scale-[0.98]"
          >
            <MessageSquare className="h-4 w-4" aria-hidden />
            Contact support
          </a>
        </div>
      </div>
    </main>
  );
}

function CompleteOnboardingScreen() {
  const items = [
    { label: 'Personal details', detail: 'Name, contacts and identity' },
    { label: 'Driving details', detail: 'Vehicle, plate and operating area' },
    { label: 'Documents', detail: 'Licence, ID, LATRA and insurance' },
    { label: 'Review and submit', detail: 'One review for the whole application' },
  ];
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <style>{STATUS_MOTION}</style>
      <div className="ds-card w-full max-w-md overflow-hidden rounded-xl border border-solid border-slate-200 bg-white shadow-[0_24px_60px_-30px_rgba(1,42,38,0.35)]">
        <div className="px-6 pb-5 pt-6 sm:px-7">
          <span className="ds-ring inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#02665e]/[0.08] text-[#02665e]" aria-hidden>
            <Edit3 className="h-5 w-5" />
          </span>
          <p className="m-0 mt-4 text-[12px] font-semibold text-[#02665e]">Driver application</p>
          <h1 className="m-0 mt-1 text-[22px] font-bold leading-tight tracking-tight text-slate-950">Finish your application</h1>
          <p className="m-0 mt-1.5 text-[13.5px] text-slate-500">Driver tools open once you submit and we approve it.</p>
        </div>

        <ol className="ds-stagger m-0 list-none divide-y divide-slate-100 border-0 border-t border-solid border-slate-100 p-0">
          {items.map((it, i) => (
            <li key={it.label} className="flex items-center gap-3 px-6 py-2.5 sm:px-7">
              <span className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 border-solid border-slate-200 text-[11px] font-bold text-slate-500" aria-hidden>
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold text-slate-900">{it.label}</span>
                <span className="block text-[12px] text-slate-500">{it.detail}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="flex items-center gap-2 border-0 border-t border-solid border-slate-100 bg-slate-50/70 px-6 py-3.5 sm:px-7">
          <a href="mailto:support@nolsaf.com" className="flex-1 text-[12.5px] font-semibold text-slate-500 no-underline transition-colors hover:text-[#02665e]">
            Contact support
          </a>
          <Link
            href="/account/onboard/driver"
            className="group inline-flex h-10 items-center gap-2 rounded-md bg-[#02665e] px-4 text-[13.5px] font-semibold text-white no-underline transition-all duration-200 hover:bg-[#014e47] active:scale-[0.98]"
          >
            Continue application
            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function DriverLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [kycStatus, setKycStatus] = useState<KycStatus | 'loading'>('loading');
  const [kycNote, setKycNote] = useState<string | null>(null);
  const [driverName, setDriverName] = useState<string | null>(null);
  const [accountSuspended, setAccountSuspended] = useState(false);
  const [onboardingComplete, setOnboardingComplete] = useState(true);
  const [driverAppOnly, setDriverAppOnly] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/account/me', { credentials: 'include' });
        if (!r.ok) { window.location.href = '/driver/login'; return; }
        const json = await r.json().catch(() => null);
        const me = json?.data ?? json;
        setKycStatus((me?.kycStatus as KycStatus) ?? null);
        setKycNote(me?.kycNote ?? null);
        setDriverName(me?.name ?? null);
        setAccountSuspended(Boolean(me?.suspendedAt) || Boolean(me?.isDisabled));
        setOnboardingComplete(isDriverOnboardingComplete(me as DriverAccountSnapshot));
        setDriverAppOnly(Boolean(me?.driverAppOnly));
      } catch {
        setKycStatus(null);
      }
    })();
  }, []);

  // Listen for global toggle events (header hamburger can dispatch `toggle-driver-sidebar`)
  useEffect(() => {
    const handler = () => {
      const isDesktop = window.matchMedia("(min-width: 768px)").matches;
      if (isDesktop) {
        setSidebarOpen((v) => !v);
      } else {
        setMobileSidebarOpen((v) => !v);
      }
    };
    window.addEventListener("toggle-driver-sidebar", handler as EventListener);
    return () => window.removeEventListener("toggle-driver-sidebar", handler as EventListener);
  }, []);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  // Loading state — show minimal spinner while checking approval
  if (kycStatus === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div role="status" aria-live="polite" className="flex flex-col items-center justify-center text-center">
          <div className="dot-spinner mb-3" aria-hidden>
            <span className="dot dot-green" />
            <span className="dot dot-yellow" />
            <span className="dot dot-blue" />
            <span className="dot dot-black" />
          </div>
        </div>
      </div>
    );
  }

  // Pending KYC — driver must wait for admin approval (or action required if note present)
  if (kycStatus === 'PENDING_KYC') return <PendingApprovalScreen kycNote={kycNote} driverName={driverName} />;

  if (kycStatus === null && !onboardingComplete) return <CompleteOnboardingScreen />;

  if (accountSuspended) return <DriverDecisionScreen kind="suspended" driverName={driverName} kycNote={kycNote} />;

  // Rejected — application was denied
  if (kycStatus === 'REJECTED_KYC') return <DriverDecisionScreen kind="rejected" driverName={driverName} kycNote={kycNote} />;

  // Approved drivers work in the Driver app once that switch is on.
  if (driverAppOnly) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-neutral-50 px-4 py-10">
        <DriverGetAppScreen
          firstName={driverName}
          secondary={{
            label: signingOut ? 'Signing out' : 'Sign out',
            busy: signingOut,
            onClick: async () => {
              setSigningOut(true);
              try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }); } catch {}
              window.location.href = '/';
            },
          }}
        />
      </main>
    );
  }

  // null (legacy / pre-approval drivers) or APPROVED_KYC — allow access
  return (
    <div className="min-h-screen flex flex-col bg-neutral-50">
      {/* Full-width header in driver mode */}
      <DriverSiteHeader />

      <div className="flex-1 w-full overflow-x-hidden relative z-10">
        <div className="public-container w-full relative">
          {/* Frame spanning sidebar + content (match admin layout) */}
          <LayoutFrame heightVariant="sm" topVariant="sm" colorVariant="muted" variant="solid" box boxRadiusClass="rounded-2xl" className="mb-2" />

          {/* Sidebar anchored inside the frame container */}
          <aside
            className={`${sidebarOpen ? "md:block" : "md:hidden"} hidden absolute left-2 sm:left-3 md:left-4 top-16 w-56 owner-sidebar-container rounded-2xl z-0 h-[calc(100vh-4rem)] overflow-hidden`}
          >
            <div className="h-full overflow-y-auto scroll-smooth pb-4">
              <div className="p-2 pt-2">
                <DriverSidebar />
              </div>
            </div>
          </aside>

          {/* Mobile off-canvas sidebar */}
          {mobileSidebarOpen && (
            <div className="md:hidden fixed inset-0 z-40">
              <button
                type="button"
                aria-label="Close sidebar"
                className="absolute inset-0 bg-black/20 backdrop-blur-sm nols-soft-overlay"
                onClick={() => setMobileSidebarOpen(false)}
              />
              <aside className="absolute left-0 top-16 h-[calc(100%-4rem)] w-[min(17.5rem,calc(100vw-1rem))] p-2 nols-soft-popover">
                <div className="sidebar-scroll h-full overflow-y-auto scroll-smooth rounded-3xl">
                  <DriverSidebar />
                </div>
              </aside>
            </div>
          )}

          {/* Main content with gap matching sidebar (owner style) */}
          <div className={`pt-16 pb-24 md:pb-6 app-driver-layout ${sidebarOpen ? "owner-content-gap" : ""} ${sidebarOpen ? "md:border-l md:border-slate-200" : ""}`}>
            <main className="w-full max-w-full overflow-x-hidden">
              {children}
            </main>
          </div>
        </div>
      </div>

      <div className="pb-20 md:pb-0">
        <DriverFooter />
      </div>

      <MobileDriverNav />
    </div>
  );
}
