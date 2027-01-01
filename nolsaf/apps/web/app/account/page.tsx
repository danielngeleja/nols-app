"use client";
/* eslint-disable @next/next/no-img-element -- photos already come sized from the image host */
import { useEffect, useState, useRef } from "react";
import apiClient from "@/lib/apiClient";
import { AlertCircle, Camera, Check, Copy, Fingerprint, IdCard, KeyRound, Loader2, Mail, MapPin, MessageCircle, Phone, Share2, Smartphone, User } from "lucide-react";
import css from "@/components/account/account.module.css";
import AccountCard from "@/components/account/AccountCard";
import IdBoxes from "@/components/account/IdBoxes";
import DetailsLine, { type Detail } from "@/components/account/DetailsLine";
import { ContactPopup } from "@/app/(admin)/admin/profile/AccountPopup";
import TravelLine from "@/components/account/TravelLine";
import { NO_TRAVEL, travelFrom, type Travel } from "@/components/account/travel";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import card from "@/components/account/account-card.module.css";
import own from "./profile.module.css";
import Link from "next/link";

const api = apiClient;

type DetailKey = "photo" | "name" | "email" | "phone" | "address" | "nin";

export default function AccountIndex() {
  const [user, setUser] = useState<any>(null);
  const [form, setForm] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [referralLink, setReferralLink] = useState<string | null>(null);
  const [copied, setCopied] = useState<null | "link" | "code">(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  // Read after mount so server and client render the same markup first.
  const [canNativeShare, setCanNativeShare] = useState(false);
  useEffect(() => {
    setCanNativeShare(typeof (navigator as any).share === "function");
  }, []);
  /** The new ID number is whole. */
  const [idIsReady, setIdIsReady] = useState(false);
  /** The detail open under the line. Until one is touched, the first that is missing. */
  const [opened, setOpened] = useState<DetailKey | null | undefined>(undefined);
  const [changing, setChanging] = useState<"email" | "phone" | null>(null);
  const [travel, setTravel] = useState<Travel>(NO_TRAVEL);
  const [statsLoaded, setStatsLoaded] = useState(false);
  /** When the soonest unpaid stay or tour is released. */
  const paymentDeadline = travel.owed[0]?.until || null;
  const [, setNowTick] = useState(0);
  // Keep the countdown fresh, and drop the banner once the window closes
  useEffect(() => {
    if (!paymentDeadline) return;
    const id = window.setInterval(() => {
      setNowTick((t) => t + 1);
      // Window closed: reload counts so the banner and badges clear themselves
      if (Date.now() >= paymentDeadline) void loadStatsRef.current?.();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [paymentDeadline]);
  const loadStatsRef = useRef<null | (() => Promise<void>)>(null);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadProfile();
    loadStats();
  }, []);

  // Passkey count for the security check. null = unknown, so the check is skipped rather than shown as missing.
  const [passkeyCount, setPasskeyCount] = useState<number | null>(null);
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    api.get('/api/account/security/passkeys')
      .then((r) => { if (mounted) setPasskeyCount(Array.isArray(r?.data?.items) ? r.data.items.length : null); })
      .catch(() => { if (mounted) setPasskeyCount(null); });
    return () => { mounted = false; };
  }, [user]);

  // Deep links such as /account#profile-nin open on that field (used by the
  // sales team invite checklist).
  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    const id = window.location.hash.slice(1);
    if (!/^profile-[a-z]+$/.test(id)) return;
    if (id === "profile-address") setOpened("address");
    if (id === "profile-nin") setOpened("nin");
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => el?.focus(), 250);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loading]);

  // referral link best-effort
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    (async () => {
      try {
        const r = await api.get('/api/account/referral');
        if (!mounted) return;
        const referral = r?.data?.data ?? r?.data ?? {};
        if (referral?.code) {
          setReferralCode(String(referral.code));
          setReferralLink(`${window.location.origin}/account/register?ref=${encodeURIComponent(String(referral.code))}`);
          return;
        }
        if (referral?.link) { setReferralLink(String(referral.link)); return; }
      } catch (e) {
        // ignore
      }
      // No guessed fallback: codes are opaque and issued by the server, so a link
      // built here from an id or a random number would credit nobody.
      if (mounted) setReferralLink(null);
    })();
    return () => { mounted = false; };
  }, [user]);

  const loadProfile = async () => {
    try {
      const response = await api.get("/api/account/me");
      // API returns { ok: true, data: user } via sendSuccess — unwrap it
      const apiUser = response.data?.data ?? response.data;
      setUser(apiUser);
      setForm(apiUser);

      // OTP verification alone is not a completed traveller registration.
      // Require the same canonical identity fields used by API and mobile.
      const data = apiUser;
      const role = String(data?.role || '').toUpperCase();
      const isCustomer = role === 'CUSTOMER' || role === 'USER' || role === 'TRAVELLER' || role === '';
      const hasName = !!(data?.name || data?.fullName);
      const hasEmail = Boolean(String(data?.email || '').trim());
      const hasPhone = Boolean(String(data?.phone || '').trim());
      const hasPassword = data?.hasPassword !== false;
      const registrationComplete = data?.registrationStatus === 'COMPLETE' || (hasName && hasEmail && hasPhone);
      if (isCustomer && (!registrationComplete || !hasPassword) && typeof window !== 'undefined') {
        window.location.href = '/account/onboard/traveller';
        return;
      }
    } catch (err) {
      console.error("Failed to load profile", err);
      const anyErr: any = err as any;
      const status = anyErr?.response?.status;
      const code = anyErr?.response?.data?.code;
      if (status === 403 && code === "ACCOUNT_SUSPENDED") {
        return;
      }
      // Only redirect to login on auth errors (401/403), not network/server errors.
      // This prevents a transient 503 or network blip from silently logging the user out.
      if (status === 401 || status === 403) {
        try {
          if (typeof window !== "undefined") window.location.href = "/account/login";
        } catch {}
      }
    } finally {
      setLoading(false);
    }
  };

  const loadStats = async () => {
    // Each list fails soft: one that does not load never blocks the others.
    const [stays, rides, groups, tours, saved] = await Promise.allSettled([
      // Paid stays, and unpaid ones that can still be paid.
      api.get("/api/customer/bookings?page=1&pageSize=50&activeDraftsOnly=1"),
      api.get("/api/customer/rides?page=1&pageSize=50"),
      api.get("/api/customer/group-stays?page=1&pageSize=50"),
      api.get("/api/customer/tour-bookings?page=1&pageSize=50"),
      api.get("/api/customer/saved-properties?page=1&pageSize=4"),
    ]);
    setTravel(travelFrom({ stays, rides, groups, tours, saved }));
    setStatsLoaded(true);
  };
  loadStatsRef.current = loadStats;
  const handleAvatarClick = () => {
    avatarFileInputRef.current?.click();
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file');
      setTimeout(() => setError(null), 3000);
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      setError('Image size must be less than 5MB');
      setTimeout(() => setError(null), 3000);
      return;
    }

    try {
      // Create a preview URL
      const reader = new FileReader();
      reader.onloadend = () => {
        setForm({ ...form, avatarUrl: reader.result as string });
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error('Failed to process image', err);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const avatarFile = avatarFileInputRef.current?.files?.[0];
      let savedAvatarUrl =
        typeof form.avatarUrl === "string" && /^https?:\/\//i.test(form.avatarUrl.trim())
          ? form.avatarUrl.trim()
          : undefined;

      if (avatarFile) {
        const avatarUpload = new FormData();
        avatarUpload.append("file", avatarFile);
        avatarUpload.append("folder", "avatars");
        const uploadResponse = await api.post("/api/uploads/cloudinary/upload", avatarUpload);
        const uploadedUrl = String(uploadResponse.data?.secure_url || "").trim();
        if (!/^https:\/\/res\.cloudinary\.com\//i.test(uploadedUrl)) {
          throw new Error("Avatar upload did not return a valid image URL.");
        }
        savedAvatarUrl = uploadedUrl;
      }

      const payload: any = {
        fullName: form.fullName || form.name,
        address: String(form.address || "").trim(),
        // A number still being typed is never kept, whatever else is being saved.
        nin: String((idIsReady ? form.nin : user?.nin) || "").trim(),
      };
      if (savedAvatarUrl) {
        payload.avatarUrl = savedAvatarUrl;
      }

      // Store one shared URL on the User record. The booking, Sales, Owner and
      // other workspaces all read this same avatarUrl.
      await api.put('/api/account/profile', payload);

      setSuccess('Your details are saved.');
      setOpened(undefined);
      setIdIsReady(false);
      setUser({ ...(user ?? {}), ...payload });
      setForm((current: any) => ({ ...current, ...payload }));
      if (savedAvatarUrl) {
        try {
          window.dispatchEvent(new CustomEvent("account:avatarUrl", { detail: { avatarUrl: savedAvatarUrl } }));
          window.dispatchEvent(new CustomEvent("nolsaf:profile-updated", { detail: { avatarUrl: savedAvatarUrl } }));
        } catch {
          // The profile is already persisted; cross-header refresh is best effort.
        }
      }
      if (avatarFileInputRef.current) avatarFileInputRef.current.value = "";
      setTimeout(() => setSuccess(null), 3000);
      // Reload profile to get updated data
      await loadProfile();
    } catch (err: any) {
      console.error('Failed to save profile', err);
      setError(err?.response?.data?.error || 'Could not save profile');
      setTimeout(() => setError(null), 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (what: "link" | "code" = "link") => {
    const text = what === "code" ? referralCode : referralLink;
    if (!text) {
      setError('No referral link available');
      setTimeout(() => setError(null), 3000);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch (e) {
      setError('Could not copy to clipboard');
      setTimeout(() => setError(null), 3000);
    }
  };

  const referralMessage = referralLink ? `Join me on NoLSAF! Use my referral link: ${referralLink}` : "";

  const handleWhatsApp = () => {
    if (!referralLink) {
      setError('No referral link available');
      setTimeout(() => setError(null), 3000);
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(referralMessage)}`, '_blank', 'noopener,noreferrer');
  };


  /** The phone's own share sheet (Instagram, Telegram, Messages...). Falls back to copying. */
  const handleNativeShare = async () => {
    if (!referralLink) return;
    try {
      await (navigator as any).share({ title: "Join me on NoLSAF", text: "Join me on NoLSAF!", url: referralLink });
    } catch (e: any) {
      if (e?.name !== "AbortError") void handleCopy("link");
    }
  };

  if (loading) return <div className={own.wait} role="status" aria-label="Loading your account"><i /><i /><i /></div>;

  const name = form.fullName || form.name || user?.name || "", email = form.email || user?.email || "", phone = form.phone || "";
  const emailOk = Boolean(form.emailVerifiedAt || user?.emailVerifiedAt), phoneOk = Boolean(form.phoneVerifiedAt || user?.phoneVerifiedAt);
  const avatar = form.avatarUrl || user?.avatarUrl || "", newPhoto = Boolean(form.avatarUrl) && form.avatarUrl !== (user?.avatarUrl || undefined);
  const initials = String(name).trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");
  const same = (key: string) => String(form[key] || "").trim() === String(user?.[key] || "").trim();
  const savedName = String(user?.fullName || user?.name || "").trim();
  const dirty = !same("address") || (!savedName && Boolean(String(form.fullName || "").trim()));

  const undo = () => { setIdIsReady(false); setForm((current: any) => ({ ...current, fullName: user?.fullName ?? "", address: user?.address ?? "", nin: user?.nin ?? "" })); };
  const saveButtons = (changed: boolean, saved: unknown, ready = changed) => (saved && !changed ? null : <>{changed ? <button type="button" className={css.quiet} disabled={saving} onClick={undo}>Undo</button> : null}<button type="button" className={css.go} disabled={saving || !ready} aria-busy={saving || undefined} onClick={save}>{saving ? <Loader2 aria-hidden data-spin /> : null}{saving ? "Saving" : "Save"}</button></>);
  const contact = (field: "email" | "phone", value: string, ok: boolean) => (
    <><div><span>{!value ? "Used for your booking codes and receipts" : ok ? "Verified" : "Not verified yet"}</span><b>{value || (field === "email" ? "No email yet" : "No phone yet")}</b></div>
      <button type="button" className={ok ? css.quiet : css.go} onClick={() => setChanging(field)}>{!value ? "Add it" : ok ? "Change" : "Verify it"}</button></>
  );
  const details: Detail<DetailKey>[] = [
    { key: "photo", label: "Photo", Icon: Camera, ok: Boolean(user?.avatarUrl), said: user?.avatarUrl ? "Added" : "Add one", body: <><div><span>Your photo</span><b>{newPhoto ? "Ready to save" : user?.avatarUrl ? "Shown on your account" : "No photo yet"}</b></div>{newPhoto ? <button type="button" className={css.go} disabled={saving} onClick={save}>{saving ? <Loader2 aria-hidden data-spin /> : null}Save photo</button> : <button type="button" className={user?.avatarUrl ? css.quiet : css.go} onClick={handleAvatarClick}>{user?.avatarUrl ? "Change" : "Choose a photo"}</button>}</> },
    { key: "name", label: "Name", Icon: User, ok: Boolean(savedName), said: savedName || "Add it", body: savedName ? <div><span>The name on your bookings</span><b>{savedName}</b></div> : <><div className={card.field}><label htmlFor="profile-name">Your full name</label><input id="profile-name" value={form.fullName || ""} maxLength={160} autoComplete="name" onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></div>{saveButtons(dirty, savedName)}</> },
    { key: "email", label: "Email", Icon: Mail, ok: Boolean(email) && emailOk, said: !email ? "Add it" : emailOk ? email : "Verify it", body: contact("email", email, emailOk) },
    { key: "phone", label: "Phone", Icon: Phone, ok: Boolean(phone) && phoneOk, said: !phone ? "Add it" : phoneOk ? phone : "Verify it", body: contact("phone", phone, phoneOk) },
    { key: "address", label: "Address", Icon: MapPin, ok: Boolean(user?.address), said: user?.address || "Add it", body: <><div className={card.field}><label htmlFor="profile-address">Where you live</label><input id="profile-address" value={form.address || ""} maxLength={500} autoComplete="street-address" placeholder="Street, area, town" onChange={(event) => setForm({ ...form, address: event.target.value })} /></div>{saveButtons(dirty, user?.address)}</> },
    { key: "nin", label: "ID", Icon: IdCard, ok: Boolean(user?.nin), said: user?.nin ? "Saved" : "Add it", body: <><div className={card.short}><IdBoxes id="profile-nin" value={form.nin || ""} saved={user?.nin || ""} onChange={(nin, ready) => { setIdIsReady(ready); setForm((current: any) => ({ ...current, nin })); }} /></div>{saveButtons(!same("nin"), user?.nin, !same("nin") && idIsReady)}</> },
  ];
  const missing = details.filter((one) => !one.ok);
  const checks = [
    { label: "Password", Icon: KeyRound, done: user?.hasPassword !== false, ok: "Set", todo: "Create one", href: "/account/security" },
    { label: "Two-step", Icon: Smartphone, done: Boolean(user?.twoFactorEnabled), ok: "On", todo: "Turn on", href: "/account/security/2fa" },
    ...(passkeyCount === null ? [] : [{ label: "Passkey", Icon: Fingerprint, done: passkeyCount > 0, ok: passkeyCount === 1 ? "1 added" : `${passkeyCount} added`, todo: "Add one", href: "/account/security" }]),
  ];
  return (
    <div className={css.page}>
      <AccountCard title={name || "My account"}
        face={<button type="button" className={css.face} onClick={handleAvatarClick} aria-label="Change your photo">{avatar ? <img src={avatar} alt="" /> : initials || <User aria-hidden />}<span><Camera aria-hidden /></span></button>}
        says={newPhoto ? (
          <div className={own.photo}><button type="button" className={css.go} disabled={saving} onClick={save}>{saving ? <Loader2 aria-hidden data-spin /> : <Check aria-hidden />}Save photo</button>
            <button type="button" className={css.quiet} disabled={saving} onClick={() => { setForm((current: any) => ({ ...current, avatarUrl: user?.avatarUrl ?? null })); if (avatarFileInputRef.current) avatarFileInputRef.current.value = ""; }}>Cancel</button></div>
        ) : user?.createdAt ? <p>With NoLSAF since {new Date(user.createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}</p> : null}>
        {statsLoaded ? <TravelLine travel={travel} /> : <div className={pay.wait} role="status" aria-label="Reading your trips"><i /><i /><i /></div>}
        <input ref={avatarFileInputRef} type="file" accept="image/*" onChange={handleAvatarChange} hidden aria-label="Profile photo" />
      </AccountCard>

      {success ? <p className={css.note} role="status"><Check aria-hidden />{success}</p> : null}
      {error ? <p className={css.note} data-bad role="alert"><AlertCircle aria-hidden />{error}</p> : null}

      <section className={css.card} aria-labelledby="details">
        <header className={css.cardHead}><h2 id="details">Your details</h2>{missing.length ? <span className={css.care}>{missing.length} left to add</span> : <span className={css.good}><Check aria-hidden />Complete</span>}</header>
        <DetailsLine details={details} open={opened === undefined ? missing[0]?.key ?? null : opened} onOpen={setOpened} />
      </section>

      <div className={own.pair}>
        <section className={css.card} aria-labelledby="safe">
          <header className={css.cardHead}><h2 id="safe">Sign-in security</h2><Link href="/account/security">Manage</Link></header>
          <ul className={own.checks}>{checks.map((c) => <li key={c.label} data-ok={c.done || undefined}><i aria-hidden>{c.done ? <Check /> : <c.Icon />}</i><b>{c.label}</b>{c.done ? <span>{c.ok}</span> : <Link className={css.link} href={c.href}>{c.todo}</Link>}</li>)}</ul>
          {!user?.twoFactorEnabled ? <p className={own.tip}>With two-step on, a stolen password is not enough to get in.</p> : null}
        </section>

        <section className={css.card} aria-labelledby="invite">
          <header className={css.cardHead}><h2 id="invite">Invite friends</h2></header>
          <div className={own.invite}>
            <p>They join with your link, and you earn rewards.</p>
            {referralCode ? <button type="button" className={own.code} onClick={() => void handleCopy("code")} aria-label={`Copy your code ${referralCode}`}><b>{referralCode}</b>{copied === "code" ? <Check aria-hidden /> : <Copy aria-hidden />}</button> : null}
            <div>
              <button type="button" className={css.go} disabled={!referralLink} onClick={handleWhatsApp}><MessageCircle aria-hidden />WhatsApp</button>
              <button type="button" className={css.quiet} disabled={!referralLink} onClick={() => void handleCopy("link")}>{copied === "link" ? <Check aria-hidden /> : <Copy aria-hidden />}{copied === "link" ? "Copied" : "Copy link"}</button>
              {canNativeShare ? <button type="button" className={css.quiet} disabled={!referralLink} aria-label="Share another way" onClick={() => void handleNativeShare()}><Share2 aria-hidden /></button> : null}
            </div>
          </div>
        </section>
      </div>
      {changing ? <ContactPopup field={changing} me={{ email: email || null, phone: phone || null, emailVerifiedAt: form.emailVerifiedAt ?? null, phoneVerifiedAt: form.phoneVerifiedAt ?? null }} onClose={() => setChanging(null)} onDone={async (said) => { setSuccess(said); setOpened(undefined); await loadProfile(); }} /> : null}
    </div>
  );
}
