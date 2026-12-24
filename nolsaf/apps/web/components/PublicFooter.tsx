"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { BadgeCheck, PhoneCall, ShieldCheck, Linkedin, Instagram, Youtube, X, Facebook, Mail, MapPin, MessageCircle } from "lucide-react";
import { useUpcomingEvents } from "@/components/header/EventsMenu";
import AppDownloadPromotion from "./app-distribution/AppDownloadPromotion";

const APP_VERSION = "v0.1.0";

// `withRail` is accepted for existing callers; the full-width footer draws its own brand line.
export default function PublicFooter(_props: { withRail?: boolean }) {
  const hasEvents = useUpcomingEvents().items.length > 0;
  const year = new Date().getFullYear();
  const [newsletterEmail, setNewsletterEmail] = useState<string>('');
  const [newsletterLoading, setNewsletterLoading] = useState(false);
  const [newsletterStatus, setNewsletterStatus] = useState<null | { ok: boolean; message: string }>(null);


  const subscribeNewsletter = async () => {
    setNewsletterStatus(null);
    const email = (newsletterEmail || '').trim();
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      setNewsletterStatus({ ok: false, message: 'Please enter a valid email address.' });
      return;
    }
    setNewsletterLoading(true);
    try {
      // Double opt-in: the API saves the signup and emails a confirmation link.
      const res = await fetch('/api/public/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok !== false) {
        setNewsletterStatus({ ok: true, message: String(data?.message || 'Check your inbox to confirm your email.') });
        setNewsletterEmail('');
      } else {
        setNewsletterStatus({
          ok: false,
          message: String(data?.message || data?.error || (res.status === 429 ? 'Too many attempts. Please try again in a few minutes.' : 'Subscription failed. Please try again.')),
        });
      }
    } catch {
      setNewsletterStatus({ ok: false, message: 'Could not reach NoLSAF. Check your connection and try again.' });
    } finally {
      setNewsletterLoading(false);
    }
  };
  // Support contacts come from System Settings through /api/public/support (which itself
  // falls back to the official contacts when Settings is empty). Only if that request
  // fails do we show the same official contacts, so the card is never blank.
  const [contact, setContact] = useState<{ email: string; phone: string; address: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const official = { email: "support@nolsaf.com", phone: "+255 736 766 726", address: "Dar es Salaam, Tanzania" };
    fetch("/api/public/support")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        const email = typeof d?.supportEmail === "string" ? d.supportEmail.trim() : "";
        const phone = typeof d?.supportPhone === "string" ? d.supportPhone.trim() : "";
        const address = typeof d?.supportAddress === "string" ? d.supportAddress.trim() : "";
        setContact({ email: email || official.email, phone: phone || official.phone, address: address || official.address });
      })
      .catch(() => { if (!cancelled) setContact(official); });
    return () => {
      cancelled = true;
    };
  }, []);
  const phoneDial = (contact?.phone ?? "").replace(/[^0-9+]/g, "");
  type ContactAction = { href: string; label: string; Icon: typeof Mail };
  const contactRows: Array<{ key: string; label: string; value: string; primary: ContactAction; secondary: ContactAction | null }> = contact
    ? [
        { key: "phone", label: "Phone and WhatsApp", value: contact.phone, primary: { href: `tel:${phoneDial}`, label: "Call", Icon: PhoneCall }, secondary: { href: `https://wa.me/${phoneDial.replace("+", "")}`, label: "Chat on WhatsApp", Icon: MessageCircle } },
        { key: "email", label: "Email", value: contact.email, primary: { href: `mailto:${contact.email}`, label: "Write an email", Icon: Mail }, secondary: null },
      ]
    : [];

  // Set navigation context for policy pages
  useEffect(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('navigationContext', 'public');
    }
  }, []);

  return (
    <footer id="site-footer" aria-label="Site footer" className="relative mt-10 hidden w-full page-bottom-buffer md:block">
      <div className="public-container relative z-10 pb-10 pt-4">
        <div
          className="relative box-border overflow-hidden rounded-xl text-white ring-1 ring-inset ring-white/[0.06] shadow-[0_18px_44px_-22px_rgba(0,0,0,0.7)]"
          style={{ background: "linear-gradient(135deg, #07090c 0%, #0b1211 60%, #0d1714 100%)" }}
        >
          <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(560px circle at 0% 0%, rgba(2,102,94,0.28), transparent 60%)" }} />

          {/* Main grid: brand | link columns with compact app downloads | newsletter */}
          <div className="relative box-border grid grid-cols-[minmax(0,1.25fr)_repeat(3,minmax(0,0.8fr))] gap-8 px-8 pb-10 pt-9 lg:grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,0.75fr))_minmax(0,1.25fr)] lg:gap-10 lg:px-10">
            <div className="min-w-0">
              {/* Logo shown openly: the mark itself, full size, no tile around it */}
              <Link href="/" className="inline-flex items-center gap-2 text-white no-underline hover:no-underline" aria-label="NoLSAF home">
                <Image
                  src="/assets/NoLS2025-04.png"
                  alt=""
                  width={36}
                  height={36}
                  className="h-9 w-9 object-contain brightness-0 invert"
                />
                <span className="text-[20px] font-bold leading-none tracking-tight">NoLSAF</span>
              </Link>

              {/* Two short phrases on their own lines, so it never breaks mid-sentence */}
              <p className="m-0 mt-3 text-[14px] font-semibold leading-snug text-white">
                Launched in Tanzania.
                <span className="block font-normal text-emerald-300/90">Growing across Africa.</span>
              </p>

              {/* Official contacts: one joined card (System Settings via /api/public/support) */}
              <div className="mt-6 overflow-hidden rounded-lg border border-solid border-white/[0.08] bg-white/[0.025]">
                <div className="flex items-center justify-between gap-2 px-4 py-3">
                  <span className="text-[13px] font-semibold text-white">Official contacts</span>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-300/12 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-300/25">
                    <BadgeCheck className="h-3 w-3" aria-hidden /> Verified
                  </span>
                </div>

                {contactRows.length === 0
                  ? [0, 1].map((k) => (
                      <div key={k} className="border-0 border-t border-solid border-white/[0.06] px-4 py-3" aria-hidden>
                        <span className="block h-2.5 w-24 animate-pulse rounded bg-white/[0.08]" />
                        <span className="mt-2 block h-4 w-40 animate-pulse rounded bg-white/[0.08]" />
                      </div>
                    ))
                  : contactRows.map((r) => (
                      <div key={r.key} className="flex items-center gap-3 border-0 border-t border-solid border-white/[0.06] px-4 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11px] text-white/45">{r.label}</span>
                          <a href={r.primary.href} className="mt-0.5 block truncate text-[15px] font-semibold tabular-nums tracking-tight text-white no-underline hover:text-emerald-200 hover:no-underline">{r.value}</a>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {[r.primary, ...(r.secondary ? [r.secondary] : [])].map((a) => (
                            <a
                              key={a.label}
                              href={a.href}
                              target={a.href.startsWith("http") ? "_blank" : undefined}
                              rel="noopener noreferrer"
                              aria-label={a.label}
                              title={a.label}
                              className="grid h-8 w-8 place-items-center rounded-md bg-emerald-300/10 text-emerald-300 no-underline transition hover:bg-emerald-300 hover:text-[#012e29]"
                            >
                              <a.Icon className="h-[15px] w-[15px]" aria-hidden />
                            </a>
                          ))}
                        </span>
                      </div>
                    ))}

                <div className="border-0 border-t border-solid border-white/[0.06] px-4 py-2">
                  <p className="m-0 flex items-center gap-2 py-1.5 text-[12.5px] text-white/60">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-300/80" aria-hidden /> {contact?.address ?? "Dar es Salaam, Tanzania"}
                  </p>
                  <Link href="/verify" className="flex items-center gap-2 py-1.5 text-[12.5px] font-medium text-emerald-300/90 no-underline hover:text-emerald-200 hover:no-underline">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="flex-1">Verify a message</span>
                    <span aria-hidden>›</span>
                  </Link>
                </div>
              </div>
            </div>

            <div className="col-span-3 grid min-w-0 grid-cols-4 gap-x-6 gap-y-5 lg:gap-x-8">
            {[
              {
                title: "Explore",
                links: [
                  { href: "/public/properties", label: "Stays" },
                  { href: "/public/tour-packages", label: "Tour packages" },
                  { href: "/public/group-stays", label: "Group stays" },
                  ...(hasEvents ? [{ href: "/public/events", label: "Events" }] : []),
                  { href: "/public/nolscope", label: "Cost estimator" },
                  { href: "/public/countries/tanzania", label: "Explore Tanzania" },
                ],
              },
              {
                title: "Company",
                links: [
                  { href: "/about/who", label: "Who we are" },
                  { href: "/about/what", label: "What we do" },
                  { href: "/about/story", label: "Our story" },
                  { href: "/app", label: "NoLSAF mobile app" },
                  { href: "/careers", label: "Careers" },
                ],
              },
              {
                title: "Support",
                links: [
                  { href: "/help", label: "Help Center" },
                  // Anti-impersonation: someone checking a suspicious message needs a
                  // route to the real corporate record from any page on the site.
                  { href: "/verify", label: "Verify NoLSAF" },
                  { href: "/stay-safe", label: "Stay safe" },
                  { href: "/cancellation-policy", label: "Cancellation" },
                  { href: "/verification-policy", label: "Verification" },
                ],
              },
              {
                title: "Partners",
                links: [
                  { href: "/account/register?mode=register&role=owner&next=%2Fowner", label: "Owner portal" },
                  { href: "/account/register?mode=register&role=driver&next=%2Fdriver", label: "Driver portal" },
                  { href: "/help/become-agent", label: "Tour operators" },
                  { href: "/nrms", label: "NRMS for hotels" },
                ],
              },
            ].map((group) => (
              <nav key={group.title} aria-label={group.title} className="min-w-0">
                <p className="m-0 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45"><span className="h-px w-4 bg-emerald-300/70" aria-hidden />{group.title}</p>
                <ul className="m-0 mt-3.5 grid list-none gap-2.5 p-0">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className="group/l inline-flex items-center text-[13.5px] text-white/70 no-underline transition-colors hover:text-white hover:no-underline">
                        <span className="mr-0 h-px w-0 bg-emerald-300 transition-all duration-200 group-hover/l:mr-2 group-hover/l:w-2.5" aria-hidden />
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
            <AppDownloadPromotion placement="footer" />
            </div>

            {/* Newsletter: its own card on large screens, full row under the columns on tablets */}
            <div className="col-span-4 box-border min-w-0 rounded-lg border border-solid border-white/[0.09] p-5 lg:col-span-1" style={{ background: "linear-gradient(160deg, rgba(2,102,94,0.22) 0%, rgba(255,255,255,0.03) 70%)" }}>
              <p className="m-0 flex items-center gap-2 whitespace-nowrap text-[14px] font-semibold text-white"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-300/15 text-emerald-300"><Mail className="h-3.5 w-3.5" aria-hidden /></span>Monthly travel updates</p>
              <p className="m-0 mt-2 text-[12.5px] leading-snug text-white/55">New stays, destinations and features. No spam.</p>
              <form
                className="mt-3.5 flex gap-2 lg:flex-col"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newsletterLoading) void subscribeNewsletter();
                }}
              >
                <label htmlFor="footer-newsletter-email" className="sr-only">Email for NoLSAF updates</label>
                <input
                  id="footer-newsletter-email"
                  type="email"
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="box-border h-10 min-w-0 flex-1 rounded-lg border border-solid border-white/15 bg-white/[0.06] px-3 text-[13.5px] text-white outline-none placeholder:text-white/35 focus:border-emerald-300/60 lg:w-full lg:flex-none"
                />
                <button
                  type="submit"
                  disabled={newsletterLoading}
                  className="group/s inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border-0 bg-emerald-400 px-4 text-[13px] font-semibold text-[#012e29] transition hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-70 lg:w-full"
                >
                  {newsletterLoading ? "Subscribing" : "Subscribe"}
                  {!newsletterLoading && <span aria-hidden className="transition-transform group-hover/s:translate-x-0.5">&rarr;</span>}
                </button>
              </form>
              {newsletterStatus ? (
                <p role="status" aria-live="polite" className={`m-0 mt-2 text-[12.5px] ${newsletterStatus.ok ? "text-emerald-300" : "text-rose-300"}`}>
                  {newsletterStatus.message}
                </p>
              ) : null}
            </div>
          </div>

          {/* Bottom bar: copyright, legal, social */}
          <div className="relative box-border flex flex-wrap items-center justify-between gap-4 border-0 border-t border-solid border-white/[0.08] px-8 py-4 lg:px-10">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px]">
              <span className="text-white/50">&copy; {year} NoLSAF</span>
              {[
                { href: "/terms", label: "Terms" },
                { href: "/privacy", label: "Privacy" },
                { href: "/cookies-policy", label: "Cookies" },
                { href: "/account-deletion", label: "Delete account" },
              ].map((item) => (
                <Link key={item.href} href={item.href} className="text-white/60 no-underline transition-colors hover:text-white hover:no-underline">
                  {item.label}
                </Link>
              ))}
              <span className="text-[11px] tabular-nums text-white/30">{APP_VERSION}</span>
            </div>

            <div className="flex items-center gap-1">
              {[
                { href: "https://www.linkedin.com/company/nolsaf", label: "NoLSAF on LinkedIn", Icon: Linkedin },
                { href: "https://www.instagram.com/nolsaf", label: "NoLSAF on Instagram", Icon: Instagram },
                { href: "https://www.youtube.com/@nolsaf", label: "NoLSAF on YouTube", Icon: Youtube },
                { href: "https://x.com/nolsaf", label: "NoLSAF on X", Icon: X },
                { href: "https://www.facebook.com/nolsaf", label: "NoLSAF on Facebook", Icon: Facebook },
              ].map(({ href, label, Icon }) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white/55 no-underline transition hover:bg-white/[0.08] hover:text-white"
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );}
