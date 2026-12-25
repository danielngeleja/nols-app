"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Linkedin, Instagram, Youtube, X, Facebook } from "lucide-react";
import BrandMark from "@/components/BrandMark";
import { useUpcomingEvents } from "@/components/header/EventsMenu";
import AppDownloadPromotion from "./app-distribution/AppDownloadPromotion";
import css from "./public-footer.module.css";

const APP_VERSION = "v0.1.0";

type Stop = { href: string; label: string; strong?: boolean };
type Line = { title: string; tone: string; stops: Stop[] };

const OFFICIAL = { email: "support@nolsaf.com", phone: "+255 736 766 726", address: "Dar es Salaam, Tanzania" };

/** Where each line leaves the NoLSAF stop. Drawn in a box as tall as the four gaps between five lines. */
const BRANCHES = [
  { tone: "green", d: "M0 50 C50 50 30 0 100 0" },
  { tone: "blue", d: "M0 50 C50 50 40 25 100 25" },
  { tone: "olive", d: "M0 50 H100" },
  { tone: "clay", d: "M0 50 C50 50 40 75 100 75" },
  { tone: "peach", d: "M0 50 C50 50 30 100 100 100" },
];

function Branches() {
  return (
    <svg style={{ height: "100%" }} viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
      {BRANCHES.map((b) => <path key={b.tone} d={b.d} data-tone={b.tone} className={css.branch} vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

// Every link is a stop on a line that leaves NoLSAF. `withRail` is only accepted for existing callers.
export default function PublicFooter(_props: { withRail?: boolean }) {
  const hasEvents = useUpcomingEvents().items.length > 0;
  const year = new Date().getFullYear();
  const [flowing, setFlowing] = useState(true);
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
  // Support contacts come from System Settings through /api/public/support. The official
  // contacts stand until it answers, and stay if it fails, so the line is never blank.
  const [contact, setContact] = useState(OFFICIAL);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/public/support")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        const said = (value: unknown, official: string) => (typeof value === "string" && value.trim()) || official;
        setContact({ email: said(d.supportEmail, OFFICIAL.email), phone: said(d.supportPhone, OFFICIAL.phone), address: said(d.supportAddress, OFFICIAL.address) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const phoneDial = contact.phone.replace(/[^0-9+]/g, "");

  const lines: Line[] = [
    {
      title: "Explore",
      tone: "green",
      stops: [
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
      tone: "blue",
      stops: [
        { href: "/about/who", label: "Who we are" },
        { href: "/about/what", label: "What we do" },
        { href: "/about/story", label: "Our story" },
        { href: "/careers", label: "Careers" },
        { href: "/app", label: "Mobile app" },
      ],
    },
    {
      title: "Support",
      tone: "olive",
      stops: [
        { href: "/help", label: "Help Center" },
        { href: "/stay-safe", label: "Stay safe" },
        { href: "/cancellation-policy", label: "Cancellation" },
        { href: "/verification-policy", label: "Verification" },
      ],
    },
    {
      title: "Partners",
      tone: "clay",
      stops: [
        { href: "/account/register?mode=register&role=owner&next=%2Fowner", label: "Owner portal" },
        { href: "/account/register?mode=register&role=driver&next=%2Fdriver", label: "Driver portal" },
        { href: "/help/become-agent", label: "Tour operators" },
        { href: "/nrms", label: "NRMS for hotels" },
      ],
    },
    {
      title: "Talk to us",
      tone: "peach",
      stops: [
        { href: `tel:${phoneDial}`, label: contact.phone, strong: true },
        { href: `https://wa.me/${phoneDial.replace("+", "")}`, label: "WhatsApp" },
        { href: `mailto:${contact.email}`, label: contact.email, strong: true },
        // Anti-impersonation: someone checking a suspicious message needs a
        // route to the real corporate record from any page on the site.
        { href: "/verify", label: "Is this from us?" },
      ],
    },
  ];

  // Set navigation context for policy pages
  useEffect(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('navigationContext', 'public');
    }
  }, []);

  return (
    <footer id="site-footer" aria-label="Site footer" className="relative mt-10 hidden w-full page-bottom-buffer md:block">
      <div className="public-container pb-10 pt-4">
        <div className={css.card}>
          <div className={css.top}>
            <p className={css.slogan}>Quality Stay For Every Wallet</p>
            <AppDownloadPromotion placement="footer" />
            <form
              className={css.news}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!newsletterLoading) void subscribeNewsletter();
              }}
            >
              <span role="status" aria-live="polite" className={css.said} data-ok={newsletterStatus?.ok}>{newsletterStatus?.message}</span>
              <span className={css.field}>
                <label htmlFor="footer-newsletter-email" className="sr-only">Email for monthly travel updates</label>
                <input
                  id="footer-newsletter-email"
                  type="email"
                  value={newsletterEmail}
                  onChange={(e) => { setNewsletterEmail(e.target.value); setNewsletterStatus(null); }}
                  placeholder="Email for monthly updates"
                  autoComplete="email"
                />
                <button type="submit" disabled={newsletterLoading} aria-label={newsletterLoading ? "Subscribing" : "Subscribe"} title="Subscribe">
                  <ArrowRight size={17} aria-hidden />
                </button>
              </span>
            </form>
          </div>

          <div className={css.map} data-flow={flowing ? "on" : "off"}>
            <div className={css.start}>
              <Link href="/" className={css.home} aria-label="NoLSAF home">
                <BrandMark size={26} />
                <span>NoLSAF</span>
              </Link>
              <button type="button" className={css.hub} aria-label="Moving lights" aria-pressed={flowing} title={flowing ? "Stop the flow" : "Start the flow"} onClick={() => setFlowing((on) => !on)} />
              <span className={css.branches} aria-hidden>
                <Branches />
                {/* The same branches lit, seen through a small window that leaves the hub. */}
                <span className={css.window}><Branches /></span>
              </span>
            </div>

            <div className={css.lines}>
              {lines.map((line) => (
                <nav key={line.title} aria-label={line.title} className={css.line} data-tone={line.tone}>
                  <span className={css.name}>{line.title}</span>
                  <ul className={css.stops}>
                    {line.stops.map((stop) => {
                      const inside = stop.href.startsWith("/");
                      const web = stop.href.startsWith("http");
                      const className = `${css.stop} ${stop.strong ? css.strong : ""}`;
                      return (
                        <li key={stop.href}>
                          {inside
                            ? <Link href={stop.href} className={className}>{stop.label}</Link>
                            : <a href={stop.href} className={className} {...(web ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{stop.label}</a>}
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              ))}
            </div>
          </div>

          <div className={css.foot}>
            <span>&copy; {year} NoLSAF, {contact.address}</span>
            {[
              { href: "/terms", label: "Terms" },
              { href: "/privacy", label: "Privacy" },
              { href: "/cookies-policy", label: "Cookies" },
              { href: "/account-deletion", label: "Delete account" },
            ].map((item) => <Link key={item.href} href={item.href}>{item.label}</Link>)}
            <span className={css.version}>{APP_VERSION}</span>
            <span className={css.social}>
              {[
                { href: "https://www.linkedin.com/company/nolsaf", label: "NoLSAF on LinkedIn", Icon: Linkedin },
                { href: "https://www.instagram.com/nolsaf", label: "NoLSAF on Instagram", Icon: Instagram },
                { href: "https://www.youtube.com/@nolsaf", label: "NoLSAF on YouTube", Icon: Youtube },
                { href: "https://x.com/nolsaf", label: "NoLSAF on X", Icon: X },
                { href: "https://www.facebook.com/nolsaf", label: "NoLSAF on Facebook", Icon: Facebook },
              ].map(({ href, label, Icon }) => (
                <a key={href} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}><Icon size={17} aria-hidden /></a>
              ))}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
