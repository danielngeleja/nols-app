"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, CircleSlash, Clock3, FileSignature, PauseCircle, PenLine, Search, UserCheck, UserPlus, UserRoundSearch, Users, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { StepLine } from "@/components/account-security/parts";
import TeamInvitesAdmin from "@/components/admin/sales/TeamInvitesAdmin";
import RegionSelect from "@/components/admin/sales/RegionSelect";
import { type AdminIdCard } from "@/components/admin/sales/PartnerIdCardAdmin";
import PartnerRecord, { type RecordAttention } from "@/components/admin/sales/PartnerRecord";
import SalesCard, { Dot, Find, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import DatePickerField from "@/components/DatePickerField";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import SalesPager from "@/components/sales/SalesPager";

type SearchUser = {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  alreadyPartner: boolean;
  partner: { id: number; agentCode: string; status: string } | null;
  salesProfileReady: boolean;
  missingSalesFields: string[];
};

type PartnerRow = {
  id: number;
  agentCode: string;
  status: string;
  level: string;
  region: string | null;
  activatedAt: string | null;
  createdAt: string;
  user: { id: number; name: string | null; email: string | null };
  _count: { attributions: number; leads: number };
};

type PartnerDetail = PartnerRow & {
  territory: string | null;
  phone: string | null;
  payoutName: string | null;
  payoutMethod: string | null;
  payoutAccount: string | null;
  suspendedAt: string | null;
  terminatedAt: string | null;
  user: PartnerRow["user"] & { phone: string | null };
  contracts: Array<{
    id: number;
    contractNumber: string;
    status: string;
    startsAt: string;
    expiresAt: string;
    nrmsCommissionRate: number;
    marketplaceRevenueRate: number;
    signedAt: string | null;
    activatedAt: string | null;
    invitationSentAt: string | null;
    invitationExpiresAt: string | null;
    invitationUsedAt: string | null;
  }>;
  _count: PartnerRow["_count"] & { commissions: number; payoutRequests: number };
  idCards?: AdminIdCard[];
};

const partnerPageSize = 20;

// Partner lifecycle: one definition drives the line and the rows.
const LIFECYCLE = [
  { key: "PENDING", label: "Onboarding", Icon: Clock3, tone: "held" },
  { key: "ACTIVE", label: "Active", Icon: BadgeCheck, tone: "good" },
  { key: "SUSPENDED", label: "Suspended", Icon: PauseCircle, tone: "held" },
  { key: "TERMINATED", label: "Ended", Icon: CircleSlash, tone: undefined },
] as const;
type Stage = (typeof LIFECYCLE)[number]["key"];
/** Sales partner levels, lowest to highest. */
const LEVELS = ["STARTER", "GROWTH", "PROFESSIONAL", "SENIOR", "REGIONAL_LEAD"];
const lifecycleOf = (status: string) => LIFECYCLE.find((s) => s.key === status) || null;

function humanize(value: string | null | undefined) {
  const text = String(value || "").replace(/[_-]+/g, " ").trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Unknown";
}

function tidyName(value: string | null | undefined) {
  const text = String(value || "").trim();
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function initials(name: string | null | undefined) {
  const parts = String(name || "").trim().split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.charAt(0) || "") + (parts[1]?.charAt(0) || "")).toUpperCase() || "?";
}

function date(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "Not set";
}

function message(cause: any, fallback: string) {
  if (cause?.response?.data?.require2fa) return "Finance OTP verification is required. Complete it, then retry.";
  return cause?.response?.data?.error || fallback;
}

export default function AdminSalesPartnersPage() {
  const [tab, setTab] = useState<"directory" | "invites" | "promote">("directory");
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [selectedPartner, setSelectedPartner] = useState<PartnerDetail | null>(null);
  const [attention, setAttention] = useState<RecordAttention | null>(null);
  const [access, setAccess] = useState<{ status: string; expiresAt: string | null } | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [userResults, setUserResults] = useState<SearchUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<SearchUser | null>(null);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [promotion, setPromotion] = useState({
    region: "",
    territory: "",
    phone: "",
    nrmsCommissionRate: "",
    marketplaceRevenueRate: "",
    distributionReferralRate: "",
    startsAt: "",
    termDays: "365",
    reason: "",
  });

  // Deep link from an alert: ?q=<agent code>&open=card searches for the
  // partner and opens their record on the ID card tab once it is found.
  const [recordTab, setRecordTab] = useState<"overview" | "card">("overview");
  const [autoOpen, setAutoOpen] = useState<string | null>(null);
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = (params.get("q") || "").trim().slice(0, 80);
      if (q) setQuery(q);
      if (q && params.get("open") === "card") setAutoOpen(q.toUpperCase());
    } catch {}
  }, []);
  useEffect(() => {
    if (!autoOpen || loading) return;
    const match = partners.find((p: any) => String(p.agentCode || "").toUpperCase() === autoOpen);
    setAutoOpen(null);
    if (match) {
      setRecordTab("card");
      void openPartner((match as any).id);
    }
    // openPartner is stable enough for a one-time deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen, loading, partners]);

  const loadPartners = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiClient.get("/api/admin/sales/partners", {
        params: {
          page,
          pageSize: partnerPageSize,
          q: query.trim() || undefined,
          status: status || undefined,
        },
      });
      setPartners(response.data?.partners || []);
      setTotal(Number(response.data?.total || 0));
      setStatusCounts(response.data?.statusCounts || {});
    } catch (cause: any) {
      setError(message(cause, "Could not load sales partners."));
    } finally {
      setLoading(false);
    }
  }, [page, query, status]);

  useEffect(() => {
    const timeout = window.setTimeout(() => { void loadPartners(); }, query.trim() ? 300 : 0);
    return () => window.clearTimeout(timeout);
  }, [loadPartners, query]);

  const allCount = useMemo(
    () => (Object.keys(statusCounts).length ? Object.values(statusCounts).reduce((sum, count) => sum + count, 0) : total),
    [statusCounts, total],
  );

  const openPartner = async (id: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setError("");
    try {
      const response = await apiClient.get(`/api/admin/sales/partners/${id}`);
      setSelectedPartner(response.data?.partner || null);
      setAttention(response.data?.attention || null);
      setAccess(response.data?.workspaceAccess || null);
    } catch (cause: any) {
      setError(message(cause, "Could not load this partner."));
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (!detailOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [detailOpen]);

  const searchUsers = async () => {
    const q = userQuery.trim();
    if (q.length < 3) return setError("Enter at least 3 characters to search existing users.");
    setSearchingUsers(true);
    setError("");
    setSelectedUser(null);
    try {
      const response = await apiClient.get("/api/admin/sales/users/search", { params: { q } });
      setUserResults(response.data?.users || []);
    } catch (cause: any) {
      setError(message(cause, "User search failed."));
      setUserResults([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const promote = async () => {
    if (!selectedUser || selectedUser.alreadyPartner) return setError("Select an eligible existing user.");
    if (promotion.region.trim().length < 2 || promotion.reason.trim().length < 5) {
      return setError("Region and an administrative reason of at least 5 characters are required.");
    }
    setBusy("promote");
    setError("");
    setNotice("");
    try {
      const response = await apiClient.post("/api/admin/sales/partners/promote", {
        userId: selectedUser.id,
        region: promotion.region.trim(),
        territory: promotion.territory.trim() || undefined,
        phone: promotion.phone.trim() || undefined,
        nrmsCommissionRate: promotion.nrmsCommissionRate === "" ? undefined : Number(promotion.nrmsCommissionRate),
        marketplaceRevenueRate: promotion.marketplaceRevenueRate === "" ? undefined : Number(promotion.marketplaceRevenueRate),
        distributionReferralRate: promotion.distributionReferralRate === "" ? undefined : Number(promotion.distributionReferralRate),
        startsAt: promotion.startsAt || undefined,
        termDays: Number(promotion.termDays || 365),
        reason: promotion.reason.trim(),
      });
      const emailSent = response.data?.invitation?.emailDelivery?.status === "SENT";
      setNotice(
        `${selectedUser.name || selectedUser.email} was promoted as ${response.data?.partner?.agentCode}. ` +
        (emailSent
          ? "A secure agreement invitation was sent to their verified email."
          : "The profile was created, but the invitation email could not be delivered. Check email configuration before asking the user to continue."),
      );
      setSelectedUser(null);
      setUserResults([]);
      setUserQuery("");
      setPromotion({ region: "", territory: "", phone: "", nrmsCommissionRate: "", marketplaceRevenueRate: "", distributionReferralRate: "", startsAt: "", termDays: "365", reason: "" });
      await loadPartners();
      setTab("directory");
      if (response.data?.partner?.id) await openPartner(response.data.partner.id);
    } catch (cause: any) {
      setError(message(cause, "Could not promote this user."));
    } finally {
      setBusy("");
    }
  };

  const count = (stage: Stage) => statusCounts[stage] || 0;
  const pending = count("PENDING"), paused = count("SUSPENDED");
  const known = Object.keys(statusCounts).length > 0;

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Sales partners" says="Promote existing users, track their agreements and open their workspace." onRefresh={() => void loadPartners()} loading={loading}
        tabs={[{ key: "directory", label: "Partners", Icon: Users }, { key: "invites", label: "Team invites", Icon: UserCheck }, { key: "promote", label: "Promote a user", Icon: UserPlus }]} tab={tab} onTab={setTab}>
        <Note text={error} bad onClose={() => setError("")} />
        <Note text={notice} onClose={() => setNotice("")} />

        {tab === "invites" ? (
          <TeamInvitesAdmin onPromoted={() => void loadPartners()} />
        ) : tab === "directory" ? (
          <>
            <SalesLead label="Selling for NoLSAF" big={known ? `${count("ACTIVE").toLocaleString()} active` : loading ? "Counting" : "None yet"} warm={pending + paused > 0}
              says={pending ? `${pending} still ${pending === 1 ? "needs" : "need"} a signed agreement or activation.` : paused ? `${paused} ${paused === 1 ? "is" : "are"} suspended.` : `${allCount.toLocaleString()} ${allCount === 1 ? "partner" : "partners"} in all.`}>
              <button type="button" className={pay.go} onClick={() => setTab("promote")}><UserPlus aria-hidden />Promote a user</button>
            </SalesLead>
            <MoneyLine label="Where every partner stands" open={(status || null) as Stage | null} onOpen={(key) => { setStatus(key ?? ""); setPage(1); }}
              stops={LIFECYCLE.map(({ key, label, Icon, tone }) => ({ key, label, Icon, amount: count(key), count: count(key), held: tone === "held", strong: tone === "good" }))} />

            <section className={pay.part} aria-label="Partners">
              <div className={css.bar}>
                <h2>{status ? lifecycleOf(status)?.label ?? humanize(status) : "Everyone"}</h2>
                <span>{total.toLocaleString()}</span>
                {status ? <button type="button" onClick={() => { setStatus(""); setPage(1); }}>Show everyone</button> : null}
                <Find value={query} onChange={(value) => { setQuery(value); setPage(1); }} hint="Name, email or code" />
              </div>
              {loading && !partners.length ? <Waiting label="Loading partners" /> : !partners.length ? (
                <p className={pay.none}>{query || status ? "No partner matches. Try another stop or name." : "Promote an existing user to add the first partner."}</p>
              ) : (
                <div className={css.scroll} data-sheet>
                  <table>
                    <thead><tr><th>Partner</th><th>Code</th><th>Stage</th><th>Level</th><th>Region</th><th data-num>Leads</th><th data-num>Properties</th><th>Joined</th></tr></thead>
                    <tbody>
                      {partners.map((partner) => {
                        const stage = lifecycleOf(partner.status), name = tidyName(partner.user.name) || partner.user.email || "Partner";
                        const step = Math.max(LEVELS.indexOf(String(partner.level || "").toUpperCase()), 0) + 1;
                        return (
                          <tr key={partner.id} data-open-row onClick={() => void openPartner(partner.id)}>
                            <td data-wide><div className={css.name}><i data-held={stage?.tone === "held" || undefined} data-off={partner.status === "TERMINATED" || undefined} aria-hidden>{initials(name)}</i><div><button type="button">{name}</button><small>{partner.user.email || "No email"}</small></div></div></td>
                            <td data-name="Code">{partner.agentCode}</td>
                            <td data-name="Stage"><Dot tone={stage?.tone}>{stage?.label || humanize(partner.status)}</Dot></td>
                            <td data-name="Level">{humanize(partner.level)}<small>{step} of {LEVELS.length}</small></td>
                            <td data-name="Region">{partner.region || "Not set"}</td>
                            <td data-num data-name="Leads">{partner._count.leads.toLocaleString()}</td>
                            <td data-num data-name="Properties"><b>{partner._count.attributions.toLocaleString()}</b></td>
                            <td data-name="Joined">{date(partner.createdAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <SalesPager page={page} pageSize={partnerPageSize} total={total} sizes={[partnerPageSize]} noun="partners" disabled={loading} onPage={setPage} />
            </section>
          </>
        ) : (
          <>
            <SalesLead label="New partner" big={selectedUser ? tidyName(selectedUser.name) || selectedUser.email || "Chosen" : "Who is it?"} says={selectedUser ? selectedUser.email || "No email" : "Only someone who already has a NoLSAF account."}>
              {selectedUser ? <button type="button" className={pay.ghost} onClick={() => setSelectedUser(null)}><X aria-hidden />Choose someone else</button> : null}
            </SalesLead>
            <StepLine label="How a user becomes a partner" steps={[
              { Icon: UserRoundSearch, name: "Find", text: "An existing user", done: Boolean(selectedUser) },
              { Icon: FileSignature, name: "Agreement", text: "Region and rates", strong: Boolean(selectedUser) },
              { Icon: PenLine, name: "They sign", text: "From their email" },
              { Icon: BadgeCheck, name: "Active", text: "NoLSAF countersigns" },
            ]} />
            <div className={css.promote}>
              <section aria-label="Find a user">
                <h2>Find the person</h2>
                <div className={css.seek}>
                  <input className={css.field} data-field-focus value={userQuery} onChange={(event) => setUserQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void searchUsers(); }} placeholder="Name, email or phone" aria-label="Name, email or phone" />
                  <button type="button" className={pay.ghost} onClick={() => void searchUsers()} disabled={searchingUsers}><Search aria-hidden />{searchingUsers ? "Looking" : "Find"}</button>
                </div>
                <ul className={css.people}>
                  {userResults.map((user) => (
                    <li key={user.id}>
                      <button type="button" disabled={user.alreadyPartner} aria-pressed={selectedUser?.id === user.id} onClick={() => { setSelectedUser(user); setPromotion((current) => ({ ...current, phone: user.phone || "" })); }}>
                        <b>{user.name || user.email || "User"}</b>
                        <span>{user.email || "No email"} · {user.phone || "No phone"}</span>
                        {user.alreadyPartner ? <span data-warm>Already a partner: {user.partner?.agentCode}</span> : !user.salesProfileReady ? <span data-warm>Still missing: {user.missingSalesFields.join(", ")}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
                {!searchingUsers && userQuery.trim().length >= 3 && !userResults.length ? <p className={pay.soft}>Nobody shown yet. Press Find, or try another spelling.</p> : null}
              </section>
              <section aria-label="Agreement">
                <h2>Set the agreement</h2>
                {!selectedUser ? <p className={css.hollow}><FileSignature aria-hidden />Choose a person first.</p> : (
                  <>
                    {!selectedUser.salesProfileReady ? <p className={pay.warm} style={{ marginBottom: 12 }}>Ask them to add their {selectedUser.missingSalesFields.join(", ")} in their profile first.</p> : null}
                    <div className={css.form}>
                      <label>Region<RegionSelect value={promotion.region} onChange={(region) => setPromotion({ ...promotion, region })} className={css.field} /></label>
                      <label>Territory<input value={promotion.territory} onChange={(e) => setPromotion({ ...promotion, territory: e.target.value })} placeholder="Optional" /></label>
                      <label>Phone<input value={promotion.phone} onChange={(e) => setPromotion({ ...promotion, phone: e.target.value })} placeholder="+255..." /></label>
                      <div>
                        <span className={css.label}>Starts on</span>
                        <DatePickerField label="Contract start date" value={promotion.startsAt} onChangeAction={(next) => setPromotion((current) => ({ ...current, startsAt: next.slice(0, 10) }))} allowPast twoMonths={false} size="sm" widthClassName="!w-full !rounded-lg" />
                      </div>
                      <label>Lasts (days)<input type="number" min="30" max="1095" value={promotion.termDays} onChange={(e) => setPromotion({ ...promotion, termDays: e.target.value })} /></label>
                      <label>NRMS commission (%)<input type="number" min="0" max="100" step="0.01" value={promotion.nrmsCommissionRate} onChange={(e) => setPromotion({ ...promotion, nrmsCommissionRate: e.target.value })} placeholder="14 if left empty" /></label>
                      <label>Marketplace revenue (%)<input type="number" min="0" max="100" step="0.01" value={promotion.marketplaceRevenueRate} onChange={(e) => setPromotion({ ...promotion, marketplaceRevenueRate: e.target.value })} placeholder="20 if left empty" /></label>
                      <label>Collection referral (%)<input type="number" min="0" max="30" step="0.01" value={promotion.distributionReferralRate} onChange={(e) => setPromotion({ ...promotion, distributionReferralRate: e.target.value })} placeholder="15 if left empty" /></label>
                      <label>Why this person<input value={promotion.reason} onChange={(e) => setPromotion({ ...promotion, reason: e.target.value })} placeholder="Kept in the audit log" /></label>
                    </div>
                    <div className={css.acts}><button type="button" className={pay.go} onClick={() => void promote()} disabled={busy === "promote" || !selectedUser.salesProfileReady}><UserPlus aria-hidden />{busy === "promote" ? "Sending" : "Promote and send agreement"}</button></div>
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </SalesCard>

      {detailOpen && (
        <PartnerRecord
          partner={selectedPartner as any}
          attention={attention}
          access={access}
          loading={detailLoading}
          initialTab={recordTab}
          onClose={() => { setDetailOpen(false); setRecordTab("overview"); }}
          onReload={() => { if (selectedPartner) void openPartner(selectedPartner.id); }}
          onChanged={() => void loadPartners()}
        />
      )}
    </div>
  );
}
