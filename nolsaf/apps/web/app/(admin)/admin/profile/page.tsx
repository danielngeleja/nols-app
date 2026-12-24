"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Camera, Check, Laptop, Loader2, LogOut, Pencil, Smartphone, TriangleAlert, X } from "lucide-react";
import api from "@/lib/apiClient";
import { activityHref, sayActivity } from "@/lib/adminActivity";
import { uploadImageSigned } from "@/lib/cloudinarySignedUpload";
import PageProblem from "@/components/ui/PageProblem";
import AccountPopup from "./AccountPopup";
import { day, locks, story, when, whyNot, type AdminProfile, type Asked } from "./model";
import css from "./profile.module.css";

const LOGIN = "/admin/login", AROUND = 100;

export default function AdminProfilePage() {
  const [data, setData] = useState<AdminProfile | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setData((await api.get<AdminProfile>("/api/admin/profile")).data);
      setFailed(null);
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      // Only a lost sign-in goes to the sign-in page; a slow server says so here.
      if (status === 401) window.location.href = LOGIN;
      else setFailed(error);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const asks = new URLSearchParams(window.location.search);
    if (asks.get("email_verified")) setNote({ text: "Your email is verified." });
    if (asks.get("open") === "password") setAsked("password");
    if (asks.size) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  useEffect(() => { if (!note || note.bad) return; const timer = window.setTimeout(() => setNote(null), 5000); return () => window.clearTimeout(timer); }, [note]);

  const run = async (key: string, work: () => Promise<unknown>, said: string) => {
    setBusy(key);
    setNote(null);
    try { await work(); await load(); setNote({ text: said }); } catch (error) { setNote({ text: error instanceof Error && !("response" in error) ? error.message : whyNot(error), bad: true }); } finally { setBusy(null); }
  };
  const photo = (picked: File) => run("photo", async () => {
    const avatarUrl = await uploadImageSigned(picked, "avatars");
    await api.put("/api/account/profile", { avatarUrl });
    window.dispatchEvent(new CustomEvent("account:avatarUrl", { detail: { avatarUrl } }));
  }, "New photo saved.");
  const leave = async () => { setBusy("out"); try { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); } finally { window.location.href = LOGIN; } };

  const ways = useMemo(() => (data ? locks(data) : []), [data]);
  if (!data) return <div className={css.page}>{failed ? <PageProblem what="account" cause={failed} onRetry={load} /> : <section className={`${css.card} ${css.first}`} role="status"><i className={css.scan} aria-hidden /><p>Opening your account</p></section>}</div>;

  const { me, sessions, work } = data, name = me.fullName || "Administrator", others = sessions.filter((one) => !one.current).length;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const counted = ways.filter((one) => one.state !== "quiet"), good = counted.filter((one) => one.state === "good").length;
  const events = story(data.events), peak = Math.max(1, ...work.days), picked = over === null ? null : work.days[over];
  const dayAt = (i: number) => day(new Date(Date.now() - (work.days.length - 1 - i) * 864e5));

  return (
    <div className={css.page}>
      <section className={css.card}>
        <div className={css.me}>
          <div className={css.face}>
            <svg viewBox="0 0 36 36" style={{ width: 84, height: 84 }} role="img" aria-label={`${good} of ${counted.length} protections in place`}>
              {counted.map((one, i) => { const part = AROUND / counted.length; return <circle key={one.key} cx="18" cy="18" r="16.6" pathLength={AROUND} strokeDasharray={`${part - 5} ${AROUND - part + 5}`} strokeDashoffset={-(i * part + 2.5)} data-state={one.state} />; })}
            </svg>
            <span>{me.avatarUrl ? <Image src={me.avatarUrl} alt="" fill sizes="68px" unoptimized={/^https?:\/\//i.test(me.avatarUrl)} /> : initials}</span>
            <button type="button" onClick={() => file.current?.click()} disabled={busy === "photo"} aria-label="Change photo" title="Change photo">{busy === "photo" ? <Loader2 className={css.turn} aria-hidden /> : <Camera aria-hidden />}</button>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const one = event.target.files?.[0]; event.target.value = ""; if (one) void photo(one); }} />
          </div>
          <div className={css.name}>
            <h1>{name}<button type="button" onClick={() => setAsked("details")} aria-label="Change name and address" title="Change name and address"><Pencil aria-hidden /></button></h1>
            <p>Administrator since {day(me.createdAt)}</p>
            {me.address && <p>{me.address}</p>}
          </div>
          <div className={css.out}>
            {leaving ? <><button type="button" onClick={() => setLeaving(false)}>Stay</button><button type="button" data-main disabled={busy === "out"} onClick={() => void leave()}><LogOut aria-hidden />Sign out now</button></>
              : <button type="button" onClick={() => setLeaving(true)}><LogOut aria-hidden />Sign out</button>}
          </div>
        </div>
        {note && <p className={css.note} data-bad={note.bad || undefined} role={note.bad ? "alert" : "status"}>{note.bad ? <TriangleAlert aria-hidden /> : <Check aria-hidden />}<span>{note.text}</span><button type="button" onClick={() => setNote(null)} aria-label="Close"><X aria-hidden /></button></p>}
        <ol className={css.ways} aria-label="How you sign in">
          {ways.map(({ key, label, said, state, Icon }) => {
            return <li key={key} data-state={state}><button type="button" onClick={() => setAsked(key)}><i><Icon aria-hidden /></i><b>{label}</b><span title={said}>{said}</span></button></li>;
          })}
        </ol>
      </section>

      <div className={css.two}>
        <section className={css.card}>
          <header><h2>Signed in now</h2>{others > 0 && <button type="button" className={css.link} disabled={busy === "others"} onClick={() => void run("others", () => api.post("/api/account/sessions/revoke-others", {}), "Every other device is signed out.")}>Sign out {others === 1 ? "the other" : `the other ${others}`}</button>}</header>
          <ul className={css.devices}>
            {sessions.map((one) => {
              const Icon = /phone|android|ipad/i.test(one.device ?? "") ? Smartphone : Laptop;
              return (
                <li key={one.id} data-here={one.current || undefined} data-moved={one.moved || undefined}>
                  <i><Icon aria-hidden /></i>
                  <p><b>{one.device ?? "Device not recorded"}</b><span>{one.moved ? "Used from a new place. " : ""}Signed in {when(one.startedAt).replace(/^(Today|Yesterday)/, (word) => word.toLowerCase())}</span></p>
                  {one.current ? <em>This one</em> : <button type="button" className={css.link} disabled={busy === one.id} onClick={() => void run(one.id, () => api.post("/api/account/sessions/revoke", { sessionId: one.id }), "That device is signed out.")}>{busy === one.id ? "Wait" : "Sign out"}</button>}
                </li>
              );
            })}
          </ul>
          <h3>Your account lately</h3>
          {events.length ? <ol className={css.story}>{events.map((one, i) => <li key={i} data-hot={one.hot || undefined}><b>{one.said}</b><span>{one.device}</span><time dateTime={one.at}>{when(one.at)}</time></li>)}</ol> : <p className={css.none}>Nothing yet.</p>}
        </section>

        <section className={css.card}>
          <header><h2>Your work</h2><Link className={css.link} href="/admin/management/audit-log">Audit log<ArrowRight aria-hidden /></Link></header>
          <div className={css.work} onMouseLeave={() => setOver(null)}>
            <p><b>{(picked ?? work.total).toLocaleString("en-GB")}</b><span>{(picked ?? work.total) === 1 ? "action" : "actions"} {over === null ? "in 30 days" : `on ${dayAt(over)}`}</span></p>
            <div role="img" aria-label={`${work.total} actions in 30 days`}>{work.days.map((value, i) => <span key={i} data-on={over === i || undefined} onMouseEnter={() => setOver(i)}><i style={{ height: value ? `${Math.max(8, (value / peak) * 100)}%` : 2 }} data-none={!value || undefined} /></span>)}</div>
          </div>
          {work.recent.length ? (
            <ol className={css.story}>
              {work.recent.map((one, i) => {
                const { did, name: record, tone } = sayActivity(one), href = activityHref(one), text = did.charAt(0).toUpperCase() + did.slice(1);
                return <li key={i} data-hot={tone === "stop" || undefined}><b>{text}{record && <> {href ? <Link href={href}>{record}</Link> : record}</>}</b><time dateTime={one.at}>{when(one.at)}</time></li>;
              })}
            </ol>
          ) : <p className={css.none}>Approvals, payouts and changes you make will show here.</p>}
        </section>
      </div>
      {asked && <AccountPopup kind={asked} data={data} onClose={() => setAsked(null)} onDone={async (text) => { setNote({ text }); await load(); }} />}
    </div>
  );
}
