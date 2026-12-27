import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  AppButton,
  AppCard,
  AppInput,
  AppStack,
  AppText,
  colors,
  radius,
  SafeScreen,
  spacing,
  StateView,
  StatusBadge
} from "@nolsaf/native-ui";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { AlertCircle, ArrowLeft, BadgeCheck, Camera, Car, Check, ChevronRight, CreditCard, Download, FileText, IdCard, Landmark, Lock, Shield, Smartphone, Trash2, UserCircle, Wallet, X } from "lucide-react-native";
import * as QRCode from "qrcode";
import { ComponentProps, useCallback, useEffect, useRef, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Rect } from "react-native-svg";
import { captureRef } from "react-native-view-shot";

import { useAuth } from "../auth/AuthProvider";
import {
  confirmContactChange,
  fetchPaymentMethods,
  fetchSavedPayoutDestination,
  fetchProfile,
  requestContactChange,
  updateDocument,
  updateDriverProfile,
  updatePayoutDetails,
  verifyPayoutDestination,
  uploadFile,
  deleteAccount
} from "../driver/driverApi";
import { ContactField, DocumentType, DriverProfile, SavedPayoutDestinationResponse, VerifyPayoutResponse } from "../driver/types";
import { env } from "../lib/env";
import { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Profile">;

const DOCUMENT_TYPES: Array<{ type: DocumentType; label: string; icon: typeof IdCard }> = [
  { type: "DRIVER_LICENSE", label: "Driving license", icon: IdCard },
  { type: "NATIONAL_ID", label: "National ID", icon: CreditCard },
  { type: "VEHICLE_REGISTRATION", label: "Vehicle registration", icon: Car },
  { type: "INSURANCE", label: "Insurance", icon: Shield }
];

const MOBILE_PROVIDERS = [
  { code: "vodacom", label: "M-Pesa" },
  { code: "yas", label: "Mixx by Yas" },
  { code: "airtel", label: "Airtel Money" },
  { code: "halotel", label: "HaloPesa" },
  { code: "azampesa", label: "AzamPesa" }
] as const;

function payoutProviderName(code: string) {
  return MOBILE_PROVIDERS.find((provider) => provider.code === code.toLowerCase())?.label || code;
}

const ID_CARD_ASPECT_RATIO = 85.6 / 53.98;
const ID_CARD_EXPORT_WIDTH = 408;
const LICENSE_DOC_TYPES = new Set(["DRIVER_LICENSE", "DRIVING_LICENSE", "DRIVER_LICENCE", "DRIVING_LICENCE", "LICENSE"]);

const SUPPORTED_LANGUAGES: Array<{ code: string; label: string; flag: string }> = [
  { code: "sw", label: "Swahili", flag: "🇹🇿" },
  { code: "en", label: "English", flag: "🇬🇧" },
  { code: "ar", label: "Arabic", flag: "🇸🇦" },
  { code: "fr", label: "French", flag: "🇫🇷" },
  { code: "zh", label: "Chinese", flag: "🇨🇳" },
  { code: "es", label: "Spanish", flag: "🇪🇸" },
  { code: "pt", label: "Portuguese", flag: "🇵🇹" },
  { code: "de", label: "German", flag: "🇩🇪" },
  { code: "hi", label: "Hindi", flag: "🇮🇳" },
  { code: "it", label: "Italian", flag: "🇮🇹" }
];

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function describeApiError(e: unknown, fallback: string) {
  if (e instanceof Error) {
    const payload = (e as { payload?: { details?: Array<{ path?: Array<string | number>; message?: string }> } }).payload;
    if (Array.isArray(payload?.details) && payload.details.length) {
      const reasons = payload.details
        .map((issue) => {
          const field = Array.isArray(issue.path) && issue.path.length ? String(issue.path[issue.path.length - 1]) : null;
          return field && issue.message ? `${field}: ${issue.message}` : issue.message;
        })
        .filter(Boolean);
      if (reasons.length) return reasons.join(" ");
    }
    if (e.message && e.message !== "Invalid input") return e.message;
  }
  return fallback;
}

function hasDocument(profile: DriverProfile, type: DocumentType) {
  return Boolean(profile.documents?.some((doc) => doc.type === type && doc.url && doc.status === "APPROVED"));
}

function getLatestDocument(profile: DriverProfile, type: DocumentType) {
  return profile.documents?.find((doc) => String(doc.type).toUpperCase() === type && doc.url) ?? null;
}

function getDocumentExpiryDate(doc: { metadata?: Record<string, unknown> | null } | null | undefined) {
  const metadata = doc?.metadata;
  if (!metadata) return null;
  const raw =
    metadata.expiresAt ??
    metadata.expiresOn ??
    metadata.expiryDate ??
    metadata.expiry ??
    metadata.licenseExpiresOn ??
    metadata.licenseExpiryDate;
  if (!raw) return null;
  const date = new Date(String(raw).includes("T") ? String(raw) : `${String(raw)}T23:59:59.999Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: Date | string | null | undefined) {
  if (!value) return "--";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function toDateInputValue(date: Date | null) {
  if (!date || Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function firstText(...values: unknown[]) {
  for (const value of values) {
    const text = value == null ? "" : String(value).trim();
    if (text) return text;
  }
  return "";
}

function dateInputFromValue(value: unknown) {
  if (!value) return "";
  const date = new Date(String(value).includes("T") ? String(value) : `${String(value)}T12:00:00.000Z`);
  return toDateInputValue(Number.isNaN(date.getTime()) ? null : date);
}

function getLicenseExpiry(profile: DriverProfile) {
  const licenseDoc =
    profile.documents?.find((doc) => LICENSE_DOC_TYPES.has(String(doc.type).toUpperCase()) && Boolean(doc.url)) ?? null;
  return getDocumentExpiryDate(licenseDoc);
}

function isExpired(date: Date | null) {
  return !date || date.getTime() < Date.now();
}

function getVerificationUrl(profile: DriverProfile) {
  if (!profile.driverVerificationCode) return "";
  const base = (env.appUrl || "https://nolsaf.com").replace(/\/$/, "");
  return `${base}/verify/driver/${encodeURIComponent(profile.driverVerificationCode)}`;
}

function getMissingIdCardItems(profile: DriverProfile, licenseExpiry: Date | null) {
  const missing: string[] = [];
  if (profile.kycStatus !== "APPROVED_KYC") missing.push("Driver approval");
  if (!(profile.fullName || profile.name)) missing.push("Full name");
  if (!profile.driverVerificationCode) missing.push("Driver ID not issued");
  if (!(profile.plateNumber || profile.vehiclePlate)) missing.push("Vehicle plate");
  if (!profile.vehicleType) missing.push("Vehicle type");
  if (!(profile.operationArea || profile.region)) missing.push("Operation area or region");
  if (!licenseExpiry) missing.push("Driving license expiry date");
  if (licenseExpiry && isExpired(licenseExpiry)) missing.push("Renewed driving license");
  DOCUMENT_TYPES.forEach(({ type, label }) => {
    if (!hasDocument(profile, type)) missing.push(label);
  });
  return missing;
}

type ProfileSection = "overview" | "details" | "payout" | "documents" | "account";

const PROFILE_SECTIONS: Array<{ key: ProfileSection; label: string; icon: typeof UserCircle }> = [
  { key: "overview", label: "Overview", icon: UserCircle },
  { key: "details", label: "Details", icon: Car },
  { key: "payout", label: "Payout", icon: Wallet },
  { key: "documents", label: "Documents", icon: FileText },
  { key: "account", label: "Account", icon: Shield }
];

const SECTION_COPY: Record<ProfileSection, { title: string; subtitle: string }> = {
  overview: { title: "Driver identity", subtitle: "Your approved profile and official NoLSAF ID." },
  details: { title: "Your details", subtitle: "Keep your contact, vehicle and service details current." },
  payout: { title: "Payout destination", subtitle: "Verify where your earnings should be sent." },
  documents: { title: "Driver documents", subtitle: "Manage the records used for approval and renewal." },
  account: { title: "Account controls", subtitle: "Review permanent account actions." }
};

export function ProfileScreen({ navigation }: Props) {
  const { token, user, signOut } = useAuth();
  const idCardExportRef = useRef<View>(null);
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<ProfileSection>("overview");
  const profileScrollRef = useRef<ScrollView>(null);

  const [personal, setPersonal] = useState({
    fullName: "",
    phone: "",
    email: "",
    nationality: "",
    gender: "",
    dateOfBirth: "",
    region: "",
    district: ""
  });
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [personalMessage, setPersonalMessage] = useState<string | null>(null);

  const [driving, setDriving] = useState({
    vehicleType: "",
    vehicleMake: "",
    vehiclePlate: "",
    plateNumber: "",
    licenseNumber: "",
    nin: "",
    operationArea: ""
  });
  const [savingDriving, setSavingDriving] = useState(false);
  const [drivingMessage, setDrivingMessage] = useState<string | null>(null);

  const [languages, setLanguages] = useState<string[]>([]);
  const [savingLanguages, setSavingLanguages] = useState(false);
  const [languagesMessage, setLanguagesMessage] = useState<string | null>(null);

  const [payout, setPayout] = useState({
    method: "MOBILE_MONEY" as "BANK" | "MOBILE_MONEY",
    bankAccountName: "",
    bankName: "",
    bankAccountNumber: "",
    bankBranch: "",
    mobileMoneyProvider: "",
    mobileMoneyNumber: ""
  });
  const [savedPayout, setSavedPayout] = useState<SavedPayoutDestinationResponse["data"]["destination"]>(null);
  const [payoutLoadError, setPayoutLoadError] = useState(false);
  const [editingPayout, setEditingPayout] = useState(false);
  const [savingPayout, setSavingPayout] = useState(false);
  const [payoutMessage, setPayoutMessage] = useState<string | null>(null);
  const [payoutChallenge, setPayoutChallenge] = useState<VerifyPayoutResponse["data"] | null>(null);
  const [renewingLicense, setRenewingLicense] = useState(false);

  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [documentUploading, setDocumentUploading] = useState<DocumentType | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [licenseExpiresOn, setLicenseExpiresOn] = useState("");
  const [deleteStep, setDeleteStep] = useState<null | "confirm" | "verify">(null);
  const [deleteNameInput, setDeleteNameInput] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showIdCard, setShowIdCard] = useState(false);
  const [idCardSide, setIdCardSide] = useState<"front" | "back">("front");
  const [sharingIdCard, setSharingIdCard] = useState(false);
  const [idCardError, setIdCardError] = useState<string | null>(null);

  const [contactChange, setContactChange] = useState<{
    field: ContactField;
    step: "enter" | "verify";
    value: string;
    otp: string;
    loading: boolean;
    error: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setError("Please sign in to view your profile.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [profileRes, paymentRes, destinationRes] = await Promise.all([fetchProfile(token), fetchPaymentMethods(token), fetchSavedPayoutDestination(token).catch(() => null)]);
      setSavedPayout(destinationRes?.data.destination ?? null);
      setPayoutLoadError(destinationRes === null);
      setProfile(profileRes);
      setLicenseExpiresOn(toDateInputValue(getLicenseExpiry(profileRes)));
      const p = paymentRes.data.payout ?? {};
      const profilePayout = ((profileRes as any).payout && typeof (profileRes as any).payout === "object" ? (profileRes as any).payout : {}) as Record<string, any>;
      const extras = {
        ...(profilePayout.profileExtras && typeof profilePayout.profileExtras === "object" ? profilePayout.profileExtras : {}),
        ...(p.profileExtras && typeof p.profileExtras === "object" ? p.profileExtras : {})
      } as Record<string, unknown>;
      setPersonal({
        fullName: firstText(profileRes.fullName, extras.fullName, profileRes.name),
        phone: firstText(profileRes.phone, extras.phone),
        email: firstText(profileRes.email, extras.email),
        nationality: firstText(profileRes.nationality, extras.nationality),
        gender: firstText(profileRes.gender, extras.gender),
        dateOfBirth: dateInputFromValue(profileRes.dateOfBirth ?? extras.dateOfBirth),
        region: firstText(profileRes.region, extras.region, profileRes.operationArea, extras.operationArea),
        district: firstText(profileRes.district, extras.district)
      });
      setDriving({
        vehicleType: firstText(profileRes.vehicleType, extras.vehicleType),
        vehicleMake: firstText(profileRes.vehicleMake, extras.vehicleMake),
        vehiclePlate: firstText(profileRes.vehiclePlate, profileRes.plateNumber, extras.vehiclePlate, extras.plateNumber),
        plateNumber: firstText(profileRes.plateNumber, profileRes.vehiclePlate, extras.plateNumber, extras.vehiclePlate),
        licenseNumber: firstText(profileRes.licenseNumber, extras.licenseNumber),
        nin: firstText(profileRes.nin, extras.nin),
        operationArea: firstText(profileRes.operationArea, extras.operationArea, profileRes.region, extras.region)
      });
      setLanguages(Array.isArray(profileRes.languages) ? profileRes.languages : []);
      setPayout({
        method: destinationRes?.data.destination?.type || (p.payoutPreferred === "BANK" ? "BANK" : "MOBILE_MONEY"),
        bankAccountName: firstText(profileRes.fullName, profileRes.name),
        bankName: p.bankName || "",
        bankAccountNumber: "",
        bankBranch: p.bankBranch || "",
        mobileMoneyProvider: p.mobileMoneyProvider || "",
        mobileMoneyNumber: ""
      });
    } catch (e) {
      setError(describeApiError(e, "Failed to load your profile."));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPayoutChallenge(null);
  }, [payout]);

  async function savePersonal() {
    if (!token) return;
    setSavingPersonal(true);
    setPersonalMessage(null);
    try {
      await updateDriverProfile(token, {
        fullName: personal.fullName || null,
        name: personal.fullName || null,
        nationality: personal.nationality || null,
        gender: personal.gender || null,
        dateOfBirth: personal.dateOfBirth || null,
        nin: driving.nin || null,
        region: personal.region || null,
        district: personal.district || null
      });
      setPersonalMessage("Saved.");
    } catch (e) {
      setPersonalMessage(describeApiError(e, "Could not save your details."));
    } finally {
      setSavingPersonal(false);
    }
  }

  async function saveDriving() {
    if (!token) return;
    setSavingDriving(true);
    setDrivingMessage(null);
    try {
      await updateDriverProfile(token, {
        vehicleType: driving.vehicleType || null,
        vehicleMake: driving.vehicleMake || null,
        vehiclePlate: driving.vehiclePlate || null,
        plateNumber: driving.plateNumber || null,
        licenseNumber: driving.licenseNumber || null,
        operationArea: driving.operationArea || null
      });
      setDrivingMessage("Saved.");
    } catch (e) {
      setDrivingMessage(describeApiError(e, "Could not save your driving details."));
    } finally {
      setSavingDriving(false);
    }
  }

  function toggleLanguage(code: string) {
    setLanguages((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  async function saveLanguages() {
    if (!token) return;
    setSavingLanguages(true);
    setLanguagesMessage(null);
    try {
      await updateDriverProfile(token, { languages: languages.length ? languages : null });
      setLanguagesMessage("Saved.");
    } catch (e) {
      setLanguagesMessage(describeApiError(e, "Could not save your languages."));
    } finally {
      setSavingLanguages(false);
    }
  }

  async function savePayout() {
    if (!token) return;
    setSavingPayout(true);
    setPayoutMessage(null);
    setPayoutChallenge(null);
    try {
      const destination = payout.method === "BANK"
        ? {
            payoutPreferred: "BANK" as const,
            bankAccountName: (payout.bankAccountName || registeredName).trim(),
            bankName: payout.bankName.trim(),
            bankAccountNumber: payout.bankAccountNumber.trim(),
            bankBranch: payout.bankBranch.trim()
          }
        : {
            payoutPreferred: "MOBILE_MONEY" as const,
            mobileMoneyProvider: payout.mobileMoneyProvider.trim(),
            mobileMoneyNumber: payout.mobileMoneyNumber.replace(/\D/g, "")
          };
      const response = await verifyPayoutDestination(token, destination);
      setPayoutChallenge(response.data);
      setPayoutMessage("Review the verified account holder, then confirm.");
    } catch (e) {
      setPayoutMessage(describeApiError(e, "Could not verify your payout destination."));
    } finally {
      setSavingPayout(false);
    }
  }

  async function confirmPayout() {
    if (!token || !payoutChallenge) return;
    setSavingPayout(true);
    setPayoutMessage(null);
    try {
      await updatePayoutDetails(token, { challengeToken: payoutChallenge.challengeToken });
      setPayoutChallenge(null);
      setPayoutMessage("Payout destination saved and verified.");
      await load();
      setEditingPayout(false);
    } catch (e) {
      setPayoutMessage(describeApiError(e, "Could not save the verified payout destination."));
    } finally {
      setSavingPayout(false);
    }
  }

  async function handlePickAvatar() {
    if (!token) return;
    setAvatarError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8
    });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setAvatarUploading(true);
    try {
      const upload = await uploadFile(
        token,
        { uri: asset.uri, name: asset.fileName || "avatar.jpg", type: asset.mimeType || "image/jpeg" },
        "avatars"
      );
      await updateDriverProfile(token, { avatarUrl: upload.secure_url });
      setProfile((prev) => (prev ? { ...prev, avatarUrl: upload.secure_url } : prev));
    } catch (e) {
      setAvatarError(describeApiError(e, "Could not upload your photo."));
    } finally {
      setAvatarUploading(false);
    }
  }

  async function handlePickDocument(type: DocumentType) {
    if (!token) return;
    setDocumentError(null);
    if (type === "DRIVER_LICENSE") {
      const expiry = new Date(`${licenseExpiresOn}T23:59:59.999Z`);
      if (!licenseExpiresOn || Number.isNaN(expiry.getTime())) {
        setDocumentError("Enter the driving licence expiry date before uploading it.");
        return;
      }
      if (expiry.getTime() < Date.now()) {
        setDocumentError("Driving licence expiry date must be in the future.");
        return;
      }
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8
    });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setDocumentUploading(type);
    try {
      const upload = await uploadFile(
        token,
        { uri: asset.uri, name: asset.fileName || `${type.toLowerCase()}.jpg`, type: asset.mimeType || "image/jpeg" },
        "driver-documents"
      );
      const metadata =
        type === "DRIVER_LICENSE"
          ? {
              expiresOn: licenseExpiresOn,
              expiresAt: new Date(`${licenseExpiresOn}T23:59:59.999Z`).toISOString(),
              uploadedAt: new Date().toISOString()
            }
          : { uploadedAt: new Date().toISOString() };
      const response = await updateDocument(token, { type, url: upload.secure_url, metadata });
      setProfile((prev) => {
        if (!prev) return prev;
        const documents = (prev.documents || []).filter((d) => d.type !== type);
        documents.push(response.data.doc);
        return { ...prev, documents };
      });
      if (type === "DRIVER_LICENSE") setRenewingLicense(false);
    } catch (e) {
      setDocumentError(describeApiError(e, "Could not upload your document."));
    } finally {
      setDocumentUploading(null);
    }
  }

  function closeDeleteFlow() {
    setDeleteStep(null);
    setDeleteNameInput("");
  }

  async function confirmDeleteAccount() {
    if (!token) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount(token);
      await signOut();
    } catch (e) {
      setDeleteError(describeApiError(e, "Could not delete your account."));
      closeDeleteFlow();
    } finally {
      setDeleting(false);
    }
  }

  function openContactChange(field: ContactField) {
    setContactChange({
      field,
      step: "enter",
      value: field === "phone" ? personal.phone : personal.email,
      otp: "",
      loading: false,
      error: null
    });
  }

  function closeContactChange() {
    setContactChange(null);
  }

  async function requestContactCode() {
    if (!token || !contactChange) return;
    const value = contactChange.value.trim();
    if (!value) {
      setContactChange((m) => (m ? { ...m, error: `Enter your new ${m.field}.` } : m));
      return;
    }
    setContactChange((m) => (m ? { ...m, loading: true, error: null } : m));
    try {
      await requestContactChange(token, contactChange.field, value);
      setContactChange((m) => (m ? { ...m, step: "verify", loading: false, otp: "" } : m));
    } catch (e) {
      setContactChange((m) => (m ? { ...m, loading: false, error: describeApiError(e, "Could not send verification code.") } : m));
    }
  }

  async function confirmContactCode() {
    if (!token || !contactChange) return;
    const otp = contactChange.otp.trim();
    if (!otp) {
      setContactChange((m) => (m ? { ...m, error: "Enter the verification code." } : m));
      return;
    }
    setContactChange((m) => (m ? { ...m, loading: true, error: null } : m));
    try {
      const response = await confirmContactChange(token, contactChange.field, otp);
      const updatedUser = response.data.user;
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              phone: updatedUser.phone ?? prev.phone,
              email: updatedUser.email ?? prev.email,
              phoneVerifiedAt: updatedUser.phoneVerifiedAt ?? prev.phoneVerifiedAt,
              emailVerifiedAt: updatedUser.emailVerifiedAt ?? prev.emailVerifiedAt
            }
          : prev
      );
      setPersonal((s) => ({
        ...s,
        phone: updatedUser.phone ?? s.phone,
        email: updatedUser.email ?? s.email
      }));
      setContactChange(null);
    } catch (e) {
      setContactChange((m) => (m ? { ...m, loading: false, error: describeApiError(e, "Invalid or expired code.") } : m));
    }
  }

  const registeredName = (profile?.fullName || profile?.name || user?.fullName || user?.name || "").trim();
  const accountNameMismatch = payout.method === "BANK" && Boolean(payout.bankAccountName.trim()) && normalizeName(payout.bankAccountName) !== normalizeName(registeredName);
  const profileApproved = profile?.kycStatus === "APPROVED_KYC";
  const licenseExpiry = profile ? getLicenseExpiry(profile) : null;
  const verificationUrl = profile ? getVerificationUrl(profile) : "";
  const missingIdCardItems = profile ? getMissingIdCardItems(profile, licenseExpiry) : [];
  const idCardReady = profile ? missingIdCardItems.length === 0 : false;

  async function shareDriverIdCard() {
    if (!profile) return;
    setIdCardError(null);
    setSharingIdCard(true);
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        setIdCardError("Sharing is not available on this device.");
        return;
      }
      if (!licenseExpiry) {
        setIdCardError("Driving license expiry date is required before downloading the ID card.");
        return;
      }
      if (isExpired(licenseExpiry)) {
        setIdCardError("Your driving license has expired. Upload a renewed license before downloading the ID card.");
        return;
      }
      if (!idCardExportRef.current) {
        setIdCardError("ID card preview is not ready yet. Try again.");
        return;
      }
      const uri = await captureRef(idCardExportRef, {
        format: "jpg",
        quality: 0.96,
        width: 1224,
        result: "tmpfile"
      });
      await Sharing.shareAsync(uri, {
        dialogTitle: "Download NoLSAF Driver ID",
        mimeType: "image/jpeg",
        UTI: "public.jpeg"
      });
    } catch (e) {
      setIdCardError(describeApiError(e, "Could not download this ID card."));
    } finally {
      setSharingIdCard(false);
    }
  }

  return (
    <SafeScreen scroll={false} padded={false} contentStyle={styles.root}>
      <View style={styles.headerRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to account" onPress={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Account")} style={styles.backButton}>
          <ArrowLeft color={colors.ink} size={22} />
        </Pressable>
        <View>
          <AppText variant="caption" weight="bold" style={styles.headerEyebrow}>DRIVER ACCOUNT</AppText>
          <AppText variant="title" weight="bold">My profile</AppText>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabsContent}>
        {PROFILE_SECTIONS.map((section) => {
          const selected = activeSection === section.key;
          const Icon = section.icon;
          return (
            <Pressable
              key={section.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => {
                setActiveSection(section.key);
                profileScrollRef.current?.scrollTo({ y: 0, animated: false });
              }}
              style={[styles.tab, selected && styles.tabActive]}
            >
              <Icon color={selected ? colors.white : colors.mutedText} size={16} />
              <AppText variant="caption" weight="bold" style={selected ? styles.tabTextActive : styles.tabText}>
                {section.label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView ref={profileScrollRef} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {loading ? (
          <StateView title="Loading your profile" message="Fetching your profile details." />
        ) : error ? (
          <StateView title="Could not load profile" message={error} actionLabel="Try again" onAction={() => load()} />
        ) : profile ? (
          <AppStack gap={4}>
            <View style={styles.sectionLead}>
              <AppText variant="titleSm" weight="bold">{SECTION_COPY[activeSection].title}</AppText>
              <AppText variant="caption" tone="soft">{SECTION_COPY[activeSection].subtitle}</AppText>
            </View>
            {activeSection === "overview" ? <>
            <View style={styles.profileSummary}>
              <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={handlePickAvatar} style={styles.avatar}>
                  {profile.avatarUrl ? (
                    <View style={styles.avatarImageWrap}>
                      <Image source={{ uri: profile.avatarUrl }} style={styles.avatarImage} />
                    </View>
                  ) : (
                    <UserCircle color={colors.primary} size={28} />
                  )}
              </Pressable>
              <View style={styles.profileSummaryText}>
                  <AppText variant="bodySmall" weight="bold" numberOfLines={1}>
                    {profile.fullName || profile.name || "Driver"}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>{profile.email}</AppText>
                  <View style={styles.profileStatus}>
                    <BadgeCheck color={profileApproved ? colors.success : colors.softText} size={13} />
                    <AppText variant="caption" tone={profileApproved ? "success" : "muted"}>{profileApproved ? "Approved to drive" : "Driver profile"}</AppText>
                  </View>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Change photo" disabled={avatarUploading} onPress={handlePickAvatar} style={styles.photoAction}>
                <Camera color={colors.primary} size={17} />
                <AppText variant="caption" weight="bold" tone="primary">{avatarUploading ? "Saving" : "Photo"}</AppText>
              </Pressable>
            </View>
            {avatarError ? <AppText variant="caption" tone="danger">{avatarError}</AppText> : null}

            <View style={styles.idPanel}>
                <View style={styles.idCardHeader}>
                  <View style={styles.idCardIcon}>
                    <IdCard color={colors.primary} size={19} />
                  </View>
                  <View style={styles.identity}>
                    <View style={styles.idCardTitleRow}>
                      <AppText variant="titleSm" weight="bold" style={styles.idCardTitle}>
                        Driver ID
                      </AppText>
                      <View style={[styles.idCardStatusPill, idCardReady ? styles.idCardStatusReady : styles.idCardStatusBlocked]}>
                        <AppText variant="caption" weight="extraBold" style={idCardReady ? styles.idCardStatusReadyText : styles.idCardStatusBlockedText}>
                          {idCardReady ? "READY" : "LOCKED"}
                        </AppText>
                      </View>
                    </View>
                    <AppText variant="caption" tone="muted" style={styles.idCardSubtitle}>
                      {idCardReady ? `Valid until ${formatDate(licenseExpiry)} · QR verified` : "Complete the required details to use your ID."}
                    </AppText>
                  </View>
                </View>
                {!idCardReady ? (
                  <View style={styles.missingBox}>
                    <View style={styles.missingHeader}>
                      <AlertCircle color="#b45309" size={16} />
                      <AppText variant="caption" weight="extraBold" style={styles.missingTitle}>
                        Complete before download
                      </AppText>
                    </View>
                    <View style={styles.missingChips}>
                      {missingIdCardItems.slice(0, 4).map((item) => (
                        <View key={item} style={styles.missingChip}>
                          <AppText variant="caption" weight="semiBold" style={styles.missingChipText} numberOfLines={1}>
                            {item}
                          </AppText>
                        </View>
                      ))}
                      {missingIdCardItems.length > 4 ? (
                        <View style={styles.missingChipMore}>
                          <AppText variant="caption" weight="extraBold" style={styles.missingChipMoreText}>
                            +{missingIdCardItems.length - 4}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                  </View>
                ) : null}
                <View style={styles.idCardActions}>
                  <View style={styles.idCardAction}>
                    <AppButton
                      title="Preview ID"
                      variant="secondary"
                      onPress={() => {
                        setIdCardSide("front");
                        setShowIdCard(true);
                      }}
                    />
                  </View>
                  <View style={styles.idCardAction}>
                    <AppButton
                      title="Download ID"
                      icon={<Download color={colors.white} size={18} />}
                      disabled={!idCardReady}
                      loading={sharingIdCard}
                      onPress={shareDriverIdCard}
                    />
                  </View>
                </View>
                {idCardError ? (
                  <AppText variant="caption" tone="danger">
                    {idCardError}
                  </AppText>
                ) : null}
            </View>
            </> : null}

            {activeSection === "details" ? <>
            <View style={styles.detailSurface}>
              <AppStack gap={3}>
                <View style={styles.detailHeading}><View style={styles.detailHeadingIcon}><UserCircle color={colors.primary} size={21} /></View><View><AppText variant="titleSm" weight="bold">Personal details</AppText><AppText variant="caption" tone="muted">Identity and contact</AppText></View></View>
                <View style={styles.contactFacts}>
                  <View style={styles.contactFact}>
                    <View style={styles.contactFactTop}>
                      <AppText variant="caption" tone="soft">LEGAL NAME</AppText>
                      <LockedHint />
                    </View>
                    <AppText variant="bodySmall" weight="bold">{personal.fullName || "Not provided"}</AppText>
                  </View>
                  <View style={styles.contactFact}>
                    <View style={styles.contactFactTop}>
                      <AppText variant="caption" tone="soft">PHONE NUMBER</AppText>
                      <StatusBadge status={profile.phoneVerifiedAt ? "verified" : "pending"} label={profile.phoneVerifiedAt ? "Verified" : "Unverified"} />
                    </View>
                    <View style={styles.contactFactBottom}>
                      <AppText variant="bodySmall" weight="bold" style={styles.contactValue}>{personal.phone || "Not provided"}</AppText>
                      <Pressable accessibilityRole="button" onPress={() => openContactChange("phone")}><AppText variant="caption" weight="bold" tone="primary">Change</AppText></Pressable>
                    </View>
                  </View>
                  <View style={styles.contactFact}>
                    <View style={styles.contactFactTop}>
                      <AppText variant="caption" tone="soft">EMAIL ADDRESS</AppText>
                      <StatusBadge status={profile.emailVerifiedAt ? "verified" : "pending"} label={profile.emailVerifiedAt ? "Verified" : "Unverified"} />
                    </View>
                    <View style={styles.contactFactBottom}>
                      <AppText variant="bodySmall" weight="bold" style={styles.contactValue} numberOfLines={1}>{personal.email || "Not provided"}</AppText>
                      <Pressable accessibilityRole="button" onPress={() => openContactChange("email")}><AppText variant="caption" weight="bold" tone="primary">Change</AppText></Pressable>
                    </View>
                  </View>
                </View>
                <AppText variant="caption" tone="soft">Your legal name is verified. Contact NoLSAF support if it needs correction.</AppText>
                <View style={styles.formDivider} />
                <AppText variant="bodySmall" weight="bold">Additional information</AppText>
                <AppInput label="Nationality" value={personal.nationality} onChangeText={(v) => setPersonal((s) => ({ ...s, nationality: v }))} />
                <AppInput label="Gender" value={personal.gender} onChangeText={(v) => setPersonal((s) => ({ ...s, gender: v }))} />
                <AppInput label="Date of birth" value={personal.dateOfBirth} onChangeText={(v) => setPersonal((s) => ({ ...s, dateOfBirth: v }))} placeholder="YYYY-MM-DD" />
                <AppInput label="National ID number" value={driving.nin} onChangeText={(v) => setDriving((s) => ({ ...s, nin: v }))} />
                <LockableField label="Region" value={personal.region} onChangeText={(v) => setPersonal((s) => ({ ...s, region: v }))} locked={profileApproved} />
                <LockableField label="District" value={personal.district} onChangeText={(v) => setPersonal((s) => ({ ...s, district: v }))} locked={profileApproved} />
                <AppButton title="Save personal details" loading={savingPersonal} onPress={savePersonal} />
                {personalMessage ? (
                  <AppText variant="caption" tone={personalMessage === "Saved." ? "muted" : "danger"}>
                    {personalMessage}
                  </AppText>
                ) : null}
              </AppStack>
            </View>

            <View style={styles.detailSurface}>
              <AppStack gap={3}>
                <View style={styles.detailHeading}><View style={styles.detailHeadingIcon}><Car color={colors.primary} size={21} /></View><View><AppText variant="titleSm" weight="bold">Driving details</AppText><AppText variant="caption" tone="muted">Vehicle and service area</AppText></View></View>
                <LockableField label="Vehicle type" value={driving.vehicleType} onChangeText={(v) => setDriving((s) => ({ ...s, vehicleType: v }))} locked={profileApproved} />
                <LockableField label="Vehicle make" value={driving.vehicleMake} onChangeText={(v) => setDriving((s) => ({ ...s, vehicleMake: v }))} locked={profileApproved} />
                <LockableField label="Plate number" value={driving.plateNumber} onChangeText={(v) => setDriving((s) => ({ ...s, plateNumber: v, vehiclePlate: v }))} locked={profileApproved} />
                <LockableField label="License number" value={driving.licenseNumber} onChangeText={(v) => setDriving((s) => ({ ...s, licenseNumber: v }))} locked={profileApproved} />
                <LockableField label="Operation area" value={driving.operationArea} onChangeText={(v) => setDriving((s) => ({ ...s, operationArea: v }))} locked={profileApproved} />
                <AppButton title="Save driving details" loading={savingDriving} onPress={saveDriving} />
                {drivingMessage ? (
                  <AppText variant="caption" tone={drivingMessage === "Saved." ? "muted" : "danger"}>
                    {drivingMessage}
                  </AppText>
                ) : null}
              </AppStack>
            </View>

            <View style={styles.detailSurface}>
              <AppStack gap={3}>
                <AppStack gap={1}>
                  <View style={styles.detailHeading}><View style={styles.detailHeadingIcon}><UserCircle color={colors.primary} size={21} /></View><View><AppText variant="titleSm" weight="bold">Languages</AppText><AppText variant="caption" tone="muted">How you speak with travellers</AppText></View></View>
                  <AppText variant="caption" tone="muted">
                    Only pick a language if you can confidently hold a conversation in it. Some
                    travellers choose their driver based on this, so accuracy matters.
                  </AppText>
                </AppStack>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.languageScrollContent}>
                  {SUPPORTED_LANGUAGES.map(({ code, label, flag }) => {
                    const selected = languages.includes(code);
                    return (
                      <Pressable
                        key={code}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => toggleLanguage(code)}
                        style={[styles.languageChip, selected && styles.languageChipActive]}
                      >
                        <AppText variant="bodySmall">{flag}</AppText>
                        <AppText variant="caption" weight="bold" tone={selected ? "inverse" : "muted"}>
                          {label}
                        </AppText>
                        {selected ? <Check color={colors.white} size={14} /> : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <AppText variant="caption" tone="muted">
                  {languages.length > 0
                    ? `Selected: ${languages
                        .map((code) => SUPPORTED_LANGUAGES.find((l) => l.code === code)?.label ?? code)
                        .join(", ")}`
                    : "No languages selected yet."}
                </AppText>
                <AppButton title="Save languages" loading={savingLanguages} onPress={saveLanguages} />
                {languagesMessage ? (
                  <AppText variant="caption" tone={languagesMessage === "Saved." ? "muted" : "danger"}>
                    {languagesMessage}
                  </AppText>
                ) : null}
              </AppStack>
            </View>
            </> : null}

            {activeSection === "payout" ? (
            <View style={styles.profileFeatureStack}>
              <View style={styles.payoutHero}>
                <View style={styles.featureIcon}><Wallet color="#d7f4ee" size={25} /></View>
                <AppText variant="titleSm" weight="bold" style={styles.featureTitle}>Payout destination</AppText>
                <AppText variant="bodySmall" style={styles.featureSubtitle}>Choose a verified mobile wallet or bank account for your approved trip payouts.</AppText>
                <View style={styles.featureRule} />
                <View style={styles.featureStatusRow}>
                  <BadgeCheck color={savedPayout ? "#8de2c9" : "#f4ca7a"} size={17} />
                  <AppText variant="caption" weight="bold" style={styles.featureStatusText}>{payoutLoadError ? "Destination unavailable" : savedPayout ? "Verified destination" : "Destination needed"}</AppText>
                </View>
              </View>
              {payoutLoadError ? <View style={styles.documentAlert}><AlertCircle color="#b45309" size={17} /><AppText variant="caption" tone="danger" style={{ flex: 1 }}>Could not check your saved payout destination.</AppText><Pressable accessibilityRole="button" onPress={() => void load()}><AppText variant="caption" weight="bold" tone="primary">Retry</AppText></Pressable></View> : null}
              {savedPayout && !editingPayout ? (
                <View style={styles.savedBank}>
                  <View style={styles.savedBankTop}>
                    <View style={styles.bankEmblem}>{savedPayout.type === "BANK" ? <Landmark color={colors.primary} size={22} /> : <Smartphone color={colors.primary} size={22} />}</View>
                    <View style={{ flex: 1 }}>
                      <AppText variant="caption" tone="muted">VERIFIED PAYOUT DESTINATION</AppText>
                      <AppText variant="titleSm" weight="bold">{savedPayout.type === "BANK" ? savedPayout.provider : payoutProviderName(savedPayout.provider)}</AppText>
                    </View>
                    <BadgeCheck color={colors.primary} size={21} />
                  </View>
                  <AppText variant="bodySmall" weight="bold">{savedPayout.accountName}</AppText>
                  <AppText variant="caption" tone="muted">{savedPayout.accountNumber}</AppText>
                  <AppText variant="caption" tone="muted">{savedPayout.type === "BANK" ? "NoLSAF finance processes approved bank payouts manually." : "Approved payouts are sent to this mobile wallet."}</AppText>
                  <Pressable accessibilityRole="button" onPress={() => { setEditingPayout(true); setPayout((s) => ({ ...s, method: savedPayout.type, bankAccountNumber: "", mobileMoneyNumber: "" })); setPayoutMessage(null); }} style={styles.featureAction}>
                    <AppText variant="bodySmall" weight="bold" tone="primary">Change destination</AppText><ChevronRight color={colors.primary} size={18} />
                  </Pressable>
                </View>
              ) : null}
              {!payoutLoadError && (!savedPayout || editingPayout) ? (
                <View style={styles.editorPanel}>
                  <View style={styles.editorHeader}>
                    <View style={{ flex: 1 }}><AppText variant="titleSm" weight="bold">{savedPayout ? "Change payout destination" : "Add payout destination"}</AppText><AppText variant="caption" tone="muted">We verify the account holder before saving.</AppText></View>
                    {editingPayout ? <Pressable accessibilityRole="button" onPress={() => { setEditingPayout(false); setPayoutChallenge(null); setPayoutMessage(null); }}><X color={colors.mutedText} size={20} /></Pressable> : null}
                  </View>
                  <View style={styles.payoutMethods}>
                    <Pressable accessibilityRole="button" accessibilityState={{ selected: payout.method === "MOBILE_MONEY" }} onPress={() => setPayout((s) => ({ ...s, method: "MOBILE_MONEY" }))} style={[styles.payoutMethod, payout.method === "MOBILE_MONEY" && styles.payoutMethodActive]}>
                      <Smartphone color={payout.method === "MOBILE_MONEY" ? colors.white : colors.primary} size={20} />
                      <AppText variant="bodySmall" weight="bold" tone={payout.method === "MOBILE_MONEY" ? "inverse" : "primary"}>Mobile money</AppText>
                      <AppText variant="caption" style={payout.method === "MOBILE_MONEY" ? styles.payoutMethodSubtitleActive : styles.payoutMethodSubtitle}>Wallet transfer</AppText>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityState={{ selected: payout.method === "BANK" }} onPress={() => setPayout((s) => ({ ...s, method: "BANK" }))} style={[styles.payoutMethod, payout.method === "BANK" && styles.payoutMethodActive]}>
                      <Landmark color={payout.method === "BANK" ? colors.white : colors.primary} size={20} />
                      <AppText variant="bodySmall" weight="bold" tone={payout.method === "BANK" ? "inverse" : "primary"}>Bank account</AppText>
                      <AppText variant="caption" style={payout.method === "BANK" ? styles.payoutMethodSubtitleActive : styles.payoutMethodSubtitle}>Finance transfer</AppText>
                    </Pressable>
                  </View>
                  {payout.method === "MOBILE_MONEY" ? <>
                    <AppText variant="caption" weight="bold" tone="muted">SELECT MOBILE NETWORK</AppText>
                    <View style={styles.providerChoices}>
                      {MOBILE_PROVIDERS.map(({ code, label }) => <Pressable key={code} accessibilityRole="button" accessibilityState={{ selected: payout.mobileMoneyProvider === code }} onPress={() => setPayout((s) => ({ ...s, mobileMoneyProvider: code }))} style={[styles.providerChip, payout.mobileMoneyProvider === code && styles.providerChipActive]}><AppText variant="caption" weight="bold" tone={payout.mobileMoneyProvider === code ? "inverse" : "primary"}>{label}</AppText></Pressable>)}
                    </View>
                    <AppInput label="Mobile wallet number" placeholder="e.g. 0712 345 678" value={payout.mobileMoneyNumber} onChangeText={(v) => setPayout((s) => ({ ...s, mobileMoneyNumber: v }))} keyboardType="phone-pad" />
                    <View style={styles.payoutProcessNote}><Shield color={colors.primary} size={17} /><AppText variant="caption" tone="muted" style={{ flex: 1 }}>The wallet provider checks the registered holder's name before you confirm.</AppText></View>
                  </> : <>
                    <AppText variant="caption" weight="bold" tone="muted">SELECT BANK</AppText>
                    <View style={styles.providerChoices}>
                      {(["CRDB", "NBC", "NMB"] as const).map((bank) => <Pressable key={bank} accessibilityRole="button" accessibilityState={{ selected: payout.bankName === bank }} onPress={() => setPayout((s) => ({ ...s, bankName: bank }))} style={[styles.bankChoice, payout.bankName === bank && styles.bankChoiceActive]}><AppText variant="bodySmall" weight="bold" tone={payout.bankName === bank ? "inverse" : "primary"}>{bank}</AppText></Pressable>)}
                    </View>
                    <AppInput label="Account holder" placeholder="Name registered with your bank" value={payout.bankAccountName || registeredName} onChangeText={(v) => setPayout((s) => ({ ...s, bankAccountName: v }))} error={accountNameMismatch ? "Use your registered name." : undefined} />
                    <AppInput label="Account number" placeholder="Enter your bank account number" value={payout.bankAccountNumber} onChangeText={(v) => setPayout((s) => ({ ...s, bankAccountNumber: v }))} keyboardType="number-pad" />
                    <AppInput label="Branch" placeholder="Your bank branch" value={payout.bankBranch} onChangeText={(v) => setPayout((s) => ({ ...s, bankBranch: v }))} />
                    <View style={styles.payoutProcessNote}><Shield color={colors.primary} size={17} /><AppText variant="caption" tone="muted" style={{ flex: 1 }}>NoLSAF finance processes approved bank payouts manually.</AppText></View>
                  </>}
                  {payoutChallenge ? (
                    <View style={styles.verifiedDestination}>
                      <View style={styles.payoutSectionHeader}><BadgeCheck color={colors.primary} size={18} /><AppText variant="bodySmall" weight="bold">Account holder verified</AppText></View>
                      <AppText variant="bodySmall" weight="bold">{payoutChallenge.destination.accountName}</AppText>
                      <AppText variant="caption" tone="muted">{payoutProviderName(payoutChallenge.destination.provider)} · {payoutChallenge.destination.accountNumber}</AppText>
                      <AppButton title="Confirm payout destination" loading={savingPayout} onPress={confirmPayout} />
                    </View>
                  ) : <AppButton title="Verify payout destination" loading={savingPayout} disabled={payout.method === "BANK" ? accountNameMismatch || !payout.bankName || !payout.bankAccountNumber : !payout.mobileMoneyProvider || payout.mobileMoneyNumber.replace(/\D/g, "").length < 9} onPress={savePayout} />}
                  {payoutMessage ? <AppText variant="caption" tone={payoutChallenge ? "primary" : "danger"}>{payoutMessage}</AppText> : null}
                </View>
              ) : null}
            </View>
            ) : null}

            {activeSection === "documents" ? (
            <View style={styles.profileFeatureStack}>
              <View style={styles.documentsHero}>
                <View style={styles.documentsHeroTop}><View style={styles.documentsHeroIcon}><FileText color={colors.primary} size={23} /></View><AppText variant="caption" weight="bold" tone="primary">DRIVER RECORDS</AppText></View>
                <AppText variant="titleSm" weight="bold">Documents</AppText>
                <AppText variant="bodySmall" tone="muted">Keep your licence, identity and vehicle records current.</AppText>
                <View style={styles.documentProgress}>
                  <AppText variant="titleSm" weight="bold">{DOCUMENT_TYPES.filter(({ type }) => profile.documents?.find((d) => d.type === type && d.status === "APPROVED")).length} / {DOCUMENT_TYPES.length}</AppText>
                  <AppText variant="caption" tone="muted">approved records</AppText>
                </View>
              </View>
              {documentError ? <View style={styles.documentAlert}><AlertCircle color="#b45309" size={17} /><AppText variant="caption" tone="danger" style={{ flex: 1 }}>{documentError}</AppText></View> : null}
              <View style={styles.documentList}>
                {DOCUMENT_TYPES.map(({ type, label, icon: Icon }, index) => {
                  const doc = profile.documents?.find((d) => d.type === type);
                  const expiry = type === "DRIVER_LICENSE" ? getDocumentExpiryDate(doc) : null;
                  return <View key={type} style={[styles.documentListRow, index > 0 && styles.documentListDivider]}>
                    <View style={styles.documentIconWrap}><Icon color={colors.primary} size={19} /></View>
                    <View style={styles.documentInfo}>
                      <AppText variant="bodySmall" weight="bold">{label}</AppText>
                      <AppText variant="caption" tone={doc?.status === "APPROVED" ? "success" : "muted"}>{doc ? doc.status.replace(/_/g, " ").toLowerCase() : "Not uploaded"}{expiry ? ` · Expires ${formatDate(expiry)}` : ""}</AppText>
                      {doc?.reason ? <AppText variant="caption" tone="danger">{doc.reason}</AppText> : null}
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${doc ? "Update" : "Upload"} ${label}`} onPress={() => { if (type === "DRIVER_LICENSE") { setRenewingLicense(true); setDocumentError(null); } else void handlePickDocument(type); }} style={styles.documentRowAction}>
                      {documentUploading === type ? <AppText variant="caption" weight="bold" tone="primary">Uploading</AppText> : <ChevronRight color={colors.primary} size={20} />}
                    </Pressable>
                  </View>;
                })}
              </View>
              {renewingLicense ? <View style={styles.editorPanel}>
                <View style={styles.editorHeader}><View><AppText variant="titleSm" weight="bold">Update driving licence</AppText><AppText variant="caption" tone="muted">Enter the new expiry before uploading.</AppText></View><Pressable accessibilityRole="button" onPress={() => setRenewingLicense(false)}><X color={colors.mutedText} size={20} /></Pressable></View>
                <AppInput label="Licence expiry date" value={licenseExpiresOn} onChangeText={setLicenseExpiresOn} placeholder="YYYY-MM-DD" />
                <AppButton title="Choose licence photo" loading={documentUploading === "DRIVER_LICENSE"} onPress={() => handlePickDocument("DRIVER_LICENSE")} />
              </View> : null}
            </View>
            ) : null}

            {activeSection === "account" ? (
            <AppCard tone="warning">
              <AppStack gap={3}>
                <AppText variant="titleSm" weight="bold">
                  Delete account
                </AppText>
                <AppText variant="bodySmall" tone="muted">
                  This permanently deletes your NoLSAF driver account. You cannot do this while you have a trip in progress.
                </AppText>
                <AppButton title="Delete my account" variant="danger" onPress={() => setDeleteStep("confirm")} />
                {deleteError ? (
                  <AppText variant="caption" tone="danger">
                    {deleteError}
                  </AppText>
                ) : null}
              </AppStack>
            </AppCard>
            ) : null}
          </AppStack>
        ) : null}
      </ScrollView>

      {profile && licenseExpiry ? (
        <View ref={idCardExportRef} collapsable={false} style={idStyles.exportSheet}>
          <View style={idStyles.exportCardWrap}>
            <DriverIdCardPreview profile={profile} licenseExpiry={licenseExpiry} verificationUrl={verificationUrl} side="front" />
          </View>
          <View style={idStyles.exportCardWrap}>
            <DriverIdCardPreview profile={profile} licenseExpiry={licenseExpiry} verificationUrl={verificationUrl} side="back" />
          </View>
        </View>
      ) : null}

      <Modal visible={deleteStep !== null} transparent animationType="fade" onRequestClose={closeDeleteFlow}>
        <View style={deleteStyles.overlay}>
          <View style={deleteStyles.sheet}>
            {deleteStep === "confirm" ? (
              <AppStack gap={4}>
                <View style={deleteStyles.iconCircle}>
                  <Trash2 color={colors.danger} size={20} />
                </View>
                <AppStack gap={1}>
                  <AppText variant="title" weight="bold" style={deleteStyles.center}>
                    Delete your account?
                  </AppText>
                  <AppText variant="bodySmall" tone="muted" style={deleteStyles.center}>
                    This action is permanent and irreversible. Before you continue, understand what will be lost.
                  </AppText>
                </AppStack>
                <View style={deleteStyles.warningBox}>
                  <AppStack gap={2}>
                    {[
                      "Your driver profile, ratings, and trip history will be permanently deleted.",
                      "Pending payouts or outstanding balances may be forfeited.",
                      "Any active bookings linked to your account will be cancelled.",
                      "You will lose access immediately. No recovery is possible."
                    ].map((item) => (
                      <View key={item} style={deleteStyles.warningRow}>
                        <AlertCircle color={colors.danger} size={14} />
                        <AppText variant="caption" tone="danger" style={deleteStyles.warningText}>
                          {item}
                        </AppText>
                      </View>
                    ))}
                  </AppStack>
                </View>
                <AppStack gap={2}>
                  <AppButton title="Yes, continue" variant="danger" onPress={() => setDeleteStep("verify")} />
                  <AppButton title="No, keep my account" variant="ghost" onPress={closeDeleteFlow} />
                </AppStack>
              </AppStack>
            ) : deleteStep === "verify" ? (
              <AppStack gap={4}>
                <Pressable accessibilityRole="button" onPress={() => setDeleteStep("confirm")} style={deleteStyles.backRow}>
                  <ArrowLeft color={colors.mutedText} size={16} />
                  <AppText variant="caption" weight="bold" tone="muted">
                    Back
                  </AppText>
                </Pressable>
                <View style={deleteStyles.iconCircle}>
                  <Shield color={colors.danger} size={20} />
                </View>
                <AppStack gap={1}>
                  <AppText variant="title" weight="bold" style={deleteStyles.center}>
                    Final confirmation
                  </AppText>
                  <AppText variant="bodySmall" tone="muted" style={deleteStyles.center}>
                    Type your full name exactly as registered to confirm deletion.
                  </AppText>
                </AppStack>
                <View style={deleteStyles.nameBox}>
                  <AppText variant="bodySmall" weight="bold" style={deleteStyles.center}>
                    {registeredName || "Not set"}
                  </AppText>
                </View>
                <AppInput
                  label="Your full name"
                  placeholder="Type your full name"
                  value={deleteNameInput}
                  onChangeText={setDeleteNameInput}
                  autoCapitalize="words"
                  autoCorrect={false}
                  autoFocus
                />
                <AppButton
                  title="Permanently delete my account"
                  variant="danger"
                  loading={deleting}
                  disabled={!registeredName || deleteNameInput.trim() !== registeredName}
                  onPress={confirmDeleteAccount}
                />
                <AppText variant="caption" tone="muted" style={deleteStyles.center}>
                  This cannot be undone.
                </AppText>
                {deleteError ? (
                  <AppText variant="caption" tone="danger" style={deleteStyles.center}>
                    {deleteError}
                  </AppText>
                ) : null}
              </AppStack>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal visible={showIdCard && Boolean(profile)} transparent animationType="fade" onRequestClose={() => setShowIdCard(false)}>
        <View style={idStyles.overlay}>
          <View style={idStyles.sheet}>
            <View style={idStyles.modalHeader}>
              <AppText variant="titleSm" weight="bold" tone="inverse">
                NoLSAF Driver ID
              </AppText>
              <Pressable accessibilityRole="button" onPress={() => setShowIdCard(false)} style={idStyles.closeButton}>
                <X color={colors.white} size={20} />
              </Pressable>
            </View>
            <View style={idStyles.sideTabs}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={idCardSide === "front" ? "Show back side" : "Show front side"}
                onPress={() => setIdCardSide((side) => (side === "front" ? "back" : "front"))}
                style={idStyles.sideToggle}
              >
                <AppText variant="caption" weight="bold" tone="inverse">{idCardSide === "front" ? "View back" : "View front"}</AppText>
              </Pressable>
            </View>
            {profile ? <DriverIdCardPreview profile={profile} licenseExpiry={licenseExpiry} verificationUrl={verificationUrl} side={idCardSide} /> : null}
            <AppStack gap={2}>
              <AppButton title="Download ID card" icon={<Download color={colors.white} size={18} />} disabled={!idCardReady} loading={sharingIdCard} onPress={shareDriverIdCard} />
              {!idCardReady ? (
                <AppText variant="caption" tone="inverse" style={idStyles.center}>
                  Complete the missing profile details before downloading.
                </AppText>
              ) : null}
              {idCardError ? (
                <AppText variant="caption" tone="inverse" style={idStyles.center}>
                  {idCardError}
                </AppText>
              ) : null}
            </AppStack>
          </View>
        </View>
      </Modal>

      <Modal visible={contactChange !== null} transparent animationType="fade" onRequestClose={closeContactChange}>
        <View style={styles.contactModalOverlay}>
          <View style={styles.contactModalSheet}>
            <View style={styles.contactModalHeader}>
              <AppText variant="title" weight="bold">
                {contactChange?.field === "phone" ? "Change phone number" : "Change email address"}
              </AppText>
              <Pressable accessibilityRole="button" onPress={closeContactChange}>
                <X color={colors.mutedText} size={22} />
              </Pressable>
            </View>
            {contactChange?.step === "enter" ? (
              <AppStack gap={3}>
                <AppText variant="bodySmall" tone="muted">
                  Enter your new {contactChange.field === "phone" ? "phone number" : "email address"}. We'll send a verification code to confirm it's yours.
                </AppText>
                <AppInput
                  label={contactChange.field === "phone" ? "New phone number" : "New email address"}
                  value={contactChange.value}
                  onChangeText={(v) => setContactChange((m) => (m ? { ...m, value: v, error: null } : m))}
                  keyboardType={contactChange.field === "phone" ? "phone-pad" : "email-address"}
                  autoCapitalize="none"
                />
                {contactChange.error ? (
                  <AppText variant="caption" style={styles.contactModalError}>
                    {contactChange.error}
                  </AppText>
                ) : null}
                <AppButton title="Send verification code" loading={contactChange.loading} onPress={requestContactCode} />
              </AppStack>
            ) : null}
            {contactChange?.step === "verify" ? (
              <AppStack gap={3}>
                <AppText variant="bodySmall" tone="muted">
                  Enter the verification code we sent to {contactChange.value}.
                </AppText>
                <AppInput
                  label="Verification code"
                  value={contactChange.otp}
                  onChangeText={(v) => setContactChange((m) => (m ? { ...m, otp: v, error: null } : m))}
                  keyboardType="number-pad"
                />
                {contactChange.error ? (
                  <AppText variant="caption" style={styles.contactModalError}>
                    {contactChange.error}
                  </AppText>
                ) : null}
                <AppButton title="Confirm" loading={contactChange.loading} onPress={confirmContactCode} />
                <Pressable accessibilityRole="button" onPress={() => setContactChange((m) => (m ? { ...m, step: "enter", otp: "", error: null } : m))}>
                  <AppText variant="caption" weight="bold" tone="primary" style={styles.center}>
                    Use a different {contactChange.field === "phone" ? "number" : "email"}
                  </AppText>
                </Pressable>
              </AppStack>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeScreen>
  );
}

function LockedHint() {
  return (
    <View style={styles.lockedPill}>
      <Lock color={colors.mutedText} size={12} />
      <AppText variant="caption" weight="bold" tone="muted" style={styles.lockedPillText}>
        Locked
      </AppText>
    </View>
  );
}

type LockableFieldProps = Omit<ComponentProps<typeof AppInput>, "editable" | "style" | "hint"> & {
  value: string;
  onChangeText: (value: string) => void;
  locked: boolean;
};

function LockableField({ value, onChangeText, locked, ...rest }: LockableFieldProps) {
  return (
    <AppInput
      {...rest}
      value={value}
      onChangeText={locked ? undefined : onChangeText}
      editable={!locked}
      style={locked ? styles.lockedInput : undefined}
      hint={locked ? <LockedHint /> : undefined}
    />
  );
}

function DriverIdCardPreview({
  profile,
  licenseExpiry,
  verificationUrl,
  side = "front"
}: {
  profile: DriverProfile;
  licenseExpiry: Date | null;
  verificationUrl: string;
  side?: "front" | "back";
}) {
  const name = profile.fullName || profile.name || "Driver";
  const plate = profile.plateNumber || profile.vehiclePlate || "—";
  const vehicle = [profile.vehicleMake, profile.vehicleType].filter(Boolean).join(" · ") || "—";
  const area = profile.operationArea || profile.region || profile.district || "Tanzania";
  const code = profile.driverVerificationCode || "Not issued";

  if (side === "back") {
    return <View style={idStyles.card}>
      <View style={idStyles.backContent}>
        <View style={idStyles.cardBrandRow}>
          <AppText weight="extraBold" style={idStyles.cardBrand}>NoLSAF</AppText>
          <AppText weight="bold" style={idStyles.cardBrandType}>DRIVER IDENTIFICATION</AppText>
        </View>
        <View style={idStyles.backCenter}>
          <View style={idStyles.backShield}><Shield color="#bceadd" size={27} /></View>
          <AppText variant="titleSm" weight="bold" style={idStyles.backHeading}>Verify before every trip</AppText>
          <AppText variant="caption" style={idStyles.backBody}>Match this driver's name, photo, vehicle plate and active status with the live NoLSAF record.</AppText>
        </View>
        <View style={idStyles.backBottom}>
          <AppText variant="caption" style={idStyles.backCode}>{code}</AppText>
          <AppText variant="caption" style={idStyles.backWebsite}>nolsaf.com</AppText>
        </View>
      </View>
    </View>;
  }

  return <View style={idStyles.card}>
    <View style={idStyles.frontContent}>
      <View style={idStyles.cardBrandRow}>
        <AppText weight="extraBold" style={idStyles.cardBrand}>NoLSAF</AppText>
        <AppText weight="bold" style={idStyles.cardBrandType}>DRIVER IDENTIFICATION</AppText>
      </View>
      <View style={idStyles.frontPrimary}>
        <View style={idStyles.cardPhoto}>
          {profile.avatarUrl ? <Image source={{ uri: profile.avatarUrl }} style={idStyles.cardPhotoImage} /> : <AppText weight="extraBold" style={idStyles.cardInitial}>{(name[0] || "D").toUpperCase()}</AppText>}
        </View>
        <View style={idStyles.cardIdentity}>
          <AppText variant="bodySmall" weight="extraBold" numberOfLines={2} style={idStyles.driverName}>{name}</AppText>
          <AppText variant="caption" weight="bold" style={idStyles.certText}>{profile.isVipDriver ? "PREMIUM DRIVER" : "APPROVED DRIVER"}</AppText>
          <AppText variant="caption" numberOfLines={1} style={idStyles.cardCode}>{code}</AppText>
        </View>
        <View style={idStyles.qrWrap}>
          {verificationUrl ? <QrCodeGraphic value={verificationUrl} /> : <Shield color={colors.mutedText} size={38} />}
        </View>
      </View>
      <View style={idStyles.frontDetails}>
        <View style={idStyles.frontDetail}><AppText variant="caption" style={idStyles.detailLabel}>VEHICLE</AppText><AppText variant="caption" weight="bold" numberOfLines={1} style={idStyles.detailValue}>{vehicle}</AppText></View>
        <View style={idStyles.frontDetail}><AppText variant="caption" style={idStyles.detailLabel}>PLATE</AppText><AppText variant="caption" weight="bold" numberOfLines={1} style={idStyles.detailValue}>{plate}</AppText></View>
        <View style={idStyles.frontDetail}><AppText variant="caption" style={idStyles.detailLabel}>AREA</AppText><AppText variant="caption" weight="bold" numberOfLines={1} style={idStyles.detailValue}>{area}</AppText></View>
      </View>
      <View style={idStyles.frontFooter}><AppText variant="caption" style={idStyles.footerLabel}>VALID UNTIL  {formatDate(licenseExpiry)}</AppText><AppText variant="caption" style={idStyles.footerLabel}>SCAN TO VERIFY</AppText></View>
    </View>
  </View>;
}

function QrCodeGraphic({ value }: { value: string }) {
  const qr = QRCode.create(value || "NOLSAF", { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const quiet = 4;
  const viewBoxSize = size + quiet * 2;
  const cells = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.modules.get(row, col)) {
        cells.push(<Rect key={`${row}-${col}`} x={col + quiet} y={row + quiet} width={1} height={1} fill="#081827" />);
      }
    }
  }
  return (
    <Svg width={56} height={56} viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}>
      <Rect x={0} y={0} width={viewBoxSize} height={viewBoxSize} fill="#ffffff" />
      {cells}
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4]
  },
  headerEyebrow: { color: colors.primary, letterSpacing: 1.2 },
  tabsScroll: { flexGrow: 0, height: 60, maxHeight: 60, marginTop: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border },
  tabsContent: { gap: spacing[2], paddingHorizontal: spacing[4], alignItems: "center", paddingVertical: 7 },
  tab: { height: 40, flexDirection: "row", alignItems: "center", gap: spacing[1], paddingHorizontal: spacing[3], borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  tabActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  tabText: { color: colors.mutedText },
  tabTextActive: { color: colors.white },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  scrollContent: {
    gap: spacing[4],
    padding: spacing[4],
    paddingBottom: spacing[8]
  },
  sectionLead: { gap: spacing[1], paddingHorizontal: spacing[1] },
  profileSummary: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  profileSummaryText: { flex: 1, minWidth: 0, gap: 3 },
  profileStatus: { flexDirection: "row", alignItems: "center", gap: 4 },
  photoAction: { alignItems: "center", justifyContent: "center", gap: 2, width: 52, height: 47, borderRadius: 10, backgroundColor: colors.brand[50] },
  idPanel: { gap: 14, padding: 15, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  contactFacts: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.white },
  contactFact: { gap: spacing[2], padding: spacing[3], borderBottomWidth: 1, borderBottomColor: colors.border },
  contactFactTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  contactFactBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  contactValue: { flex: 1, minWidth: 0 },
  formDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing[1] },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand[50],
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.brand[100]
  },
  avatarImageWrap: {
    alignItems: "center",
    justifyContent: "center"
  },
  avatarImage: {
    width: 50,
    height: 50,
    borderRadius: 12
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: spacing[1]
  },
  idCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 0
  },
  idCardIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ecfdf5",
    borderWidth: 1,
    borderColor: "#a7f3d0"
  },
  idCardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2],
    minWidth: 0
  },
  idCardTitle: {
    flexShrink: 1,
    minWidth: 0
  },
  idCardSubtitle: {
    lineHeight: 18
  },
  idCardStatusPill: {
    flexShrink: 0,
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing[2],
    paddingVertical: 3
  },
  idCardStatusReady: {
    backgroundColor: "#ecfdf5",
    borderColor: "#a7f3d0"
  },
  idCardStatusBlocked: {
    backgroundColor: "#fff7ed",
    borderColor: "#fed7aa"
  },
  idCardStatusReadyText: {
    color: "#047857",
    letterSpacing: 0.8
  },
  idCardStatusBlockedText: {
    color: "#b45309",
    letterSpacing: 0.8
  },
  idReadyBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: "#a7f3d0",
    backgroundColor: "#ecfdf5",
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3]
  },
  idReadyDot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
    backgroundColor: "#10b981"
  },
  idReadyText: {
    color: "#065f46",
    flex: 1,
    minWidth: 0
  },
  missingBox: {
    gap: spacing[3],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#fde68a",
    backgroundColor: "#fffbeb",
    padding: spacing[3]
  },
  missingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  missingTitle: {
    color: "#92400e",
    letterSpacing: 0.2
  },
  missingChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2]
  },
  missingChip: {
    maxWidth: "100%",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "#fed7aa",
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },
  missingChipText: {
    color: "#475569"
  },
  missingChipMore: {
    borderRadius: radius.full,
    backgroundColor: "#f59e0b",
    paddingHorizontal: spacing[2],
    paddingVertical: 5
  },
  missingChipMoreText: {
    color: colors.white
  },
  idCardActions: {
    flexDirection: "row",
    gap: spacing[2],
    alignItems: "stretch"
  },
  idCardAction: {
    flex: 1,
    minWidth: 0
  },
  toggleRow: {
    flexDirection: "row",
    gap: spacing[2],
    flexWrap: "wrap"
  },
  languageScrollContent: {
    gap: spacing[2],
    paddingVertical: spacing[1],
    paddingRight: spacing[2]
  },
  languageChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  languageChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  toggle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[1],
    paddingVertical: spacing[2],
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border
  },
  toggleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary
  },
  payoutSection: {
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  payoutSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    marginBottom: spacing[1]
  },
  providerChoices: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  providerChip: { borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  providerChipActive: { borderColor: colors.primary, backgroundColor: colors.primary },
  verifiedDestination: { gap: spacing[2], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.brand[200], backgroundColor: colors.brand[50], padding: spacing[3] },
  revealButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  documentCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    padding: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  documentIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center"
  },
  documentInfo: {
    flex: 1,
    minWidth: 0,
    gap: spacing[1]
  },
  documentButton: {
    alignSelf: "center"
  },
  profileFeatureStack: { gap: spacing[3] },
  detailSurface: { backgroundColor: colors.white, borderRadius: 22, padding: spacing[4], borderWidth: 1, borderColor: "#d9e9e5", marginBottom: spacing[3] },
  detailHeading: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingBottom: spacing[3], borderBottomWidth: 1, borderColor: "#e8efed", marginBottom: spacing[1] },
  detailHeadingIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: "#e6f5f1", alignItems: "center", justifyContent: "center" },
  payoutHero: { backgroundColor: "#063d39", borderRadius: 24, padding: spacing[5], gap: spacing[2] },
  featureIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: "#17655d", alignItems: "center", justifyContent: "center", marginBottom: spacing[2] },
  featureTitle: { color: colors.white },
  featureSubtitle: { color: "#c5e2dc", lineHeight: 21 },
  featureRule: { height: 1, backgroundColor: "#31746c", marginVertical: spacing[2] },
  featureStatusRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  featureStatusText: { color: "#e9f9f5" },
  savedBank: { backgroundColor: colors.white, borderRadius: 22, padding: spacing[4], gap: spacing[2], borderWidth: 1, borderColor: "#d9e9e5" },
  payoutProcessNote: { flexDirection: "row", gap: spacing[2], alignItems: "flex-start", backgroundColor: "#edf6f4", borderRadius: 13, padding: spacing[3] },
  payoutMethods: { flexDirection: "row", gap: spacing[2] },
  payoutMethod: { flex: 1, minWidth: 0, minHeight: 96, alignItems: "flex-start", justifyContent: "center", gap: 4, borderRadius: 16, padding: spacing[3], backgroundColor: "#edf5f3", borderWidth: 1, borderColor: "#d8e7e3" },
  payoutMethodActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  payoutMethodSubtitle: { color: colors.mutedText, fontSize: 11 },
  payoutMethodSubtitleActive: { color: "#c9e9e4", fontSize: 11 },
  savedBankTop: { flexDirection: "row", alignItems: "center", gap: spacing[3], marginBottom: spacing[3] },
  bankEmblem: { width: 48, height: 48, borderRadius: 16, backgroundColor: "#e6f5f1", alignItems: "center", justifyContent: "center" },
  featureAction: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#e4efec", paddingTop: spacing[3], marginTop: spacing[2] },
  editorPanel: { backgroundColor: colors.white, borderRadius: 22, padding: spacing[4], gap: spacing[3], borderWidth: 1, borderColor: "#d9e9e5" },
  editorHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: spacing[2], marginBottom: spacing[1] },
  bankChoice: { flex: 1, alignItems: "center", borderRadius: 12, paddingVertical: spacing[3], backgroundColor: "#edf5f3" },
  bankChoiceActive: { backgroundColor: colors.primary },
  documentsHero: { backgroundColor: "#eaf5f2", borderRadius: 24, padding: spacing[4], gap: spacing[2] },
  documentsHeroTop: { flexDirection: "row", alignItems: "center", gap: spacing[2], marginBottom: spacing[2] },
  documentsHeroIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  documentProgress: { flexDirection: "row", alignItems: "baseline", gap: spacing[2], marginTop: spacing[3], paddingTop: spacing[3], borderTopWidth: 1, borderColor: "#cae5dd" },
  documentAlert: { flexDirection: "row", gap: spacing[2], alignItems: "center", borderRadius: 14, backgroundColor: "#fff5e8", padding: spacing[3] },
  documentList: { borderRadius: 22, backgroundColor: colors.white, paddingHorizontal: spacing[4], borderWidth: 1, borderColor: "#d9e9e5" },
  documentListRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[4] },
  documentListDivider: { borderTopWidth: 1, borderTopColor: "#e8efed" },
  documentRowAction: { width: 30, height: 36, alignItems: "center", justifyContent: "center" },
  lockedInput: {
    backgroundColor: colors.surface,
    color: colors.mutedText
  },
  lockedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[2],
    paddingVertical: 3
  },
  lockedPillText: {
    letterSpacing: 0.4
  },
  lockedHelp: {
    marginTop: -spacing[1],
    lineHeight: 18
  },
  unverifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    borderRadius: radius.full,
    backgroundColor: "#fef3c7",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1]
  },
  unverifiedPillText: {
    color: "#b45309",
    textTransform: "uppercase"
  },
  changeContactRow: {
    alignSelf: "flex-start",
    marginTop: -spacing[1],
    marginBottom: spacing[1],
    paddingVertical: spacing[1]
  },
  contactModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
    justifyContent: "flex-end"
  },
  contactModalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing[5],
    gap: spacing[3]
  },
  contactModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  contactModalError: {
    color: colors.danger
  },
  center: {
    textAlign: "center"
  }
});

const idStyles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", backgroundColor: "rgba(4,16,26,0.82)", padding: spacing[3] },
  sheet: { gap: spacing[3], borderRadius: 24, backgroundColor: "#112f3b", padding: spacing[3] },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing[1] },
  closeButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  sideTabs: { flexDirection: "row", justifyContent: "center" },
  sideToggle: { minWidth: 132, alignItems: "center", borderRadius: 12, paddingVertical: 7, backgroundColor: "rgba(255,255,255,0.10)" },
  center: { textAlign: "center" },
  exportSheet: { position: "absolute", left: -10000, top: 0, width: ID_CARD_EXPORT_WIDTH, padding: 24, gap: 16, backgroundColor: colors.white },
  exportCardWrap: { width: ID_CARD_EXPORT_WIDTH - 48, height: (ID_CARD_EXPORT_WIDTH - 48) / ID_CARD_ASPECT_RATIO },
  card: { width: "100%", aspectRatio: ID_CARD_ASPECT_RATIO, borderRadius: 18, overflow: "hidden", backgroundColor: "#102d3e", borderWidth: 1, borderColor: "#2c5c67" },
  frontContent: { flex: 1, paddingLeft: 17, paddingRight: 12, paddingTop: 11, paddingBottom: 9, justifyContent: "space-between" },
  cardBrandRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardBrand: { color: colors.white, fontSize: 15, letterSpacing: 0.1 },
  cardBrandType: { color: "#b7d8d5", fontSize: 8, letterSpacing: 1.1 },
  frontPrimary: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 75 },
  cardPhoto: { width: 60, height: 70, borderRadius: 10, overflow: "hidden", backgroundColor: "#285361", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#5cae9d" },
  cardPhotoImage: { width: "100%", height: "100%" },
  cardInitial: { color: colors.white, fontSize: 27 },
  cardIdentity: { flex: 1, minWidth: 0, justifyContent: "center", gap: 3 },
  driverName: { color: colors.white, fontSize: 17, lineHeight: 19 },
  certText: { color: "#75dfbf", fontSize: 8, letterSpacing: 0.7 },
  cardCode: { color: "#d4e7e6", fontSize: 9, letterSpacing: 0.2 },
  qrWrap: { width: 62, height: 62, borderRadius: 9, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", padding: 3 },
  frontDetails: { flexDirection: "row", gap: 7, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.18)", paddingTop: 7 },
  frontDetail: { flex: 1, minWidth: 0, gap: 2 },
  detailLabel: { color: "#9cc0c0", fontSize: 7, letterSpacing: 0.7 },
  detailValue: { color: colors.white, fontSize: 9 },
  frontFooter: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.12)", paddingTop: 5 },
  footerLabel: { color: "#c1dfda", fontSize: 8, letterSpacing: 0.3 },
  backContent: { flex: 1, paddingLeft: 18, paddingRight: 15, paddingTop: 12, paddingBottom: 12, justifyContent: "space-between" },
  backCenter: { alignItems: "center", gap: 5, paddingHorizontal: 14 },
  backShield: { width: 39, height: 39, borderRadius: 13, backgroundColor: "#285967", alignItems: "center", justifyContent: "center" },
  backHeading: { color: colors.white, fontSize: 15 },
  backBody: { color: "#c8e2df", textAlign: "center", fontSize: 10, lineHeight: 14 },
  backBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "rgba(255,255,255,0.18)", paddingTop: 7 },
  backCode: { color: colors.white, fontSize: 9 },
  backWebsite: { color: "#76dcc1", fontSize: 9 }
});

const deleteStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(2,6,23,0.42)",
    padding: spacing[4]
  },
  sheet: {
    borderRadius: radius.xl,
    backgroundColor: colors.white,
    padding: spacing[5]
  },
  iconCircle: {
    alignSelf: "center",
    width: 44,
    height: 44,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca"
  },
  center: {
    textAlign: "center"
  },
  warningBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
    padding: spacing[3]
  },
  warningRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[2]
  },
  warningText: {
    flex: 1,
    minWidth: 0
  },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
    alignSelf: "flex-start"
  },
  nameBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[3]
  }
});
