"use client";

import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { REGIONS } from "@/lib/tzRegions";
import { REGIONS_FULL_DATA } from "@/lib/tzRegionsFull";
import DatePickerField from "@/components/DatePickerField";
import apiClient from "@/lib/apiClient";
import { validatePasswordAgainstPolicy } from "@/lib/passwordPolicy";
import { useServerPasswordPolicy } from "@/hooks/useServerPasswordPolicy";
import { readShareToken, clearShareToken } from "@/lib/propertyShareToken";
import { CountryCodePicker, getPhoneLengthHint, getPhonePlaceholder, isPhoneLengthValid, joinPhoneByCountry, sanitizePhoneInput, splitPhoneByCountry } from "@/components/auth/phoneCountry";
import { isBookingReturn, readBookingDetails } from "@/lib/bookingDetails";
import * as Icons from 'lucide-react';
import { User, Mail, UserCircle, Globe, CreditCard, FileText, Upload, CheckCircle2, Truck, MapPin, Phone, ChevronDown, AlertCircle, ChevronLeft, ChevronRight, Loader2, Car, X, Clock, Building2, UserCircle2, ArrowLeft, Star, Shield, Lock, AlertTriangle, Calendar, Check, Eye, EyeOff } from 'lucide-react';

type CloudinarySig = {
  timestamp: number;
  signature: string;
  folder: string;
  cloudName: string;
  apiKey: string;
};

type DriverDocumentRecord = {
  id?: number;
  type: string;
  url?: string | null;
  status?: string | null;
  metadata?: Record<string, any> | null;
};

type DriverDocumentSpec = {
  type: string;
  label: string;
  required: boolean;
  requiresExpiry?: boolean;
};

const DRIVER_DOCUMENT_SPECS: readonly DriverDocumentSpec[] = [
  { type: 'DRIVER_LICENSE', label: 'Driving licence', required: true, requiresExpiry: true },
  { type: 'NATIONAL_ID', label: 'National ID', required: true },
  { type: 'VEHICLE_REGISTRATION', label: 'Vehicle registration (LATRA)', required: true },
  { type: 'INSURANCE', label: 'Insurance certificate', required: true },
];

const REQUIRED_DRIVER_DOCUMENT_TYPES = DRIVER_DOCUMENT_SPECS.filter((spec) => spec.required).map((spec) => spec.type);

function getLatestDriverDoc(docs: DriverDocumentRecord[], type: string): DriverDocumentRecord | null {
  const normalizedType = String(type).toUpperCase();
  for (const doc of docs) {
    if (String(doc?.type ?? '').toUpperCase() === normalizedType && doc?.url) return doc;
  }
  return null;
}

/** The stored account phone ("+447400123456") has the right digit count for its country. */
function isAccountPhoneValid(phone: string): boolean {
  const { code, national } = splitPhoneByCountry(phone);
  return isPhoneLengthValid(national, code);
}

/**
 * Typed or pasted text for the national-number box. A pasted "+44..." or
 * "0044..." switches the country. A trunk "0" (0712...) may be typed and stays
 * visible; it is dropped only when the international number is built.
 */
function readAccountPhoneInput(raw: string, currentCode: string): { code: string; national: string } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('+') || (trimmed.startsWith('00') && trimmed.length > 2)) {
    const { code, national } = splitPhoneByCountry(trimmed, currentCode);
    return { code, national: sanitizePhoneInput(national, code) };
  }
  return { code: currentCode, national: sanitizePhoneInput(trimmed, currentCode) };
}

/**
 * Full-screen hand-off shown from "Save & continue" until the role's home
 * opens: saving (0), checking it stuck (1), opening the workspace (2).
 */
function SaveTransition({ role, stage, returning }: { role: string; stage: 0 | 1 | 2; returning: boolean }) {
  const copy =
    role === 'owner'
      ? { icon: Building2, title: 'Setting up your owner workspace', first: 'Saving your details', last: 'Opening Owner workspace', note: 'Properties, bookings and payouts in one place.' }
      : role === 'driver'
        ? { icon: Truck, title: 'Sending your application', first: 'Uploading documents and details', last: 'Opening your application status', note: 'We review every driver before trips start.' }
        : { icon: UserCircle, title: 'Getting your account ready', first: 'Saving your details', last: returning ? 'Taking you back' : 'Opening your account', note: 'Bookings, trips and saved stays in one place.' };
  const Icon = copy.icon;
  const steps = [copy.first, 'Securing your account', copy.last];

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[80] grid place-items-center bg-white/85 px-4 backdrop-blur-sm"
    >
      <style>{`@keyframes nolsafSaveSlide{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}`}</style>
      <div className="w-full max-w-[360px] rounded-lg border border-solid border-slate-200 bg-white px-6 pb-6 pt-7 text-center shadow-[0_24px_60px_-30px_rgba(1,42,38,0.45)]">
        <span className="relative mx-auto grid h-[72px] w-[72px] place-items-center">
          <span className={`absolute inset-0 rounded-full border-4 border-solid ${stage === 2 ? 'border-emerald-100' : 'border-[#02665e]/10'}`} aria-hidden />
          {stage < 2 && (
            <span className="absolute inset-0 animate-spin rounded-full border-4 border-solid border-transparent border-t-[#02665e]" aria-hidden />
          )}
          <span className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${stage === 2 ? 'bg-[#02665e] text-white' : 'bg-emerald-50 text-[#02665e]'}`}>
            <Icon className="h-5 w-5" aria-hidden />
          </span>
        </span>
        <p className="m-0 mt-4 text-[18px] font-bold tracking-tight text-slate-950">{copy.title}</p>
        <p className="m-0 mt-1 text-[12.5px] text-slate-500">{copy.note}</p>

        <ol className="m-0 mt-5 list-none space-y-2.5 p-0 text-left">
          {steps.map((label, i) => {
            const done = i < stage;
            const active = i === stage;
            return (
              <li key={label} className="flex items-center gap-3">
                <span
                  className={`grid h-6 w-6 flex-none place-items-center rounded-full text-[11px] font-bold transition-colors ${
                    done
                      ? 'bg-emerald-600 text-white'
                      : active
                        ? 'bg-[#02665e] text-white shadow-[0_0_0_4px_rgba(2,102,94,0.12)]'
                        : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                <span className={`text-[13.5px] font-semibold ${done ? 'text-emerald-700' : active ? 'text-slate-900' : 'text-slate-400'}`}>{label}</span>
              </li>
            );
          })}
        </ol>

        <div className="mt-5 h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <span className="block h-full w-2/5 rounded-full bg-[#02665e]" style={{ animation: 'nolsafSaveSlide 1.1s ease-in-out infinite' }} />
        </div>
      </div>
    </div>
  );
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function OnboardRole() {
  const routeParams = useParams<{ role?: string | string[] }>();
  const roleParam = Array.isArray(routeParams?.role) ? routeParams?.role?.[0] : routeParams?.role;
  const role = String(roleParam || '').toLowerCase();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const { policy: passwordPolicy, policyReady: passwordPolicyReady, policyStatus: passwordPolicyStatus, retryPolicy } = useServerPasswordPolicy();
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(false);
  
  // Get referral code from URL
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const referralCode = searchParams?.get('ref') || null;
  const rawNextPath = searchParams?.get('next') || null;
  const nextPath = rawNextPath && rawNextPath.startsWith('/') && !rawNextPath.startsWith('//')
    ? rawNextPath
    : null;
  // driver fields
  
  const [plateNumber, setPlateNumber] = useState('');
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  // new driver onboarding fields
  const [gender, setGender] = useState('');
  const [nationality, setNationality] = useState('Tanzanian');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [nin, setNin] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleType, setVehicleType] = useState<string>(''); // single pick: Bajaji, Bodaboda, Vehicle
  const [isVipDriver, setIsVipDriver] = useState(false); // VIP vehicle declaration
  const [operationArea, setOperationArea] = useState(''); // ward
  const [driverRegion, setDriverRegion] = useState(''); // region name
  const [driverDistrict, setDriverDistrict] = useState(''); // district name
  const [paymentPhone, setPaymentPhone] = useState('');
  // OTP verification state for payment phone
  const [paymentOtp, setPaymentOtp] = useState('');
  const [paymentSent, setPaymentSent] = useState(false);
  const [paymentVerified, setPaymentVerified] = useState(false);
  const [paymentCountdown, setPaymentCountdown] = useState<number>(0);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [accountPhone, setAccountPhone] = useState<string>(''); // set from /api/account/me, used for auto-verify
  const [accountEmailLocked, setAccountEmailLocked] = useState(false);
  const [accountCountryCode, setAccountCountryCode] = useState<string>('+255');
  // What the box shows, as typed (a trunk "0" stays visible); accountPhone holds the international form.
  const [accountPhoneNational, setAccountPhoneNational] = useState<string>('');
  const [accountPhoneLocked, setAccountPhoneLocked] = useState(false);
  const [accountPhoneVerified, setAccountPhoneVerified] = useState(false);
  const [checkingAccountPhone, setCheckingAccountPhone] = useState(false);
  const [kycFieldApprovals, setKycFieldApprovals] = useState<Record<string, 'approved' | 'flagged'>>({});
  const [uploadedDriverDocs, setUploadedDriverDocs] = useState<DriverDocumentRecord[]>([]);
  const [docUploadState, setDocUploadState] = useState<{ type: string; label: string } | null>(null);

  // A change request is open when the team left a note and flagged at least one item.
  // In that round only the flagged items (and anything still empty) can be edited.
  const [changeRequestOpen, setChangeRequestOpen] = useState(false);
  const [filledAtLoad, setFilledAtLoad] = useState<Record<string, boolean>>({});
  const fixRound = changeRequestOpen && Object.values(kycFieldApprovals).some((v) => v === 'flagged');
  const isApproved = (key: string) =>
    kycFieldApprovals[key] === 'approved' ||
    (fixRound && kycFieldApprovals[key] !== 'flagged' && Boolean(filledAtLoad[key]));
  // Region, district and ward move together: one flag (or gap) opens all three.
  const areaLocked = ['region', 'district', 'operationArea'].every((k) => isApproved(k));
  const fieldBorderClass = (key: string, hasError: boolean) => {
    if (isApproved(key)) return 'border-emerald-300 bg-emerald-50/60 cursor-not-allowed';
    if (kycFieldApprovals[key] === 'flagged') return 'border-orange-400 focus:border-orange-500 focus:ring-2 focus:ring-orange-100';
    if (hasError) return 'border-red-300 focus:border-red-500 focus:ring-2 focus:ring-red-100';
    return 'border-slate-200 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10';
  };
  const FieldBadge = ({ fk }: { fk: string }) => {
    if (isApproved(fk)) return <span className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded text-[10px] font-semibold"><Lock className="w-2.5 h-2.5" /> Locked</span>;
    if (kycFieldApprovals[fk] === 'flagged') return <span className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-orange-100 text-orange-700 rounded text-[10px] font-semibold"><AlertTriangle className="w-2.5 h-2.5" /> Update required</span>;
    return null;
  };
  const [idFile, setIdFile] = useState<File | null>(null);
  const [latraFile, setLatraFile] = useState<File | null>(null);
  const [insuranceFile, setInsuranceFile] = useState<File | null>(null);
  const [licenseExpiresOn, setLicenseExpiresOn] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [stepIndex, setStepIndex] = useState<number>(1); // 1..5 for driver onboarding steps
  // owner fields removed: owner uses existing owner dashboard for property creation
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorReasons, setErrorReasons] = useState<string[] | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saveStage, setSaveStage] = useState<0 | 1 | 2 | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const router = useRouter();
  const requestedRole = role === 'driver' ? 'DRIVER' : role === 'owner' ? 'OWNER' : 'TRAVELLER';

  const normalizeAccountRole = (value: unknown) => {
    const normalized = String(value || '').trim().toUpperCase();
    if (normalized === 'CUSTOMER' || normalized === 'USER' || normalized === 'TRAVELLER' || normalized === 'TRAVELER') return 'TRAVELLER';
    if (normalized === 'OWNER') return 'OWNER';
    if (normalized === 'DRIVER') return 'DRIVER';
    return normalized;
  };

  const getDefaultRouteForRole = (normalizedRole: string) => {
    if (normalizedRole === 'OWNER') return '/owner';
    if (normalizedRole === 'DRIVER') return '/driver';
    return '/account';
  };

  const computePasswordStrength = (pwd: string) => validatePasswordAgainstPolicy(pwd, passwordPolicy);
  const passwordValidation = computePasswordStrength(password);
  const passwordIsValid = passwordPolicyReady && passwordValidation.valid;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await apiClient.get('/api/account/me');
        const me = r.data?.data ?? r.data;
        if (!alive) return;

        const actualRole = normalizeAccountRole(me?.role);
        if (actualRole && requestedRole !== actualRole) {
          // An owner or a driver who came from a booking still goes back to it.
          router.replace(isBookingReturn(nextPath) ? nextPath : getDefaultRouteForRole(actualRole));
          return;
        }

        const hasDisplayName = Boolean(String(me?.fullName ?? me?.name ?? '').trim());
        const hasEmail = Boolean(String(me?.email ?? '').trim());
        const hasPhone = Boolean(String(me?.phone ?? '').trim());
        if (requestedRole !== 'DRIVER' && hasDisplayName && hasEmail && hasPhone) {
          router.replace(requestedRole === 'TRAVELLER' && nextPath ? nextPath : getDefaultRouteForRole(requestedRole));
          return;
        }

        setCheckingAuth(false);
        setNeedsPasswordSetup(me?.hasPassword === false);
        if (me?.phone) {
          const parts = splitPhoneByCountry(String(me.phone));
          setAccountCountryCode(parts.code);
          setAccountPhoneNational(parts.national);
          setAccountPhone(joinPhoneByCountry(parts.code, parts.national));
        }
        setAccountEmailLocked(Boolean(me?.email && me?.emailVerifiedAt));
        setAccountPhoneLocked(Boolean(me?.phone && me?.phoneVerifiedAt));
        setAccountPhoneVerified(Boolean(me?.phoneVerifiedAt));
        if (me?.kycFieldApprovals && typeof me.kycFieldApprovals === 'object') {
          setKycFieldApprovals(me.kycFieldApprovals as Record<string, 'approved' | 'flagged'>);
        }
        // Pre-fill all form fields with existing user data so locked fields show their values
        const typed = isBookingReturn(nextPath) ? readBookingDetails()?.guest : undefined;
        if (me?.name || me?.fullName || typed?.name) setName(me.fullName ?? me.name ?? typed?.name ?? '');
        if (me?.email || typed?.email)  setEmail(me.email || typed?.email || '');
        if (me?.dateOfBirth)            setDateOfBirth(String(me.dateOfBirth).split('T')[0]);
        if (me?.nin)                    setNin(me.nin);
        if (me?.licenseNumber)          setLicenseNumber(me.licenseNumber);
        if (me?.gender)                 setGender(me.gender);
        if (me?.nationality)            setNationality(me.nationality);
        if (me?.plateNumber)            setPlateNumber(me.plateNumber);
        if (me?.vehicleType)            setVehicleType(me.vehicleType);
        if (me?.operationArea)          setOperationArea(me.operationArea);
        if (me?.region)                 setDriverRegion(me.region);
        if (me?.district)               setDriverDistrict(me.district);
        if (me?.paymentPhone)           setPaymentPhone(me.paymentPhone);
        if (me?.isVipDriver && me?.vehicleType === 'Vehicle') setIsVipDriver(true);
        const loadedDocs: DriverDocumentRecord[] = Array.isArray(me?.documents) ? me.documents : [];
        const filled = (v: unknown) => Boolean(String(v ?? '').trim());
        const docFilled = (type: string) => Boolean(getLatestDriverDoc(loadedDocs, type)?.url);
        const loadedFilled: Record<string, boolean> = {
          name: filled(me?.fullName ?? me?.name),
          email: filled(me?.email),
          phone: filled(me?.phone),
          gender: filled(me?.gender),
          nationality: filled(me?.nationality),
          dateOfBirth: filled(me?.dateOfBirth),
          nin: filled(me?.nin),
          licenseNumber: filled(me?.licenseNumber),
          plateNumber: filled(me?.plateNumber),
          vehicleType: filled(me?.vehicleType),
          region: filled(me?.region),
          district: filled(me?.district),
          operationArea: filled(me?.operationArea),
          drivingLicense: docFilled('DRIVER_LICENSE'),
          nationalId: docFilled('NATIONAL_ID'),
          latra: docFilled('VEHICLE_REGISTRATION'),
          insurance: docFilled('INSURANCE'),
        };
        setFilledAtLoad(loadedFilled);
        const approvals = (me?.kycFieldApprovals && typeof me.kycFieldApprovals === 'object' ? me.kycFieldApprovals : {}) as Record<string, string>;
        const requestOpen = filled(me?.kycNote) && Object.values(approvals).some((v) => v === 'flagged');
        setChangeRequestOpen(filled(me?.kycNote));
        if (requestOpen) {
          // Open straight on the first step that needs work: flagged, or still empty.
          const needsWork = (k: string) => approvals[k] === 'flagged' || !loadedFilled[k];
          const stepOf: Array<[number, string[]]> = [
            [1, ['name', 'gender', 'nationality', 'dateOfBirth', 'nin']],
            [2, ['licenseNumber', 'plateNumber', 'vehicleType', 'region', 'district', 'operationArea']],
            [3, ['drivingLicense', 'nationalId', 'latra', 'insurance']],
          ];
          const target = stepOf.find(([, keys]) => keys.some(needsWork))?.[0];
          if (target) setStepIndex(target);
        }
        if (Array.isArray(me?.documents)) {
          const docs = me.documents as DriverDocumentRecord[];
          setUploadedDriverDocs(docs);
          const currentLicense = getLatestDriverDoc(docs, 'DRIVER_LICENSE');
          const licenseMeta = currentLicense?.metadata && typeof currentLicense.metadata === 'object' ? currentLicense.metadata : null;
          if (typeof licenseMeta?.expiresOn === 'string') setLicenseExpiresOn(licenseMeta.expiresOn);
        }
      } catch {
        // ignore
      } finally {
        if (alive) setCheckingAuth(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [requestedRole, router, nextPath]);

  const IdIcon: any = (props: any) => (
    <svg suppressHydrationWarning viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="M16 8v6" />
      <path d="M13 14h6" />
    </svg>
  );

  const title = role === 'driver' ? 'Welcome, Driver' : role === 'owner' ? 'Welcome, Property Owner' : 'Welcome, Traveller';
  // Normalise phone numbers so +255712345678 and 0712345678 compare equal
  const normalizePhone = (p: string) => p.replace(/[\s\-]/g, '').replace(/^0(\d{9})$/, '+255$1');

  // Auto-verify payment phone when it matches the account registration phone
  // (that phone was already OTP-verified at sign-up, so no second code is needed)
  useEffect(() => {
    if (!accountPhoneVerified || !accountPhone || !paymentPhone.trim()) return;
    if (normalizePhone(paymentPhone.trim()) === normalizePhone(accountPhone)) {
      setPaymentVerified(true);
      setPaymentSent(false);
      setPaymentMessage(null);
    }
    // Note: we do NOT reset to false here — resetting happens only in onChange
  }, [paymentPhone, accountPhone, accountPhoneVerified]);
  const help = role === 'driver'
    ? 'Please provide driver details, vehicle information, and verification documents.'
    : role === 'owner'
      ? 'Add your property details, rates, and availability to start receiving bookings.'
      : 'Update your profile and start searching for stays.';
  const nonDriverSteps = [
    { num: 1, label: 'Profile', detail: 'Personal details' },
    { num: 2, label: 'Review', detail: 'Confirm and finish' },
  ] as const;
  // Drivers walk five steps; owners and travellers two. One list drives the rail and the phone band.
  const setupSteps: ReadonlyArray<{ num: number; label: string; detail: string }> = role === 'driver'
    ? [
        { num: 1, label: 'Personal', detail: 'Who you are' },
        { num: 2, label: 'Driving', detail: 'Vehicle and area' },
        { num: 3, label: 'Documents', detail: 'Licence, ID, insurance' },
        { num: 4, label: 'Review', detail: 'Confirm and submit' },
      ]
    : nonDriverSteps;
  const isSetupStepOpen = (num: number) => role !== 'driver' || isDriverStepUnlocked(num);
  const nonDriverHighlights = role === 'driver'
    ? ['One review for the whole application', 'Trips matched to your operating area', 'Payout account set up after approval']
    : role === 'owner'
    ? ['Professional property identity', 'Faster approval workflow', 'Secure account controls']
    : ['Trusted guest identity', 'Faster booking checkout', 'Secure account controls'];

  const getSavedDriverDoc = (type: string) => getLatestDriverDoc(uploadedDriverDocs, type);
  const hasDriverDocument = (type: string, file: File | null) => Boolean(file || getSavedDriverDoc(type)?.url);
  const getDocumentDisplayName = (type: string, file: File | null) => {
    if (file?.name) return file.name;
    const saved = getSavedDriverDoc(type);
    const metadata = saved?.metadata && typeof saved.metadata === 'object' ? saved.metadata : null;
    const fileName = typeof metadata?.fileName === 'string' ? metadata.fileName : null;
    if (fileName) return fileName;
    if (saved?.url) {
      const parts = String(saved.url).split('/');
      return decodeURIComponent(parts[parts.length - 1] || 'Uploaded document');
    }
    return null;
  };

  const uploadToCloudinary = async (file: File, folder: string) => {
    const sigResp = await apiClient.get('/api/uploads/cloudinary/sign', { params: { folder } }).catch((err: any) => {
      const msg = err?.response?.data?.message || err?.response?.data?.error;
      throw new Error(msg || 'Failed to prepare secure document upload.');
    });
    const sig = sigResp.data as CloudinarySig;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('timestamp', String(sig.timestamp));
    fd.append('api_key', sig.apiKey);
    fd.append('signature', sig.signature);
    fd.append('folder', sig.folder);
    fd.append('overwrite', 'true');

    const uploadResp = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`, {
      method: 'POST',
      body: fd,
    });
    if (!uploadResp.ok) {
      throw new Error('Document upload failed while sending the file to secure storage.');
    }

    const uploadData: any = await uploadResp.json().catch(() => null);
    const secureUrl = String(uploadData?.secure_url ?? '').trim();
    if (!secureUrl) throw new Error('Document upload finished, but no secure file URL was returned.');
    return secureUrl;
  };

  const persistDriverDocument = async (type: string, file: File) => {
    const spec = DRIVER_DOCUMENT_SPECS.find((item) => item.type === type);
    const label = spec?.label ?? type;
    const requiresExpiry = type === 'DRIVER_LICENSE';
    if (requiresExpiry) {
      if (!licenseExpiresOn) {
        throw new Error('Enter the licence expiry date before uploading the driving licence.');
      }
      if (!Number.isFinite(new Date(`${licenseExpiresOn}T23:59:59.999Z`).getTime())) {
        throw new Error('Enter a valid licence expiry date.');
      }
      if (licenseExpiresOn < todayIso()) {
        throw new Error('Licence expiry date must be today or later.');
      }
    }
    setDocUploadState({ type, label });
    const url = await uploadToCloudinary(file, 'driver-documents');
    const expiresAtIso = requiresExpiry ? new Date(`${licenseExpiresOn}T23:59:59.999Z`).toISOString() : null;
    const resp = await apiClient.put('/api/account/documents', {
      type,
      url,
      metadata: {
        fileName: file.name,
        contentType: file.type,
        size: file.size,
        uploadedAt: new Date().toISOString(),
        source: 'driver-onboarding',
        ...(expiresAtIso ? { expiresAt: expiresAtIso, expiresOn: licenseExpiresOn } : null),
      },
    }).catch((err: any) => {
      const msg = err?.response?.data?.message || err?.response?.data?.error;
      throw new Error(msg || `Failed to save the ${label.toLowerCase()} record.`);
    });
    const data: any = resp.data;
    const saved = data?.data?.doc ?? data?.doc ?? null;
    if (saved) {
      setUploadedDriverDocs((prev) => [saved, ...prev.filter((doc) => String(doc?.type ?? '').toUpperCase() !== String(type).toUpperCase())]);
    }
  };

  const uploadSelectedDriverDocuments = async () => {
    const uploads = [
      { type: 'DRIVER_LICENSE', file: licenseFile, clear: () => setLicenseFile(null) },
      { type: 'NATIONAL_ID', file: idFile, clear: () => setIdFile(null) },
      { type: 'VEHICLE_REGISTRATION', file: latraFile, clear: () => setLatraFile(null) },
      { type: 'INSURANCE', file: insuranceFile, clear: () => setInsuranceFile(null) },
    ] as const;

    for (const upload of uploads) {
      if (!upload.file) continue;
      await persistDriverDocument(upload.type, upload.file);
      upload.clear();
    }
  };

  const submitProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setErrorReasons(null);
    setSuccess(null);
    // Every completed profile must carry both contact identifiers. Accounts
    // created by email add their phone here; phone-created accounts are prefilled.
    if (!name || !email || !accountPhone.trim()) {
      setError('Please provide your name, email, and phone number');
      return;
    }
    // First-time onboarding: require setting a password before redirecting.
    if (needsPasswordSetup) {
      if (!passwordPolicyReady) {
        setError('Password requirements are unavailable. Reload them before continuing.');
        return;
      }
      if (!password.trim()) {
        setError('Please set a password');
        return;
      }
      if (!passwordIsValid) {
        setError('Your password does not meet all requirements.');
        setErrorReasons(passwordValidation.reasons);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match');
        return;
      }
    }
    // Additional driver required fields validation
    if (role === 'driver') {
      if (!dateOfBirth.trim() || !licenseNumber.trim() || !vehicleType.trim() || !plateNumber.trim() || !driverRegion.trim() || !driverDistrict.trim() || !operationArea.trim()) {
        setError('Complete every required driver detail before submitting for review.');
        return;
      }
      const missingRequiredDocs = REQUIRED_DRIVER_DOCUMENT_TYPES.filter((type) => !hasDriverDocument(type, type === 'DRIVER_LICENSE' ? licenseFile : type === 'NATIONAL_ID' ? idFile : type === 'VEHICLE_REGISTRATION' ? latraFile : insuranceFile));
      if (missingRequiredDocs.length > 0) {
        setError('Upload every required verification document before submitting for review.');
        return;
      }
    }
    setLoading(true);
    setSaveStage(0);
    try {
      if (role === 'driver') {
        await uploadSelectedDriverDocuments();
      }

      // Build FormData to include files and all driver fields
      const fd = new FormData();
      fd.append('role', role);
      fd.append('name', name);
      fd.append('email', email);
      fd.append('phone', accountPhone);
      fd.append('registrationSource', 'WEB');
      if (needsPasswordSetup && password.trim()) fd.append('password', password);
      if (referralCode) {
        fd.append('referralCode', referralCode);
      }
      // A shared property listing is tracked separately from a referral invite,
      // so both can travel with the same signup without competing.
      const shareToken = readShareToken();
      if (shareToken) {
        fd.append('shareToken', shareToken);
      }
      if (role === 'driver') {
      fd.append('gender', gender || '');
      fd.append('nationality', nationality || '');
      fd.append('dateOfBirth', dateOfBirth || '');
      fd.append('nin', nin || '');
      fd.append('licenseNumber', licenseNumber || '');
      fd.append('plateNumber', plateNumber || '');
      fd.append('vehicleType', vehicleType || '');
      fd.append('region', driverRegion || '');
      fd.append('district', driverDistrict || '');
      fd.append('operationArea', operationArea || '');
      fd.append('isVipDriver', isVipDriver && vehicleType === 'Vehicle' ? 'true' : 'false');
      // Explicit submit-for-review flag — only set on final step submission
      fd.append('submitForReview', 'true');
      }

      const saveResponse = await apiClient.post('/api/auth/profile', fd);
      setSaveStage(1);

      // Never leave onboarding based only on a 2xx response. Older API
      // processes accepted the form while silently ignoring the new phone
      // field, which caused /account to redirect straight back here.
      let persistedPhone = String(saveResponse.data?.user?.phone || '').trim();
      let persistedEmail = String(saveResponse.data?.user?.email || '').trim().toLowerCase();
      let persistedRegistrationStatus = String(saveResponse.data?.user?.registrationStatus || '').toUpperCase();
      if (
        !persistedPhone ||
        normalizePhone(persistedPhone) !== normalizePhone(accountPhone.trim()) ||
        !persistedEmail ||
        persistedEmail !== email.trim().toLowerCase()
      ) {
        try {
          const meResponse = await apiClient.get('/api/account/me');
          const savedAccount = meResponse.data?.data ?? meResponse.data;
          persistedPhone = String(savedAccount?.phone || '').trim();
          persistedEmail = String(savedAccount?.email || '').trim().toLowerCase();
          persistedRegistrationStatus = String(savedAccount?.registrationStatus || '').toUpperCase();
        } catch {
          persistedPhone = '';
          persistedEmail = '';
          persistedRegistrationStatus = '';
        }
      }

      if (!persistedPhone || normalizePhone(persistedPhone) !== normalizePhone(accountPhone.trim())) {
        const message = 'Your phone number was not saved. Please remain on this page and try again.';
        setStepIndex(1);
        setTouched(prev => ({ ...prev, accountPhone: true }));
        setFieldErrors(prev => ({ ...prev, accountPhone: message }));
        setError(message);
        window.setTimeout(() => accountPhoneRef.current?.focus(), 80);
        return;
      }
      if (!persistedEmail || persistedEmail !== email.trim().toLowerCase()) {
        const message = 'Your email address was not saved. Please remain on this page and try again.';
        setStepIndex(1);
        setTouched(prev => ({ ...prev, email: true }));
        setFieldErrors(prev => ({ ...prev, email: message }));
        setError(message);
        window.setTimeout(() => emailRef.current?.focus(), 80);
        return;
      }
      if (persistedRegistrationStatus !== 'COMPLETE') {
        setError('Your registration is not complete yet. Confirm your full name, email, and phone, then try again.');
        setStepIndex(1);
        return;
      }

      // The token has now been handed to the server. Clearing it stops a later
      // signup on the same browser from being credited to the same share.
      clearShareToken();

      // Hand off: the overlay stays up (stage 2) until the next page replaces this one.
      setSaveStage(2);
      setTimeout(() => {
        if (role === 'driver') router.push('/driver');
        else if (role === 'owner') router.push('/owner');
        else router.push(nextPath || '/account');
      }, 900);
    } catch (err: any) {
      const apiErr = (err as any)?.response?.data;
      if (apiErr?.error === 'weak_password') {
        const reasons = Array.isArray(apiErr?.reasons) ? apiErr.reasons.filter((x: any) => typeof x === 'string' && x.trim()) : [];
        setError('Your password is too weak. Please make it stronger and try again.');
        setErrorReasons(reasons.length ? reasons : null);
        return;
      }
      if (apiErr?.error === 'role_mismatch') {
        setError(apiErr?.message || `You're signed in with a different account role and can't complete onboarding for “${role}”. Please sign in with the correct role account.`);
        return;
      }
      if (apiErr?.error === 'phone_already_registered') {
        const message = apiErr?.message || 'This phone number already has an account. Please login or use forgot password to access it.';
        setStepIndex(1);
        setTouched(prev => ({ ...prev, accountPhone: true }));
        setFieldErrors(prev => ({ ...prev, accountPhone: message }));
        setError(message);
        window.setTimeout(() => accountPhoneRef.current?.focus(), 80);
        return;
      }
      if (apiErr?.error === 'email_already_registered') {
        const message = apiErr?.message || 'This email address already has an account. Please login or use forgot password to access it.';
        setStepIndex(1);
        setTouched(prev => ({ ...prev, email: true }));
        setFieldErrors(prev => ({ ...prev, email: message }));
        setError(message);
        window.setTimeout(() => emailRef.current?.focus(), 80);
        return;
      }
      if (apiErr?.error === 'email_change_requires_verification' || apiErr?.error === 'phone_change_requires_verification') {
        setStepIndex(1);
        setError(apiErr?.message || 'Verified contact details cannot be changed during onboarding.');
        return;
      }
      setError(apiErr?.message || apiErr?.error || err?.message || 'Failed to save profile');
    } finally {
      setDocUploadState(null);
      setLoading(false);
      // Any path that did not reach the hand-off returns the user to the form.
      setSaveStage(prev => (prev === 2 ? 2 : null));
    }
  };

  const [visible, setVisible] = useState(true);
  // Which way the step content slides: forward comes in from the right, back from the left.
  const stepTrackRef = useRef({ step: stepIndex, dir: 1 });
  if (stepTrackRef.current.step !== stepIndex) {
    stepTrackRef.current = { step: stepIndex, dir: stepIndex > stepTrackRef.current.step ? 1 : -1 };
  }
  const stepDir = stepTrackRef.current.dir;
  const [showOnboardPassword, setShowOnboardPassword] = useState(false);
  useEffect(() => {
    // small transition on step change
    setVisible(false);
    const t = setTimeout(() => setVisible(true), 60);
    return () => clearTimeout(t);
  }, [stepIndex]);

  // Basic per-step validation to gate advancing
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const isStepValid = () => {
    if (role !== 'driver') {
      if (stepIndex === 1) {
        const baseValid = name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone);
        if (needsPasswordSetup) return baseValid && passwordIsValid && confirmPassword === password;
        return baseValid;
      }
      if (stepIndex === 2) {
        const baseValid = name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone);
        if (needsPasswordSetup) return baseValid && passwordIsValid && confirmPassword === password;
        return baseValid;
      }
      return true;
    }
    switch (stepIndex) {
      case 1:
        if (needsPasswordSetup) {
          return name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone) && dateOfBirth.trim().length > 0 && gender.trim().length > 0 && nationality.trim().length > 0 && passwordIsValid && confirmPassword === password;
        }
        return name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone) && dateOfBirth.trim().length > 0 && gender.trim().length > 0 && nationality.trim().length > 0;
      case 2:
        return licenseNumber.trim().length > 0 && vehicleType.trim().length > 0 && plateNumber.trim().length > 0 && driverRegion.trim().length > 0 && driverDistrict.trim().length > 0 && operationArea.trim().length > 0;
      case 3:
        return REQUIRED_DRIVER_DOCUMENT_TYPES.every((type) => hasDriverDocument(type, type === 'DRIVER_LICENSE' ? licenseFile : type === 'NATIONAL_ID' ? idFile : type === 'VEHICLE_REGISTRATION' ? latraFile : insuranceFile));
      default:
        return true;
    }
  };

  const isDriverStepComplete = (step: number) => {
    if (role !== 'driver') return true;
    if (step === 1) {
      return needsPasswordSetup
        ? name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone) && dateOfBirth.trim().length > 0 && gender.trim().length > 0 && nationality.trim().length > 0 && passwordIsValid && confirmPassword === password
        : name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone) && dateOfBirth.trim().length > 0 && gender.trim().length > 0 && nationality.trim().length > 0;
    }
    if (step === 2) {
      return licenseNumber.trim().length > 0 && vehicleType.trim().length > 0 && plateNumber.trim().length > 0 && driverRegion.trim().length > 0 && driverDistrict.trim().length > 0 && operationArea.trim().length > 0;
    }
    if (step === 3) {
      return REQUIRED_DRIVER_DOCUMENT_TYPES.every((type) => hasDriverDocument(type, type === 'DRIVER_LICENSE' ? licenseFile : type === 'NATIONAL_ID' ? idFile : type === 'VEHICLE_REGISTRATION' ? latraFile : insuranceFile));
    }
    if (step === 4) return agreedToTerms && agreedToPrivacy;
    return true;
  };

  const isDriverStepUnlocked = (step: number) => {
    if (role !== 'driver') return true;
    for (let idx = 1; idx < step; idx += 1) {
      if (!isDriverStepComplete(idx)) return false;
    }
    return true;
  };

  // Comprehensive validation for all required driver steps before submission
  const isAllDriverStepsValid = () => {
    if (role !== 'driver') return true;
    
    // Step 1: Personal Details
    const step1Valid = name.trim().length > 0 && emailRe.test(email.trim()) && isAccountPhoneValid(accountPhone) && dateOfBirth.trim().length > 0 && gender.trim().length > 0 && nationality.trim().length > 0;
    
    // Step 2: Driving Details
    const step2Valid = licenseNumber.trim().length > 0 && 
                       vehicleType.trim().length > 0 && 
                       plateNumber.trim().length > 0 &&
                       driverRegion.trim().length > 0 &&
                       driverDistrict.trim().length > 0 &&
                       operationArea.trim().length > 0;
    
    // Step 3: Uploads (all required documents must exist before review)
    const step3Valid = REQUIRED_DRIVER_DOCUMENT_TYPES.every((type) => hasDriverDocument(type, type === 'DRIVER_LICENSE' ? licenseFile : type === 'NATIONAL_ID' ? idFile : type === 'VEHICLE_REGISTRATION' ? latraFile : insuranceFile));
    // Step 4: Terms & privacy agreement
    const step4Valid = agreedToTerms && agreedToPrivacy;
    
    return step1Valid && step2Valid && step3Valid && step4Valid;
  };

  // Per-field touched/errors to show inline messages
  const [touched, setTouched] = useState<Record<string, boolean>>({
    name: false,
    email: false,
    accountPhone: false,
    dateOfBirth: false,
    password: false,
    confirmPassword: false,
    licenseNumber: false,
    vehicleType: false,
    plateNumber: false,
    driverRegion: false,
    driverDistrict: false,
    operationArea: false,
    paymentPhone: false,
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Refs to focus the first invalid input when progressing
  const nameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const accountPhoneRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);
  const licenseRef = useRef<HTMLInputElement | null>(null);
  const vehicleTypeRef = useRef<HTMLDivElement | null>(null);
  const plateRef = useRef<HTMLInputElement | null>(null);
  const regionRef = useRef<HTMLSelectElement | null>(null);
  const districtRef = useRef<HTMLSelectElement | null>(null);
  const operationAreaRef = useRef<HTMLSelectElement | null>(null);
  const paymentRef = useRef<HTMLInputElement | null>(null);
  const paymentOtpRef = useRef<HTMLInputElement | null>(null);

  // Account phone is stored as one international string ("+255712345678");
  // the box shows only the national digits beside the country picker.
  const changeAccountPhone = (raw: string) => {
    if (accountPhoneLocked) return;
    const { code, national } = readAccountPhoneInput(raw, accountCountryCode);
    if (code !== accountCountryCode) setAccountCountryCode(code);
    setAccountPhoneNational(national);
    setAccountPhone(joinPhoneByCountry(code, national));
    setFieldErrors(prev => ({ ...prev, accountPhone: '' }));
    setError(null);
  };

  const changeAccountCountryCode = (code: string) => {
    if (accountPhoneLocked) return;
    const national = sanitizePhoneInput(accountPhoneNational, code);
    setAccountCountryCode(code);
    setAccountPhoneNational(national);
    setAccountPhone(joinPhoneByCountry(code, national));
    setFieldErrors(prev => ({ ...prev, accountPhone: '' }));
  };

  const validateField = (field: string) => {
    switch (field) {
      case 'name':
        return name.trim() ? '' : 'Full name is required';
      case 'email':
        return email.trim() ? (emailRe.test(email.trim()) ? '' : 'Enter a valid email') : 'Email is required';
      case 'accountPhone':
      {
        if (!accountPhone.trim()) return 'Phone number is required';
        return isAccountPhoneValid(accountPhone) ? '' : getPhoneLengthHint(accountCountryCode);
      }
      case 'dateOfBirth':
        return dateOfBirth.trim() ? '' : 'Date of birth is required';
      case 'gender':
        return gender.trim() ? '' : 'Select your gender';
      case 'nationality':
        return nationality.trim() ? '' : 'Select your nationality';
      case 'password':
        if (!needsPasswordSetup) return '';
        if (!password.trim()) return 'Password is required';
        if (!passwordPolicyReady) return 'Password requirements are still loading';
        return passwordIsValid ? '' : passwordValidation.reasons[0] || 'Password does not meet all requirements';
      case 'confirmPassword':
        if (!needsPasswordSetup) return '';
        return confirmPassword.trim() ? (confirmPassword === password ? '' : 'Passwords do not match') : 'Please confirm your password';
      case 'licenseNumber':
        return licenseNumber.trim() ? '' : 'License number is required';
      case 'vehicleType':
        return vehicleType.trim() ? '' : 'Select a vehicle type';
      case 'plateNumber':
        return plateNumber.trim() ? '' : 'Plate number is required';
      case 'driverRegion':
        return driverRegion.trim() ? '' : 'Region is required';
      case 'driverDistrict':
        return driverDistrict.trim() ? '' : 'District is required';
      case 'operationArea':
        return operationArea.trim() ? '' : 'Operation area is required';
      case 'paymentPhone':
        return paymentPhone.trim() ? '' : 'Payment phone is required';
      default:
        return '';
    }
  };

  // validateStepFields replaced by inline validation in handleNext (keeps single-source focus behavior)

  const maxSteps = role === 'driver' ? 4 : 2; // Traveller and owner have 2 steps

  const handleNext = async () => {
    if (isStepValid()) {
      if (stepIndex === 1) {
        setCheckingAccountPhone(true);
        setError(null);
        try {
          const response = await apiClient.post('/api/auth/onboarding-contact-check', {
            phone: accountPhone.trim(),
            email: email.trim(),
          });
          if (response.data?.available !== true) {
            throw new Error('These contact details are not available.');
          }
          setFieldErrors(prev => ({ ...prev, accountPhone: '', email: '' }));
        } catch (err: any) {
          const apiError = err?.response?.data;
          const phoneTaken = apiError?.error === 'phone_already_registered';
          const emailTaken = apiError?.error === 'email_already_registered';
          const invalidPhone = apiError?.error === 'invalid_phone';
          const invalidEmail = apiError?.error === 'invalid_email';
          const message = phoneTaken
            ? 'This phone number already has an account. Please login or use forgot password to access it.'
            : emailTaken
              ? 'This email address already has an account. Please login or use forgot password to access it.'
              : invalidPhone || invalidEmail
              ? apiError?.message || 'Enter a valid phone number.'
              : 'The account service is unavailable. Please try again.';

          setFieldErrors(prev => ({
            ...prev,
            accountPhone: phoneTaken || invalidPhone ? message : '',
            email: emailTaken || invalidEmail ? message : '',
          }));
          if (phoneTaken || invalidPhone) setTouched(prev => ({ ...prev, accountPhone: true }));
          if (emailTaken || invalidEmail) setTouched(prev => ({ ...prev, email: true }));
          setError(message);
          if (phoneTaken || invalidPhone) accountPhoneRef.current?.focus();
          else if (emailTaken || invalidEmail) emailRef.current?.focus();
          return;
        } finally {
          setCheckingAccountPhone(false);
        }
      }
      setStepIndex(i => Math.min(maxSteps, i + 1));
      return;
    }

    // Validate fields for the current step and focus the first invalid one
    if (stepIndex === 1) {
      const nameErr = validateField('name');
      const emailErr = validateField('email');
      const accountPhoneErr = validateField('accountPhone');
      const dobErr = validateField('dateOfBirth');
      const genderErr = validateField('gender');
      const nationalityErr = validateField('nationality');
      const pwErr = needsPasswordSetup ? validateField('password') : '';
      const cpwErr = needsPasswordSetup ? validateField('confirmPassword') : '';
      setTouched(prev => ({ ...prev, name: true, email: true, accountPhone: true, dateOfBirth: true, gender: true, nationality: true, ...(needsPasswordSetup ? { password: true, confirmPassword: true } : {}) }));
      setFieldErrors(prev => ({ ...prev, name: nameErr, email: emailErr, accountPhone: accountPhoneErr, dateOfBirth: dobErr, gender: genderErr, nationality: nationalityErr, ...(needsPasswordSetup ? { password: pwErr, confirmPassword: cpwErr } : {}) }));
      if (nameErr) { nameRef.current?.focus(); return; }
      if (emailErr) { emailRef.current?.focus(); return; }
      if (accountPhoneErr) { accountPhoneRef.current?.focus(); return; }
      if (dobErr) { return; }
      if (genderErr) { document.getElementById('gender-select')?.focus(); return; }
      if (nationalityErr) { document.getElementById('nationality-select')?.focus(); return; }
      if (needsPasswordSetup) {
        if (pwErr) { passwordRef.current?.focus(); return; }
        if (cpwErr) { confirmPasswordRef.current?.focus(); return; }
      }
    }

    if (stepIndex === 2) {
      const licErr = validateField('licenseNumber');
      const vehErr = validateField('vehicleType');
      const plateErr = validateField('plateNumber');
      const regionErr = validateField('driverRegion');
      const districtErr = validateField('driverDistrict');
      const areaErr = validateField('operationArea');
      setTouched(prev => ({ ...prev, licenseNumber: true, vehicleType: true, plateNumber: true, driverRegion: true, driverDistrict: true, operationArea: true }));
      setFieldErrors(prev => ({ ...prev, licenseNumber: licErr, vehicleType: vehErr, plateNumber: plateErr, driverRegion: regionErr, driverDistrict: districtErr, operationArea: areaErr }));
      if (licErr) { licenseRef.current?.focus(); return; }
      if (vehErr) { vehicleTypeRef.current?.focus(); return; }
      if (plateErr) { plateRef.current?.focus(); return; }
      if (regionErr) { regionRef.current?.focus(); return; }
      if (districtErr) { districtRef.current?.focus(); return; }
      if (areaErr) { operationAreaRef.current?.focus(); return; }
    }

    if (stepIndex === 3) {
      setError('Upload every required document before moving to the final review.');
      return;
    }
  };

  const sendPaymentOtp = async () => {
    setPaymentMessage(null);
    // If the entered phone matches the account phone, auto-verify without sending a code
    if (accountPhoneVerified && accountPhone && normalizePhone(paymentPhone.trim()) === normalizePhone(accountPhone)) {
      setPaymentVerified(true);
      setPaymentSent(false);
      return;
    }
    if (!paymentPhone || paymentPhone.trim().length < 5) {
      setFieldErrors(prev => ({ ...prev, paymentPhone: 'Please enter a valid phone number' }));
      setTouched(prev => ({ ...prev, paymentPhone: true }));
      paymentRef.current?.focus();
      return;
    }
    
    setPaymentLoading(true);
    try {
      // Call API to send payment verification OTP
      await apiClient.post('/api/auth/send-otp', { phone: paymentPhone, role: 'driver' });
      setPaymentSent(true);
      setPaymentMessage('OTP sent. Enter the code you received.');
      setPaymentCountdown(60);
      const iv = setInterval(() => {
        setPaymentCountdown(c => {
          if (c <= 1) { clearInterval(iv); return 0; }
          return c - 1;
        });
      }, 1000);
      // focus OTP input shortly
      setTimeout(() => paymentOtpRef.current?.focus(), 200);
    } catch (err: any) {
      setPaymentMessage((err as any)?.response?.data?.message || err?.message || 'Failed to send OTP');
    } finally {
      setPaymentLoading(false);
    }
  };

  const verifyPaymentOtp = async () => {
    setPaymentMessage(null);
    if (!paymentOtp || paymentOtp.trim().length < 3) {
      setPaymentMessage('Enter the OTP you received');
      paymentOtpRef.current?.focus();
      return;
    }
    
    setPaymentLoading(true);
    try {
      // Verify payment OTP with API
      await apiClient.post('/api/auth/verify-otp', { phone: paymentPhone, otp: paymentOtp, role: 'driver' });
      setPaymentVerified(true);
      // don't show textual 'verified' message; the icon indicates verification
      setPaymentMessage(null);
    } catch (err: any) {
      setPaymentMessage((err as any)?.response?.data?.message || err?.message || 'OTP verification failed');
    } finally {
      setPaymentLoading(false);
    }
  };

  const resendPaymentOtp = async () => {
    if (paymentCountdown > 0) return;
    await sendPaymentOtp();
  };

  

  if (checkingAuth) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[radial-gradient(ellipse_at_60%_0%,_rgba(2,102,94,0.08),_transparent_55%),linear-gradient(180deg,_#f0faf9_0%,_#f8fafc_40%,_#ffffff_100%)]">
        <Loader2 className="w-9 h-9 text-[#02665e] animate-spin" />
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center py-6 px-4 bg-slate-50">
      {/* Onboarding motion: steps slide in by direction, fields rise in turn, the rail fills and pulses. */}
      <style>{`
        @keyframes obInR { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: none; } }
        @keyframes obInL { from { opacity: 0; transform: translateX(-20px); } to { opacity: 1; transform: none; } }
        @keyframes obRise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        @keyframes obPop { 0% { transform: scale(.4); } 70% { transform: scale(1.18); } 100% { transform: scale(1); } }
        @keyframes obRing { 0% { box-shadow: 0 0 0 0 rgba(110,231,183,.55); } 100% { box-shadow: 0 0 0 10px rgba(110,231,183,0); } }
        .ob-in-r { animation: obInR .38s cubic-bezier(.2,.8,.2,1) both; }
        .ob-in-l { animation: obInL .38s cubic-bezier(.2,.8,.2,1) both; }
        .ob-stagger > * { animation: obRise .42s cubic-bezier(.2,.8,.2,1) both; }
        .ob-stagger > :nth-child(1) { animation-delay: .06s; } .ob-stagger > :nth-child(2) { animation-delay: .1s; }
        .ob-stagger > :nth-child(3) { animation-delay: .14s; } .ob-stagger > :nth-child(4) { animation-delay: .18s; }
        .ob-stagger > :nth-child(5) { animation-delay: .22s; } .ob-stagger > :nth-child(6) { animation-delay: .26s; }
        .ob-stagger > :nth-child(7) { animation-delay: .3s; } .ob-stagger > :nth-child(n+8) { animation-delay: .34s; }
        .ob-pop { animation: obPop .36s ease-out both; }
        .ob-ring { animation: obRing 1.8s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .ob-in-r, .ob-in-l, .ob-stagger > *, .ob-pop, .ob-ring { animation: none !important; }
        }
      `}</style>
      {saveStage !== null && <SaveTransition role={role} stage={saveStage} returning={role !== 'driver' && role !== 'owner' && Boolean(nextPath)} />}
      <div className="max-w-5xl w-full overflow-hidden rounded-lg border border-solid border-slate-300 bg-white shadow-[0_24px_60px_-30px_rgba(1,42,38,0.35)] lg:grid lg:min-h-[620px] lg:grid-cols-[300px_minmax(0,1fr)] [:where(&)_:where(h1,h2,h3,p,ul,ol)]:m-0">
        {/* Split layout (desktop): a brand panel on the left with who this is
            for, where they are and why it matters; the form gets the right side
            to itself. Phones keep the top band below. */}
        {(
          <aside className="relative hidden overflow-hidden bg-[#012a26] px-7 py-8 text-white lg:flex lg:flex-col">
            <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#02665e]/40 blur-3xl" aria-hidden />
            <div className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" aria-hidden />

            <div className="relative flex items-center gap-2.5">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-solid border-white/15 bg-white/10" aria-hidden>
                {role === 'driver' ? <Truck className="h-5 w-5 text-white" /> : role === 'owner' ? <Building2 className="h-5 w-5 text-white" /> : <UserCircle2 className="h-5 w-5 text-white" />}
              </span>
              <span className="text-[13px] font-semibold text-white/80">
                {role === 'driver' ? 'Driver account' : role === 'owner' ? 'Property owner account' : 'Traveller account'}
              </span>
            </div>

            {role === 'driver' ? (
              <div className="relative mt-8">
                <div className="flex items-baseline justify-between text-[11.5px] text-[#9fd8cc]">
                  <span>Your application</span>
                  <span className="font-semibold tabular-nums text-white">{Math.round(((stepIndex - 1) / setupSteps.length) * 100)}% complete</span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
                  <div
                    className="h-full rounded-full bg-[#6ee7b7] transition-[width] duration-500 ease-out"
                    style={{ width: `${((stepIndex - 1) / setupSteps.length) * 100}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                <h1 className="relative mt-8 text-[26px] font-bold leading-tight tracking-tight text-white">{title}</h1>
                <p className="relative mt-2 text-[13px] leading-relaxed text-white/65">{help}</p>
              </>
            )}

            {/* Vertical steps: done, current, next. */}
            <ol className={`relative m-0 list-none p-0 ${setupSteps.length > 2 ? 'mt-7' : 'mt-8'}`} aria-label="Setup steps">
              {setupSteps.map((step, index) => {
                const isActive = stepIndex === step.num;
                const isCompleted = stepIndex > step.num;
                const isOpen = isSetupStepOpen(step.num);
                return (
                  <li key={step.num} className={`relative last:pb-0 ${setupSteps.length > 2 ? 'pb-4' : 'pb-6'}`}>
                    {index < setupSteps.length - 1 && (
                      <span aria-hidden className="absolute left-[15px] top-9 h-[calc(100%-2.25rem)] w-px overflow-hidden bg-white/20">
                        <span className={`block h-full w-full origin-top bg-[#6ee7b7] transition-transform duration-500 ease-out ${isCompleted ? 'scale-y-100' : 'scale-y-0'}`} />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => { if (isOpen) setStepIndex(step.num); }}
                      disabled={!isOpen}
                      aria-current={isActive ? 'step' : undefined}
                      className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left text-white disabled:cursor-not-allowed"
                    >
                      <span
                        className={`grid h-8 w-8 flex-none place-items-center rounded-full text-xs font-bold transition-colors duration-300 ${
                          isActive
                            ? 'ob-ring bg-white text-[#02665e]'
                            : isCompleted
                              ? 'bg-[#6ee7b7] text-[#012a26]'
                              : 'border border-solid border-white/30 text-white/60'
                        }`}
                      >
                        {isCompleted ? <Check className="ob-pop h-4 w-4" strokeWidth={3} /> : step.num}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-[14px] font-semibold transition-colors duration-300 ${isActive || isCompleted ? 'text-white' : 'text-white/60'}`}>{step.label}</span>
                        <span className="block text-[11.5px] text-white/50">{step.detail}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="relative mt-auto pt-10">
              <ul className="m-0 list-none space-y-2.5 p-0">
                {nonDriverHighlights.map((item) => (
                  <li key={item} className="flex items-center gap-2.5 text-[12.5px] text-white/75">
                    <span className="grid h-5 w-5 flex-none place-items-center rounded-full bg-white/10">
                      <Check className="h-3 w-3 text-[#6ee7b7]" strokeWidth={3} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-5 flex items-center gap-2 border-0 border-t border-solid border-white/10 pt-4 text-[11.5px] text-white/50">
                <Lock className="h-3.5 w-3.5 flex-none" aria-hidden />
                Private by default. Only shown on your own bookings.
              </p>
            </div>
          </aside>
        )}
        <div className="min-w-0">
        {/* Header */}
        {/* Phone band: same brand header for every role. Two steps fit in one row; drivers get a five-segment track. */}
        {role === 'driver' ? (
          <div className="bg-[#012a26] px-5 py-5 text-white sm:px-8 lg:hidden">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-solid border-white/15 bg-white/10">
                <Truck className="h-5 w-5 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9fd8cc]">Driver account</p>
                <h1 className="mt-0.5 text-[22px] font-bold leading-tight tracking-tight text-white">{title}</h1>
              </div>
            </div>
            <ol className="m-0 mt-5 grid list-none grid-cols-4 gap-1.5 p-0" aria-label="Setup steps">
              {setupSteps.map((step) => {
                const isActive = stepIndex === step.num;
                const isCompleted = stepIndex > step.num;
                const isOpen = isSetupStepOpen(step.num);
                return (
                  <li key={step.num} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => { if (isOpen) setStepIndex(step.num); }}
                      disabled={!isOpen}
                      aria-current={isActive ? 'step' : undefined}
                      aria-label={`Step ${step.num}: ${step.label}`}
                      className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left disabled:cursor-not-allowed"
                    >
                      <span className={`block h-1 rounded-full transition-colors duration-500 ${isActive ? 'bg-white' : isCompleted ? 'bg-[#6ee7b7]' : 'bg-white/20'}`} />
                      <span className={`mt-1.5 block truncate text-[10.5px] font-semibold ${isActive ? 'text-white' : isCompleted ? 'text-[#9fd8cc]' : 'text-white/45'}`}>{step.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : (
          <div className="bg-[#012a26] px-5 py-6 text-white sm:px-8 lg:hidden">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-solid border-white/15 bg-white/10">
                  {role === 'owner' ? <Building2 className="h-5 w-5 text-white" /> : <UserCircle2 className="h-5 w-5 text-white" />}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9fd8cc]">
                    {role === 'owner' ? 'Property owner account' : 'Traveller account'}
                  </p>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-[1.75rem]">{title}</h1>
                  <p className="mt-1 text-sm text-white/70">{help}</p>
                </div>
              </div>

              {/* One linear stepper: where you are, what is next. */}
              <ol className="m-0 flex list-none items-center gap-3 p-0" aria-label="Setup steps">
                {nonDriverSteps.map((step, index) => {
                  const isActive = stepIndex === step.num;
                  const isCompleted = stepIndex > step.num;
                  return (
                    <li key={step.num} className="flex items-center gap-3">
                      {index > 0 && <span aria-hidden className={`h-px w-8 sm:w-12 ${stepIndex >= step.num ? 'bg-white/80' : 'bg-white/25'}`} />}
                      <button
                        type="button"
                        onClick={() => setStepIndex(step.num)}
                        aria-current={isActive ? 'step' : undefined}
                        className="flex cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left text-white"
                      >
                        <span
                          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            isActive
                              ? 'bg-white text-[#02665e]'
                              : isCompleted
                                ? 'bg-[#6ee7b7] text-[#012a26]'
                                : 'border border-solid border-white/30 text-white/70'
                          }`}
                        >
                          {isCompleted ? <Check className="h-4 w-4" strokeWidth={3} /> : step.num}
                        </span>
                        <span className="min-w-0">
                          <span className={`block text-sm font-semibold ${isActive || isCompleted ? 'text-white' : 'text-white/70'}`}>{step.label}</span>
                          <span className="block text-[11px] text-white/55">{step.detail}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        )}

        <div className="bg-slate-50/60 px-4 py-5 sm:px-6 sm:py-6 lg:bg-white lg:px-12 lg:py-10">
          {error && !(error === 'Please provide both name and email' && role === 'driver' && stepIndex !== 4) && (
            <div role="alert" className="mx-auto mb-4 flex w-full max-w-2xl items-start gap-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2.5">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-rose-500" />
              <div className="flex-1">
                <p className="text-[12.5px] leading-snug text-rose-800">{error}</p>
                {Array.isArray(errorReasons) && errorReasons.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11.5px] text-rose-800">
                    {errorReasons.map((r, idx) => (
                      <li key={`${idx}-${r}`}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
          {success && (
            <div role="status" className="mx-auto mb-4 flex w-full max-w-2xl items-start gap-2 rounded-md border border-solid border-emerald-200 bg-emerald-50 px-3 py-2.5">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-emerald-600" />
              <p className="flex-1 text-[12.5px] leading-snug text-emerald-800">{success}</p>
            </div>
          )}

          {/* Content area */}
          {role !== 'driver' ? (
            <form onSubmit={submitProfile} className="mx-auto w-full max-w-2xl">
              <div className="box-border min-w-0 rounded-lg border border-solid border-slate-300 bg-white p-5 sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0">
              {/* Step contents for traveller/owner */}
              {stepIndex === 1 && (
                <div className={`${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  {/* Step heading: where they are, then what this step is. */}
                  <div className="mb-7">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 1 of 2</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Personal details</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">The name and contacts used on your bookings and messages.</p>
                  </div>

                  <div className="ob-stagger grid gap-x-5 gap-y-5 md:grid-cols-2">
                    {/* Full name */}
                    <div className="min-w-0 md:col-span-2">
                      <label htmlFor="onboard-name" className="block text-[13px] font-medium text-slate-700">
                        Full name <span className="text-red-500">*</span>
                      </label>
                      <div className="relative mt-1.5">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                      <input
                        id="onboard-name"
                        ref={nameRef}
                        value={name}
                        onChange={e => setName(e.target.value)}
                        onBlur={() => { if (!name.trim()) return; setTouched(prev => ({ ...prev, name: true })); setFieldErrors(prev => ({ ...prev, name: validateField('name') })); }}
                        className={`box-border h-11 w-full rounded-md border border-solid bg-white pl-10 pr-3 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition-colors ${
                          touched.name && fieldErrors.name
                            ? 'border-red-300'
                            : 'border-slate-300 hover:border-slate-400 focus:border-[#02665e]'
                        }`}
                        placeholder="e.g. Jane Doe"
                      />
                      </div>
                      {touched.name && fieldErrors.name && (
                        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-red-600">
                          <AlertCircle className="h-3 w-3" />{fieldErrors.name}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 md:col-span-2 md:mt-2">
                      <span className="text-[13px] font-semibold text-slate-900">Contact</span>
                      <span className="h-px flex-1 bg-slate-200" aria-hidden />
                    </div>
                    {/* Email */}
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="onboard-email" className="block text-[13px] font-medium text-slate-700">
                          Email address <span className="text-red-500">*</span>
                        </label>
                        {accountEmailLocked && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#02665e]">
                            <Lock className="h-3 w-3" />
                            Verified contact
                          </span>
                        )}
                      </div>
                      <div className="relative mt-1.5">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                      <input
                        id="onboard-email"
                        ref={emailRef}
                        type="email"
                        value={email}
                        onChange={(event) => {
                          if (!accountEmailLocked) {
                            setEmail(event.target.value);
                            setFieldErrors(prev => ({ ...prev, email: '' }));
                            setError(null);
                          }
                        }}
                        onBlur={() => { if (!email.trim()) return; setTouched(prev => ({ ...prev, email: true })); setFieldErrors(prev => ({ ...prev, email: validateField('email') })); }}
                        readOnly={accountEmailLocked}
                        aria-readonly={accountEmailLocked}
                        className={`box-border h-11 w-full rounded-md border border-solid pl-10 pr-3 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors ${
                          touched.email && fieldErrors.email
                            ? 'border-red-300 bg-white focus:ring-2 focus:ring-red-100'
                            : accountEmailLocked
                              ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-600'
                              : 'border-slate-200 bg-white hover:border-slate-300 focus:border-[#02665e] focus:ring-2 focus:ring-emerald-200'
                        }`}
                        placeholder="you@example.com"
                      />
                      </div>
                      {touched.email && fieldErrors.email && (
                        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-red-600">
                          <AlertCircle className="h-3 w-3" />{fieldErrors.email}
                        </p>
                      )}
                      {accountEmailLocked && !fieldErrors.email && (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          Verified during registration. Change it later from Account Security.
                        </p>
                      )}
                    </div>

                    {/* Phone is collected during registration even when email receives the OTP. */}
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="onboard-phone" className="block text-[13px] font-medium text-slate-700">
                          Phone number <span className="text-red-500">*</span>
                        </label>
                        {accountPhoneLocked && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#02665e]">
                            <Lock className="h-3 w-3" />
                            Verified contact
                          </span>
                        )}
                      </div>
                      {accountPhoneLocked ? (
                        <div className="relative mt-1.5">
                          <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                          <input
                            id="onboard-phone"
                            ref={accountPhoneRef}
                            type="tel"
                            value={accountPhone}
                            readOnly
                            aria-readonly
                            className="box-border h-11 w-full rounded-md border border-solid border-slate-300 bg-slate-50 pl-10 pr-3 text-[14px] text-slate-700 outline-none"
                          />
                        </div>
                      ) : (
                        <div
                          className={`mt-1.5 flex h-11 min-w-0 items-stretch rounded-md border border-solid bg-white transition ${
                            touched.accountPhone && fieldErrors.accountPhone
                              ? 'border-red-300 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-100'
                              : 'border-slate-300 hover:border-slate-400 focus-within:border-[#02665e] focus-within:ring-2 focus-within:ring-emerald-200'
                          }`}
                        >
                          <CountryCodePicker value={accountCountryCode} onChange={changeAccountCountryCode} embedded />
                          <span className="my-2.5 w-px flex-shrink-0 bg-slate-200" aria-hidden />
                          <input
                            id="onboard-phone"
                            ref={accountPhoneRef}
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel-national"
                            value={accountPhoneNational}
                            onChange={(event) => changeAccountPhone(event.target.value)}
                            onBlur={() => {
                              if (!accountPhone.trim()) return;
                              setTouched(prev => ({ ...prev, accountPhone: true }));
                              setFieldErrors(prev => ({ ...prev, accountPhone: validateField('accountPhone') }));
                            }}
                            placeholder={getPhonePlaceholder(accountCountryCode)}
                            className="box-border h-full min-w-0 flex-1 rounded-r-md border-0 bg-transparent px-3 text-[14px] text-slate-700 outline-none placeholder:text-slate-400"
                          />
                        </div>
                      )}
                      {touched.accountPhone && fieldErrors.accountPhone ? (
                        <div
                          role="alert"
                          className="mt-3 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
                          <span className="min-w-0 flex-1 break-words">{fieldErrors.accountPhone}</span>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          {accountPhoneLocked
                            ? 'Change this later from Account security with verification.'
                            : 'Required because this account was created with email.'}
                        </p>
                      )}
                    </div>

                    {needsPasswordSetup && (
                      <>
                        <div className="flex items-center gap-3 md:col-span-2 md:mt-2">
                          <span className="text-[13px] font-semibold text-slate-900">Sign-in</span>
                          <span className="h-px flex-1 bg-slate-200" aria-hidden />
                        </div>
                        <div className="min-w-0">
                          <label htmlFor="onboard-password" className="block text-[13px] font-medium text-slate-700">
                            Password <span className="text-red-500">*</span>
                          </label>
                          {passwordPolicyStatus !== 'ready' && (
                            <p className="mt-1.5 text-[11px] text-amber-700">
                              {passwordPolicyStatus === 'loading' ? 'Loading password requirements…' : 'Password requirements could not be loaded.'}
                              {passwordPolicyStatus === 'error' && <button type="button" onClick={retryPolicy} className="ml-1 border-0 bg-transparent p-0 font-semibold underline">Retry</button>}
                            </p>
                          )}
                          <div className="relative mt-1.5">
                            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                          <input
                            id="onboard-password"
                            ref={passwordRef}
                            type={showOnboardPassword ? "text" : "password"}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            maxLength={passwordPolicy.maxLength}
                            disabled={!passwordPolicyReady}
                            onBlur={() => { if (!password) return; setTouched(prev => ({ ...prev, password: true })); setFieldErrors(prev => ({ ...prev, password: validateField('password') })); }}
                            className={`box-border h-11 w-full rounded-md border border-solid bg-white pl-10 pr-10 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-200 transition-colors ${
                              touched.password && fieldErrors.password
                                ? 'border-red-300'
                                : 'border-slate-300 hover:border-slate-400 focus:border-[#02665e]'
                            }`}
                            placeholder="Create a strong password"
                          />
                          <button type="button" onClick={() => setShowOnboardPassword(v => !v)} aria-label={showOnboardPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-slate-400 hover:text-slate-700">
                            {showOnboardPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                          </div>
                          {touched.password && fieldErrors.password && (
                            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-red-600">
                              <AlertCircle className="h-3 w-3" />{fieldErrors.password}
                            </p>
                          )}
                          {passwordPolicyReady && password.trim().length > 0 && (() => {
                            const s = computePasswordStrength(password);
                            const checks = s.requirements;
                            const label = s.strength === 'strong' ? 'Strong' : s.strength === 'medium' ? 'Medium' : 'Weak';
                            const barWidth = s.strength === 'strong' ? 'w-full' : s.strength === 'medium' ? 'w-2/3' : 'w-1/3';
                            const barColor = s.strength === 'strong' ? 'bg-emerald-500' : s.strength === 'medium' ? 'bg-amber-400' : 'bg-red-500';
                            const labelColor = s.strength === 'strong' ? 'text-emerald-600' : s.strength === 'medium' ? 'text-amber-500' : 'text-red-500';
                            return (
                              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                                <div className="flex items-center justify-between mb-2">
                                  <span className="text-[11px] font-semibold text-slate-600">Password strength</span>
                                  <span className={`text-[11px] font-bold ${labelColor}`}>{label}</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 mb-3">
                                  <div className={`h-full ${barWidth} ${barColor} rounded-full transition-all duration-500`} />
                                </div>
                                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                                  {checks.map((c) => (
                                    <div key={c.label} className="flex items-center gap-1.5">
                                      <div className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full transition-colors ${
                                        c.pass ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-300'
                                      }`}>
                                        {c.pass
                                          ? <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                          : <span className="text-[9px] font-black leading-none">×</span>
                                        }
                                      </div>
                                      <span className={`text-[11px] leading-tight ${
                                        c.pass ? 'text-emerald-700 font-medium' : 'text-slate-400'
                                      }`}>{c.label}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="min-w-0">
                          <label htmlFor="onboard-confirm-password" className="block text-[13px] font-medium text-slate-700">
                            Confirm password <span className="text-red-500">*</span>
                          </label>
                          <div className="relative mt-1.5">
                            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                          <input
                            id="onboard-confirm-password"
                            ref={confirmPasswordRef}
                            type={showOnboardPassword ? "text" : "password"}
                            value={confirmPassword}
                            onChange={e => setConfirmPassword(e.target.value)}
                            maxLength={passwordPolicy.maxLength}
                            disabled={!passwordPolicyReady}
                            onBlur={() => { if (!confirmPassword) return; setTouched(prev => ({ ...prev, confirmPassword: true })); setFieldErrors(prev => ({ ...prev, confirmPassword: validateField('confirmPassword') })); }}
                            className={`box-border h-11 w-full rounded-md border border-solid bg-white pl-10 pr-10 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                              touched.confirmPassword && fieldErrors.confirmPassword
                                ? 'border-red-300 focus:ring-red-100'
                                : confirmPassword && confirmPassword === password
                                ? 'border-emerald-300 focus:ring-emerald-100'
                                : 'border-slate-300 hover:border-slate-400 focus:border-[#02665e] focus:ring-emerald-200'
                            }`}
                            placeholder="Re-enter your password"
                          />
                          <button type="button" onClick={() => setShowOnboardPassword(v => !v)} aria-label={showOnboardPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded border-0 bg-transparent p-0 text-slate-400 hover:text-slate-700">
                            {showOnboardPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                          </div>
                          {confirmPassword.length > 0 && (
                            <p className={`mt-1.5 flex items-center gap-1 text-[11px] font-medium ${
                              confirmPassword === password ? 'text-emerald-600' : 'text-red-500'
                            }`}>
                              {confirmPassword === password
                                ? <><Check className="h-3 w-3" strokeWidth={3} /> Passwords match</>
                                : <><X className="h-3 w-3" strokeWidth={3} /> Passwords don&apos;t match</>
                              }
                            </p>
                          )}
                          {touched.confirmPassword && fieldErrors.confirmPassword && (
                            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-red-600">
                              <AlertCircle className="h-3 w-3" />{fieldErrors.confirmPassword}
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                </div>
              )}

              {stepIndex === 2 && (
                <div className={`${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  {/* Step heading, same shape as step 1. */}
                  <div className="mb-7">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 2 of 2</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Review your details</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">Check everything once. You can still go back and change it.</p>
                  </div>

                  <div className="mx-auto max-w-2xl space-y-3">
                    {/* Name card */}
                    <div className="flex flex-col gap-3 rounded-xl border border-solid border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[#02665e]/[0.08]">
                          <User className="h-3.5 w-3.5 text-[#02665e]" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Full name</p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">{name || <span className="italic text-slate-400">Not provided</span>}</p>
                        </div>
                      </div>
                      <button type="button" onClick={() => setStepIndex(1)} className="w-full cursor-pointer rounded-lg border border-solid border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#02665e] transition-colors hover:border-[#02665e]/30 hover:bg-[#02665e]/5 sm:w-auto">
                        Edit
                      </button>
                    </div>

                    {/* Email card */}
                    <div className="flex flex-col gap-3 rounded-xl border border-solid border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[#02665e]/[0.08]">
                          <Mail className="h-3.5 w-3.5 text-[#02665e]" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Email address</p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">{email || <span className="italic text-slate-400">Not provided</span>}</p>
                        </div>
                      </div>
                      <button type="button" onClick={() => setStepIndex(1)} className="w-full cursor-pointer rounded-lg border border-solid border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#02665e] transition-colors hover:border-[#02665e]/30 hover:bg-[#02665e]/5 sm:w-auto">
                        Edit
                      </button>
                    </div>

                    {needsPasswordSetup && (
                      <div className="flex flex-col gap-3 rounded-xl border border-solid border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[#02665e]/[0.08]">
                            <Lock className="h-3.5 w-3.5 text-[#02665e]" />
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Password</p>
                            <p className="mt-0.5 text-sm font-semibold text-slate-900">{password ? '••••••••' : <span className="italic text-slate-400">Not set</span>}</p>
                          </div>
                        </div>
                        <button type="button" onClick={() => setStepIndex(1)} className="w-full cursor-pointer rounded-lg border border-solid border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#02665e] transition-colors hover:border-[#02665e]/30 hover:bg-[#02665e]/5 sm:w-auto">
                          Edit
                        </button>
                      </div>
                    )}

                    {/* Ready banner */}
                    <div className="mt-2 flex items-start gap-3 rounded-xl border border-solid border-[#02665e]/15 bg-[#02665e]/[0.04] px-4 py-3">
                      <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-[#02665e]" />
                      <p className="text-xs font-medium text-slate-700">Everything looks good. Hit <span className="font-bold text-[#02665e]">Save &amp; continue</span> to finish setting up your profile.</p>
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-col gap-3 border-0 border-t border-solid border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  {stepIndex > 1 && (
                    <button
                      type="button"
                      onClick={() => setStepIndex(i => Math.max(1, i-1))}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-solid border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 sm:w-auto"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Back
                    </button>
                  )}
                  <Link
                    href="/public"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-500 transition-all hover:text-[#02665e] hover:bg-[#02665e]/5 no-underline sm:w-auto"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
                    Return to public site
                  </Link>
                </div>
                <div className="w-full sm:w-auto">
                  {stepIndex < 2 ? (
                    <button
                      type="button"
                      onClick={handleNext}
                      // Always pressable: handleNext shows what is missing and focuses it.
                      disabled={checkingAccountPhone}
                      className={`flex w-full items-center justify-center gap-2 rounded-lg border-0 px-6 py-2.5 text-sm font-semibold transition-colors sm:w-auto ${
                        !checkingAccountPhone
                          ? 'cursor-pointer bg-[#02665e] text-white hover:bg-[#014e47]'
                          : 'cursor-not-allowed bg-slate-100 text-slate-400'
                      }`}
                    >
                      {checkingAccountPhone ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Checking details...
                        </>
                      ) : (
                        <>
                          Next
                          <ChevronRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={loading || !isStepValid()}
                      className={`flex w-full items-center justify-center gap-2 rounded-lg border-0 px-6 py-2.5 text-sm font-semibold transition-colors sm:w-auto ${
                        loading || !isStepValid()
                          ? 'cursor-not-allowed bg-slate-100 text-slate-400'
                          : 'cursor-pointer bg-[#02665e] text-white hover:bg-[#014e47]'
                      }`}
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Save &amp; continue
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
              </div>

            </form>
          ) : (
            <form onSubmit={submitProfile} className="mx-auto w-full max-w-2xl space-y-6">
              {/* Step contents with small animation */}
              {stepIndex === 1 && (
                <div className={`space-y-5 rounded-lg border border-solid border-slate-200 bg-white p-5 sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 ${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  <div className="pb-3">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 1 of 4</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Personal details</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">As shown on your ID.</p>
                  </div>

                  <div className="ob-stagger grid gap-x-5 gap-y-5 md:grid-cols-2">
                  <div className="min-w-0 md:col-span-2">
                      <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                        Full name
                        <span className="text-red-500">*</span>
                        <FieldBadge fk="name" />
                      </label>
                      <input 
                        ref={nameRef} 
                        value={name} 
                        disabled={isApproved('name')}
                        onChange={e => setName(e.target.value)} 
                        onBlur={() => { if (!String(name ?? '').trim()) return; setTouched(prev => ({ ...prev, name: true })); setFieldErrors(prev => ({ ...prev, name: validateField('name') })); }} 
                        className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 ${fieldBorderClass('name', Boolean(touched.name && fieldErrors.name))} bg-white text-sm`}
                        placeholder="Enter your full name"
                      />
                      {touched.name && fieldErrors.name && (
                        <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                          <AlertCircle className="w-3 h-3" />
                          {fieldErrors.name}
                        </div>
                      )}
                    </div>


                  <div>
                      <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                        Email
                        <span className="text-red-500">*</span>
                        <FieldBadge fk="email" />
                        {accountEmailLocked && (
                          <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-[#02665e]">
                            <Lock className="h-3 w-3" />
                            Verified
                          </span>
                        )}
                      </label>
                      <input 
                        ref={emailRef} 
                        type="email" 
                        value={email} 
                        disabled={isApproved('email') || accountEmailLocked}
                        onChange={(event) => {
                          if (!accountEmailLocked) {
                            setEmail(event.target.value);
                            setFieldErrors(prev => ({ ...prev, email: '' }));
                            setError(null);
                          }
                        }}
                        onBlur={() => { if (!String(email ?? '').trim()) return; setTouched(prev => ({ ...prev, email: true })); setFieldErrors(prev => ({ ...prev, email: validateField('email') })); }} 
                        className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 ${
                          accountEmailLocked
                            ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-600'
                            : `${fieldBorderClass('email', Boolean(touched.email && fieldErrors.email))} bg-white`
                        } text-sm`}
                        placeholder="you@example.com"
                      />
                      {touched.email && fieldErrors.email && (
                        <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                          <AlertCircle className="w-3 h-3" />
                          {fieldErrors.email}
                        </div>
                      )}
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                      Phone number
                      <span className="text-red-500">*</span>
                      {accountPhoneLocked && (
                        <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-[#02665e]">
                          <Lock className="h-3 w-3" />
                          Verified
                        </span>
                      )}
                    </label>
                    {accountPhoneLocked ? (
                      <input
                        ref={accountPhoneRef}
                        type="tel"
                        value={accountPhone}
                        readOnly
                        aria-readonly
                        className="box-border h-11 w-full cursor-not-allowed rounded-md border border-solid border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-600 outline-none"
                      />
                    ) : (
                      <div
                        className={`flex h-11 min-w-0 items-stretch rounded-md border border-solid bg-white transition ${
                          touched.accountPhone && fieldErrors.accountPhone
                            ? 'border-red-300 focus-within:border-red-500 focus-within:ring-2 focus-within:ring-red-100'
                            : 'border-slate-200 hover:border-slate-300 focus-within:border-[#02665e] focus-within:ring-2 focus-within:ring-[#02665e]/10'
                        }`}
                      >
                        <CountryCodePicker value={accountCountryCode} onChange={changeAccountCountryCode} embedded />
                        <span className="my-2.5 w-px flex-shrink-0 bg-slate-200" aria-hidden />
                        <input
                          ref={accountPhoneRef}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          value={accountPhoneNational}
                          onChange={(event) => changeAccountPhone(event.target.value)}
                          onBlur={() => {
                            if (!accountPhone.trim()) return;
                            setTouched(prev => ({ ...prev, accountPhone: true }));
                            setFieldErrors(prev => ({ ...prev, accountPhone: validateField('accountPhone') }));
                          }}
                          placeholder={getPhonePlaceholder(accountCountryCode)}
                          className="box-border h-full min-w-0 flex-1 rounded-r-lg border-0 bg-transparent px-3 text-sm text-slate-700 outline-none placeholder:text-slate-400"
                        />
                      </div>
                    )}
                    {touched.accountPhone && fieldErrors.accountPhone ? (
                      <div className="mt-2 flex items-start gap-2 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-xs text-red-700">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none text-red-500" />
                        <span>{fieldErrors.accountPhone}</span>
                      </div>
                    ) : null}
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                      Date of birth
                      <span className="text-red-500">*</span>
                      <FieldBadge fk="dateOfBirth" />
                    </label>
                    <div className={isApproved('dateOfBirth') ? 'pointer-events-none opacity-70' : ''} aria-disabled={isApproved('dateOfBirth') || undefined}>
                    <DatePickerField
                      label="Date of birth"
                      value={dateOfBirth}
                      onChangeAction={(nextIso) => {
                        setDateOfBirth(String(nextIso).split('T')[0]);
                        setTouched((prev) => ({ ...prev, dateOfBirth: true }));
                        setFieldErrors((prev) => ({ ...prev, dateOfBirth: '' }));
                      }}
                      max={todayIso()}
                      allowPast={true}
                      twoMonths={false}
                      widthClassName="w-full !h-11 !rounded-md !shadow-none border-solid !border-slate-200 hover:!border-slate-300"
                      size="sm"
                    />
                    </div>
                    {touched.dateOfBirth && fieldErrors.dateOfBirth && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                        <AlertCircle className="w-3 h-3" />
                        {fieldErrors.dateOfBirth}
                      </div>
                    )}
                  </div>

                  <div className="contents">
                    <div>
                        <label htmlFor="gender-select" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                          Gender <span className="text-red-500">*</span>
                          <FieldBadge fk="gender" />
                        </label>
                        <div className="relative">
                          <select
                            id="gender-select"
                            value={gender}
                            required
                            aria-required="true"
                            aria-invalid={touched.gender && fieldErrors.gender ? true : undefined}
                            disabled={isApproved('gender')}
                            onChange={e => { setGender(e.target.value); setFieldErrors(prev => ({ ...prev, gender: '' })); }}
                            className={`onboard-select ${gender ? 'text-slate-900' : 'text-slate-400'} [&>option]:text-slate-900 box-border h-11 w-full px-3.5 pr-10 border border-solid rounded-md bg-white focus:outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10 transition-all duration-200 cursor-pointer text-sm ${isApproved('gender') || kycFieldApprovals.gender === 'flagged' ? fieldBorderClass('gender', false) : touched.gender && fieldErrors.gender ? 'border-red-300' : 'border-slate-200'}`}
                          >
                            <option value="">Select gender</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                        {touched.gender && fieldErrors.gender && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                            <AlertCircle className="w-3 h-3" />
                            {fieldErrors.gender}
                          </div>
                        )}
                    </div>

                    <div>
                        <label htmlFor="nationality-select" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                          Nationality <span className="text-red-500">*</span>
                          <FieldBadge fk="nationality" />
                        </label>
                        <div className="relative">
                          <select
                            id="nationality-select"
                            value={nationality}
                            required
                            aria-required="true"
                            aria-invalid={touched.nationality && fieldErrors.nationality ? true : undefined}
                            disabled={isApproved('nationality')}
                            onChange={e => { setNationality(e.target.value); setFieldErrors(prev => ({ ...prev, nationality: '' })); }}
                            className={`onboard-select ${nationality ? 'text-slate-900' : 'text-slate-400'} [&>option]:text-slate-900 box-border h-11 w-full px-3.5 pr-10 border border-solid rounded-md bg-white focus:outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10 transition-all duration-200 cursor-pointer text-sm ${isApproved('nationality') || kycFieldApprovals.nationality === 'flagged' ? fieldBorderClass('nationality', false) : touched.nationality && fieldErrors.nationality ? 'border-red-300' : 'border-slate-200'}`}
                          >
                        <option value="">Select nationality</option>
                        <option value="Tanzanian">Tanzanian</option>
                        <option value="Kenyan">Kenyan</option>
                        <option value="Ugandan">Ugandan</option>
                        <option value="Rwandese">Rwandese</option>
                        <option value="Burundian">Burundian</option>
                        <option value="Other">Other</option>
                      </select>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                        {touched.nationality && fieldErrors.nationality && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                            <AlertCircle className="w-3 h-3" />
                            {fieldErrors.nationality}
                          </div>
                        )}
                    </div>

                    <div>
                        <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                          NIN
                          <FieldBadge fk="nin" />
                        </label>
                        <input 
                          value={nin} 
                          disabled={isApproved('nin')}
                          onChange={e => setNin(e.target.value)} 
                          className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 ${fieldBorderClass('nin', false)} bg-white text-sm`}
                          placeholder="National ID number"
                        />
                      </div>
                    </div>

                  {needsPasswordSetup && (
                    <>
                      <div className="flex items-center gap-3 md:col-span-2 md:mt-2">
                        <span className="text-[13px] font-semibold text-slate-900">Sign-in</span>
                        <span className="h-px flex-1 bg-slate-200" aria-hidden />
                      </div>
                      <div>
                        <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                          Password
                          <span className="text-red-500">*</span>
                        </label>
                        {passwordPolicyStatus !== 'ready' && (
                          <p className="mb-2 text-[11px] text-amber-700">
                            {passwordPolicyStatus === 'loading' ? 'Loading password requirements…' : 'Password requirements could not be loaded.'}
                            {passwordPolicyStatus === 'error' && <button type="button" onClick={retryPolicy} className="ml-1 border-0 bg-transparent p-0 font-semibold underline">Retry</button>}
                          </p>
                        )}
                        <input
                          ref={passwordRef}
                          type="password"
                          value={password}
                          onChange={e => setPassword(e.target.value)}
                          maxLength={passwordPolicy.maxLength}
                          disabled={!passwordPolicyReady}
                          onBlur={() => { if (!String(password ?? '').trim()) return; setTouched(prev => ({ ...prev, password: true })); setFieldErrors(prev => ({ ...prev, password: validateField('password') })); }}
                          className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 ${
                            touched.password && fieldErrors.password
                              ? 'border-red-300 focus:border-red-500 focus:ring-2 focus:ring-red-100'
                              : 'border-slate-200 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10'
                          } bg-white text-sm`}
                          placeholder="Create a password"
                        />
                        {touched.password && fieldErrors.password && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                            <AlertCircle className="w-3 h-3" />
                            {fieldErrors.password}
                          </div>
                        )}

                        {passwordPolicyReady && password.trim().length > 0 && (() => {
                          const s = computePasswordStrength(password);
                          const checks = s.requirements;
                          const label = s.strength === 'strong' ? 'Strong' : s.strength === 'medium' ? 'Medium' : 'Weak';
                          const barWidth = s.strength === 'strong' ? 'w-full' : s.strength === 'medium' ? 'w-2/3' : 'w-1/3';
                          const barColor = s.strength === 'strong' ? 'bg-emerald-500' : s.strength === 'medium' ? 'bg-amber-400' : 'bg-red-500';
                          const labelColor = s.strength === 'strong' ? 'text-emerald-600' : s.strength === 'medium' ? 'text-amber-500' : 'text-red-500';
                          return (
                            <div className="mt-2 rounded-lg border border-solid border-slate-200 bg-slate-50/60 p-3">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-semibold text-slate-700">Password strength</span>
                                <span className={`text-xs font-bold ${labelColor}`}>{label}</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden mb-3">
                                <div className={`h-full ${barWidth} ${barColor} rounded-full transition-all duration-500`} />
                              </div>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                                {checks.map((c) => (
                                  <div key={c.label} className="flex items-center gap-1.5">
                                    <div className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full transition-colors ${
                                      c.pass ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-300'
                                    }`}>
                                      {c.pass
                                        ? <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                        : <span className="text-[9px] font-black leading-none">×</span>
                                      }
                                    </div>
                                    <span className={`text-[11px] leading-tight ${
                                      c.pass ? 'text-emerald-700 font-medium' : 'text-slate-400'
                                    }`}>{c.label}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div>
                        <label className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                          Confirm password
                          <span className="text-red-500">*</span>
                        </label>
                        <input
                          ref={confirmPasswordRef}
                          type="password"
                          value={confirmPassword}
                          onChange={e => setConfirmPassword(e.target.value)}
                          maxLength={passwordPolicy.maxLength}
                          disabled={!passwordPolicyReady}
                          onBlur={() => { if (!String(confirmPassword ?? '').trim()) return; setTouched(prev => ({ ...prev, confirmPassword: true })); setFieldErrors(prev => ({ ...prev, confirmPassword: validateField('confirmPassword') })); }}
                          className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 ${
                            touched.confirmPassword && fieldErrors.confirmPassword
                              ? 'border-red-300 focus:border-red-500 focus:ring-2 focus:ring-red-100'
                              : 'border-slate-200 focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10'
                          } bg-white text-sm`}
                          placeholder="Re-enter your password"
                        />
                        {confirmPassword.length > 0 && (
                          <p className={`mt-1.5 flex items-center gap-1 text-[11px] font-medium ${
                            confirmPassword === password ? 'text-emerald-600' : 'text-red-500'
                          }`}>
                            {confirmPassword === password
                              ? <><Check className="h-3 w-3" strokeWidth={3} /> Passwords match</>
                              : <><X className="h-3 w-3" strokeWidth={3} /> Passwords don&apos;t match</>
                            }
                          </p>
                        )}
                        {touched.confirmPassword && fieldErrors.confirmPassword && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                            <AlertCircle className="w-3 h-3" />
                            {fieldErrors.confirmPassword}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                  </div>
                </div>
              )}

              {stepIndex === 2 && (
                <div className={`space-y-5 rounded-lg border border-solid border-slate-200 bg-white p-5 sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 ${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  <div className="pb-3">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 2 of 4</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Driving details</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">Your vehicle and where you drive.</p>
                  </div>

                  <div className="ob-stagger grid gap-x-5 gap-y-5 md:grid-cols-2">
                    {/* Licence and plate side by side: the two numbers on the driver's papers. */}
                    <div className="min-w-0">
                      <label htmlFor="driver-licence" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                        Licence number
                        <span className="text-red-500">*</span>
                        <FieldBadge fk="licenseNumber" />
                      </label>
                      <input
                        id="driver-licence"
                        ref={licenseRef}
                        value={licenseNumber}
                        disabled={isApproved('licenseNumber')}
                        onChange={e => setLicenseNumber(e.target.value)}
                        onBlur={() => { if (!String(licenseNumber ?? '').trim()) return; setTouched(prev => ({ ...prev, licenseNumber: true })); setFieldErrors(prev => ({ ...prev, licenseNumber: validateField('licenseNumber') })); }}
                        className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 text-sm ${fieldBorderClass('licenseNumber', Boolean(touched.licenseNumber && fieldErrors.licenseNumber))} bg-white`}
                        placeholder="As printed on your licence"
                        autoComplete="off"
                      />
                      {touched.licenseNumber && fieldErrors.licenseNumber && (
                        <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                          <AlertCircle className="w-3 h-3" />
                          {fieldErrors.licenseNumber}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="driver-plate" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                        Plate number
                        <span className="text-red-500">*</span>
                        <FieldBadge fk="plateNumber" />
                      </label>
                      <input
                        id="driver-plate"
                        ref={plateRef}
                        value={plateNumber}
                        disabled={isApproved('plateNumber')}
                        onChange={e => setPlateNumber(e.target.value.toUpperCase())}
                        onBlur={() => { if (!String(plateNumber ?? '').trim()) return; setTouched(prev => ({ ...prev, plateNumber: true })); setFieldErrors(prev => ({ ...prev, plateNumber: validateField('plateNumber') })); }}
                        className={`box-border h-11 w-full px-3.5 border border-solid rounded-md transition-all duration-200 text-sm font-medium uppercase tracking-wide placeholder:font-normal placeholder:normal-case placeholder:tracking-normal ${fieldBorderClass('plateNumber', Boolean(touched.plateNumber && fieldErrors.plateNumber))} bg-white`}
                        placeholder="e.g. T 123 ABC"
                        autoComplete="off"
                      />
                      {touched.plateNumber && fieldErrors.plateNumber && (
                        <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                          <AlertCircle className="w-3 h-3" />
                          {fieldErrors.plateNumber}
                        </div>
                      )}
                    </div>

                    {/* Vehicle type: three cards, each says what it is. */}
                    <div className="min-w-0 md:col-span-2">
                      <p id="driver-vehicle-label" className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-slate-700">
                        Type of vehicle
                        <span className="text-red-500">*</span>
                        <FieldBadge fk="vehicleType" />
                      </p>
                      <div
                        ref={vehicleTypeRef}
                        tabIndex={-1}
                        role="radiogroup"
                        aria-labelledby="driver-vehicle-label"
                        className={`grid grid-cols-3 gap-2.5 outline-none ${isApproved('vehicleType') ? 'pointer-events-none opacity-70' : ''}`}
                      >
                        {[
                          { label: 'Bajaji', sub: 'Three-wheeler', icon: Car },
                          { label: 'Bodaboda', sub: 'Motorbike', icon: Icons.Bike },
                          { label: 'Vehicle', sub: 'Car or van', icon: Truck },
                        ].map(({ label, sub, icon: Icon }) => {
                          const on = vehicleType === label;
                          return (
                            <label
                              key={label}
                              className={`relative flex min-w-0 cursor-pointer flex-col items-start gap-2 rounded-lg border border-solid px-3 py-3 transition-all duration-200 focus-within:ring-4 focus-within:ring-[#02665e]/15 ${
                                on
                                  ? 'border-[#02665e] bg-[#02665e]/[0.05] shadow-[0_6px_16px_-10px_rgba(2,102,94,0.55)]'
                                  : touched.vehicleType && fieldErrors.vehicleType
                                    ? 'border-red-300 bg-white'
                                    : 'border-slate-200 bg-white hover:-translate-y-px hover:border-slate-300 hover:shadow-sm'
                              }`}
                            >
                              <input
                                type="radio"
                                name="vehicleType"
                                checked={on}
                                onChange={() => { setVehicleType(label); if (label !== 'Vehicle') setIsVipDriver(false); setTouched(prev => ({ ...prev, vehicleType: true })); setFieldErrors(prev => ({ ...prev, vehicleType: '' })); }}
                                className="sr-only"
                              />
                              <span
                                aria-hidden
                                className={`absolute right-2.5 top-2.5 inline-flex h-4 w-4 items-center justify-center rounded-full transition-colors ${on ? 'bg-[#02665e] text-white' : 'border border-solid border-slate-300 bg-white'}`}
                              >
                                {on ? <Check className="h-2.5 w-2.5" strokeWidth={3.5} /> : null}
                              </span>
                              <span className={`inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors ${on ? 'bg-[#02665e] text-white' : 'bg-[#02665e]/[0.08] text-[#02665e]'}`}>
                                <Icon className="h-[18px] w-[18px]" />
                              </span>
                              <span className="min-w-0 max-w-full">
                                <span className={`block truncate text-[13.5px] font-semibold ${on ? 'text-[#02665e]' : 'text-slate-900'}`}>{label}</span>
                                <span className="mt-0.5 block truncate text-[11.5px] text-slate-500">{sub}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {touched.vehicleType && fieldErrors.vehicleType && (
                        <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                          <AlertCircle className="w-3 h-3" />
                          {fieldErrors.vehicleType}
                        </div>
                      )}
                    </div>

                    {/* Operating area: region, then district, then ward. */}
                    <div className="min-w-0 md:col-span-2 md:mt-2">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center text-[13px] font-semibold text-slate-900">
                          Operating area <span className="ml-1 text-red-500">*</span>
                          {areaLocked
                            ? <FieldBadge fk="region" />
                            : ['region', 'district', 'operationArea'].some((k) => kycFieldApprovals[k] === 'flagged')
                              ? <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700"><AlertTriangle className="h-2.5 w-2.5" /> Update required</span>
                              : null}
                        </span>
                        <span className="h-px flex-1 bg-slate-200" aria-hidden />
                      </div>
                      <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-slate-500">
                        <MapPin className="mt-px h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                        Where you usually park and pick up. We use it to send you nearby trips.
                      </p>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {/* Region */}
                        <div className="min-w-0">
                          <label htmlFor="driver-region" className="mb-1.5 block text-[13px] font-medium text-slate-700">Region</label>
                          <div className="relative">
                            <select
                              id="driver-region"
                              ref={regionRef}
                              value={driverRegion}
                              disabled={areaLocked}
                              onChange={e => { setDriverRegion(e.target.value); setDriverDistrict(''); setOperationArea(''); setTouched(prev => ({ ...prev, driverRegion: true })); setFieldErrors(prev => ({ ...prev, driverRegion: '', driverDistrict: '', operationArea: '' })); }}
                              onBlur={() => { if (!driverRegion) return; setTouched(prev => ({ ...prev, driverRegion: true })); setFieldErrors(prev => ({ ...prev, driverRegion: validateField('driverRegion') })); }}
                              className={`onboard-select ${driverRegion ? 'text-slate-900' : 'text-slate-400'} [&>option]:text-slate-900 box-border h-11 w-full px-3.5 pr-10 border border-solid rounded-md bg-white text-sm focus:outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10 transition-all duration-200 cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-50 ${touched.driverRegion && fieldErrors.driverRegion ? 'border-red-300 focus:border-red-500 focus:ring-red-100' : 'border-slate-200'}`}
                            >
                              <option value="">Select region</option>
                              {REGIONS.sort((a, b) => a.name.localeCompare(b.name)).map(r => (
                                <option key={r.id} value={r.name}>{r.name.charAt(0) + r.name.slice(1).toLowerCase()}</option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          </div>
                          {touched.driverRegion && fieldErrors.driverRegion && (
                            <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                              <AlertCircle className="w-3 h-3" />
                              {fieldErrors.driverRegion}
                            </div>
                          )}
                        </div>
                        {/* District */}
                        <div className="min-w-0">
                          <label htmlFor="driver-district" className="mb-1.5 block text-[13px] font-medium text-slate-700">District</label>
                          <div className="relative">
                            <select
                              id="driver-district"
                              ref={districtRef}
                              value={driverDistrict}
                              onChange={e => { setDriverDistrict(e.target.value); setOperationArea(''); setTouched(prev => ({ ...prev, driverDistrict: true })); setFieldErrors(prev => ({ ...prev, driverDistrict: '', operationArea: '' })); }}
                              onBlur={() => { if (!driverDistrict) return; setTouched(prev => ({ ...prev, driverDistrict: true })); setFieldErrors(prev => ({ ...prev, driverDistrict: validateField('driverDistrict') })); }}
                              disabled={!driverRegion || areaLocked}
                              className={`onboard-select ${driverDistrict ? 'text-slate-900' : 'text-slate-400'} [&>option]:text-slate-900 box-border h-11 w-full px-3.5 pr-10 border border-solid rounded-md bg-white text-sm focus:outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10 transition-all duration-200 cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${touched.driverDistrict && fieldErrors.driverDistrict ? 'border-red-300 focus:border-red-500 focus:ring-red-100' : 'border-slate-200'}`}
                            >
                              <option value="">{driverRegion ? 'Select district' : 'Pick a region first'}</option>
                              {driverRegion && (() => {
                                const region = REGIONS.find(r => r.name === driverRegion);
                                return (region?.districts ?? []).map((d: string) => (
                                  <option key={d} value={d}>{d.charAt(0) + d.slice(1).toLowerCase()}</option>
                                ));
                              })()}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          </div>
                          {touched.driverDistrict && fieldErrors.driverDistrict && (
                            <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                              <AlertCircle className="w-3 h-3" />
                              {fieldErrors.driverDistrict}
                            </div>
                          )}
                        </div>
                        {/* Ward */}
                        <div className="min-w-0">
                          <label htmlFor="driver-ward" className="mb-1.5 block text-[13px] font-medium text-slate-700">Ward or area</label>
                          <div className="relative">
                            <select
                              id="driver-ward"
                              ref={operationAreaRef}
                              value={operationArea}
                              onChange={e => { setOperationArea(e.target.value); setTouched(prev => ({ ...prev, operationArea: true })); setFieldErrors(prev => ({ ...prev, operationArea: '' })); }}
                              onBlur={() => { if (!operationArea) return; setTouched(prev => ({ ...prev, operationArea: true })); setFieldErrors(prev => ({ ...prev, operationArea: validateField('operationArea') })); }}
                              disabled={!driverDistrict || areaLocked}
                              className={`onboard-select ${operationArea ? 'text-slate-900' : 'text-slate-400'} [&>option]:text-slate-900 box-border h-11 w-full px-3.5 pr-10 border border-solid rounded-md bg-white text-sm focus:outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/10 transition-all duration-200 cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${touched.operationArea && fieldErrors.operationArea ? 'border-red-300 focus:border-red-500 focus:ring-red-100' : 'border-slate-200'}`}
                            >
                              <option value="">{driverDistrict ? 'Select ward' : 'Pick a district first'}</option>
                              {driverRegion && driverDistrict && (() => {
                                const rSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                                const rd = REGIONS_FULL_DATA.find((r: any) => rSlug(r.name) === rSlug(driverRegion));
                                const dist = rd?.districts?.find((d: any) => d.name?.toUpperCase() === driverDistrict?.toUpperCase());
                                return (dist?.wards ?? []).map((w: any) => (
                                  <option key={w.name} value={w.name}>{w.name.charAt(0) + w.name.slice(1).toLowerCase()}</option>
                                ));
                              })()}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                          </div>
                          {touched.operationArea && fieldErrors.operationArea && (
                            <div className="mt-1.5 flex items-center gap-1 text-[11.5px] text-red-600">
                              <AlertCircle className="w-3 h-3" />
                              {fieldErrors.operationArea}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* VIP class: cars and vans only, reviewed by the team before it counts. */}
                    {vehicleType === 'Vehicle' && (
                    <label className={`ob-in-r min-w-0 md:col-span-2 md:mt-2 flex items-center gap-3.5 rounded-lg border border-solid px-4 py-3.5 transition-colors ${
                      isApproved('vehicleType') ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
                    } ${
                      isVipDriver ? 'border-amber-300 bg-amber-50/70' : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}>
                      <span className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md ${isVipDriver ? 'bg-amber-400 text-amber-950' : 'bg-amber-50 text-amber-600'}`}>
                        <Star className={`h-[18px] w-[18px] ${isVipDriver ? 'fill-amber-950' : ''}`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-semibold text-slate-900">VIP class vehicle</span>
                        <span className="mt-0.5 block text-[12px] leading-snug text-slate-500">Eligible for premium and first-class requests once our team confirms it.</span>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={isVipDriver}
                        disabled={isApproved('vehicleType')}
                        onChange={e => setIsVipDriver(e.target.checked)}
                        className="sr-only"
                      />
                      <span aria-hidden className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${isVipDriver ? 'bg-amber-500' : 'bg-slate-300'}`}>
                        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${isVipDriver ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
                      </span>
                    </label>
                    )}
                  </div>
                </div>
              )}

              {stepIndex === 3 && (
                <div className={`space-y-5 rounded-lg border border-solid border-slate-200 bg-white p-5 sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 ${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  <div className="pb-3">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 3 of 4</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Verification documents</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">Clear photos or scans, up to 5MB each.</p>
                  </div>

                  {(() => {
                    // One compact list: each document is a row with its status and one action.
                    const docs = [
                      { key: 'drivingLicense', type: 'DRIVER_LICENSE', inputId: 'license-upload', title: 'Driving licence', Icon: CreditCard, file: licenseFile, setFile: setLicenseFile, flagNote: 'The image may be blurry or incomplete. Upload a clear, full copy.' },
                      { key: 'nationalId', type: 'NATIONAL_ID', inputId: 'id-upload', title: 'National ID', Icon: UserCircle, file: idFile, setFile: setIdFile, flagNote: 'It may be expired, unclear or not matching our records. Upload a valid copy.' },
                      { key: 'latra', type: 'VEHICLE_REGISTRATION', inputId: 'latra-upload', title: 'LATRA certificate', Icon: FileText, file: latraFile, setFile: setLatraFile, flagNote: 'It may be missing, expired or unreadable. Upload a valid, in-date copy.' },
                      { key: 'insurance', type: 'INSURANCE', inputId: 'insurance-upload', title: 'Insurance certificate', Icon: Shield, file: insuranceFile, setFile: setInsuranceFile, flagNote: 'It may be expired, unclear or the wrong document. Upload a current copy.' },
                    ] as const;
                    const doneCount = docs.filter((d) => Boolean(d.file || getSavedDriverDoc(d.type)?.url)).length;
                    const anyFlagged = docs.some((d) => kycFieldApprovals[d.key] === 'flagged');
                    return (
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
                            {docs.map((d, i) => (
                              <span key={d.key} className={`h-1 rounded-full ${i < doneCount ? 'bg-[#02665e]' : 'bg-slate-200'}`} />
                            ))}
                          </div>
                          <span className="flex-shrink-0 text-[12px] font-semibold tabular-nums text-slate-600">{doneCount} of {docs.length} uploaded</span>
                        </div>

                        {anyFlagged && (
                          <p className="flex items-start gap-2 rounded-md border border-solid border-amber-200 bg-amber-50 px-3 py-2.5 text-[12.5px] leading-snug text-amber-900">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-amber-600" aria-hidden />
                            Our team flagged the documents marked below. Upload genuine, readable copies to continue.
                          </p>
                        )}

                        <ul className="ob-stagger m-0 list-none divide-y divide-slate-100 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white p-0">
                          {docs.map(({ key, type, inputId, title, Icon, file, setFile, flagNote }) => {
                            const saved = getSavedDriverDoc(type)?.url;
                            const has = Boolean(file || saved);
                            const flagged = kycFieldApprovals[key] === 'flagged';
                            return (
                              <li key={key} className={`px-3.5 py-3 sm:px-4 ${flagged ? 'bg-amber-50/50' : ''}`}>
                                <div className="flex items-center gap-3">
                                  <span className={`relative inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md ${
                                    flagged ? 'bg-amber-100 text-amber-700' : has ? 'bg-[#02665e] text-white' : 'bg-[#02665e]/[0.08] text-[#02665e]'
                                  }`}>
                                    {has && !flagged ? <Check className="h-4 w-4" strokeWidth={3} /> : <Icon className="h-[18px] w-[18px]" />}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-900">
                                      {title}
                                      <span className="text-red-500">*</span>
                                      <FieldBadge fk={key} />
                                    </p>
                                    <p className={`mt-0.5 truncate text-[12px] ${has && !flagged ? 'font-medium text-emerald-700' : 'text-slate-500'}`}>
                                      {has ? (getDocumentDisplayName(type, file) || 'Uploaded') : 'JPG, PNG or PDF'}
                                    </p>
                                  </div>
                                  <div className="flex flex-shrink-0 items-center gap-1.5">
                                    {!isApproved(key) && (
                                    <label
                                      htmlFor={inputId}
                                      className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-colors ${
                                        has && !flagged
                                          ? 'border border-solid border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                                          : 'bg-[#02665e] text-white hover:bg-[#014e47]'
                                      }`}
                                    >
                                      <Upload className="h-3.5 w-3.5" aria-hidden />
                                      {has ? 'Replace' : 'Upload'}
                                      <input
                                        id={inputId}
                                        type="file"
                                        accept="image/*,.pdf"
                                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                                        className="hidden"
                                      />
                                    </label>
                                    )}
                                    {file ? (
                                      <button
                                        type="button"
                                        onClick={() => setFile(null)}
                                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                                        aria-label={`Remove ${title.toLowerCase()}`}
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                    ) : null}
                                  </div>
                                </div>

                                {flagged && (
                                  <p className="m-0 mt-2 pl-12 text-[12px] leading-snug text-amber-800">
                                    <span className="font-semibold">Update required.</span> {flagNote}
                                  </p>
                                )}

                                {key === 'drivingLicense' && (
                                  <div className="mt-3 pl-12">
                                    <label className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-slate-700">
                                      Licence expiry date
                                      <span className="text-red-500">*</span>
                                    </label>
                                    <div className={`max-w-[16rem] ${isApproved('drivingLicense') ? 'pointer-events-none opacity-70' : ''}`} aria-disabled={isApproved('drivingLicense') || undefined}>
                                      <DatePickerField
                                        label="Licence expiry date"
                                        value={licenseExpiresOn}
                                        onChangeAction={(nextIso) => setLicenseExpiresOn(String(nextIso).split('T')[0])}
                                        min={todayIso()}
                                        allowPast={false}
                                        twoMonths={false}
                                        widthClassName="w-full !h-11 !rounded-md !shadow-none border-solid !border-slate-200 hover:!border-slate-300"
                                        size="sm"
                                      />
                                    </div>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })()}
                </div>
              )}

              {stepIndex === 4 && (
                <div className={`space-y-5 rounded-lg border border-solid border-slate-200 bg-white p-5 sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 ${stepDir > 0 ? 'ob-in-r' : 'ob-in-l'}`}>
                  <div className="pb-3">
                    <p className="text-[12px] font-semibold text-[#02665e]">Step 4 of 4</p>
                    <h2 className="mt-1 text-[24px] font-bold leading-tight tracking-tight text-slate-950">Review your details</h2>
                    <p className="mt-1.5 text-[13.5px] text-slate-500">Check each section, then submit.</p>
                  </div>

                  {(() => {
                    // Review: a checklist, one row per section, each expands to show its details.
                    const fmtDate = (iso?: string | null) => {
                      if (!iso) return '';
                      const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
                      return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                    };
                    const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
                    const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
                    const displayName = titleCase(name.trim());
                    const licenceExpiry = String(licenseExpiresOn || getSavedDriverDoc('DRIVER_LICENSE')?.metadata?.expiresOn || '');
                    const area = [driverRegion, driverDistrict, operationArea].filter(Boolean).map((s) => titleCase(String(s))).join(', ');
                    const vehicleLabel = vehicleType === 'Vehicle' ? 'Car or van' : vehicleType;

                    type Cell = { label: string; value: string; required?: boolean };
                    const docs = [
                      { label: 'Driving licence', ok: Boolean(licenseFile || getSavedDriverDoc('DRIVER_LICENSE')?.url) },
                      { label: 'National ID', ok: Boolean(idFile || getSavedDriverDoc('NATIONAL_ID')?.url) },
                      { label: 'LATRA certificate', ok: Boolean(latraFile || getSavedDriverDoc('VEHICLE_REGISTRATION')?.url) },
                      { label: 'Insurance', ok: Boolean(insuranceFile || getSavedDriverDoc('INSURANCE')?.url) },
                    ];
                    const sections: { step: number; title: string; cells: Cell[]; summary: string }[] = [
                      {
                        step: 1,
                        title: 'Personal details',
                        summary: [displayName, cap(gender), nationality].filter(Boolean).join(', '),
                        cells: [
                          { label: 'Full name', value: displayName, required: true },
                          { label: 'Email', value: email, required: true },
                          { label: 'Phone', value: accountPhone, required: true },
                          { label: 'Date of birth', value: fmtDate(dateOfBirth), required: true },
                          { label: 'Gender', value: cap(gender), required: true },
                          { label: 'Nationality', value: nationality, required: true },
                          { label: 'NIN', value: nin },
                        ],
                      },
                      {
                        step: 2,
                        title: 'Driving details',
                        summary: [vehicleLabel, plateNumber, titleCase(String(driverDistrict || driverRegion || ''))].filter(Boolean).join(', '),
                        cells: [
                          { label: 'Vehicle', value: vehicleLabel, required: true },
                          { label: 'Plate number', value: plateNumber, required: true },
                          { label: 'Licence number', value: licenseNumber, required: true },
                          { label: 'Licence valid until', value: fmtDate(licenceExpiry), required: true },
                          { label: 'Operating area', value: area, required: true },
                          { label: 'VIP class', value: isVipDriver ? 'Pending confirmation' : 'Standard' },
                        ],
                      },
                      {
                        step: 3,
                        title: 'Documents',
                        summary: '',
                        cells: docs.map((d) => ({ label: d.label, value: d.ok ? 'Uploaded' : '', required: true })),
                      },
                    ];

                    return (
                      <ul className="ob-stagger m-0 list-none divide-y divide-slate-100 overflow-hidden rounded-xl border border-solid border-slate-200 bg-white p-0 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                        {sections.map(({ step, title, cells, summary }) => {
                          const missing = cells.filter((c) => c.required && !String(c.value || '').trim());
                          const ok = missing.length === 0;
                          const doneDocs = docs.filter((d) => d.ok).length;
                          const line = step === 3
                            ? (ok ? 'All 4 uploaded' : `${doneDocs} of 4 uploaded, ${missing.map((m) => m.label.toLowerCase()).join(', ')} missing`)
                            : (ok ? summary : `Missing: ${missing.map((m) => m.label.toLowerCase()).join(', ')}`);
                          return (
                            <li key={step}>
                              <details className="group">
                                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
                                  <span className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${ok ? 'bg-[#02665e] text-white' : 'bg-amber-100 text-amber-700'}`}>
                                    {ok ? <Check className="h-3.5 w-3.5" strokeWidth={3.5} aria-hidden /> : <AlertCircle className="h-4 w-4" aria-hidden />}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-[13.5px] font-semibold text-slate-900">{title}</span>
                                    <span className={`block truncate text-[12px] ${ok ? 'text-slate-500' : 'font-medium text-amber-700'}`}>{line}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setStepIndex(step); }}
                                    className="inline-flex flex-shrink-0 cursor-pointer items-center rounded-md border-0 bg-transparent px-2 py-1 text-[12.5px] font-semibold text-[#02665e] transition-colors hover:bg-[#02665e]/5"
                                  >
                                    {ok ? 'Edit' : 'Fix'}
                                  </button>
                                  <ChevronDown className="h-4 w-4 flex-shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
                                </summary>
                                <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 px-4 pb-3 pl-14 sm:grid-cols-3 sm:px-5 sm:pl-[3.75rem]">
                                  {cells.map((c) => {
                                    const v = String(c.value || '').trim();
                                    return (
                                      <div key={c.label} className="min-w-0">
                                        <dt className="text-[11px] text-slate-500">{c.label}</dt>
                                        <dd className={`m-0 mt-px truncate text-[13px] ${v ? 'font-medium text-slate-900' : c.required ? 'font-semibold text-amber-700' : 'text-slate-400'}`} title={v || undefined}>
                                          {v || (c.required ? 'Missing' : 'Not added')}
                                        </dd>
                                      </div>
                                    );
                                  })}
                                </dl>
                              </details>
                            </li>
                          );
                        })}
                      </ul>
                    );
                  })()}
                </div>
              )}

              {/* Agreement: two check rows, shown only on the final review step */}
              {role === 'driver' && stepIndex === 4 && (
                <div>
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
                  {[
                    { on: agreedToTerms, toggle: () => setAgreedToTerms(v => !v), href: '/terms', link: 'Terms of Service', lead: 'I agree to the', tail: ', including driver conduct rules.' },
                    { on: agreedToPrivacy, toggle: () => setAgreedToPrivacy(v => !v), href: '/privacy', link: 'Privacy Policy', lead: 'I accept the', tail: ' and the use of my documents for vetting.' },
                  ].map((a) => (
                    <div
                      key={a.link}
                      role="checkbox"
                      aria-checked={a.on}
                      tabIndex={0}
                      onClick={a.toggle}
                      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); a.toggle(); } }}
                      className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 outline-none transition-colors focus-visible:bg-[#02665e]/[0.06] ${
                        a.on ? 'bg-[#02665e]/[0.03]' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span aria-hidden className={`inline-flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded transition-colors ${
                        a.on ? 'bg-[#02665e] text-white' : 'border-[1.5px] border-solid border-slate-300 bg-white'
                      }`}>
                        {a.on ? <Check className="h-3 w-3" strokeWidth={3.5} /> : null}
                      </span>
                      <span className="text-[12.5px] leading-snug text-slate-700">
                        {a.lead}{' '}
                        <a
                          href={a.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="font-semibold text-[#02665e] underline-offset-2 hover:underline"
                        >
                          {a.link}
                        </a>
                        {a.tail}
                      </span>
                    </div>
                  ))}
                  </div>
                  <p className="m-0 mt-2 flex items-center gap-1.5 text-[12px] text-slate-500">
                    {agreedToTerms && agreedToPrivacy
                      ? <Shield className="h-3.5 w-3.5 flex-shrink-0 text-[#02665e]" aria-hidden />
                      : <Lock className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />}
                    {agreedToTerms && agreedToPrivacy
                      ? 'Ready. We review your whole application in one pass.'
                      : 'Tick both to submit your application.'}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-0 border-t border-solid border-slate-200 pt-5">
                <div className="flex items-center gap-2">
                  {stepIndex > 1 && (
                    <button 
                      type="button" 
                      onClick={() => setStepIndex(i => Math.max(1, i-1))} 
                      className="group inline-flex h-11 cursor-pointer items-center rounded-md border border-solid border-slate-300 bg-white px-4 text-[14px] font-semibold text-slate-700 transition-all duration-200 hover:border-slate-400 hover:bg-slate-50 active:scale-[0.98]"
                    >
                      <span className="flex items-center gap-1.5">
                        <ChevronLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                        Back
                      </span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {stepIndex < maxSteps ? (
                      <button
                        type="button"
                        onClick={handleNext}
                      disabled={!isStepValid() || checkingAccountPhone}
                      className={`group inline-flex h-11 items-center rounded-md border-0 px-5 text-[14px] font-semibold transition-all duration-200 active:scale-[0.98] ${
                        isStepValid() && !checkingAccountPhone
                          ? 'cursor-pointer bg-[#02665e] hover:bg-[#014e47] text-white'
                          : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        {checkingAccountPhone ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Checking details...
                          </>
                        ) : (
                          <>
                            Continue
                            <ChevronRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                          </>
                        )}
                      </span>
                      </button>
                    ) : (
                    <button 
                      type="submit" 
                      disabled={loading || !isAllDriverStepsValid()} 
                      className={`inline-flex h-11 items-center rounded-md border-0 px-5 text-[14px] font-semibold transition-colors ${
                        loading || !isAllDriverStepsValid()
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                          : 'cursor-pointer bg-[#02665e] hover:bg-[#014e47] text-white'
                      }`}
                    >
                      {loading ? (
                        <span className="flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {docUploadState ? `Uploading ${docUploadState.label.toLowerCase()}...` : 'Submitting application...'}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Submit for review
                        </span>
                      )}
                    </button>
                    )}
                </div>
              </div>
            </form>
          )}
        </div>
        </div>
      </div>
    </main>
  );
}
