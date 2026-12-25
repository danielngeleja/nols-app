"use client";

// One guest payment or owner payout, laid out as the NoLSAF receipt that
// "Download receipt" prints: the amount, who paid whom, when, and the QR code.

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowDown, Check, CircleAlert, Clock, Download, House, Landmark, Loader2, UserRound, X } from "lucide-react";
import { methodInWords, money, stateInWords } from "@/lib/paymentDesk";
import { escapeAttr, escapeHtml } from "@/utils/html";
import css from "./receipt.module.css";

export interface InvoicePayment {
  id: number;
  invoiceId: number;
  invoiceNumber: string;
  /** GUEST_PAYMENT = the guest paid NoLSAF (INV-); OWNER_PAYOUT = NoLSAF pays the owner (OINV-). */
  kind?: "GUEST_PAYMENT" | "OWNER_PAYOUT";
  guestPaid?: number;
  ownerShare?: number | null;
  commission?: number | null;
  transfers?: Array<{
    reference: string;
    route: "DIRECT" | "WITHDRAWAL";
    status: string;
    amount: number;
    currency: string;
    method: string | null;
    account: string | null;
    providerReference: string | null;
    message: string | null;
    createdAt: string;
    paidAt: string | null;
    failedAt: string | null;
  }>;
  receiptNumber?: string | null;
  issuedAt?: string | null;
  bankName?: string | null;
  providerReference?: string | null;
  date: string;
  amount: number;
  currency: string;
  status: string;
  owner: {
    id: number;
    name: string | null;
    email: string | null;
    phone: string | null;
  };
  property: {
    id: number;
    title: string;
    type: string;
  } | null;
  paymentMethod?: string | null;
  paymentRef?: string | null;
  accountNumber?: string | null;
  approvedBy?: {
    id: number;
    name: string | null;
  } | null;
  approvedAt?: string | null;
  paidAt?: string | null;
  /** The guest who paid, when the list already knows the name. */
  guest?: string | null;
  paymentEvent?: {
    provider: string;
    eventId: string;
    status: string;
    createdAt: string;
  } | null;
}

const formatPaymentTimestamp = (value?: string | null) => {
  if (!value || Number.isNaN(new Date(value).getTime())) return "Not recorded";
  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dar_es_Salaam', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value))} EAT`;
};

const generateReceiptPDF = async (payment: InvoicePayment) => {
  let receiptFrame: HTMLIFrameElement | null = null;
  try {
    const receiptNo = payment.receiptNumber || `RCPT-${payment.invoiceId}`;
    const suggested = `${receiptNo}.pdf`;

    const safeText = (v: unknown) => escapeHtml(v);
    const safeAttr = (v: unknown) => escapeAttr(v);

    // Get QR code image as data URL
    const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
    const qrImageUrl = `${origin}/api/admin/invoices/${payment.invoiceId}/receipt.png`;

    let qrDataUrl = qrImageUrl;
    try {
      const resp = await fetch(qrImageUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        const reader = new FileReader();
        qrDataUrl = await new Promise<string>((resolve, reject) => {
          reader.onloadend = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }
    } catch (e) {
      console.warn('Failed to convert QR to data URL, using image URL', e);
    }

    const formatDate = (dateStr?: string | null) => {
      if (!dateStr) return 'Not recorded';
      const d = new Date(dateStr);
      return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    };

    const formatDateTime = (dateStr?: string | null) => {
      return formatPaymentTimestamp(dateStr);
    };

    const receiptHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Payment Receipt - ${safeText(receiptNo)}</title>
        <style>
          *, *::before, *::after { box-sizing: border-box; }
          @media print {
            @page {
              size: A5;
              margin: 20mm;
            }
            body { margin: 0; }
          }
          body {
            font-family: "Trebuchet MS", Trebuchet, Arial, sans-serif;
            font-size: 11px;
            line-height: 1.4;
            color: #18332f;
            background: #ffffff;
            margin: 0;
            padding: 0;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }
          .sheet {
            position: relative;
            background: #ffffff;
            border: none;
            border-radius: 0;
            padding: 16px;
            max-width: 560px;
            margin: 0 auto;
            overflow: hidden;
          }
          .sheet::before {
            content: "NoLSAF";
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 800;
            font-size: 84px;
            letter-spacing: 6px;
            color: rgba(2, 102, 94, 0.06);
            transform: rotate(-18deg);
            pointer-events: none;
            z-index: 0;
          }
          .content { position: relative; z-index: 1; }
          .header {
            text-align: left;
            background: #02665e;
            border-radius: 8px;
            padding: 16px;
            border-bottom: none;
            padding-bottom: 14px;
            margin-bottom: 12px;
          }
          .header h1 {
            color: #ffffff;
            margin: 0;
            font-size: 22px;
            letter-spacing: 0.2px;
            font-weight: 700;
          }
          .header .subtitle {
            color: #d1fae5;
            font-size: 10px;
            margin-top: 3px;
            font-weight: 600;
          }
          .code-box {
            position: relative;
            background: #f0f8f6;
            border: 1px solid #c6ded8;
            padding: 12px 14px;
            text-align: left;
            margin: 0 0 12px;
            border-radius: 10px;
          }
          .verified-stamp {
            position: absolute;
            top: 12px;
            right: 12px;
            border: 1px solid #8dc7b7;
            color: #02665e;
            border-radius: 9999px;
            padding: 4px 9px;
            font-size: 9px;
            font-weight: 700;
            letter-spacing: 0;
            background: rgba(255, 255, 255, 0.75);
          }
          .code {
            font-size: 16px;
            font-weight: 700;
            color: #02665e;
            letter-spacing: 0;
            overflow-wrap: anywhere;
            margin: 5px 0 4px;
            padding-right: 50px;
          }
          .section {
            margin: 10px 0;
            page-break-inside: avoid;
          }
          .section-title {
            background: #f0f6f5;
            color: #02665e;
            padding: 7px 10px;
            font-size: 9px;
            letter-spacing: 0;
            font-weight: 700;
            margin-bottom: 0;
            border-radius: 6px 6px 0 0;
            border: none;
            border-bottom: none;
          }
          .section-content {
            border: none;
            border-top: none;
            padding: 3px 10px;
            border-radius: 0;
            background: #ffffff;
          }
          .detail-row {
            display: flex;
            justify-content: space-between;
            padding: 6px 0;
            border-bottom: none;
            gap: 10px;
          }
          .detail-row:last-child {
            border-bottom: none;
          }
          .detail-label {
            font-weight: 400;
            color: #5a6e69;
            width: 34%;
            flex-shrink: 0;
          }
          .detail-value {
            overflow-wrap: anywhere;
            color: #18332f;
            width: 66%;
            text-align: right;
            font-weight: 500;
          }
          .detail-value strong {
            color: #02665e;
            font-size: 19px;
            font-weight: 700;
          }
          .footer {
            margin-top: 12px;
            padding-top: 10px;
            border-top: 1px solid rgba(148, 163, 184, 0.45);
            color: #475569;
            font-size: 9px;
          }
          .footer-grid {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 14px;
          }
          .footer-left { flex: 1; min-width: 0; }
          .footer-title {
            font-size: 10px;
            font-weight: 700;
            color: #000000;
            margin: 0;
          }
          .footer-meta {
            margin-top: 6px;
            font-size: 9px;
            color: #334155;
            line-height: 1.35;
            font-weight: 400;
          }
          .qr-code {
            width: 100px;
            height: 100px;
            margin: 0 auto;
            display: block;
          }
        </style>
      </head>
      <body>
        <div class="sheet">
          <div class="content">
            <div class="header">
              <h1>NoLSAF</h1>
              <div class="subtitle">Payment receipt</div>
              <div class="subtitle">${payment.kind === 'OWNER_PAYOUT' ? 'Owner payout' : 'Guest payment'}</div>
            </div>

            <div class="code-box">
              <div class="verified-stamp">Paid</div>
              <div style="font-size: 9px; color: #5a6e69; letter-spacing: 0;">Receipt number</div>
              <div class="code">${safeText(receiptNo)}</div>
              <div style="font-size: 9px; color: #5a6e69; margin-top: 2px; font-weight: 400;">
                ${safeText(formatDate(payment.paidAt))}
              </div>
            </div>

            <div class="section">
              <div class="section-title">Payment</div>
              <div class="section-content">
                <div class="detail-row">
                  <span class="detail-label">${payment.kind === 'OWNER_PAYOUT' ? 'Paid to owner' : 'Paid by guest'}</span>
                  <span class="detail-value"><strong>${safeText(money(payment.amount, payment.currency))}</strong></span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Payment method</span>
                  <span class="detail-value">${safeText(methodInWords(payment.paymentMethod ?? null))}</span>
                </div>
                ${payment.accountNumber ? `
                <div class="detail-row">
                  <span class="detail-label">Account</span>
                  <span class="detail-value">${safeText(payment.accountNumber)}</span>
                </div>
                ` : ''}
                ${payment.paymentRef ? `
                <div class="detail-row">
                  <span class="detail-label">NoLSAF reference</span>
                  <span class="detail-value">${safeText(payment.paymentRef)}</span>
                </div>
                ` : ''}
                ${payment.providerReference ? `
                <div class="detail-row">
                  <span class="detail-label">Provider reference</span>
                  <span class="detail-value">${safeText(payment.providerReference)}</span>
                </div>
                ` : ''}
                <div class="detail-row">
                  <span class="detail-label">Paid on</span>
                  <span class="detail-value">${safeText(formatDateTime(payment.paidAt))}</span>
                </div>
              </div>
            </div>

            <div class="section">
              <div class="section-title">Bill</div>
              <div class="section-content">
                <div class="detail-row">
                  <span class="detail-label">Bill number</span>
                  <span class="detail-value">${safeText(payment.invoiceNumber)}</span>
                </div>
                <div class="detail-row">
                  <span class="detail-label">Owner</span>
                  <span class="detail-value">${safeText(payment.owner.name || 'Property owner')}</span>
                </div>
                ${payment.property ? `
                <div class="detail-row">
                  <span class="detail-label">Property</span>
                  <span class="detail-value">${safeText(payment.property.title)}</span>
                </div>
                ` : ''}
              </div>
            </div>

            <div class="footer">
              <div class="footer-grid">
                <div class="footer-left">
                  <p class="footer-title">NoLSAF</p>
                  <div class="footer-meta">Quality Stay For Every Wallet</div>
                  <div class="footer-meta">
                    ${payment.kind === 'OWNER_PAYOUT' ? 'Owner payout receipt.' : 'Guest payment receipt.'}<br />Generated ${safeText(formatPaymentTimestamp(new Date().toISOString()))}<br /><br />${payment.kind === 'OWNER_PAYOUT' ? 'Paid to the account shown above.' : 'A guest payment does not confirm that the owner has been paid.'}
                  </div>
                </div>
                <div style="text-align: center;">
                  ${qrDataUrl ? `
                  <img src="${safeAttr(qrDataUrl)}" alt="Receipt QR Code" class="qr-code" />
                  <div style="font-size: 10px; margin-top: 6px; color: #334155; font-weight: 800;">Scan to verify</div>
                  ` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    // Render in a separate document so dashboard styles cannot override the receipt.
    receiptFrame = document.createElement('iframe');
    receiptFrame.title = 'Receipt PDF renderer';
    receiptFrame.setAttribute('aria-hidden', 'true');
    receiptFrame.style.cssText = 'position:fixed;left:-10000px;top:0;width:128mm;height:2000px;border:0;pointer-events:none;';
    const ready = new Promise<void>((resolve, reject) => {
      receiptFrame!.onload = () => resolve();
      receiptFrame!.onerror = () => reject(new Error('Receipt renderer failed to load'));
    });
    receiptFrame.srcdoc = receiptHtml;
    document.body.appendChild(receiptFrame);
    await ready;
    const receiptDocument = receiptFrame.contentDocument;
    const receiptWindow = receiptFrame.contentWindow;
    const sheet = receiptDocument?.querySelector<HTMLElement>('.sheet');
    if (!receiptDocument || !receiptWindow || !sheet) throw new Error('Receipt template unavailable');
    await receiptDocument.fonts.ready;
    await Promise.all(Array.from(receiptDocument.images).map(image => image.decode().catch(() => {
      throw new Error('Receipt QR image could not be loaded. Please try again.');
    })));
    // html2pdf clones into the parent document. Preserve the isolated computed
    // styles inline so that clone remains branded rather than inheriting app CSS.
    for (const element of [sheet, ...Array.from(sheet.querySelectorAll<HTMLElement>('*'))]) {
      const computed = receiptWindow.getComputedStyle(element);
      for (const property of Array.from(computed)) {
        element.style.setProperty(property, computed.getPropertyValue(property), 'important');
      }
    }

    // Dynamic import html2pdf
    const html2pdfModule = await import('html2pdf.js');
    const h2p = html2pdfModule && (html2pdfModule.default || html2pdfModule);
    if (!h2p) throw new Error('html2pdf load failed');

    await h2p().from(sheet).set({
      filename: suggested,
      margin: 10,
      jsPDF: { unit: 'mm', format: 'a5', orientation: 'portrait' },
      html2canvas: { 
        scale: Math.max(2, window.devicePixelRatio || 2), 
        useCORS: true,
        logging: false,
        letterRendering: true,
        backgroundColor: '#ffffff'
      }
    }).save();

  } catch (err: any) {
    console.error('PDF generation failed', err);
    const errorMessage = err?.message || 'Failed to generate PDF. Please try again.';
    throw new Error(errorMessage);
  } finally {
    receiptFrame?.remove();
  }
};

export default function ReceiptCard({ payment, onClose }: { payment: InvoicePayment; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const locked = useRef(false);
  useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [onClose]);
  const download = async () => {
    if (locked.current) return;
    locked.current = true; setDownloading(true); setError(null);
    try { await generateReceiptPDF(payment); } catch { setError("The receipt was not made. Please try again."); }
    finally { locked.current = false; setDownloading(false); }
  };
  const payout = payment.kind === "OWNER_PAYOUT", paid = payment.status === "PAID" || payment.status === "CUSTOMER_PAID", hasReceipt = payment.status === "PAID" && !!payment.receiptNumber;
  const transfers = payment.transfers ?? [], method = payment.paymentMethod ? methodInWords(payment.paymentMethod) : null, cut = payment.commission ?? 0;
  const at = (value?: string | null) => (value ? formatPaymentTimestamp(value) : null);
  const owner = { Icon: House, name: payout ? "To the owner" : "For the stay", main: payout ? payment.owner.name || payment.owner.email || "Owner not named" : payment.property?.title || "Stay not named", more: payout ? [payment.property?.title, payment.owner.phone].filter(Boolean).join(", ") : payment.owner.name ? `Owner ${payment.owner.name}` : "" };
  const payer = payout ? { Icon: Landmark, name: "From", main: "NoLSAF", more: method ?? "" } : { Icon: UserRound, name: "From the guest", main: payment.guest || "Guest", more: [method, payment.accountNumber].filter(Boolean).join(", ") };
  const times = [
    { name: "Bill made", when: at(payment.issuedAt), by: null as string | null },
    ...(payout ? [{ name: "Approved", when: at(payment.approvedAt), by: payment.approvedBy?.name ?? null }] : []),
    { name: payout ? "Owner paid" : "Guest paid", when: paid ? at(payment.paidAt) : null, by: null },
  ];
  const facts = ([["Bill", payment.invoiceNumber], ["Bank", payment.bankName], ["Paid to account", payout ? payment.accountNumber : null], ["NoLSAF reference", payment.paymentRef], ["Provider", payment.paymentEvent ? methodInWords(payment.paymentEvent.provider) : null], ["Provider reference", payment.providerReference || payment.paymentEvent?.eventId]] as Array<[string, string | null | undefined]>).filter(([, value]) => value);
  // Said once, instead of a row for each thing that was never saved.
  const missing = paid ? [!method && "how it was paid", !payment.accountNumber && "the account", !payment.providerReference && !payment.paymentEvent && "a provider reference"].filter(Boolean) as string[] : [];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="payment-detail-title" className={css.card} data-kind={payout ? "out" : "in"}>
      <header>
        <b>NoLSAF</b><span>{payout ? "Owner payout" : "Guest payment"}</span>
        <button type="button" onClick={onClose} aria-label="Close" autoFocus><X aria-hidden /></button>
      </header>

      <section className={css.amount}>
        <div><small>{payout ? (paid ? "Paid to the owner" : "To pay the owner") : paid ? "Paid by the guest" : "To pay"}</small><strong>{money(payment.amount, payment.currency)}</strong></div>
        <em data-paid={paid || undefined}>{paid ? <Check aria-hidden /> : <Clock aria-hidden />}{payment.status === "PAID" ? "Paid" : payment.status === "CUSTOMER_PAID" ? "Guest paid" : stateInWords(payment.status)}</em>
        <h3 id="payment-detail-title">{hasReceipt ? `Receipt ${payment.receiptNumber}` : `Bill ${payment.invoiceNumber}`}</h3>
        {!payout && payment.ownerShare != null && cut > 0 ? <p>Owner {money(payment.ownerShare, payment.currency)}, NoLSAF {money(cut, payment.currency)}</p> : null}
      </section>

      {error ? <p className={css.error} role="alert"><CircleAlert aria-hidden />{error}</p> : null}

      <section className={css.sides}>
        {[payer, owner].map(({ Icon, name, main, more }, i) => <div key={name}><i aria-hidden><Icon /></i><span><small>{name}</small><b>{main}</b>{more ? <small>{more}</small> : null}</span>{i ? null : <ArrowDown className={css.arrow} aria-hidden />}</div>)}
      </section>

      <ol className={css.times}>{times.map(({ name, when, by }) => <li key={name} data-done={when ? "" : undefined}><b>{name}</b><span>{when ?? (name.endsWith("paid") && !paid ? "Not yet" : "Time not saved")}</span>{by ? <span>by {by}</span> : null}</li>)}</ol>

      <dl className={css.facts}>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {missing.length ? <p className={css.note}>Not saved: {missing.join(", ")}.</p> : null}

      {payout && (transfers.length || paid) ? (
        <section className={css.transfers}>
          <h4>Transfers to the owner</h4>
          {!transfers.length ? <p className={css.note}>{paid ? "None. An admin saved this payout by hand." : "None yet."}</p> : transfers.map((t) => (
            <div key={`${t.reference}-${t.amount}`} data-bad={t.status === "FAILED" || undefined}>
              <b>{money(t.amount, t.currency)}{t.route === "WITHDRAWAL" ? ", withdrawal" : ""}</b><em>{stateInWords(t.status)}</em>
              <span>{[t.method ? methodInWords(t.method) : null, t.account, formatPaymentTimestamp(t.paidAt || t.failedAt || t.createdAt)].filter(Boolean).join(", ")}</span>
              <span>{[t.reference, t.providerReference].filter(Boolean).join(", ")}</span>
              {t.message ? <span className={css.why}>{t.message}</span> : null}
            </div>
          ))}
        </section>
      ) : null}

      <footer>
        {hasReceipt ? <figure><Image src={`/api/admin/invoices/${payment.invoiceId}/receipt.png`} alt="Receipt QR code" width={76} height={76} unoptimized onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} /><figcaption>Scan to verify</figcaption></figure> : null}
        <p>Quality Stay For Every Wallet{payout ? null : <span>This does not show that the owner was paid.</span>}</p>
        {hasReceipt ? <button type="button" disabled={downloading} aria-busy={downloading} onClick={() => void download()}>{downloading ? <Loader2 className={css.spin} aria-hidden /> : <Download aria-hidden />}{downloading ? "Making it" : "Download receipt"}</button> : null}
      </footer>
    </div>
  );
}
