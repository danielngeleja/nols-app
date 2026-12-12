import {
  AppButton,
  AppText,
  MiniTrendChart,
  StateView,
  StatCard,
  StatusBadge,
  colors,
  radius,
  spacing
} from "@nolsaf/native-ui";
import {
  ArrowLeft,
  BarChart3,
  BedDouble,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Coins,
  Check,
  Download,
  X,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  Users
} from "lucide-react-native";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "../auth";
import { env } from "../lib/env";
import { propertyListingWebUrl } from "./property/propertyWeb";
import { readReportTab, reportCacheKey, reportChartPeriod } from "../reportWorkspace";
import { reportCsv } from "../reportCsv";
import { saveReportCsv } from "../lib/saveReportCsv";
import { externalSourceLabel } from "./ExternalStayReview";
import {
  EMPTY_REPORT_DATA,
  OwnerReportData,
  OwnerReportFilters,
  OwnerReportGroupBy,
  OwnerReportProperty,
  OwnerReportTab,
  OwnerBookingsReport,
  OwnerCustomersReport,
  OwnerOccupancyReport,
  OwnerOverviewReport,
  OwnerRevenueReport,
  OwnerStaysReport,
  addDaysUtc,
  compactTzs,
  fetchOwnerReport,
  fetchOwnerReportPrintToken,
  fetchOwnerReportProperties,
  fmtDateOnly,
  formatTzsFull,
  monthStartUtc,
  numberValue,
  startOfTodayUtc
} from "../ownerReports";

type Props = {
  onBack?: () => void;
};

type RangeKey = "today" | "7d" | "30d" | "6m" | "1y";
type DateFieldKey = "from" | "to";

const MAX_REPORT_DAYS_INCLUSIVE = 366;

const TABS: Array<{ key: OwnerReportTab; label: string; dot: string }> = [
  { key: "overview", label: "Overview", dot: "#6366f1" },
  { key: "revenue", label: "Revenue", dot: colors.accent.green },
  { key: "bookings", label: "Bookings", dot: colors.accent.blue },
  { key: "stays", label: "Stays", dot: colors.accent.amber },
  { key: "occupancy", label: "Occupancy", dot: "#ef4444" },
  { key: "customers", label: "Customers", dot: "#8b5cf6" }
];

const GROUPS: Array<{ key: OwnerReportGroupBy; label: string }> = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" }
];

function createInitialFilters(): OwnerReportFilters {
  const currentDay = startOfTodayUtc();
  return {
    from: fmtDateOnly(monthStartUtc(currentDay)),
    to: fmtDateOnly(currentDay),
    propertyId: null,
    groupBy: "day"
  };
}

export function OwnerReportsScreen({onBack}:Props){
  const {token}=useAuth();
  const [tab,setTab]=useState<OwnerReportTab>("overview");
  const [filters,setFilters]=useState<OwnerReportFilters>(createInitialFilters);
  const [draft,setDraft]=useState<OwnerReportFilters>(createInitialFilters);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [propertyQuery,setPropertyQuery]=useState("");
  const [properties,setProperties]=useState<OwnerReportProperty[]>([]);
  const [propertyError,setPropertyError]=useState("");
  const [propertyLoading,setPropertyLoading]=useState(false);
  const [data,setData]=useState<OwnerReportData>(EMPTY_REPORT_DATA);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [exportNotice,setExportNotice]=useState("");
  const exportBusy=useRef(false);
  const [printing,setPrinting]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const [exportError,setExportError]=useState("");
  const [updatedAt,setUpdatedAt]=useState<Date|null>(null);
  const [datePicker,setDatePicker]=useState<{field:DateFieldKey;month:string}|null>(null);
  const cache=useRef<{key:string;data:OwnerReportData}>({key:"",data:EMPTY_REPORT_DATA});
  const requestId=useRef(0);
  const propertyId=useRef(0);
  const printBusy=useRef(false);
  const key=reportCacheKey(token,filters);
  const loadProperties=useCallback(async()=>{const request=++propertyId.current;setPropertyLoading(true);setPropertyError("");try{const rows=await fetchOwnerReportProperties({token});if(request===propertyId.current)setProperties(rows);}catch(e){if(request===propertyId.current)setPropertyError(e instanceof Error?e.message:"Properties are unavailable.");}finally{if(request===propertyId.current)setPropertyLoading(false);}},[token]);
  useEffect(()=>{setProperties([]);void loadProperties();return()=>{++propertyId.current;};},[loadProperties]);
  const load=useCallback(async(silent=false)=>{
    const request=++requestId.current;
    if(cache.current.key!==key){cache.current={key,data:{...EMPTY_REPORT_DATA}};setData({...EMPTY_REPORT_DATA});setUpdatedAt(null);}
    setError(null);setExportError("");setExportNotice("");
    if(!silent&&cache.current.data[tab]){setData({...cache.current.data});setLoading(false);setRefreshing(false);return;}
    silent?setRefreshing(true):setLoading(true);
    try{const report=await readReportTab(token,tab,filters);if(request!==requestId.current)return;cache.current.data={...cache.current.data,[tab]:report};setData({...cache.current.data});setUpdatedAt(new Date());}
    catch(e){if(request===requestId.current)setError(e instanceof Error?e.message:"This report could not be loaded.");}
    finally{if(request===requestId.current){setLoading(false);setRefreshing(false);}}
  },[key,tab,token,filters]);
  useEffect(()=>{void load();return()=>{++requestId.current;};},[load]);
  const exportReport=async()=>{if(exportBusy.current||loading||refreshing||!data[tab]||cache.current.key!==key)return;exportBusy.current=true;setExporting(true);setExportError("");setExportNotice("");try{const saved=await saveReportCsv(`nolsaf-${tab}-${filters.from}-to-${filters.to}.csv`,reportCsv(tab,data,filters));if(saved)setExportNotice("Report CSV saved or shared.");}catch(e){setExportError(e instanceof Error?e.message:"Could not export the report.");}finally{exportBusy.current=false;setExporting(false);}};
  const printReport=async()=>{if(printBusy.current)return;printBusy.current=true;setPrinting(true);setExportError("");try{const handoff=await fetchOwnerReportPrintToken({token});if(!handoff.token)throw new Error("The report link was not issued.");await Linking.openURL(buildOwnerReportsPrintUrl(filters,handoff.token));}catch(e){setExportError(e instanceof Error?e.message:"Could not open the print report.");}finally{printBusy.current=false;setPrinting(false);}};
  const selectedProperty=properties.find(property=>property.id===filters.propertyId);
  const openFilters=()=>{setDraft({...filters});setPropertyQuery("");setFiltersOpen(true);};
  const openDatePicker=(field:DateFieldKey)=>{setDatePicker({field,month:fmtDateOnly(monthStartUtc(parseIsoDateOnly(draft[field])))});};
  const kpis=data.overview?.kpis;
  const revenueSeries=data.overview?.series||[];
  const current=data[tab];
  return <View style={styles.root}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={rp.content}>
      <View style={rp.navigation}>{onBack?<Pressable accessibilityRole="button" accessibilityLabel="Back to owner home" onPress={onBack} style={rp.iconButton}><ArrowLeft size={21} color={colors.ink}/></Pressable>:null}<View style={rp.flex}><AppText variant="caption" tone="primary" style={rp.eyebrow}>BUSINESS INSIGHTS</AppText><AppText variant="title" weight="bold" style={rp.title}>Reports</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Export current report CSV" disabled={loading||refreshing||exporting||!!error||!data[tab]||cache.current.key!==key} onPress={()=>void exportReport()} style={rp.iconButton}>{exporting?<ActivityIndicator size="small" color={colors.primary}/>:<Download size={19} color={colors.primary}/>}</Pressable><Pressable accessibilityRole="button" accessibilityLabel="Refresh current report" disabled={loading||refreshing} onPress={()=>void load(true)} style={rp.iconButton}>{refreshing?<ActivityIndicator size="small" color={colors.primary}/>:<RefreshCw size={19} color={colors.primary}/>}</Pressable></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Change report filters" onPress={openFilters} style={rp.context}><View style={rp.flex}><AppText variant="caption" style={rp.contextLabel}>{selectedProperty?.title||(filters.propertyId?`Property #${filters.propertyId}`:"All properties")}</AppText><AppText variant="body" weight="bold" tone="inverse">{formatReadableDate(filters.from)} → {formatReadableDate(filters.to)}</AppText><AppText variant="caption" style={rp.contextLabel}>{GROUPS.find(group=>group.key===filters.groupBy)?.label} grouping · Tanzania time</AppText></View><View style={rp.filterIcon}><SlidersHorizontal size={20} color={colors.onHeroSoft}/></View></Pressable>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={rp.tabs}>{TABS.map(item=><Pressable key={item.key} accessibilityRole="button" accessibilityLabel={`${item.label} report`} accessibilityState={{selected:tab===item.key}} onPress={()=>setTab(item.key)} style={[rp.tab,tab===item.key&&rp.tabActive]}><AppText variant="bodySmall" weight={tab===item.key?"bold":"medium"} tone={tab===item.key?"primary":"muted"}>{item.label}</AppText></Pressable>)}</ScrollView>
      {loading?<View style={rp.loading}><ActivityIndicator color={colors.primary}/><AppText variant="bodySmall" tone="muted">Preparing {TABS.find(item=>item.key===tab)?.label.toLowerCase()} report…</AppText></View>:error?<StateView title="This report is unavailable" message={error} actionLabel="Try again" onAction={()=>void load(true)}/>:current?<>
        {tab==="overview"?<>
          <View style={rp.summaryHeading}><AppText variant="body" weight="bold">Performance at a glance</AppText><AppText variant="caption" tone="muted">Selected period</AppText></View>
          <View style={rp.kpis}><Metric label="Gross revenue" value={kpis?.gross==null?"—":compactTzs(kpis.gross)} detail="Customer-paid total"/><Metric label="Owner net" value={kpis?.net==null?"—":compactTzs(kpis.net)} detail="Owner payout"/><Metric label="Bookings" value={kpis?.bookings==null?"—":String(kpis.bookings)} detail={kpis?.nights==null?"Nights not recorded":`${kpis.nights} booked nights`}/><Metric label="Average daily rate" value={kpis?.adr==null?"—":compactTzs(kpis.adr)} detail="Reported ADR"/></View>
          <OverviewPanel gross={revenueSeries.map(point=>numberValue(point.gross))} net={revenueSeries.map(point=>numberValue(point.net))} status={data.overview?.status||[]} properties={data.overview?.topProperties||[]}/>
        </>:null}
        {tab==="revenue"?<RevenuePanel key={key} data={data.revenue}/>:null}
        {tab==="bookings"?<BookingsPanel key={key} data={data.bookings} bookingValues={(data.bookings?.series||[]).map(point=>numberValue(point.count))}/>:null}
        {tab==="stays"?<StaysPanel key={key} data={data.stays} onPrint={printReport}/>:null}
        {tab==="occupancy"?<OccupancyPanel data={data.occupancy} values={(data.occupancy?.heat||[]).map(point=>numberValue(point.occupancy))}/>:null}
        {tab==="customers"?<CustomersPanel key={key} data={data.customers}/>:null}
        {updatedAt?<AppText variant="caption" tone="muted" style={rp.refreshed}>Refreshed {updatedAt.toLocaleTimeString("en-GB",{timeZone:"Africa/Dar_es_Salaam",hour:"2-digit",minute:"2-digit"})} EAT</AppText>:null}
      </>:null}
      {printing?<View style={rp.printStatus}><ActivityIndicator size="small" color={colors.primary}/><AppText variant="caption" tone="muted">Preparing secure print view…</AppText></View>:null}
      {exportNotice?<AppText variant="caption" tone="primary" accessibilityLiveRegion="polite">{exportNotice}</AppText>:null}
      {exportError?<AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{exportError}</AppText>:null}
    </ScrollView>
    <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={()=>setFiltersOpen(false)}><View style={rp.overlay}><Pressable style={rp.backdrop} onPress={()=>setFiltersOpen(false)}/><View style={rp.filterSheet}><View style={rp.filterHeader}><View style={rp.flex}><AppText variant="titleSm" weight="bold">Report filters</AppText><AppText variant="caption" tone="muted">Applies to all report sections</AppText></View><Pressable accessibilityRole="button" accessibilityLabel="Close report filters" onPress={()=>setFiltersOpen(false)} style={rp.iconButton}><X size={20} color={colors.ink}/></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={rp.filterContent}>
        <AppText variant="bodySmall" weight="bold">Date range</AppText><View style={rp.dateRow}><DateTile label="From" value={formatReadableDate(draft.from)} onPress={()=>openDatePicker("from")}/><DateTile label="To" value={formatReadableDate(draft.to)} onPress={()=>openDatePicker("to")}/></View>
        <View style={rp.choices}>{([{key:"today",label:"Today"},{key:"7d",label:"7 days"},{key:"30d",label:"30 days"},{key:"6m",label:"6 months"},{key:"1y",label:"1 year"}] as const).map(item=>{const range=getRange(item.key),active=draft.from===range.from&&draft.to===range.to;return <Pressable key={item.key} accessibilityRole="button" accessibilityState={{selected:active}} onPress={()=>setDraft(current=>({...current,...range}))} style={[rp.choice,active&&rp.choiceActive]}><AppText variant="caption" tone={active?"primary":"muted"}>{item.label}</AppText></Pressable>;})}</View>
        <AppText variant="bodySmall" weight="bold">Chart grouping</AppText><View style={rp.choices}>{GROUPS.map(group=><Pressable key={group.key} accessibilityRole="button" accessibilityLabel={`Group report by ${group.label.toLowerCase()}`} accessibilityState={{selected:draft.groupBy===group.key}} onPress={()=>setDraft(current=>({...current,groupBy:group.key}))} style={[rp.choice,draft.groupBy===group.key&&rp.choiceActive]}><AppText variant="caption" tone={draft.groupBy===group.key?"primary":"muted"}>{group.label}</AppText></Pressable>)}</View>
        <AppText variant="bodySmall" weight="bold">Property</AppText><TextInput accessibilityLabel="Search report properties" value={propertyQuery} onChangeText={setPropertyQuery} placeholder="Search properties" placeholderTextColor={colors.softText} style={rp.propertySearch}/>
        <Pressable accessibilityRole="button" accessibilityState={{selected:!draft.propertyId}} onPress={()=>setDraft(current=>({...current,propertyId:null}))} style={rp.propertyRow}><AppText variant="bodySmall" weight="semiBold">All properties</AppText>{!draft.propertyId?<Check size={17} color={colors.primary}/>:null}</Pressable>
        {propertyLoading?<ActivityIndicator color={colors.primary}/>:propertyError?<View><AppText variant="caption" tone="danger">{propertyError}</AppText><AppButton title="Reload properties" variant="ghost" onPress={()=>void loadProperties()}/></View>:properties.filter(property=>`${property.title||""} ${property.id}`.toLowerCase().includes(propertyQuery.toLowerCase().trim())).map(property=><Pressable key={property.id} accessibilityRole="button" accessibilityState={{selected:draft.propertyId===property.id}} onPress={()=>setDraft(current=>({...current,propertyId:property.id}))} style={rp.propertyRow}><AppText variant="bodySmall" style={rp.flex}>{property.title||`Property #${property.id}`}</AppText>{draft.propertyId===property.id?<Check size={17} color={colors.primary}/>:null}</Pressable>)}
      </ScrollView><View style={rp.filterFooter}><AppButton title="Reset" variant="secondary" onPress={()=>setDraft(createInitialFilters())} style={{flex:1,borderRadius:6}}/><AppButton title="Apply filters" onPress={()=>{setFilters(normalizeManualRange({...draft},"to"));setFiltersOpen(false);}} style={{flex:2,borderRadius:6}}/></View>
    </View></View></Modal>
    <DatePickerSheet visible={!!datePicker} field={datePicker?.field||"from"} monthIso={datePicker?.month||draft.from} valueIso={datePicker?draft[datePicker.field]:draft.from} minIso={datePicker?.field==="to"?draft.from:undefined} maxIso={fmtDateOnly(startOfTodayUtc())} onChangeMonth={month=>setDatePicker(current=>current?{...current,month}:current)} onSelect={(field,iso)=>{setDraft(current=>normalizeManualRange({...current,[field]:iso},field));setDatePicker(null);}} onClose={()=>setDatePicker(null)}/>
  </View>;
}
function Metric({label,value,detail}:{label:string;value:string;detail:string}){return <View style={rp.metric}><AppText variant="caption" tone="muted">{label}</AppText><AppText variant="titleSm" weight="bold" tone="primary" style={rp.metricValue}>{value}</AppText><AppText variant="caption" tone="muted" style={{fontSize:10}}>{detail}</AppText></View>;}

function OverviewPanel({
  gross,
  net,
  status,
  properties
}: {
  gross: number[];
  net: number[];
  status: Array<{ status?: string; count?: number }>;
  properties: Array<{ propertyId?: number; title?: string; net?: number }>;
}) {
  return (
    <View style={styles.panelStack}>
      <MiniTrendChart
        title="Gross & owner net"
        message={!gross.some(value=>value!==0)&&!net.some(value=>value!==0)?"No revenue recorded for this period.":undefined}
        meta="Gross vs net"
        height={110}
        series={[
          { values: gross, color: colors.chart.total },
          { values: net, color: colors.chart.active, dashed: true }
        ]}
        legend={[
          { label: "Gross", color: colors.chart.total },
          { label: "Net", color: colors.chart.active }
        ]}
      />
      <SectionCard title="Bookings by Status" subtitle="Status distribution for the selected period">
        {status.length === 0 ? <EmptyInline /> : status.map((item) => (
          <BarRow key={String(item.status)} label={friendlyStatus(item.status)} value={numberValue(item.count)} color={statusColor(item.status)} max={maxCount(status.map((s) => numberValue(s.count)))} />
        ))}
      </SectionCard>
      <TopProperties properties={properties} />
    </View>
  );
}

function RevenuePanel({ data }: { data: OwnerReportData["revenue"] }) {
  const series = (data?.series ?? []).map((point) => ({
    gross: numberValue(point.gross),
    net: numberValue(point.net),
    commission: numberValue(point.commission)
  }));
  const byProperty = data?.byProperty ?? [];
  const table = data?.table ?? [];
  const [propertyPage, setPropertyPage] = useState(0);
  const [invoicePage, setInvoicePage] = useState(0);
  const revenuePageSize = 8;
  const propertyPageCount = Math.max(1, Math.ceil(byProperty.length / revenuePageSize));
  const invoicePageCount = Math.max(1, Math.ceil(table.length / revenuePageSize));
  const normalizedPropertyPage = Math.min(propertyPage, propertyPageCount - 1);
  const normalizedInvoicePage = Math.min(invoicePage, invoicePageCount - 1);
  const propertyStart = normalizedPropertyPage * revenuePageSize;
  const invoiceStart = normalizedInvoicePage * revenuePageSize;
  const pagedProperties = byProperty.slice(propertyStart, propertyStart + revenuePageSize);
  const pagedInvoices = table.slice(invoiceStart, invoiceStart + revenuePageSize);

  useEffect(() => {
    setPropertyPage(0);
  }, [byProperty.length]);

  useEffect(() => {
    setInvoicePage(0);
  }, [table.length]);

  return (
    <View style={styles.panelStack}>
      <MiniTrendChart
        title="Revenue breakdown"
        footer={reportChartPeriod(data?.series?.map(point=>point.key)||[])}
        message={!series.some(point=>point.gross||point.net||point.commission)?"No revenue recorded for this period.":undefined}
        meta="Gross, net and commission"
        series={[
          { values: series.map((point) => point.gross), color: colors.chart.total },
          { values: series.map((point) => point.net), color: colors.chart.done },
          { values: series.map((point) => point.commission), color: colors.accent.amber, dashed: true }
        ]}
        legend={[
          { label: "Gross", color: colors.chart.total },
          { label: "Net", color: colors.chart.done },
          { label: "Commission", color: colors.accent.amber }
        ]}
      />
      <SectionCard title="Revenue by Property" subtitle="Net and gross totals">
        {byProperty.length === 0 ? (
          <EmptyInline />
        ) : (
          <>
            {pagedProperties.map((property, index) => (
              <ValueRow
                key={`${String(property.title || "Property")}-${propertyStart + index}`}
                label={property.title || "Property"}
                value={formatTzsFull(property.net)}
                meta={`Gross ${formatTzsFull(property.gross)}`}
              />
            ))}
            <PaginationFooter
              page={normalizedPropertyPage}
              pageCount={propertyPageCount}
              total={byProperty.length}
              from={propertyStart + 1}
              to={Math.min(propertyStart + revenuePageSize, byProperty.length)}
              onPrevious={() => setPropertyPage((page) => Math.max(0, page - 1))}
              onNext={() => setPropertyPage((page) => Math.min(propertyPageCount - 1, page + 1))}
            />
          </>
        )}
      </SectionCard>
      <SectionCard title="Invoice Detail" subtitle={`${table.length} invoices in range`}>
        {table.length === 0 ? (
          <EmptyInline />
        ) : (
          <>
            {pagedInvoices.map((invoice) => (
              <ValueRow
                key={String(invoice.id)}
                label={String(invoice.invoiceNumber || `Invoice #${invoice.id}`)}
                value={formatTzsFull(invoice.net)}
                meta={`${invoice.property || "Property"} · ${friendlyStatus(invoice.status)}\n${invoice.issuedAt ? formatShortDate(invoice.issuedAt) : "Issue date not recorded"}${invoice.receiptNumber ? ` · Receipt ${invoice.receiptNumber}` : ""}`}
              />
            ))}
            <PaginationFooter
              page={normalizedInvoicePage}
              pageCount={invoicePageCount}
              total={table.length}
              from={invoiceStart + 1}
              to={Math.min(invoiceStart + revenuePageSize, table.length)}
              onPrevious={() => setInvoicePage((page) => Math.max(0, page - 1))}
              onNext={() => setInvoicePage((page) => Math.min(invoicePageCount - 1, page + 1))}
            />
          </>
        )}
      </SectionCard>
    </View>
  );
}

function BookingsPanel({ data, bookingValues }: { data: OwnerReportData["bookings"]; bookingValues: number[] }) {
  const table = data?.table ?? [];
  const [bookingPage, setBookingPage] = useState(0);
  const bookingPageSize = 8;
  const bookingPageCount = Math.max(1, Math.ceil(table.length / bookingPageSize));
  const normalizedBookingPage = Math.min(bookingPage, bookingPageCount - 1);
  const bookingStart = normalizedBookingPage * bookingPageSize;
  const pagedBookings = table.slice(bookingStart, bookingStart + bookingPageSize);
  const totalOwner = table.reduce((sum, item) => sum + numberValue(item.ownerBaseAmount), 0);

  useEffect(() => {
    setBookingPage(0);
  }, [table.length]);

  return (
    <View style={styles.panelStack}>
      <MiniTrendChart
        title="Booking volume"
        footer={reportChartPeriod(data?.series?.map(point=>point.key)||[])}
        message={!bookingValues.some(value=>value>0)?"No bookings recorded for this period.":undefined}
        meta={`${table.length} bookings`}
        series={[{ values: bookingValues, color: colors.chart.active }]}
        legend={[{ label: "Bookings", color: colors.chart.active }]}
      />
      <View style={styles.statRow}>
        <StatCard compact label="Bookings" value={table.length} icon={<BarChart3 size={18} color={colors.accent.blue} />} iconBg={colors.accent.blueSoft} caption="NoLSAF stays" />
        <StatCard compact label="Owner Value" value={compactTzs(totalOwner)} icon={<Coins size={18} color={colors.accent.green} />} iconBg={colors.accent.greenSoft} caption="Accommodation payout" />
      </View>
      <SectionCard title="Booking Detail" subtitle="Recent stays in the selected range">
        {table.length === 0 ? (
          <EmptyInline />
        ) : (
          <>
            {pagedBookings.map((booking) => (
              <ValueRow
                key={String(booking.id)}
                label={String(booking.property || "Property")}
                value={formatTzsFull(booking.ownerBaseAmount)}
                meta={`${booking.guestName || "Guest not recorded"}${booking.bookingReference ? ` · ${booking.bookingReference}` : ""}\n${formatShortDate(booking.checkIn)} → ${formatShortDate(booking.checkOut)} · ${friendlyStatus(booking.status)}`}
              />
            ))}
            <PaginationFooter
              page={normalizedBookingPage}
              pageCount={bookingPageCount}
              total={table.length}
              from={bookingStart + 1}
              to={Math.min(bookingStart + bookingPageSize, table.length)}
              onPrevious={() => setBookingPage((page) => Math.max(0, page - 1))}
              onNext={() => setBookingPage((page) => Math.min(bookingPageCount - 1, page + 1))}
            />
          </>
        )}
      </SectionCard>
    </View>
  );
}

function StaysPanel({ data, onPrint }: { data: OwnerReportData["stays"]; onPrint: () => void }) {
  const stats = data?.stats ?? {};
  const series = data?.series ?? [];
  return (
    <View style={styles.panelStack}>
      <View style={styles.staysPrintCard}>
        <View style={styles.staysPrintCopy}>
          <View style={styles.staysPrintIcon}>
            <Printer size={18} color={colors.primary} />
          </View>
          <View style={styles.staysPrintText}>
            <AppText variant="bodySmall" weight="bold">Official stays report</AppText>
            <AppText variant="caption" tone="muted" numberOfLines={2}>Open the web print view with verification details.</AppText>
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Print stays report" onPress={onPrint} style={({ pressed }) => [styles.staysPrintButton, pressed && styles.pressed]}>
          <Printer size={15} color={colors.white} />
          <AppText variant="caption" weight="bold" tone="inverse">Print</AppText>
        </Pressable>
      </View>
      <View style={styles.statRow}>
        <StatCard compact label="NoLSAF Bookings" value={numberValue(stats.nolsafBookings)} icon={<BedDouble size={18} color={colors.primary} />} iconBg={colors.brand[50]} caption={`${numberValue(stats.nightsBooked)} booked nights`} />
        <StatCard compact label="External Holds" value={numberValue(stats.externalReservations)} icon={<CalendarDays size={18} color={colors.accent.amberDark} />} iconBg={colors.accent.amberSoft} caption={`${numberValue(stats.nightsBlocked)} blocked nights`} />
      </View>
      <View style={styles.statRow}>
        <StatCard compact label="Group Stays" value={numberValue(stats.groupStaysReceived)} icon={<Users size={18} color={colors.accent.blue} />} iconBg={colors.accent.blueSoft} caption={`${numberValue(stats.groupStayNights)} group nights`} />
        <StatCard compact label="Auction Claims" value={numberValue(stats.auctionClaimsSubmitted)} icon={<BarChart3 size={18} color={colors.accent.green} />} iconBg={colors.accent.greenSoft} caption={`${numberValue(stats.auctionClaimsAccepted)} accepted`} />
      </View>
      <MiniTrendChart
        title="Stay Activity"
        meta="NoLSAF, external and group activity"
        footer={reportChartPeriod(series.map(point=>point.key))}
        message={!series.some(point=>point.nolsaf||point.external||point.groupStays)?"No stay activity recorded for this period.":undefined}
        series={[
          { values: series.map((point) => numberValue(point.nolsaf)), color: colors.chart.active },
          { values: series.map((point) => numberValue(point.external)), color: colors.accent.amber, dashed: true },
          { values: series.map((point) => numberValue(point.groupStays)), color: colors.chart.done }
        ]}
        legend={[
          { label: "NoLSAF", color: colors.chart.active },
          { label: "External", color: colors.accent.amber },
          { label: "Groups", color: colors.chart.done }
        ]}
      />
      {data ? <StaysRecords data={data}/> : null}
      <SectionCard title="Operational Detail" subtitle="Bookings, holds, group stays and claims">
        <ValueRow label="NoLSAF bookings" value={String((data?.bookings ?? []).length)} meta="Direct property bookings" />
        <ValueRow label="External reservations" value={String((data?.external ?? []).length)} meta="Owner calendar blocks" />
        <ValueRow label="Group stays received" value={String((data?.groupStays ?? []).length)} meta="Assigned group bookings" />
        <ValueRow label="Auction claims" value={String((data?.auctionClaims ?? []).length)} meta="Submitted offers" />
      </SectionCard>
    </View>
  );
}

function StaysRecords({data}:{data:NonNullable<OwnerReportData["stays"]>}){
  const [kind,setKind]=useState<"bookings"|"external"|"groupStays"|"auctionClaims">("bookings");
  const [page,setPage]=useState(0);
  const list=data[kind]||[];
  const size=8,pageCount=Math.max(1,Math.ceil(list.length/size)),current=Math.min(page,pageCount-1),start=current*size;
  const tabs=[{key:"bookings",label:"NoLSAF"},{key:"external",label:"External"},{key:"groupStays",label:"Groups"},{key:"auctionClaims",label:"Claims"}] as const;
  const titleFor=(row:Record<string,any>)=>kind==="auctionClaims"?row.groupBooking?.groupType||"Group claim":kind==="groupStays"?row.groupType||"Group stay":row.guestName||row.user?.name||"Guest not recorded";
  return <SectionCard title="Stay records" subtitle="Inspect the records behind these totals">
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={rp.recordTabs}>{tabs.map(item=><Pressable key={item.key} accessibilityRole="button" accessibilityState={{selected:kind===item.key}} onPress={()=>{setKind(item.key);setPage(0);}} style={[rp.recordTab,kind===item.key&&rp.recordTabActive]}><AppText variant="caption" weight="semiBold" tone={kind===item.key?"primary":"muted"}>{item.label} · {(data[item.key]||[]).length}</AppText></Pressable>)}</ScrollView>
    {!list.length?<EmptyInline/>:list.slice(start,start+size).map((row,index)=>{
      const property=typeof row.property==="string"?row.property:row.property?.title;
      const from=row.checkIn||row.startDate||row.groupBooking?.checkIn,to=row.checkOut||row.endDate||row.groupBooking?.checkOut;
      const amount=kind==="bookings"?row.ownerBaseAmount:kind==="external"?row.amountPaid:undefined;
      const amountLabel=kind==="bookings"?"Owner amount":"Recorded payment";
      const money=amount==null?null:kind==="bookings"?formatTzsFull(amount):row.currency?`${row.currency} ${Number(amount).toLocaleString("en-US")}`:"Currency not recorded";
      return <View key={`${row.id||index}-${start}`} style={rp.record}><View style={rp.recordTop}><AppText variant="bodySmall" weight="bold" style={rp.flex}>{titleFor(row)}</AppText>{row.status?<AppText variant="caption" style={rp.recordStatus}>{friendlyStatus(row.status)}</AppText>:null}</View>
        {property?<AppText variant="caption" tone="muted">{property}</AppText>:null}
        {row.bookingReference||row.reference?<AppText variant="caption" tone="muted">{row.bookingReference||row.reference}</AppText>:null}
        {from||to?<AppText variant="caption" tone="muted">{from?formatShortDate(from):"Date not recorded"} → {to?formatShortDate(to):"Date not recorded"}</AppText>:null}
        {kind==="external"?<AppText variant="caption" tone="muted">{row.roomCode||"Room not assigned"}{row.bedsBlocked!=null?` · ${row.bedsBlocked} ${Number(row.bedsBlocked)===1?"room":"rooms"}`:""}{row.source?` · ${externalSourceLabel(row.source)}`:""}</AppText>:null}
        {row.guestPhone||row.nationality?<AppText variant="caption" tone="muted">{[row.guestPhone,row.nationality].filter(Boolean).join(" · ")}</AppText>:null}
        {money?<AppText variant="bodySmall" weight="semiBold" style={rp.recordAmount}>{amountLabel} · {money}</AppText>:null}
        {row.notes?<AppText variant="caption" tone="muted">{row.notes}</AppText>:null}
      </View>;
    })}
    {list.length>size?<PaginationFooter page={current} pageCount={pageCount} total={list.length} from={start+1} to={Math.min(start+size,list.length)} onPrevious={()=>setPage(value=>Math.max(0,value-1))} onNext={()=>setPage(value=>Math.min(pageCount-1,value+1))}/>:null}
  </SectionCard>;
}

function OccupancyPanel({ data, values }: { data: OwnerReportData["occupancy"]; values: number[] }) {
  const averageOccupancy = Math.round(average(values));
  return (
    <View style={styles.panelStack}>
      <View style={styles.statRow}>
        <StatCard compact label="Avg Occupancy" value={values.length?`${averageOccupancy}%`:"—"} icon={<BedDouble size={18} color={colors.danger} />} iconBg="#fee2e2" caption="Estimated from room capacity" />
        <StatCard compact label="Tracked Days" value={values.length} icon={<CalendarDays size={18} color={colors.primary} />} iconBg={colors.brand[50]} caption="Selected range" />
      </View>
      <MiniTrendChart
        title="Occupancy estimate"
        message={!values.length?"No occupancy observations in this period.":undefined}
        footer={reportChartPeriod(data?.heat?.map(point=>point.date)||[])}
        meta={values.length?`${averageOccupancy}% average`:undefined}
        series={[{ values, color: "#fb7185" }]}
        legend={[{ label: "Occupancy", color: "#fb7185" }]}
      />
      <SectionCard title="Net by Property" subtitle="Revenue attached to occupied dates">
        {(data?.byProperty ?? []).length === 0 ? <EmptyInline /> : (data?.byProperty ?? []).map((property) => (
          <ValueRow key={String(property.propertyId)} label={property.title || "Property"} value={formatTzsFull(property.net)} meta="Net revenue" />
        ))}
      </SectionCard>
    </View>
  );
}

function CustomersPanel({ data }: { data: OwnerReportData["customers"] }) {
  const nationalities = data?.byNationality ?? [];
  const customers = data?.topCustomers ?? [];
  const [nationalityPage, setNationalityPage] = useState(0);
  const [customerPage, setCustomerPage] = useState(0);
  const nationalityPageSize = 8;
  const customerPageSize = 8;
  const nationalityPageCount = Math.max(1, Math.ceil(nationalities.length / nationalityPageSize));
  const customerPageCount = Math.max(1, Math.ceil(customers.length / customerPageSize));
  const normalizedNationalityPage = Math.min(nationalityPage, nationalityPageCount - 1);
  const normalizedCustomerPage = Math.min(customerPage, customerPageCount - 1);
  const nationalityStart = normalizedNationalityPage * nationalityPageSize;
  const customerStart = normalizedCustomerPage * customerPageSize;
  const pagedNationalities = nationalities.slice(nationalityStart, nationalityStart + nationalityPageSize);
  const pagedCustomers = customers.slice(customerStart, customerStart + customerPageSize);

  useEffect(() => {
    setNationalityPage(0);
  }, [nationalities.length]);

  useEffect(() => {
    setCustomerPage(0);
  }, [customers.length]);

  return (
    <View style={styles.panelStack}>
      <SectionCard title="Customers by Nationality" subtitle="Guest origin distribution">
        {nationalities.length === 0 ? (
          <EmptyInline />
        ) : (
          <>
            {pagedNationalities.map((item, index) => (
              <BarRow
                key={`${String(item.nationality || "Unknown")}-${nationalityStart + index}`}
                label={item.nationality || "Unknown"}
                value={numberValue(item.count)}
                color={colors.primary}
                max={maxCount(nationalities.map((n) => numberValue(n.count)))}
              />
            ))}
            <PaginationFooter
              page={normalizedNationalityPage}
              pageCount={nationalityPageCount}
              total={nationalities.length}
              from={nationalityStart + 1}
              to={Math.min(nationalityStart + nationalityPageSize, nationalities.length)}
              onPrevious={() => setNationalityPage((page) => Math.max(0, page - 1))}
              onNext={() => setNationalityPage((page) => Math.min(nationalityPageCount - 1, page + 1))}
            />
          </>
        )}
      </SectionCard>
      <SectionCard title="Top Customers" subtitle="Ranked by spend in this range">
        {customers.length === 0 ? (
          <EmptyInline />
        ) : (
          <>
            {pagedCustomers.map((customer, index) => (
              <ValueRow
                key={`${String(customer.name || "Guest")}-${customerStart + index}`}
                label={customer.name || "Guest"}
                value={formatTzsFull(customer.spend)}
                meta={`${numberValue(customer.stays)} stay${numberValue(customer.stays) === 1 ? "" : "s"}`}
              />
            ))}
            <PaginationFooter
              page={normalizedCustomerPage}
              pageCount={customerPageCount}
              total={customers.length}
              from={customerStart + 1}
              to={Math.min(customerStart + customerPageSize, customers.length)}
              onPrevious={() => setCustomerPage((page) => Math.max(0, page - 1))}
              onNext={() => setCustomerPage((page) => Math.min(customerPageCount - 1, page + 1))}
            />
          </>
        )}
      </SectionCard>
    </View>
  );
}

function TopProperties({ properties }: { properties: Array<{ propertyId?: number; title?: string; net?: number }> }) {
  const max = Math.max(1, ...properties.map((property) => numberValue(property.net)));
  return (
    <SectionCard title="Top Properties" subtitle="Highest net revenue within this range">
      {properties.length === 0 ? <EmptyInline /> : properties.map((property) => (
        <BarRow
          key={String(property.propertyId)}
          label={property.title || "Property"}
          value={numberValue(property.net)}
          formattedValue={formatTzsFull(property.net)}
          color={colors.accent.green}
          max={max}
        />
      ))}
    </SectionCard>
  );
}

function SectionCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <View>
          <AppText variant="bodySmall" weight="bold">{title}</AppText>
          {subtitle ? <AppText variant="caption" tone="muted">{subtitle}</AppText> : null}
        </View>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function DateTile({ label, value, active, onPress }: { label: string; value: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Select ${label.toLowerCase()} date`}
      onPress={onPress}
      style={({ pressed }) => [styles.dateTile, active && styles.dateTileActive, pressed && styles.pressed]}
    >
      <View style={styles.dateTileTop}>
        <AppText variant="caption" weight="bold" style={styles.upperMuted}>{label}</AppText>
        <View style={[styles.dateTileIcon, active && styles.dateTileIconActive]}>
          <CalendarDays size={15} color={active ? colors.white : colors.primary} />
        </View>
      </View>
      <AppText variant="titleSm" weight="extraBold" numberOfLines={1} style={styles.dateTileValue}>{value}</AppText>
    </Pressable>
  );
}

function Chip({
  label,
  active,
  onPress,
  dot,
  icon,
  variant = "default"
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  dot?: string;
  icon?: ReactNode;
  variant?: "default" | "range" | "property" | "group";
}) {
  const styleVariant = variant === "property"
    ? styles.chipProperty
    : variant === "group"
      ? styles.chipGroup
      : variant === "range"
        ? styles.chipRange
        : null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.chip, styleVariant, active && styles.chipActive, active && variant === "property" && styles.chipActiveSoft, pressed && styles.pressed]}
    >
      {icon}
      {dot ? <View style={[styles.chipDot, { backgroundColor: dot, opacity: active ? 1 : 0.85 }]} /> : null}
      <AppText variant="caption" weight="bold" numberOfLines={1} style={active ? styles.chipTextActive : styles.chipText}>
        {label}
      </AppText>
    </Pressable>
  );
}

function BarRow({
  label,
  value,
  formattedValue,
  color,
  max
}: {
  label: string;
  value: number;
  formattedValue?: string;
  color: string;
  max: number;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <View style={styles.barRow}>
      <View style={styles.barTop}>
        <AppText variant="bodySmall" weight="semiBold" numberOfLines={2} style={{flex:1}}>{label}</AppText>
        <AppText variant="caption" weight="bold" tone="primary">{formattedValue ?? String(value)}</AppText>
      </View>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

function ValueRow({ label, value, meta }: { label: string; value: string; meta?: string }) {
  return (
    <View style={styles.valueRow}>
      <View style={styles.valueRowText}>
        <AppText variant="bodySmall" weight="semiBold" numberOfLines={2} style={{flex:1}}>{label}</AppText>
        {meta ? <AppText variant="caption" tone="muted" style={{lineHeight:19}}>{meta}</AppText> : null}
      </View>
      <AppText variant="bodySmall" weight="semiBold" tone="primary" style={{flexShrink:1,textAlign:"right"}}>{value}</AppText>
    </View>
  );
}

function PaginationFooter({
  page,
  pageCount,
  total,
  from,
  to,
  onPrevious,
  onNext
}: {
  page: number;
  pageCount: number;
  total: number;
  from: number;
  to: number;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const atStart = page <= 0;
  const atEnd = page >= pageCount - 1;
  return (
    <View style={styles.paginationFooter}>
      <AppText variant="caption" tone="muted" numberOfLines={1}>
        Showing {from}-{to} of {total}
      </AppText>
      <View style={styles.paginationActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous report page"
          disabled={atStart}
          onPress={onPrevious}
          style={({ pressed }) => [styles.pageButton, atStart && styles.pageButtonDisabled, pressed && !atStart && styles.pressed]}
        >
          <ChevronLeft size={16} color={atStart ? colors.softText : colors.primary} />
        </Pressable>
        <View style={styles.pageCountPill}>
          <AppText variant="caption" weight="bold" tone="primary">
            {page + 1}/{pageCount}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next report page"
          disabled={atEnd}
          onPress={onNext}
          style={({ pressed }) => [styles.pageButton, atEnd && styles.pageButtonDisabled, pressed && !atEnd && styles.pressed]}
        >
          <ChevronRight size={16} color={atEnd ? colors.softText : colors.primary} />
        </Pressable>
      </View>
    </View>
  );
}

function EmptyInline() {
  return <View style={rp.emptyInline}><AppText variant="bodySmall" weight="semiBold" style={rp.inlineHeading}>No records in this period</AppText><AppText variant="caption" style={rp.inlineEmpty}>Change the date range or property to explore more.</AppText></View>;
}

function DatePickerSheet({
  visible,
  field,
  monthIso,
  valueIso,
  minIso,
  maxIso,
  onChangeMonth,
  onSelect,
  onClose
}: {
  visible: boolean;
  field: DateFieldKey;
  monthIso: string;
  valueIso: string;
  minIso?: string;
  maxIso?: string;
  onChangeMonth: (month: string) => void;
  onSelect: (field: DateFieldKey, iso: string) => void;
  onClose: () => void;
}) {
  const monthDate = monthStartUtc(parseIsoDateOnly(monthIso));
  const days = getCalendarCells(monthDate);
  const minDate = minIso ? parseIsoDateOnly(minIso) : null;
  const maxDate = maxIso ? parseIsoDateOnly(maxIso) : startOfTodayUtc();
  const selectedDate = parseIsoDateOnly(valueIso);
  const monthTitle = monthDate.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

  const shiftMonth = (offset: number) => {
    onChangeMonth(fmtDateOnly(addMonthsUtc(monthDate, offset)));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.calendarSheet}>
          <View style={styles.calendarHeader}>
            <View>
              <AppText variant="caption" weight="bold" style={styles.upperMuted}>SELECT {field.toUpperCase()}</AppText>
              <AppText variant="titleSm" weight="extraBold">{monthTitle}</AppText>
            </View>
            <View style={styles.calendarNav}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shiftMonth(-1)} style={({ pressed }) => [styles.calendarNavButton, pressed && styles.pressed]}>
                <ChevronLeft size={18} color={colors.primaryDeep} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shiftMonth(1)} style={({ pressed }) => [styles.calendarNavButton, pressed && styles.pressed]}>
                <ChevronRight size={18} color={colors.primaryDeep} />
              </Pressable>
            </View>
          </View>

          <View style={styles.weekdayRow}>
            {getWeekdayLabels().map((day) => (
              <AppText key={day} variant="caption" weight="bold" style={styles.weekdayText}>{day}</AppText>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {chunkWeeks(days).map((week, weekIndex) => (
              <View key={`week-${weekIndex}`} style={styles.calendarWeekRow}>
                {week.map((day, dayIndex) => {
                  if (!day) return <View key={`blank-${weekIndex}-${dayIndex}`} style={styles.dayCell} />;
                  const iso = fmtDateOnly(day);
                  const disabled = (minDate && day.getTime() < minDate.getTime()) || (maxDate && day.getTime() > maxDate.getTime());
                  const selected = sameDate(day, selectedDate);
                  const today = sameDate(day, startOfTodayUtc());
                  return (
                    <Pressable
                      key={iso}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${formatReadableDate(iso)}`}
                      disabled={Boolean(disabled)}
                      onPress={() => onSelect(field, iso)}
                      style={({ pressed }) => [
                        styles.dayCell,
                        today && styles.dayCellToday,
                        selected && styles.dayCellSelected,
                        disabled && styles.dayCellDisabled,
                        pressed && !disabled && styles.pressed
                      ]}
                    >
                      <AppText
                        variant="bodySmall"
                        weight={selected ? "extraBold" : "semiBold"}
                        style={[
                          styles.dayText,
                          today && styles.dayTextToday,
                          selected && styles.dayTextSelected,
                          disabled && styles.dayTextDisabled
                        ]}
                      >
                        {day.getUTCDate()}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={styles.calendarFooter}>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}>
              <AppText variant="bodySmall" weight="bold" tone="primary">Cancel</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => onSelect(field, fmtDateOnly(startOfTodayUtc()))}
              style={({ pressed }) => [styles.todayButton, pressed && styles.pressed]}
            >
              <AppText variant="bodySmall" weight="bold" tone="inverse">Today</AppText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function getRange(key: RangeKey) {
  const end = startOfTodayUtc();
  if (key === "today") return { from: fmtDateOnly(end), to: fmtDateOnly(end) };
  if (key === "7d") return { from: fmtDateOnly(addDaysUtc(end, -6)), to: fmtDateOnly(end) };
  if (key === "30d") return { from: fmtDateOnly(addDaysUtc(end, -29)), to: fmtDateOnly(end) };
  if (key === "6m") return { from: fmtDateOnly(addMonthsUtc(end, -6)), to: fmtDateOnly(end) };
  return { from: fmtDateOnly(addDaysUtc(end, -365)), to: fmtDateOnly(end) };
}

function buildOwnerReportsPrintUrl(filters: OwnerReportFilters, handoffToken: string) {
  const base = getOwnerWebBaseUrl();
  const params = new URLSearchParams({
    from: filters.from,
    to: filters.to,
    groupBy: filters.groupBy,
    print: "1"
  });
  if (filters.propertyId) params.set("propertyId", String(filters.propertyId));
  const next = `/owner/reports/stays?${params.toString()}`;
  const handoff = new URLSearchParams({
    token: handoffToken,
    next
  });
  return `${base}/api/auth/owner-report-print-handoff?${handoff.toString()}`;
}

function getOwnerWebBaseUrl() {
  return new URL(propertyListingWebUrl({...env,platform:Platform.OS})).origin;
}

function normalizeManualRange(next: OwnerReportFilters, changed: DateFieldKey): OwnerReportFilters {
  let from = parseIsoDateOnly(next.from);
  let to = parseIsoDateOnly(next.to);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return next;

  if (from.getTime() > to.getTime()) {
    if (changed === "from") to = from;
    else from = to;
  }

  const maxTo = addDaysUtc(from, MAX_REPORT_DAYS_INCLUSIVE - 1);
  if (to.getTime() > maxTo.getTime()) to = maxTo;

  const today = startOfTodayUtc();
  if (to.getTime() > today.getTime()) to = today;
  if (from.getTime() > to.getTime()) from = to;

  return { ...next, from: fmtDateOnly(from), to: fmtDateOnly(to) };
}

function parseIsoDateOnly(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return new Date(NaN);
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function addMonthsUtc(date: Date, months: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
}

function getCalendarCells(monthDate: Date) {
  const start = monthStartUtc(monthDate);
  const leadingBlanks = start.getUTCDay();
  const daysInMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: Array<Date | null> = [];
  for (let i = 0; i < leadingBlanks; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), day)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function chunkWeeks(days: Array<Date | null>) {
  const weeks: Array<Array<Date | null>> = [];
  for (let index = 0; index < days.length; index += 7) {
    weeks.push(days.slice(index, index + 7));
  }
  return weeks;
}

function getWeekdayLabels() {
  const base = new Date(Date.UTC(2026, 1, 1));
  return Array.from({ length: 7 }, (_, index) => addDaysUtc(base, index).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }).slice(0, 2));
}

function sameDate(a: Date, b: Date) {
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate();
}

function formatReadableDate(iso: string) {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

function formatShortDate(value: unknown) {
  if (!value) return "-";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { timeZone:"Africa/Dar_es_Salaam", day: "2-digit", month: "short", year:"2-digit" });
}

function friendlyStatus(status: unknown) {
  const raw = String(status ?? "UNKNOWN").replace(/_/g, " ").toLowerCase();
  return raw.replace(/\b\w/g, (char) => char.toUpperCase());
}

function statusColor(status: unknown) {
  switch (String(status ?? "").toUpperCase()) {
    case "CONFIRMED":
      return colors.primary;
    case "CHECKED_IN":
      return colors.success;
    case "CHECKED_OUT":
      return colors.accent.amber;
    case "CANCELED":
      return colors.danger;
    default:
      return colors.softText;
  }
}

function average(values: number[]) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length === 0) return 0;
  return clean.reduce((sum, value) => sum + value, 0) / clean.length;
}

function maxCount(values: number[]) {
  return Math.max(1, ...values.map((value) => numberValue(value)));
}

const rp=StyleSheet.create({content:{padding:16,paddingBottom:32,gap:18},flex:{flex:1,minWidth:0},navigation:{flexDirection:"row",alignItems:"center",gap:10},iconButton:{width:44,height:44,alignItems:"center",justifyContent:"center"},eyebrow:{fontSize:9,letterSpacing:1.6},title:{fontSize:29,lineHeight:36,letterSpacing:-0.7},context:{flexDirection:"row",alignItems:"center",gap:12,backgroundColor:"#031f1b",borderRadius:8,padding:16},contextLabel:{fontSize:11,color:colors.onHeroSoft,lineHeight:19},filterIcon:{width:38,height:38,borderRadius:6,backgroundColor:"rgba(255,255,255,0.09)",alignItems:"center",justifyContent:"center"},tabs:{gap:22,paddingRight:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},tab:{minHeight:44,justifyContent:"center",borderBottomWidth:2,borderBottomColor:"transparent"},tabActive:{borderBottomColor:colors.primary},loading:{minHeight:220,alignItems:"center",justifyContent:"center",gap:14},summaryHeading:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8},kpis:{flexDirection:"row",flexWrap:"wrap",columnGap:"4%",rowGap:12},metric:{width:"48%",padding:14,backgroundColor:colors.white,borderRadius:7,gap:7},metricValue:{fontSize:22,lineHeight:29,letterSpacing:-0.5},refreshed:{fontSize:10,textAlign:"center"},printStatus:{flexDirection:"row",alignItems:"center",gap:9},overlay:{flex:1,justifyContent:"flex-end"},backdrop:{position:"absolute",top:0,left:0,right:0,bottom:0,backgroundColor:"rgba(2,20,17,0.5)"},filterSheet:{maxHeight:"92%",backgroundColor:colors.white,borderTopLeftRadius:12,borderTopRightRadius:12},filterHeader:{padding:18,flexDirection:"row",gap:10,alignItems:"center",borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},filterContent:{padding:18,gap:16},dateRow:{flexDirection:"row",gap:10},choices:{flexDirection:"row",flexWrap:"wrap",gap:8},choice:{minHeight:42,paddingHorizontal:13,borderRadius:5,borderWidth:1,borderColor:colors.border,justifyContent:"center"},choiceActive:{borderColor:colors.primary,backgroundColor:colors.brand[50]},propertySearch:{minHeight:46,borderWidth:1,borderColor:colors.inputBorder,borderRadius:6,paddingHorizontal:12,color:colors.ink,fontSize:14},propertyRow:{minHeight:48,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},filterFooter:{flexDirection:"row",gap:10,padding:18,paddingBottom:26,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},recordTabs:{gap:14,paddingBottom:6},recordTab:{minHeight:42,justifyContent:"center",paddingHorizontal:4,borderBottomWidth:2,borderBottomColor:"transparent"},recordTabActive:{borderBottomColor:colors.primary},record:{paddingVertical:14,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border,gap:7},recordTop:{flexDirection:"row",justifyContent:"space-between",alignItems:"flex-start",gap:12},recordBody:{color:colors.mutedText,lineHeight:19},recordAmount:{color:colors.primary,fontSize:13},recordStatus:{fontSize:10,color:colors.softText},emptyInline:{paddingVertical:18,gap:6},inlineHeading:{fontSize:13},inlineEmpty:{color:colors.softText,fontSize:12,lineHeight:20}});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing[3], paddingBottom: spacing[8], gap: spacing[3] },
  hero: {
    borderRadius: 8,
    backgroundColor: colors.primaryDeep,
    padding: spacing[3],
    overflow: "hidden",
    gap: spacing[3]
  },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  heroTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing[2], flex: 1, minWidth: 0 },
  heroHeading: { gap: spacing[1], paddingHorizontal: spacing[1] },
  heroTitleText: { flex: 1, minWidth: 0 },
  heroActions: { flexDirection: "row", alignItems: "center", gap: spacing[2], flexShrink: 0 },
  heroMark: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.13)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    alignItems: "center",
    justifyContent: "center"
  },
  heroIconButton: {
    width: 42,
    height: 42,
    borderRadius: 6,
    backgroundColor: "rgba(255,255,255,0.09)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    alignItems: "center",
    justifyContent: "center"
  },
  heroEyebrow: { color: colors.onHeroSoft, letterSpacing: 2.4, fontSize: 10 },
  heroSubtitle: { color: "rgba(255,255,255,0.60)" },
  heroDivider: { height: 1, backgroundColor: "rgba(255,255,255,0.13)", marginHorizontal: spacing[1] },
  heroTabsWrap: {
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    padding: 3
  },
  tabScroll: { gap: spacing[2], paddingRight: spacing[1] },
  heroTab: {
    minWidth: 104,
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: "transparent",
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  heroTabActive: {
    backgroundColor: colors.white,
    borderColor: colors.white
  },
  tabDot: { width: 7, height: 7, borderRadius: 6 },
  heroTabText: { color: "rgba(255,255,255,0.70)" },
  heroTabTextActive: { color: colors.primaryDeep },
  filterCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[4],
    gap: spacing[4]
  },
  filterHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  filterHeadLeft: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  filterIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center"
  },
  upperMuted: { color: colors.softText, letterSpacing: 1.6, fontSize: 10 },
  dateGrid: { flexDirection: "row", gap: spacing[2] },
  dateTile: {
    flex: 1,
    minWidth: 0,
    minHeight: 74,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#fbfefd",
    padding: spacing[3],
    justifyContent: "space-between"
  },
  dateTileActive: {
    borderColor: colors.borderBrand,
    backgroundColor: colors.brand[50]
  },
  dateTileTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[2] },
  dateTileIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center"
  },
  dateTileIconActive: {
    backgroundColor: colors.primary
  },
  dateTileValue: { color: colors.primaryDeep, fontSize: 14, lineHeight: 21 },
  chipScroll: { gap: spacing[2], paddingRight: spacing[2] },
  chipScrollTight: { gap: spacing[2], paddingRight: spacing[2] },
  propertyChipScroll: { gap: spacing[2], paddingRight: spacing[3] },
  filterOptionsGrid: {
    gap: spacing[3]
  },
  filterOptionCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#fbfefd",
    padding: spacing[3],
    gap: spacing[3]
  },
  filterOptionWide: { width: "100%" },
  filterOptionHead: { gap: 2 },
  filterSection: { gap: spacing[2] },
  groupByRow: {
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: spacing[2],
    borderRadius: 6,
    backgroundColor: "transparent"
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    minHeight: 40,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    maxWidth: 210
  },
  chipRange: {
    minWidth: 82,
    justifyContent: "center",
    paddingHorizontal: spacing[3]
  },
  chipProperty: {
    minHeight: 40,
    paddingHorizontal: spacing[3],
    borderColor: colors.borderBrand,
    backgroundColor: colors.white,
    shadowColor: "#0f172a",
    shadowOpacity: 0.025,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1
  },
  chipGroup: {
    minWidth: 86,
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: spacing[3]
  },
  chipActive: {
    backgroundColor: colors.brand[50],
    borderColor: colors.primary
  },
  chipActiveSoft: {
    shadowOpacity: 0,
    elevation: 0
  },
  chipDot: { width: 6, height: 6, borderRadius: 6 },
  chipText: { color: colors.primaryDeep },
  chipTextActive: { color: colors.primary },
  contextRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing[3],
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderBrand,
    backgroundColor: colors.white,
    padding: spacing[3]
  },
  contextIcon: {
    width: 42,
    minHeight: 64,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0
  },
  contextContent: {
    flex: 1,
    minWidth: 0,
    gap: spacing[2]
  },
  contextLine: {
    minWidth: 0,
    gap: 2
  },
  contextLabel: {
    color: colors.softText,
    letterSpacing: 1.4,
    fontSize: 9
  },
  contextText: {
    color: colors.primaryDeep,
    minWidth: 0
  },
  contextDivider: {
    height: 1,
    backgroundColor: colors.border
  },
  contextPropertyValue: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  statGrid: { gap: spacing[2] },
  statRow: { flexDirection: "row", gap: spacing[2] },
  panelStack: { gap: spacing[3] },
  staysPrintCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderBrand,
    backgroundColor: colors.white,
    padding: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  staysPrintCopy: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3]
  },
  staysPrintIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0
  },
  staysPrintText: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  staysPrintButton: {
    minHeight: 40,
    borderRadius: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing[4],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
    flexShrink: 0
  },
  sectionCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden"
  },
  sectionHeader: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  sectionBody: { padding: spacing[4], gap: spacing[3] },
  barRow: { gap: spacing[2] },
  barTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  barTrack: {
    height: 8,
    borderRadius: 6,
    backgroundColor: colors.surface,
    overflow: "hidden"
  },
  barFill: { height: "100%", borderRadius: 6 },
  valueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    paddingBottom: spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  valueRowText: { flex: 1, minWidth: 0 },
  paginationFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
    paddingTop: spacing[2]
  },
  paginationActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2]
  },
  pageButton: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderBrand,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center"
  },
  pageButtonDisabled: {
    opacity: 0.45,
    backgroundColor: colors.surface,
    borderColor: colors.border
  },
  pageCountPill: {
    minWidth: 46,
    height: 32,
    borderRadius: 6,
    backgroundColor: colors.brand[50],
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[2]
  },
  errorBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#fee4e4",
    backgroundColor: "#fef2f2",
    padding: spacing[3]
  },
  loadingBox: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    padding: spacing[6],
    alignItems: "center",
    gap: spacing[2]
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.42)",
    justifyContent: "center",
    padding: spacing[3],
    paddingTop: spacing[5],
    paddingBottom: spacing[5]
  },
  calendarSheet: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    maxHeight: "94%",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    paddingBottom: spacing[4],
    gap: spacing[3]
  },
  calendarHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3]
  },
  calendarNav: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  calendarNavButton: {
    width: 40,
    height: 40,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  weekdayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  weekdayText: {
    width: `${100 / 7}%`,
    textAlign: "center",
    color: colors.softText,
    letterSpacing: 1,
    fontSize: 10
  },
  calendarGrid: {
    gap: spacing[1]
  },
  calendarWeekRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1]
  },
  dayCell: {
    flex: 1,
    minWidth: 0,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md
  },
  dayCellToday: {
    backgroundColor: colors.brand[50]
  },
  dayCellSelected: {
    backgroundColor: colors.primary
  },
  dayCellDisabled: {
    opacity: 0.28
  },
  dayText: { color: colors.primaryDeep },
  dayTextToday: { color: colors.primary },
  dayTextSelected: { color: colors.white },
  dayTextDisabled: { color: colors.softText },
  calendarFooter: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[3],
    marginTop: spacing[1]
  },
  cancelButton: {
    minHeight: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingHorizontal: spacing[4],
    alignItems: "center",
    justifyContent: "center"
  },
  todayButton: {
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing[4],
    alignItems: "center",
    justifyContent: "center"
  },
  pressed: { opacity: 0.78 }
});
