"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Clock3,
  FileSignature,
  CircleSlash,
  Inbox,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  ShieldQuestion,
  UserRound,
  X,
  XCircle,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import SalesCard, { Dot, Find, Meter, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import LeadVisitEvidence from "@/components/admin/sales/LeadVisitEvidence";
import SalesPartnerPicker, { type PickedPartner } from "@/components/admin/sales/SalesPartnerPicker";
import SalesPager from "@/components/sales/SalesPager";

type Stop = "queue" | "VERIFIED" | "DISPUTED" | "ACTIVE" | "ENDED";
const ENDED = ["REVOKED", "LAPSED"];
type AttrSort = "property" | "product" | "stage" | "owner" | "partner" | "ends";
/** Work first: what needs an admin sorts to the top. */
const STAGE_ORDER: Record<string, number> = { VERIFIED: 0, DISPUTED: 1, ACTIVE: 2, REVOKED: 3 };
const OWNER_ORDER: Record<string, number> = { DENIED: 0, UNKNOWN_PARTNER: 1, PENDING: 2, EXPIRED: 3, NONE: 4, CONFIRMED: 5 };
const ATTR_FIRST: Record<AttrSort, "asc" | "desc"> = { property: "asc", product: "asc", stage: "asc", owner: "asc", partner: "asc", ends: "asc" };

type Lead = {
  id: number;
  propertyName: string;
  contactPerson: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  location: string | null;
  region: string | null;
  district: string | null;
  ward: string | null;
  proposedProduct: string;
  duplicateReviewStatus: string;
  conversionRequestedAt: string;
  createdAt: string;
  visitSummary?: { verified: number; flagged: number };
  /** Listed by the partner for the owner: the property to bind is already known. */
  assistedListing?: { propertyId: number; status: string; property: { title: string; status: string } | null } | null;
  salesPartner: {
    id: number;
    agentCode: string;
    status: string;
    user: { name: string | null; email: string | null };
  };
};

type PropertyHit = {
  id: number;
  title: string;
  status: string;
  city: string | null;
  regionName: string | null;
  /** First moment the property was live on the marketplace; null = never. */
  listedAt: string | null;
  owner: { id: number; name: string | null; email: string | null };
  salesAttributions: Array<{
    id: number;
    productType: string;
    status: string;
    salesPartner: { id: number; agentCode: string };
  }>;
};

/** Marketplace claim on a property that was already public before the partner registered it. */
function listedBeforeLead(lead: Lead, property: PropertyHit | undefined): boolean {
  if (!property?.listedAt || !lead.proposedProduct.includes("MARKETPLACE")) return false;
  return new Date(property.listedAt).getTime() < new Date(lead.createdAt).getTime();
}

function shortDate(value: string): string {
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
}

type Attribution = {
  id: number;
  productType: string;
  status: string;
  commissionStartsAt: string | null;
  commissionEndsAt: string | null;
  property: { id: number; title: string; status: string };
  salesPartner: {
    id: number;
    agentCode: string;
    status: string;
    user: { name: string | null; email: string | null };
  };
  contract: { id: number; contractNumber: string; status: string; expiresAt: string } | null;
  ownerConfirmation: { status: string; expiresAt: string; respondedAt: string | null; responseNote: string | null; contactChannel?: string | null } | null;
  disputeReason?: string | null;
  /** NRMS claims only: whether the owner has switched NRMS on, and when an unadopted claim lapses. */
  nrms?: { switchedOnAt: string | null; check: "OK" | "NOT_SWITCHED_ON" | "ON_BEFORE_CLAIM"; lapsesAt: string | null } | null;
};

/** How the partner first reached the owner, as the owner said when confirming. */
const CONTACT_CHANNEL_LABEL: Record<string, string> = {
  FACE_TO_FACE: "in person", PHONE_CALL: "by phone call", WHATSAPP: "on WhatsApp", INSTAGRAM: "on Instagram",
  FACEBOOK: "on Facebook", TIKTOK: "on TikTok", REFERRAL: "through a referral", EVENT: "at an event", OTHER: "another way",
};

// What the property owner said about this partner. Classes spelled out for Tailwind.
function ownerAnswer(confirmation: Attribution["ownerConfirmation"]) {
  const status = confirmation?.status ?? "NONE";
  switch (status) {
    case "CONFIRMED": {
      const channel = confirmation?.contactChannel ? CONTACT_CHANNEL_LABEL[confirmation.contactChannel] : null;
      const when = confirmation?.respondedAt ? `on ${day(confirmation.respondedAt)}` : "";
      return { status, label: "Owner confirmed", detail: [when, channel ? `met ${channel}` : ""].filter(Boolean).join(", "), tone: "text-emerald-700 bg-emerald-50" };
    }
    case "PENDING":
      return { status, label: "Waiting for the owner", detail: confirmation?.expiresAt ? `until ${day(confirmation.expiresAt)}` : "", tone: "text-amber-700 bg-amber-50" };
    case "DENIED":
      return { status, label: "Owner denied this partner", detail: confirmation?.respondedAt ? `on ${day(confirmation.respondedAt)}` : "", tone: "text-rose-700 bg-rose-50" };
    case "UNKNOWN_PARTNER":
      return { status, label: "Owner does not know this partner", detail: confirmation?.respondedAt ? `on ${day(confirmation.respondedAt)}` : "", tone: "text-rose-700 bg-rose-50" };
    case "EXPIRED":
      return { status, label: "Owner did not answer", detail: "request expired", tone: "text-neutral-700 bg-neutral-100" };
    default:
      return { status, label: "Owner not asked", detail: "created before owner confirmation", tone: "text-neutral-700 bg-neutral-100" };
  }
}

const fieldClass =
  "box-border min-h-10 w-full min-w-0 rounded-lg border border-solid border-[#a9cfc3] bg-white px-3 text-sm [font-family:inherit] text-neutral-900 outline-none transition placeholder:text-neutral-400 hover:border-neutral-300 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100";
const primaryButton =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-solid border-[#02665e] bg-[#02665e] px-4 text-sm font-semibold text-white [font-family:inherit] transition hover:bg-[#02544d] disabled:cursor-not-allowed disabled:opacity-45";
const secondaryButton =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-solid border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 [font-family:inherit] transition hover:border-neutral-300 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45";

// Attribution stages. Classes spelled out for Tailwind.
const ATTRIBUTION_STAGE: Record<string, { label: string; hint: string; text: string; dot: string; soft: string; ring: string }> = {
  VERIFIED: { label: "To activate", hint: "Not earning yet", text: "text-amber-700", dot: "bg-amber-500", soft: "bg-amber-50", ring: "ring-amber-400" },
  DISPUTED: { label: "On hold", hint: "Owner did not confirm", text: "text-rose-700", dot: "bg-rose-500", soft: "bg-rose-50", ring: "ring-rose-400" },
  ACTIVE: { label: "Earning", hint: "Commission running", text: "text-emerald-700", dot: "bg-emerald-500", soft: "bg-emerald-50", ring: "ring-emerald-500" },
  REVOKED: { label: "Revoked", hint: "No longer earning", text: "text-rose-600", dot: "bg-rose-500", soft: "bg-rose-50", ring: "ring-rose-400" },
  LAPSED: { label: "Lapsed", hint: "NRMS not switched on in time, property free again", text: "text-neutral-600", dot: "bg-neutral-400", soft: "bg-neutral-100", ring: "ring-neutral-300" },
};
const stageOf = (status: string) =>
  ATTRIBUTION_STAGE[status] || { label: humanize(status), hint: "", text: "text-neutral-600", dot: "bg-neutral-400", soft: "bg-neutral-50", ring: "ring-neutral-300" };

function humanize(value: string | null | undefined) {
  const text = String(value || "").replace(/[_-]+/g, " ").trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Unknown";
}

function tidyName(value: string | null | undefined) {
  const text = String(value || "").trim();
  if (!text || text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

// "NRMS_MARKETPLACE" -> "NRMS + Marketplace"
function productLabel(value: string) {
  return String(value || "")
    .split("_")
    .filter(Boolean)
    .map((part) => (part === "NRMS" ? "NRMS" : humanize(part)))
    .join(" + ");
}

function day(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : null;
}

function ago(value: string | null | undefined) {
  if (!value) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (mins < 60) return `${mins || 1} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function messageFor(cause: any, fallback: string) {
  if (cause?.response?.data?.require2fa) return "Finance OTP verification is required. Complete it, then retry.";
  return cause?.response?.data?.error || fallback;
}

// Numbered step marker used inside the review panels.
function Step({ n, done, children }: { n: number; done?: boolean; children: React.ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2 text-xs font-semibold text-neutral-800">
      <span className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${done ? "bg-[#02665e] text-white" : "bg-[#dff2ec] text-[#02665e]"}`}>
        {done ? <CheckCircle2 className="box-border h-3 w-3" /> : n}
      </span>
      {children}
    </p>
  );
}

export default function SalesReviewPage() {
  /** The stop that is open. Undefined until an admin touches the line; null shows every claim. */
  const [stop, setStop] = useState<Stop | null | undefined>(undefined);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [attributions, setAttributions] = useState<Attribution[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState<Record<number, string>>({});
  const [duplicateDecision, setDuplicateDecision] = useState<Record<number, "CLEAR" | "MATCH">>({});
  const [listedOverride, setListedOverride] = useState<Record<number, boolean>>({});
  const [propertyQuery, setPropertyQuery] = useState<Record<number, string>>({});
  const [propertyHits, setPropertyHits] = useState<Record<number, PropertyHit[]>>({});
  const [selectedProperty, setSelectedProperty] = useState<Record<number, PropertyHit | undefined>>({});
  const [targetPartner, setTargetPartner] = useState<Record<number, PickedPartner | null>>({});
  const [reassignOpen, setReassignOpen] = useState<Record<number, boolean>>({});
  const [ownerOverride, setOwnerOverride] = useState<Record<number, boolean>>({});
  const [nrmsOverride, setNrmsOverride] = useState<Record<number, boolean>>({});
  const [openAttributionId, setOpenAttributionId] = useState<number | null>(null);
  const [attrSort, setAttrSort] = useState<AttrSort>("stage");
  const [attrDir, setAttrDir] = useState<"asc" | "desc">("asc");
  const [attrPage, setAttrPage] = useState(1);
  const [attrPageSize, setAttrPageSize] = useState(25);

  const flagged = leads.filter((lead) => lead.duplicateReviewStatus === "POSSIBLE_DUPLICATE").length;
  const countOf = (...stages: string[]) => attributions.filter((item) => stages.includes(item.status)).length;
  const verified = countOf("VERIFIED"), held = countOf("DISPUTED"), earning = countOf("ACTIVE"), ended = countOf(...ENDED);
  const open: Stop | null = stop === undefined ? (leads.length ? "queue" : null) : stop;
  const stageFilter = open === "queue" ? null : open;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // The API serves at most 100 per page; walk the pages so the table, its
      // sorting and the stage counts cover every attribution, not the first 100.
      const loadAllAttributions = async () => {
        const all: Attribution[] = [];
        for (let page = 1; page <= 50; page += 1) {
          const { data } = await apiClient.get("/api/admin/sales/attributions", { params: { q: query || undefined, pageSize: 100, page } });
          const batch: Attribution[] = data?.attributions ?? [];
          all.push(...batch);
          if (batch.length < 100 || all.length >= Number(data?.total || 0)) break;
        }
        return all;
      };
      const [queueResponse, allAttributions] = await Promise.all([
        apiClient.get("/api/admin/sales/leads/conversion-requests", {
          params: { q: query || undefined, pageSize: 100 },
        }),
        loadAllAttributions(),
      ]);
      const queue: Lead[] = queueResponse.data?.leads ?? [];
      setLeads(queue);
      // An assisted listing names its own property: preselect it so the admin
      // only confirms, instead of searching for a property the partner made.
      setSelectedProperty((current) => {
        const next = { ...current };
        for (const item of queue) {
          const assisted = item.assistedListing;
          if (!assisted || next[item.id]) continue;
          next[item.id] = {
            id: assisted.propertyId,
            title: assisted.property?.title || item.propertyName,
            status: assisted.property?.status || "DRAFT",
            city: null,
            regionName: item.region,
            listedAt: null,
            owner: { id: 0, name: null, email: null },
            salesAttributions: [],
          };
        }
        return next;
      });
      setAttributions(allAttributions);
    } catch (cause: any) {
      setError(messageFor(cause, "Could not load sales review data"));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const searchProperties = async (leadId: number) => {
    const q = (propertyQuery[leadId] || "").trim();
    if (q.length < 2) {
      setError("Enter at least 2 letters of the property, city or owner.");
      return;
    }
    setBusy(`property-${leadId}`);
    setError(null);
    try {
      const response = await apiClient.get("/api/admin/sales/properties/search", { params: { q } });
      setPropertyHits((current) => ({ ...current, [leadId]: response.data?.properties ?? [] }));
    } catch (cause: any) {
      setError(messageFor(cause, "Property search failed"));
    } finally {
      setBusy(null);
    }
  };

  const approve = async (lead: Lead) => {
    const property = selectedProperty[lead.id];
    const note = (reason[lead.id] || "").trim();
    if (!property || note.length < 5) {
      setError("Select the existing property and enter a review reason of at least 5 characters.");
      return;
    }
    if (lead.duplicateReviewStatus === "POSSIBLE_DUPLICATE" && !duplicateDecision[lead.id]) {
      setError("Resolve the duplicate warning before approval.");
      return;
    }
    const listedBefore = listedBeforeLead(lead, property);
    if (listedBefore && !listedOverride[lead.id]) {
      setError("This property was live before the lead. Return it to the partner, or confirm you hold proof they brought the owner.");
      return;
    }
    setBusy(`approve-${lead.id}`);
    setError(null);
    try {
      await apiClient.post(`/api/admin/sales/leads/${lead.id}/approve-conversion`, {
        propertyId: property.id,
        reason: note,
        duplicateDecision: duplicateDecision[lead.id],
        ...(listedBefore ? { listedBeforeOverride: true } : {}),
      });
      setNotice(`${lead.propertyName} was verified. Activate its attribution separately to begin earnings.`);
      await load();
      setStop("VERIFIED");
    } catch (cause: any) {
      setError(messageFor(cause, "Conversion approval failed"));
    } finally {
      setBusy(null);
    }
  };

  const reject = async (lead: Lead) => {
    const note = (reason[lead.id] || "").trim();
    if (note.length < 5) {
      setError("Enter a return reason of at least 5 characters.");
      return;
    }
    if (lead.duplicateReviewStatus === "POSSIBLE_DUPLICATE" && !duplicateDecision[lead.id]) {
      setError("Resolve the duplicate warning before returning this request.");
      return;
    }
    setBusy(`reject-${lead.id}`);
    setError(null);
    try {
      await apiClient.post(`/api/admin/sales/leads/${lead.id}/reject-conversion`, {
        reason: note,
        returnStatus: "DOCUMENTS_PENDING",
        duplicateDecision: duplicateDecision[lead.id],
      });
      setNotice(`${lead.propertyName} was returned to the partner for more work.`);
      await load();
    } catch (cause: any) {
      setError(messageFor(cause, "Conversion return failed"));
    } finally {
      setBusy(null);
    }
  };

  const attributionAction = async (item: Attribution, action: "activate" | "revoke" | "reassign" | "owner-confirmation") => {
    const note = (reason[item.id] || "").trim();
    if (note.length < 5) {
      setError("Enter an action reason of at least 5 characters.");
      return;
    }
    const partnerId = targetPartner[item.id]?.id ?? 0;
    if (action === "reassign" && !partnerId) {
      setError("Choose the sales partner to move this property to.");
      return;
    }
    setBusy(`${action}-${item.id}`);
    setError(null);
    try {
      await apiClient.post(`/api/admin/sales/attributions/${item.id}/${action}`, {
        reason: note,
        ...(action === "reassign" ? { salesPartnerId: partnerId } : {}),
        ...(action === "activate" && ownerOverride[item.id] ? { ownerOverride: true } : {}),
        ...(action === "activate" && nrmsOverride[item.id] ? { nrmsOverride: true } : {}),
      });
      setNotice(
        action === "activate"
          ? `${item.property.title} is now earning for ${productLabel(item.productType)}.`
          : action === "revoke"
            ? `${item.property.title} attribution was revoked.`
            : action === "owner-confirmation"
              ? `The owner of ${item.property.title} was asked to confirm this partner.`
              : `${item.property.title} was reassigned and the owner was asked to confirm the new partner.`,
      );
      setOwnerOverride((current) => ({ ...current, [item.id]: false }));
      setNrmsOverride((current) => ({ ...current, [item.id]: false }));
      setReassignOpen((current) => ({ ...current, [item.id]: false }));
      await load();
    } catch (cause: any) {
      setError(messageFor(cause, `Attribution ${action} failed`));
    } finally {
      setBusy(null);
    }
  };

  const visibleAttributions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = attributions.filter((item) => {
      if (stageFilter && !(stageFilter === "ENDED" ? ENDED.includes(item.status) : item.status === stageFilter)) return false;
      if (!q) return true;
      return [item.property.title, item.salesPartner.agentCode, item.salesPartner.user.name, item.salesPartner.user.email, item.contract?.contractNumber, productLabel(item.productType)]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
    const value = (item: Attribution): string | number => {
      switch (attrSort) {
        case "property": return item.property.title.toLowerCase();
        case "product": return productLabel(item.productType).toLowerCase();
        case "owner": return OWNER_ORDER[item.ownerConfirmation?.status ?? "NONE"] ?? 9;
        case "partner": return (tidyName(item.salesPartner.user.name) || item.salesPartner.agentCode).toLowerCase();
        case "ends": return item.commissionEndsAt ? new Date(item.commissionEndsAt).getTime() : Number.MAX_SAFE_INTEGER;
        default: return STAGE_ORDER[item.status] ?? 9;
      }
    };
    return [...rows].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return (attrDir === "asc" ? cmp : -cmp) || a.property.title.localeCompare(b.property.title) || a.id - b.id;
    });
  }, [attributions, stageFilter, query, attrSort, attrDir]);
  const pagedAttributions = visibleAttributions.slice((attrPage - 1) * attrPageSize, attrPage * attrPageSize);
  const openAttribution = openAttributionId ? attributions.find((item) => item.id === openAttributionId) ?? null : null;
  useEffect(() => { setAttrPage(1); }, [stageFilter, query]);
  useEffect(() => {
    if (!openAttributionId) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpenAttributionId(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAttributionId]);
  const sortAttr = (key: AttrSort) => {
    if (attrSort === key) setAttrDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setAttrSort(key); setAttrDir(ATTR_FIRST[key]); }
    setAttrPage(1);
  };
  const attrHead = (key: AttrSort, label: string) => {
    const on = attrSort === key;
    return (
      <th scope="col" aria-sort={on ? (attrDir === "asc" ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => sortAttr(key)}>{label}{!on ? <ChevronsUpDown aria-hidden /> : attrDir === "asc" ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}</button>
      </th>
    );
  };

  const titles: Record<Stop, string> = { queue: "To review", VERIFIED: "To activate", DISPUTED: "On hold", ACTIVE: "Earning", ENDED: "Ended" };

  return (
    <div className="box-border w-full min-w-0">
      <SalesCard title="Conversion review" says="Tie a partner's claim to a real property, hear from its owner, then let it earn." onRefresh={() => void load()} loading={loading}>
        <Note text={error ?? ""} bad onClose={() => setError(null)} />
        <Note text={notice ?? ""} onClose={() => setNotice(null)} />
        <SalesLead label="Partners' claims" warm={leads.length + verified > 0} big={leads.length ? `${leads.length} to review` : verified ? `${verified} to activate` : loading ? "Looking" : "Nothing waits"}
          says={flagged ? `${flagged} may be a duplicate. Decide that first.` : leads.length ? "Check each one against the property it names." : verified ? "Tied to a property, but not earning yet." : `${earning} ${earning === 1 ? "property earns" : "properties earn"} for a partner now.`}>
          {!leads.length && verified && open !== "VERIFIED" ? <button type="button" className={pay.go} onClick={() => setStop("VERIFIED")}><ShieldCheck aria-hidden />Open them</button> : null}
        </SalesLead>
        <MoneyLine<Stop> label="From claim to earning" open={open} onOpen={setStop} stops={[
          { key: "queue", label: titles.queue, Icon: Inbox, amount: leads.length, count: leads.length, held: true },
          { key: "VERIFIED", label: titles.VERIFIED, Icon: ShieldCheck, amount: verified, count: verified, held: true },
          { key: "DISPUTED", label: titles.DISPUTED, Icon: ShieldQuestion, amount: held, count: held, held: true },
          { key: "ACTIVE", label: titles.ACTIVE, Icon: BadgeCheck, amount: earning, count: earning, strong: true },
          { key: "ENDED", label: titles.ENDED, Icon: CircleSlash, amount: ended, count: ended },
        ]} />

        <section className={pay.part} aria-label="Claims">
          <div className={css.bar}>
            <h2>{open ? titles[open] : "Every property"}</h2>
            <span>{open === "queue" ? leads.length : visibleAttributions.length}</span>
            {open ? <button type="button" onClick={() => setStop(null)}>Show every property</button> : null}
            <Find value={query} onChange={setQuery} hint="Property, partner or contact" />
          </div>
        {loading && leads.length === 0 && attributions.length === 0 ? <Waiting label="Loading claims" /> : open === "queue" ? (
          leads.length === 0 ? <p className={pay.none}>{query ? "No request matches. Try another property, partner or contact." : "No request waits. New ones from partners show here."}</p> : (
            <ul className="m-0 list-none p-0">
              {leads.map((lead) => {
                const flagged = lead.duplicateReviewStatus === "POSSIBLE_DUPLICATE";
                const selected = selectedProperty[lead.id];
                const note = (reason[lead.id] || "").trim();
                const decided = !flagged || Boolean(duplicateDecision[lead.id]);
                const listedBefore = listedBeforeLead(lead, selected);
                const listedCleared = !listedBefore || Boolean(listedOverride[lead.id]);
                const place = [lead.location, lead.ward, lead.district, lead.region].filter(Boolean).join(", ");
                const partnerName = tidyName(lead.salesPartner.user.name) || lead.salesPartner.user.email || "Partner";
                let stepNo = 0;
                return (
                  <li key={lead.id} className="border-0 border-t border-solid border-[#dfebe7]">
                    {flagged && (
                      <div className="flex items-center gap-2 bg-[#fdf2ea] px-5 py-2 text-[13px] font-semibold text-[#8a4526]">
                        <AlertTriangle className="h-3.5 w-3.5" /> Possible duplicate: decide before verifying or returning
                      </div>
                    )}
                    <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.95fr)]">
                      {/* Claim */}
                      <div className="min-w-0 p-4 sm:p-5">
                        <div className="flex items-start gap-3">
                          <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-[#e3f3ed] text-[#02665e]"><Building2 className="h-4 w-4" /></span>
                          <div className="min-w-0 flex-1">
                            <h3 className="m-0 truncate text-base font-semibold text-[#063f3a]">{lead.propertyName}</h3>
                            <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-400">
                              <span title={new Date(lead.conversionRequestedAt).toLocaleString("en-GB")}>Requested {ago(lead.conversionRequestedAt)}</span>
                            </p>
                          </div>
                          <span className="flex-shrink-0 rounded-md border border-dashed border-neutral-300 px-2 py-0.5 text-[11px] font-medium text-neutral-700">{productLabel(lead.proposedProduct)}</span>
                        </div>

                        <dl className="m-0 mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-solid border-neutral-100 bg-neutral-100 sm:grid-cols-2">
                          {[
                            { icon: UserRound, label: "Contact", value: lead.contactPerson || "Not supplied" },
                            { icon: lead.contactPhone ? Phone : Mail, label: lead.contactPhone ? "Phone" : "Email", value: lead.contactPhone || lead.contactEmail || "Not supplied" },
                            { icon: MapPin, label: "Location", value: place || "Not supplied" },
                            { icon: ShieldCheck, label: "Sales partner", value: `${partnerName}`, sub: lead.salesPartner.agentCode },
                          ].map((f) => {
                            const Icon = f.icon;
                            return (
                              <div key={f.label} className="flex min-w-0 items-start gap-2.5 bg-white px-3 py-2.5">
                                <Icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-neutral-400" />
                                <div className="min-w-0">
                                  <dt className="text-[11px] text-neutral-400">{f.label}</dt>
                                  <dd className="m-0 truncate text-sm text-neutral-800" title={f.value}>{f.value}</dd>
                                  {"sub" in f && f.sub ? <dd className="m-0 truncate font-mono text-[11px] text-neutral-500">{f.sub}</dd> : null}
                                </div>
                              </div>
                            );
                          })}
                        </dl>
                        <LeadVisitEvidence leadId={lead.id} summary={lead.visitSummary} />
                        {lead.assistedListing ? (
                          <p className="m-0 mt-3 rounded-lg bg-[#edf8f4] px-3 py-2 text-xs text-[#063f3a]">
                            Assisted listing: the partner listed &quot;{lead.assistedListing.property?.title || lead.propertyName}&quot; for the owner
                            (property {lead.assistedListing.property?.status?.toLowerCase() || "draft"}). It is preselected below.
                          </p>
                        ) : null}
                      </div>

                      {/* Decision panel */}
                      <div className="min-w-0 space-y-4 border-0 border-t border-solid border-neutral-100 bg-[#f7fbf9] p-4 sm:p-5 lg:border-l lg:border-t-0 lg:border-[#dfebe7]">
                        {flagged && (
                          <div>
                            <Step n={++stepNo} done={decided}>Duplicate decision</Step>
                            <div className="mt-2 grid grid-cols-2 gap-1.5">
                              {([["CLEAR", "Separate prospect"], ["MATCH", "Same property"]] as const).map(([value, label]) => {
                                const on = duplicateDecision[lead.id] === value;
                                return (
                                  <button
                                    key={value}
                                    type="button"
                                    onClick={() => setDuplicateDecision((current) => ({ ...current, [lead.id]: value }))}
                                    aria-pressed={on}
                                    className={`h-9 rounded-lg border border-solid px-2 text-xs font-semibold transition-colors ${on ? "border-amber-500 bg-amber-100 text-amber-900" : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"}`}
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div>
                          <Step n={++stepNo} done={Boolean(selected)}>Choose the property</Step>
                          {selected ? (
                            <div className="mt-2 flex items-center gap-2 rounded-lg border border-solid border-emerald-200 bg-emerald-50 px-3 py-2">
                              <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                              <span className="min-w-0 flex-1 truncate text-sm text-emerald-900">{selected.title}</span>
                              <button type="button" onClick={() => { setSelectedProperty((current) => ({ ...current, [lead.id]: undefined })); setListedOverride((current) => ({ ...current, [lead.id]: false })); }} className="border-0 bg-transparent p-0 text-xs font-semibold text-emerald-700 hover:underline">Change</button>
                            </div>
                          ) : (
                            <>
                              <div className="mt-2 flex gap-2">
                                <input
                                  value={propertyQuery[lead.id] || ""}
                                  onChange={(event) => setPropertyQuery((current) => ({ ...current, [lead.id]: event.target.value }))}
                                  onKeyDown={(event) => { if (event.key === "Enter") void searchProperties(lead.id); }}
                                  className={fieldClass}
                                  placeholder="Property name, city or owner email"
                                  aria-label={`Find property for ${lead.propertyName}`}
                                />
                                <button type="button" className={`${secondaryButton} shrink-0 px-3`} onClick={() => void searchProperties(lead.id)} disabled={busy === `property-${lead.id}`} aria-label={`Search property for ${lead.propertyName}`}>
                                  {busy === `property-${lead.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                </button>
                              </div>
                              {propertyHits[lead.id] && propertyHits[lead.id].length === 0 && (
                                <p className="m-0 mt-2 text-xs text-neutral-500">No properties found. Try the owner email or another spelling.</p>
                              )}
                              {(propertyHits[lead.id] || []).length > 0 && (
                                <ul className="m-0 mt-2 max-h-48 list-none space-y-1.5 overflow-y-auto p-0 pr-1">
                                  {propertyHits[lead.id].map((property) => {
                                    const taken = property.salesAttributions.filter((a) => a.status !== "REVOKED");
                                    return (
                                      <li key={property.id}>
                                        <button
                                          type="button"
                                          onClick={() => setSelectedProperty((current) => ({ ...current, [lead.id]: property }))}
                                          className="block w-full rounded-lg border border-solid border-neutral-200 bg-white px-3 py-2 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40"
                                        >
                                          <span className="flex items-center gap-2">
                                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-900">{property.title}</span>
                                            <span className="flex-shrink-0 text-[11px] text-neutral-500">{humanize(property.status)}</span>
                                          </span>
                                          <span className="mt-0.5 block truncate text-xs text-neutral-500">
                                            {[property.city || property.regionName, property.owner?.name || property.owner?.email].filter(Boolean).join(" · ") || "Location unavailable"}
                                          </span>
                                          {listedBeforeLead(lead, property) && (
                                            <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-700">
                                              <AlertTriangle className="h-3 w-3" />
                                              Live since {shortDate(property.listedAt!)}, before this lead
                                            </span>
                                          )}
                                          {taken.length > 0 && (
                                            <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                              <AlertTriangle className="h-3 w-3" />
                                              Already attributed: {taken.map((item) => `${productLabel(item.productType)} to ${item.salesPartner.agentCode}`).join(", ")}
                                            </span>
                                          )}
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </>
                          )}
                          {selected && listedBefore && (
                            <div className="mt-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-3 py-2.5">
                              <p className="m-0 flex items-start gap-1.5 text-xs font-semibold text-rose-800">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                                Live on NoLSAF since {shortDate(selected.listedAt!)}, before this lead was registered on {shortDate(lead.createdAt)}.
                              </p>
                              <p className="m-0 mt-1 pl-5 text-[11px] leading-relaxed text-rose-700">
                                Anyone could copy this listing into a lead. Return it to the partner unless you hold proof they brought the owner. Activation will then need the owner&apos;s own confirmation.
                              </p>
                              <label className="mt-2 flex cursor-pointer items-start gap-2 pl-5 text-xs text-rose-900">
                                <input
                                  type="checkbox"
                                  checked={Boolean(listedOverride[lead.id])}
                                  onChange={(event) => setListedOverride((current) => ({ ...current, [lead.id]: event.target.checked }))}
                                  className="mt-0.5"
                                />
                                I hold proof the partner brought this owner, written in the reason below.
                              </label>
                            </div>
                          )}
                        </div>

                        <div>
                          <Step n={++stepNo} done={note.length >= 5}>Reason and evidence</Step>
                          <textarea
                            value={reason[lead.id] || ""}
                            onChange={(event) => setReason((current) => ({ ...current, [lead.id]: event.target.value }))}
                            className={`${fieldClass} mt-2 min-h-20 resize-y py-2 font-[inherit]`}
                            placeholder="What you checked, and why this decision"
                            aria-label={`Review reason for ${lead.propertyName}`}
                          />
                          <p className="m-0 mt-1 text-right text-[11px] tabular-nums text-neutral-400">{note.length < 5 ? `${5 - note.length} more characters needed` : "Ready"}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button type="button" className={`${primaryButton} flex-1`} onClick={() => void approve(lead)} disabled={Boolean(busy) || !selected || note.length < 5 || !decided || !listedCleared}>
                            {busy === `approve-${lead.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Verify conversion
                          </button>
                          <button type="button" className={secondaryButton} onClick={() => void reject(lead)} disabled={Boolean(busy) || note.length < 5 || !decided}>
                            {busy === `reject-${lead.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />} Return to partner
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : visibleAttributions.length === 0 ? (
          <p className={pay.none}>{query ? "No property matches that search." : open ? `Nothing stands at "${titles[open]}".` : "Properties tied to a partner show here."}</p>
        ) : (
          <>
            <div className={css.scroll} data-sheet>
              <table>
                <thead><tr>{attrHead("property", "Property")}{attrHead("product", "Product")}{attrHead("stage", "Stage")}{attrHead("owner", "Owner's answer")}{attrHead("partner", "Partner")}{attrHead("ends", "Earns until")}</tr></thead>
                <tbody>
                  {pagedAttributions.map((item) => {
                    const stage = stageOf(item.status), owner = ownerAnswer(item.ownerConfirmation);
                    const partnerName = tidyName(item.salesPartner.user.name) || item.salesPartner.user.email || "Partner";
                    const start = item.commissionStartsAt ? new Date(item.commissionStartsAt).getTime() : null;
                    const end = item.commissionEndsAt ? new Date(item.commissionEndsAt).getTime() : null;
                    const progress = start && end && end > start ? Math.min(Math.max(((Date.now() - start) / (end - start)) * 100, 0), 100) : 0;
                    const daysLeft = end ? Math.max(Math.ceil((end - Date.now()) / 86400000), 0) : null;
                    const waits = item.status === "VERIFIED" || item.status === "DISPUTED", off = ENDED.includes(item.status);
                    return (
                      <tr key={item.id} data-open-row onClick={() => setOpenAttributionId(item.id)}>
                        <td data-wide><div className={css.name}><i data-held={waits || undefined} data-off={off || undefined} aria-hidden><Building2 /></i><div><button type="button">{tidyName(item.property.title)}</button><small>{humanize(item.property.status)} property</small></div></div></td>
                        <td data-name="Product">{productLabel(item.productType)}</td>
                        <td data-name="Stage"><Dot tone={waits ? "held" : item.status === "ACTIVE" ? "good" : undefined}>{stage.label}</Dot></td>
                        <td data-name="Owner's answer" data-bad={["DENIED", "UNKNOWN_PARTNER"].includes(owner.status) || undefined}>{owner.label}</td>
                        <td data-name="Partner"><b>{partnerName}</b><small>{item.salesPartner.agentCode}</small></td>
                        <td data-name="Earns until">{end ? day(item.commissionEndsAt) : "Not started"}{item.status === "ACTIVE" && daysLeft != null ? <><Meter percent={progress} /><small>{daysLeft} days left</small></> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <SalesPager
              page={attrPage}
              pageSize={attrPageSize}
              total={visibleAttributions.length}
              noun="attributions"
              onPage={setAttrPage}
              onPageSize={(size) => { setAttrPageSize(size); setAttrPage(1); }}
            />
          </>
        )}
        </section>
      </SalesCard>

      {openAttribution ? (() => {
        const item = openAttribution;
        const stage = stageOf(item.status);
        const partnerName = tidyName(item.salesPartner.user.name) || item.salesPartner.user.email || "Partner";
        const note = (reason[item.id] || "").trim();
        const reassigning = Boolean(reassignOpen[item.id]);
        const owner = ownerAnswer(item.ownerConfirmation);
        const ownerBlocks = ["PENDING", "DENIED", "UNKNOWN_PARTNER"].includes(owner.status);
        const needsOverride = owner.status === "EXPIRED" || owner.status === "NONE";
        const start = item.commissionStartsAt ? new Date(item.commissionStartsAt).getTime() : null;
        const end = item.commissionEndsAt ? new Date(item.commissionEndsAt).getTime() : null;
        const progress = start && end && end > start ? Math.min(Math.max(((Date.now() - start) / (end - start)) * 100, 0), 100) : 0;
        const daysLeft = end ? Math.max(Math.ceil((end - Date.now()) / 86400000), 0) : null;
        // NRMS claims are activated only once the owner has switched NRMS on.
        const nrmsWaiting = item.nrms?.check === "NOT_SWITCHED_ON";
        const nrmsBefore = item.nrms?.check === "ON_BEFORE_CLAIM";
        const nrmsBlocks = nrmsWaiting || (nrmsBefore && !nrmsOverride[item.id]);
        return (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-neutral-950/45 p-3 sm:p-6" onMouseDown={() => setOpenAttributionId(null)}>
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="attribution-record-title"
              className="flex max-h-[calc(100dvh-24px)] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white shadow-2xl sm:max-h-[calc(100dvh-48px)]"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <header className="flex shrink-0 items-start gap-3 border-0 border-b border-solid border-[#dfebe7] px-5 py-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#e3f3ed] text-[#02665e]"><Building2 className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <h2 id="attribution-record-title" className="m-0 truncate text-lg font-semibold text-[#063f3a]">{tidyName(item.property.title)}</h2>
                  <p className="m-0 mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="rounded bg-[#edf5f2] px-1.5 py-0.5 font-semibold text-[#40564f]">{productLabel(item.productType)}</span>
                    <span className="inline-flex items-center gap-1 rounded bg-[#edf5f2] px-1.5 py-0.5 font-semibold text-[#40564f]"><span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} />{stage.label}</span>
                    <span className="text-[#566b65]">{humanize(item.property.status)} property</span>
                  </p>
                </div>
                <button type="button" onClick={() => setOpenAttributionId(null)} aria-label="Close attribution" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-[#cfe2dc] bg-white text-[#02665e] hover:bg-[#f1f8f5]">
                  <X className="h-4 w-4" />
                </button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="space-y-3 p-5">
                  {error ? <p className="m-0 flex items-start gap-2 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800" role="alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p> : null}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs ${stage.soft} ${stage.text}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} /><span className="font-semibold">{stage.label}</span>{stage.hint && <span className="opacity-80">· {stage.hint}</span>}
                    </div>
                    <div className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs ${owner.tone}`}>
                      <ShieldQuestion className="h-3.5 w-3.5 flex-shrink-0" /><span className="font-semibold">{owner.label}</span>{owner.detail && <span className="opacity-80">· {owner.detail}</span>}
                    </div>
                    {item.ownerConfirmation?.responseNote ? (
                      <p className="m-0 rounded-md bg-neutral-50 px-3 py-2 text-xs text-neutral-700">Owner&apos;s note: {item.ownerConfirmation.responseNote}</p>
                    ) : null}
                    {item.nrms && item.status !== "LAPSED" ? (
                      <p className={`m-0 rounded-md px-3 py-2 text-xs sm:col-span-2 ${item.nrms.check === "OK" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
                        {item.nrms.check === "OK"
                          ? `NRMS switched on ${day(item.nrms.switchedOnAt)}, after this partner registered the property.`
                          : item.nrms.check === "ON_BEFORE_CLAIM"
                            ? `NRMS was already switched on ${day(item.nrms.switchedOnAt)}, before this partner registered the property, so they did not bring it.`
                            : `NRMS is not switched on yet. This claim cannot earn or be activated until it is${item.nrms.lapsesAt ? `, and lapses on ${day(item.nrms.lapsesAt)} if it is still off` : ""}.`}
                      </p>
                    ) : null}
                    {item.status === "LAPSED" ? (
                      <p className="m-0 rounded-md bg-neutral-100 px-3 py-2 text-xs text-neutral-700 sm:col-span-2">
                        {item.disputeReason || "This NRMS claim lapsed."} The property is free for a new NRMS claim, which takes this record over when its conversion is approved.
                      </p>
                    ) : null}
                  </div>
                  <dl className="m-0 grid grid-cols-1 overflow-hidden rounded-md border border-solid border-neutral-200 sm:grid-cols-3">
                    <div className="min-w-0 px-3 py-2.5">
                      <dt className="text-[11px] text-neutral-400">Sales partner</dt>
                      <dd className="m-0 truncate text-sm text-neutral-800">{partnerName}</dd>
                      <dd className="m-0 font-mono text-[11px] text-neutral-500">{item.salesPartner.agentCode}</dd>
                    </div>
                    <div className="min-w-0 border-0 border-t border-solid border-neutral-200 px-3 py-2.5 sm:border-l sm:border-t-0">
                      <dt className="flex items-center gap-1 text-[11px] text-neutral-400"><FileSignature className="h-3 w-3" /> Contract</dt>
                      <dd className="m-0 truncate text-sm text-neutral-800">{item.contract?.contractNumber || "Not bound"}</dd>
                      <dd className="m-0 text-[11px] text-neutral-500">{item.contract ? `${humanize(item.contract.status)} · expires ${day(item.contract.expiresAt)}` : " "}</dd>
                    </div>
                    <div className="min-w-0 border-0 border-t border-solid border-neutral-200 px-3 py-2.5 sm:border-l sm:border-t-0">
                      <dt className="flex items-center gap-1 text-[11px] text-neutral-400"><Clock3 className="h-3 w-3" /> Earning window</dt>
                      <dd className="m-0 text-sm text-neutral-800">{item.status === "ACTIVE" && daysLeft != null ? `${daysLeft} days left` : day(item.commissionStartsAt) || "Not started"}</dd>
                      <dd className="m-0 mt-1 h-1 w-full overflow-hidden rounded-full bg-neutral-100"><span className={`block h-full rounded-full ${item.status === "ACTIVE" ? "bg-emerald-500" : "bg-neutral-300"}`} style={{ width: `${progress}%` }} /></dd>
                      <dd className="m-0 mt-1 text-[11px] text-neutral-500">{item.commissionStartsAt ? `${day(item.commissionStartsAt)} to ${day(item.commissionEndsAt) || "no end date"}` : "Starts when activated"}</dd>
                    </div>
                  </dl>
                </div>
                <div className="grid">
                    {/* Actions */}
                    <div className="min-w-0 space-y-3 border-0 border-t border-solid border-neutral-100 bg-[#f7fbf9] p-5">
                      {item.status === "REVOKED" && !reassigning ? (
                        <p className="m-0 text-xs text-neutral-500">This attribution is revoked. You can still reassign the property to another partner.</p>
                      ) : null}
                      <div>
                        <label className="text-xs font-semibold text-neutral-800" htmlFor={`reason-${item.id}`}>Action reason</label>
                        <input
                          id={`reason-${item.id}`}
                          value={reason[item.id] || ""}
                          onChange={(event) => setReason((current) => ({ ...current, [item.id]: event.target.value }))}
                          className={`${fieldClass} mt-1.5`}
                          placeholder="Required for every action"
                        />
                      </div>

                      {reassigning && (
                        <div className="rounded-lg border border-solid border-neutral-200 bg-white p-3">
                          <p className="m-0 text-xs font-semibold text-neutral-800">Move to sales partner</p>
                          <SalesPartnerPicker
                            className="mt-1.5"
                            value={targetPartner[item.id] ?? null}
                            onChange={(partner) => setTargetPartner((current) => ({ ...current, [item.id]: partner }))}
                            excludeIds={[item.salesPartner.id]}
                          />
                          <p className="m-0 mt-1.5 text-[11px] text-neutral-500">It goes back to "To activate" and must be activated again.</p>
                          <div className="mt-2 flex gap-2">
                            <button type="button" className={`${primaryButton} flex-1`} onClick={() => void attributionAction(item, "reassign")} disabled={Boolean(busy) || note.length < 5 || !targetPartner[item.id]}>
                              {busy === `reassign-${item.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />} Confirm reassign
                            </button>
                            <button type="button" className={secondaryButton} onClick={() => setReassignOpen((current) => ({ ...current, [item.id]: false }))}>Cancel</button>
                          </div>
                        </div>
                      )}

                      {!reassigning && item.status === "VERIFIED" && needsOverride && (
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-solid border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={Boolean(ownerOverride[item.id])}
                            onChange={(event) => setOwnerOverride((current) => ({ ...current, [item.id]: event.target.checked }))}
                          />
                          <span>Activate without the owner&apos;s answer. Use only with other proof, and say what it is in the reason. This is recorded.</span>
                        </label>
                      )}

                      {!reassigning && item.status === "VERIFIED" && nrmsBefore && (
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-solid border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={Boolean(nrmsOverride[item.id])}
                            onChange={(event) => setNrmsOverride((current) => ({ ...current, [item.id]: event.target.checked }))}
                          />
                          <span>Activate the NRMS claim although NRMS was on before this partner. Use only with proof they brought the owner back to NRMS, and say what it is in the reason. This is recorded.</span>
                        </label>
                      )}

                      {!reassigning && (
                        <div className="flex flex-wrap gap-2">
                          {item.status === "VERIFIED" && (
                            <button type="button" className={`${primaryButton} flex-1`} onClick={() => void attributionAction(item, "activate")} disabled={Boolean(busy) || note.length < 5 || ownerBlocks || (needsOverride && !ownerOverride[item.id]) || nrmsBlocks}
                              title={nrmsWaiting ? "NRMS is not switched on for this property yet" : undefined}>
                              {busy === `activate-${item.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Activate earning
                            </button>
                          )}
                          {item.status !== "REVOKED" && item.status !== "LAPSED" && (
                            <button type="button" className={`${secondaryButton} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700`} onClick={() => void attributionAction(item, "revoke")} disabled={Boolean(busy) || note.length < 5}>
                              {busy === `revoke-${item.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />} Revoke
                            </button>
                          )}
                          <button type="button" className={secondaryButton} onClick={() => setReassignOpen((current) => ({ ...current, [item.id]: true }))} disabled={Boolean(busy)}>
                            <ArrowRightLeft className="h-4 w-4" /> Reassign
                          </button>
                          {["VERIFIED", "DISPUTED", "ACTIVE"].includes(item.status) && owner.status !== "PENDING" && owner.status !== "CONFIRMED" && (
                            <button type="button" className={secondaryButton} onClick={() => void attributionAction(item, "owner-confirmation")} disabled={Boolean(busy) || note.length < 5}>
                              {busy === `owner-confirmation-${item.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldQuestion className="h-4 w-4" />} Ask the owner
                            </button>
                          )}
                        </div>
                      )}

                      <p className="m-0 flex items-center gap-1.5 text-[11px] text-neutral-400">
                        <Lock className="h-3 w-3" /> Finance OTP is required for activation, revocation and reassignment. Activation waits for the owner&apos;s answer.
                      </p>
                    </div>
                </div>
              </div>
            </section>
          </div>
        );
      })() : null}
    </div>
  );
}
