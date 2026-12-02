"use client";

import { Wallet, CreditCard, Eye, Smartphone, Search, X, Clock, CheckCircle, User, Building, Download, CheckSquare, Square, AlertCircle, ChevronUp, ChevronDown, ChevronsUpDown, Landmark, ReceiptText, RefreshCw, ShieldAlert } from "lucide-react";
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import apiClient from "@/lib/apiClient";
import Image from "next/image";
import Link from "next/link";
import { escapeAttr, escapeHtml } from "@/utils/html";

interface InvoicePayment {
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
  paymentEvent?: {
    provider: string;
    eventId: string;
    status: string;
    createdAt: string;
  } | null;
}

interface SummaryData {
  waiting: number;
  paid: number;
  booking: { waiting: number; paid: number };
  nrms: { waiting: number; paid: number };
  payouts: { open: number; paid: number };
  exceptions: { unmatched: number; variance: number; total: number };
}

const EMPTY_SUMMARY: SummaryData = {
  waiting: 0,
  paid: 0,
  booking: { waiting: 0, paid: 0 },
  nrms: { waiting: 0, paid: 0 },
  payouts: { open: 0, paid: 0 },
  exceptions: { unmatched: 0, variance: 0, total: 0 },
};

type PaymentSortKey = "date" | "owner" | "property" | "invoice" | "method" | "account" | "amount" | "status";

export default function Page() {
  const [payments, setPayments] = useState<InvoicePayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'waiting' | 'paid'>('waiting');
  const [summary, setSummary] = useState<SummaryData>(EMPTY_SUMMARY);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<PaymentSortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const pageSize = 30;

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<InvoicePayment | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [receiptDownloading, setReceiptDownloading] = useState(false);
  const receiptDownloadLock = useRef(false);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportNeedsVerification, setExportNeedsVerification] = useState(false);

  useEffect(() => {
    const onVerified = () => setExportNeedsVerification(false);
    window.addEventListener('finance-grant-granted', onVerified);
    return () => window.removeEventListener('finance-grant-granted', onVerified);
  }, []);

  const api = apiClient;

  const formatDateOnly = (isoOrDate: string | Date) => {
    const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const formatTimeWithSeconds = (isoOrDate: string | Date) => {
    const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mi}:${ss}`;
  };

  const formatCurrency = (amount: number, currency = 'TZS') => {
    try {
      return new Intl.NumberFormat('en-TZ', { 
        style: 'currency', 
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(amount);
    } catch (e) {
      return `${currency} ${amount.toLocaleString()}`;
    }
  };

  const formatPaymentTimestamp = (value?: string | null) => {
    if (!value || Number.isNaN(new Date(value).getTime())) return "Not recorded";
    return `${new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Dar_es_Salaam', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).format(new Date(value))} EAT (UTC+3)`;
  };

  const formatPaymentMethod = (method?: string | null) => {
    if (!method) return 'Not specified';
    // Capitalize and format
    return method.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  };

  const generateReceiptPDF = async (payment: InvoicePayment) => {
    if (receiptDownloadLock.current) return;
    receiptDownloadLock.current = true;
    setReceiptDownloading(true);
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
              letter-spacing: 1.2px;
              text-transform: uppercase;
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
              letter-spacing: 1px;
              text-transform: uppercase;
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
                <div class="verified-stamp">PAID</div>
                <div style="font-size: 9px; color: #5a6e69; letter-spacing: 1px; text-transform: uppercase;">Receipt number</div>
                <div class="code">${safeText(receiptNo)}</div>
                <div style="font-size: 9px; color: #5a6e69; margin-top: 2px; font-weight: 400;">
                  ${safeText(formatDate(payment.paidAt))}
                </div>
              </div>

              <div class="section">
                <div class="section-title">Payment Information</div>
                <div class="section-content">
                  <div class="detail-row">
                    <span class="detail-label">${payment.kind === 'OWNER_PAYOUT' ? 'Paid to owner:' : 'Paid by guest:'}</span>
                    <span class="detail-value"><strong>${safeText(formatCurrency(payment.amount, payment.currency))}</strong></span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Payment Method:</span>
                    <span class="detail-value">${safeText(formatPaymentMethod(payment.paymentMethod) || 'Not specified')}</span>
                  </div>
                  ${payment.accountNumber ? `
                  <div class="detail-row">
                    <span class="detail-label">Account:</span>
                    <span class="detail-value">${safeText(payment.accountNumber)}</span>
                  </div>
                  ` : ''}
                  ${payment.paymentRef ? `
                  <div class="detail-row">
                    <span class="detail-label">Merchant Reference:</span>
                    <span class="detail-value">${safeText(payment.paymentRef)}</span>
                  </div>
                  ` : ''}
                  <div class="detail-row">
                    <span class="detail-label">Provider Reference:</span>
                    <span class="detail-value">${safeText(payment.providerReference || 'Not recorded')}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Date Paid:</span>
                    <span class="detail-value">${safeText(formatDateTime(payment.paidAt))}</span>
                  </div>
                </div>
              </div>

              <div class="section">
                <div class="section-title">Invoice Details</div>
                <div class="section-content">
                  <div class="detail-row">
                    <span class="detail-label">Invoice Number:</span>
                    <span class="detail-value">${safeText(payment.invoiceNumber)}</span>
                  </div>
                  <div class="detail-row">
                    <span class="detail-label">Owner:</span>
                    <span class="detail-value">${safeText(payment.owner.name || `Owner #${payment.owner.id}`)}</span>
                  </div>
                  ${payment.property ? `
                  <div class="detail-row">
                    <span class="detail-label">Property:</span>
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
      receiptDownloadLock.current = false;
      setReceiptDownloading(false);
    }
  };

  // Bulk selection helpers
  const toggleSelectAll = () => {
    if (selectedIds.size === payments.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(payments.map(p => p.id)));
    }
  };

  const toggleSelect = (id: number) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  // Bulk mark as paid
  const handleBulkMarkPaid = async () => {
    if (selectedIds.size === 0) return;
    if (selectedIds.size !== 1) {
      alert('Settle one invoice at a time so each payment keeps its own unique reference and audit trail.');
      return;
    }
    if (activeTab !== 'waiting') {
      alert('Bulk mark as paid is only available for waiting payments.');
      return;
    }

    const paymentRef = prompt('Enter the unique payment reference for this invoice:');
    if (!paymentRef || !paymentRef.trim()) return;

    const confirmMessage = `Mark this invoice as paid with reference "${paymentRef}"?`;
    if (!window.confirm(confirmMessage)) return;

    setBulkActionLoading(true);
    setError(null);
    try {
      const [invoiceId] = Array.from(selectedIds);
      await api.post(`/api/admin/invoices/${invoiceId}/mark-paid`, {
        method: "BANK",
        ref: paymentRef.trim(),
      });
      alert('Invoice marked as paid.');
      
      await loadPayments();
      await loadSummary();
      clearSelection();
    } catch (err: any) {
      console.error('Bulk mark paid failed', err);
      const errorMessage = err?.response?.data?.error || err?.message || 'Failed to mark invoices as paid. Please try again.';
      setError(errorMessage);
      alert(`Error: ${errorMessage}`);
    } finally {
      setBulkActionLoading(false);
    }
  };

  // CSV Export
  const handleExportCSV = async () => {
    setExportLoading(true);
    setError(null);
    setExportNeedsVerification(false);
    try {
      const params = new URLSearchParams();
      params.append('tab', activeTab);
      if (q.trim()) params.append('q', q.trim());
      if (selectedIds.size > 0) {
        params.append('selectedIds', Array.from(selectedIds).join(','));
      }

      const response = await api.get(`/admin/payments/export.csv?${params.toString()}`, {
        responseType: 'blob',
      });

      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payments-${activeTab}-${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      if (err?.response?.status === 403 && err?.response?.data?.require2fa) {
        setExportNeedsVerification(true);
        return;
      }
      const errorMessage = err?.response?.data?.error || err?.message || 'Failed to export CSV. Please try again.';
      setError(errorMessage);
    } finally {
      setExportLoading(false);
    }
  };

  const maskAccountNumber = (account?: string | null): string | null => {
    if (!account) return null;
    
    const cleaned = String(account).trim().replace(/[\s\-\(\)]/g, '');
    
    // Extract digits only for phone number detection
    const digits = cleaned.replace(/\D/g, '');
    
    // Determine if it's a phone number (starts with 0, 255, +255, 254, +254, or 9-10 digit number)
    const isPhoneNumber = /^(0|255|\+255|254|\+254)/.test(cleaned) || /^\d{9,10}$/.test(cleaned);
    
    if (isPhoneNumber) {
      // Normalize to local format (0XXX...)
      let localNumber = digits;
      
      // Case 1: Has country code (255 or 254) - convert to local format
      if (digits.startsWith('255')) {
        localNumber = '0' + digits.slice(3); // 255765012370 → 0765012370
      } else if (digits.startsWith('254')) {
        localNumber = '0' + digits.slice(3); // 254765012370 → 0765012370
      }
      // Case 2: Already in local format (starts with 0) - use as is
      // Case 3: No leading 0 or country code - assume it's local format (already correct)
      
      // Ensure it starts with 0 for proper masking (Tanzania/Kenya format)
      if (!localNumber.startsWith('0') && localNumber.length >= 9) {
        localNumber = '0' + localNumber;
      }
      
      if (localNumber.length >= 9 && localNumber.startsWith('0')) {
        // Format: 0765012370 → 076*****70 (first 3, last 2)
        const first3 = localNumber.slice(0, 3);
        const last2 = localNumber.slice(-2);
        return `${first3}*****${last2}`;
      }
    }
    
    // If it looks like a bank account (longer number, might have letters/numbers)
    if (cleaned.length > 8) {
      // Format: Show first 3 and last 2 characters (similar to phone)
      const first3 = cleaned.slice(0, 3);
      const last2 = cleaned.slice(-2);
      return `${first3}*****${last2}`;
    }
    
    // Fallback: mask middle characters
    if (cleaned.length > 5) {
      const first3 = cleaned.slice(0, 3);
      const last2 = cleaned.slice(-2);
      return `${first3}${'*'.repeat(Math.max(5, cleaned.length - 5))}${last2}`;
    }
    
    return cleaned; // Too short to mask meaningfully
  };

  const isMobileMoney = (method?: string | null) => {
    if (!method) return false;
    return /mobile|mpesa|tigopesa|airtel|lipa|m-pesa/i.test(method);
  };

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: any = {
        page,
        pageSize,
        tab: activeTab,
      };
      if (q.trim() !== '') params.q = q.trim();

      const r = await api.get<{ items: InvoicePayment[]; total: number }>('/admin/payments/invoices', { params });
      setPayments(r.data?.items ?? []);
      setTotal(r.data?.total ?? 0);
      setError(null);
    } catch (err: any) {
      console.error('Failed to load payments', err);
      const errorMessage = err?.response?.data?.error || err?.message || 'Failed to load payments. Please try again.';
      setError(errorMessage);
      setPayments([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [api, activeTab, page, q]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const r = await api.get<SummaryData>('/admin/payments/summary');
      if (r.data) {
        setSummary({
          waiting: r.data.waiting || 0,
          paid: r.data.paid || 0,
          booking: r.data.booking ?? { waiting: r.data.waiting || 0, paid: r.data.paid || 0 },
          nrms: r.data.nrms ?? { waiting: 0, paid: 0 },
          payouts: r.data.payouts ?? { open: 0, paid: 0 },
          exceptions: r.data.exceptions ?? { unmatched: 0, variance: 0, total: 0 },
        });
      }
    } catch (err: any) {
      console.error('Failed to load summary', err);
      setSummaryError(err?.response?.data?.error || 'Payment operations summary is unavailable.');
    } finally {
      setSummaryLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // Note: authify should be imported from your auth utility
    // For now, we'll rely on the API's requireRole middleware
    loadPayments();
    loadSummary();
  }, [loadPayments, loadSummary]);

  const badgeClasses = (status: string) => {
    if (status === 'PAID' || status === 'SUCCESS' || status === 'Completed') {
      return 'bg-green-50 text-green-700 border border-green-200';
    }
    if (status === 'APPROVED') {
      return 'bg-yellow-50 text-yellow-800 border border-yellow-200';
    }
    return 'bg-gray-50 text-gray-700 border border-gray-200';
  };

  const sortedPayments = useMemo(() => {
    const next = [...payments];
    const readValue = (payment: InvoicePayment): string | number => {
      switch (sortBy) {
        case "date":
          return new Date(payment.date || "").getTime() || 0;
        case "owner":
          return String(payment.owner?.name || payment.owner?.email || "").toLowerCase();
        case "property":
          return String(payment.property?.title || "").toLowerCase();
        case "invoice":
          return String(payment.invoiceNumber || "").toLowerCase();
        case "method":
          return String(formatPaymentMethod(payment.paymentMethod) || "").toLowerCase();
        case "account":
          return String(maskAccountNumber(payment.accountNumber) || "").toLowerCase();
        case "amount":
          return Number(payment.amount || 0);
        case "status":
          return String(payment.status || "").toLowerCase();
        default:
          return "";
      }
    };

    next.sort((a, b) => {
      const av = readValue(a);
      const bv = readValue(b);
      if (typeof av === "number" && typeof bv === "number") {
        return sortDir === "asc" ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });

    return next;
  }, [payments, sortBy, sortDir]);

  const handleSort = (field: PaymentSortKey) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(field);
    setSortDir(field === "date" || field === "amount" ? "desc" : "asc");
  };

  const renderSortIcon = (field: PaymentSortKey) => {
    if (sortBy !== field) return <ChevronsUpDown className="h-3.5 w-3.5 text-gray-400" />;
    return sortDir === "asc"
      ? <ChevronUp className="h-3.5 w-3.5 text-teal-600" />
      : <ChevronDown className="h-3.5 w-3.5 text-teal-600" />;
  };

  return (
    <div className="payments-workspace box-border w-full min-w-0 max-w-none space-y-4">
      {/* Payment operations overview */}
      {(() => {
        const n = (v: number) => (summaryLoading ? "..." : summaryError ? "n/a" : v.toLocaleString());
        const stages: Array<{ key: string; label: string; value: string; sub: string; icon: typeof Wallet; href?: string; onClick?: () => void; active?: boolean; tone: string; heroTone: string; heroSurface: string }> = [
          { key: "awaiting", label: "Awaiting settlement", value: n(summary.booking.waiting), sub: "approved booking invoices", icon: Clock, onClick: () => { setActiveTab("waiting"); setPage(1); clearSelection(); }, active: activeTab === "waiting", tone: "text-amber-700", heroTone: "text-amber-300", heroSurface: "border-amber-400/30 bg-amber-400/[0.07]" },
          { key: "paid", label: "Settled", value: n(summary.booking.paid), sub: "booking invoices paid", icon: CheckCircle, onClick: () => { setActiveTab("paid"); setPage(1); clearSelection(); }, active: activeTab === "paid", tone: "text-emerald-700", heroTone: "text-emerald-300", heroSurface: "border-emerald-400/30 bg-emerald-400/[0.07]" },
          { key: "nrms", label: "NRMS payable", value: n(summary.nrms.waiting), sub: `${summaryLoading ? "..." : summary.nrms.paid.toLocaleString()} statements paid`, icon: ReceiptText, href: "/admin/nrms/reconciliation", tone: "text-slate-900", heroTone: "text-sky-300", heroSurface: "border-sky-400/30 bg-sky-400/[0.07]" },
          { key: "payouts", label: "Open payouts", value: n(summary.payouts.open), sub: `${summaryLoading ? "..." : summary.payouts.paid.toLocaleString()} completed`, icon: Landmark, href: "/admin/disbursements", tone: "text-slate-900", heroTone: "text-teal-300", heroSurface: "border-teal-400/30 bg-teal-400/[0.07]" },
          { key: "exceptions", label: "Exceptions", value: n(summary.exceptions.total), sub: `${summary.exceptions.unmatched} unmatched · ${summary.exceptions.variance} variance`, icon: ShieldAlert, href: "/admin/action-center", tone: summary.exceptions.total > 0 ? "text-rose-700" : "text-emerald-700", heroTone: "text-rose-300", heroSurface: "border-rose-400/30 bg-rose-400/[0.07]" },
        ];
        return (
          <div className="min-w-0 space-y-4">
            <header className="relative overflow-hidden rounded-2xl bg-[#0b2420] text-white">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_120%_at_0%_100%,rgba(16,185,129,0.16)_0%,rgba(11,36,32,0)_60%)]" aria-hidden />
              <div className="pointer-events-none absolute inset-0 opacity-[0.35]" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.09) 1px, transparent 1px)", backgroundSize: "18px 18px" }} aria-hidden />
              <div className="relative px-5 py-5 sm:px-6 sm:py-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300/80"><Wallet className="h-3.5 w-3.5" aria-hidden /> Finance operations</p>
                    <h1 className="m-0 mt-1 text-xl font-bold tracking-tight text-white sm:text-2xl">Payments</h1>
                    <p className="m-0 mt-1 max-w-xl text-sm text-white/60">
                      {summaryLoading ? "Reading payment activity..." : summaryError ? "Booking settlements, NRMS billing, payouts and reconciliation." : summary.exceptions.total > 0 ? `${summary.exceptions.total} reconciliation ${summary.exceptions.total === 1 ? "exception needs" : "exceptions need"} review.` : summary.booking.waiting > 0 ? `${summary.booking.waiting} booking ${summary.booking.waiting === 1 ? "invoice awaits" : "invoices await"} settlement.` : "Review booking settlements, NRMS billing and owner payouts."}
                    </p>
                  </div>
                  <button type="button" onClick={() => { void loadSummary(); void loadPayments(); }} aria-label="Refresh payments" className="inline-flex h-9 items-center gap-2 rounded-lg border border-solid border-white/15 bg-white/[0.07] px-3 text-xs font-bold text-emerald-50 transition hover:bg-white/15">
                    <RefreshCw className={`h-3.5 w-3.5 ${summaryLoading || loading ? "animate-spin" : ""}`} aria-hidden /> Refresh
                  </button>
                </div>
                <div className="mt-6 grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-center">
                  <div className="flex flex-col items-center lg:border-0 lg:border-r lg:border-solid lg:border-white/10 lg:pr-6">
                    <div className="grid h-28 w-28 place-items-center rounded-full border-[9px] border-solid border-amber-300/20 bg-white/[0.04] text-center">
                      <div><strong className="block text-3xl font-bold tabular-nums leading-none text-white">{stages[0].value}</strong><span className="mt-1 block text-[10px] text-white/55">awaiting</span></div>
                    </div>
                    <p className="m-0 mt-3 text-center text-[11px] text-white/55">Booking invoices to settle</p>
                  </div>
                  <div className="min-w-0">
                    <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/50">Payment workspaces</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {stages.slice(1).map((st) => (
                        <div key={st.key} className={`min-w-[8.5rem] flex-1 rounded-xl border border-solid px-3 py-2.5 ${st.heroSurface}`}>
                          <strong className={`block text-xl font-bold tabular-nums leading-none ${st.heroTone}`}>{st.value}</strong>
                          <span className="mt-1 block text-[11px] font-medium text-white/70">{st.label}</span>
                        </div>
                      ))}
                    </div>
                    <p className="m-0 mt-4 border-0 border-t border-solid border-white/10 pt-3 text-[11px] text-white/55">Booking invoices · NRMS statements · Owner payouts · Reconciliation</p>
                  </div>
                </div>
              </div>
            </header>
            <section aria-label="Payment categories" className="rounded-2xl border border-solid border-neutral-200 bg-white p-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
                {stages.map((st) => {
                  const body = (
                    <>
                      <span className="flex items-center justify-between gap-2"><span className="min-w-0 text-xs font-semibold text-neutral-800">{st.label}</span><st.icon className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden /></span>
                      <span className={`mt-2 block text-2xl font-bold tabular-nums leading-none ${st.tone}`}>{st.value}</span>
                      <span className="mt-1 block truncate text-[11px] text-neutral-500">{st.sub}</span>
                    </>
                  );
                  const cls = `group block h-full min-w-0 rounded-xl border border-solid p-3.5 text-left no-underline transition-all hover:no-underline ${st.active ? "border-neutral-900 bg-emerald-50/50" : "border-transparent bg-neutral-50/70 hover:border-neutral-200 hover:bg-white"}`;
                  return st.href ? <Link key={st.key} href={st.href} className={cls}>{body}</Link> : <button key={st.key} type="button" onClick={st.onClick} aria-pressed={st.active} className={`${cls} w-full cursor-pointer`}>{body}</button>;
                })}
              </div>
            </section>
            {summaryError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-solid border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <span>{summaryError}</span>
                <button type="button" onClick={() => void loadSummary()} className="rounded-md border border-solid border-amber-300 bg-white px-2.5 py-1 font-semibold hover:bg-amber-100">Retry</button>
              </div>
            ) : null}
          </div>
        );
      })()}

      {/* Page Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-red-800">Something went wrong</div>
            <div className="text-sm text-red-700 break-words">{error}</div>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-400 hover:text-red-600"
            aria-label="Dismiss error"
            title="Dismiss"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Table */}
      <section className="w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-solid border-slate-200 bg-white" aria-labelledby="booking-settlements-title">
        <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-slate-200 px-5 py-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id="booking-settlements-title" className="m-0 text-base font-bold tracking-tight text-slate-900">Booking settlement invoices</h2>
            <p className="m-0 mt-0.5 text-xs text-slate-500">{activeTab === "waiting" ? "Approved invoices waiting for the owner to be paid." : "Booking invoices already settled to owners."}</p>
          </div>
          <div className="grid max-w-full shrink-0 grid-cols-2 rounded-md border border-solid border-slate-200 bg-slate-50 p-0.5" role="tablist" aria-label="Booking settlement status">
            <button type="button" role="tab" aria-selected={activeTab === "waiting"} onClick={() => { setActiveTab("waiting"); setPage(1); clearSelection(); }} className={`rounded border-0 px-3 py-1.5 text-xs font-semibold transition ${activeTab === "waiting" ? "bg-white text-amber-700 shadow-sm" : "bg-transparent text-slate-500 hover:text-slate-800"}`}><Clock className="mr-1.5 inline h-3.5 w-3.5" />Awaiting ({summary.booking.waiting})</button>
            <button type="button" role="tab" aria-selected={activeTab === "paid"} onClick={() => { setActiveTab("paid"); setPage(1); clearSelection(); }} className={`rounded border-0 px-3 py-1.5 text-xs font-semibold transition ${activeTab === "paid" ? "bg-white text-emerald-700 shadow-sm" : "bg-transparent text-slate-500 hover:text-slate-800"}`}><CheckCircle className="mr-1.5 inline h-3.5 w-3.5" />Paid ({summary.booking.paid})</button>
          </div>
        </div>
        {/* Bulk Actions Bar */}
        {selectedIds.size > 0 && (
          <div className="px-4 py-3 bg-teal-50 border-b border-teal-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-teal-900">
              <CheckSquare className="h-5 w-5" />
              <span>{selectedIds.size} payment{selectedIds.size !== 1 ? 's' : ''} selected</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                  {activeTab === 'waiting' && selectedIds.size === 1 && (
                <button
                  onClick={handleBulkMarkPaid}
                  disabled={bulkActionLoading}
                  className="px-4 py-2 bg-teal-600 text-white rounded-lg text-sm font-medium hover:bg-teal-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <CheckCircle className="h-4 w-4" />
                  {bulkActionLoading ? 'Processing...' : 'Mark selected paid'}
                </button>
              )}
              {activeTab === 'waiting' && selectedIds.size > 1 ? <span className="text-xs font-semibold text-amber-700">Select one invoice to settle</span> : null}
              <button
                onClick={clearSelection}
                className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-300 transition-colors"
              >
                Clear
              </button>
            </div>
          </div>
        )}
        {/* Search + Export */}
        <div className="border-0 border-b border-solid border-slate-200 px-5 py-3">
          {exportNeedsVerification && (
            <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span>Verify finance access, then click Export CSV again. No file has been downloaded.</span>
              <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('finance-grant-required'))} className="shrink-0 rounded-md border border-amber-300 px-3 py-1.5 font-semibold hover:bg-amber-100">Verify access</button>
            </div>
          )}
          <div className="grid w-full min-w-0 grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="relative w-full min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                aria-label="Search booking settlement invoices"
                className="box-border block h-9 w-full min-w-0 max-w-full rounded-md border border-solid border-slate-300 pl-10 pr-10 text-sm outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
                placeholder="Search by invoice number, owner name, property..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                  }
                }}
              />
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    setPage(1);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex min-w-0 justify-end">
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={exportLoading}
                className="inline-flex h-9 w-full items-center justify-center gap-2 whitespace-nowrap rounded-md border border-solid border-slate-300 bg-white px-3.5 text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                title="Export CSV"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span className="text-sm font-medium">{exportLoading ? "Exporting..." : "Export CSV"}</span>
              </button>
            </div>
          </div>
        </div>
        {loading ? (
          <>
            {/* Skeleton Table */}
            <div className="hidden w-full min-w-0 max-w-full md:block overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"></th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Owner</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Property</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Invoice</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Method</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Account</th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Amount</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {[...Array(5)].map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-4"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-24"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-32"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-28"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-20"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-24"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-4 bg-gray-200 rounded w-20"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="h-4 bg-gray-200 rounded w-20 ml-auto"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="h-6 bg-gray-200 rounded-full w-20"></div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="h-8 bg-gray-200 rounded w-16 ml-auto"></div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : payments.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <span className="mx-auto grid h-10 w-10 place-items-center rounded-md bg-[#02665e]/10 text-[#02665e]">{activeTab === "waiting" && !q ? <CheckCircle className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}</span>
            <p className="m-0 mt-3 text-sm font-semibold text-slate-900">{q ? `No invoice matches “${q}”` : activeTab === "waiting" ? "Nothing waiting for settlement" : "No settled invoices yet"}</p>
            <p className="m-0 mt-1 text-xs text-slate-500">{q ? "Try an invoice number, owner or property name." : activeTab === "waiting" ? "Every approved booking invoice has been paid to its owner." : "Settled booking invoices appear here."}</p>
            {activeTab === "waiting" && !q && summary.booking.paid > 0 ? <button type="button" onClick={() => { setActiveTab("paid"); setPage(1); clearSelection(); }} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">See the {summary.booking.paid} settled</button> : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden w-full min-w-0 max-w-full md:block overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button
                        onClick={toggleSelectAll}
                        className="flex items-center justify-center p-1 hover:bg-gray-200 rounded transition-colors"
                        title={selectedIds.size === payments.length ? 'Deselect all' : 'Select all'}
                      >
                        {selectedIds.size === payments.length ? (
                          <CheckSquare className="h-4 w-4 text-teal-600" />
                        ) : (
                          <Square className="h-4 w-4 text-gray-400" />
                        )}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("date")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Date {renderSortIcon("date")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("owner")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Owner {renderSortIcon("owner")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("property")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Property {renderSortIcon("property")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("invoice")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Invoice {renderSortIcon("invoice")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("method")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Method {renderSortIcon("method")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("account")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Account {renderSortIcon("account")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("amount")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700 ml-auto">
                        Amount {renderSortIcon("amount")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      <button type="button" onClick={() => handleSort("status")} className="inline-flex items-center gap-1 bg-transparent border-0 p-0 m-0 appearance-none hover:text-gray-700">
                        Status {renderSortIcon("status")}
                      </button>
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {sortedPayments.map((payment) => (
                    <tr key={payment.id} className="hover:bg-gray-50 transition-colors duration-150">
                      <td className="px-4 py-4 whitespace-nowrap">
                        <button
                          onClick={() => toggleSelect(payment.id)}
                          className="flex items-center justify-center p-1 hover:bg-gray-100 rounded transition-colors"
                          title={selectedIds.has(payment.id) ? 'Deselect' : 'Select'}
                        >
                          {selectedIds.has(payment.id) ? (
                            <CheckSquare className="h-4 w-4 text-teal-600" />
                          ) : (
                            <Square className="h-4 w-4 text-gray-400" />
                          )}
                        </button>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm font-medium text-gray-900">{formatDateOnly(payment.date)}</div>
                        <div className="text-xs text-gray-500">{formatTimeWithSeconds(payment.date)}</div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-gray-400" />
                          <span className="text-sm text-gray-900">{payment.owner.name || payment.owner.email || 'N/A'}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {payment.property ? (
                          <div className="flex items-center gap-2">
                            <Building className="h-4 w-4 text-gray-400" />
                            <span className="text-sm text-gray-500">{payment.property.title}</span>
                          </div>
                        ) : (
                          <span className="text-sm text-gray-400">N/A</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <code className="text-xs text-gray-700 bg-gray-50 px-2 py-1 rounded border border-gray-200 font-mono">
                          {payment.invoiceNumber}
                        </code>
                        <span className="mt-1 block text-[11px] text-gray-500">{payment.kind === "OWNER_PAYOUT" ? "Owner payout" : "Guest payment"}</span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {isMobileMoney(payment.paymentMethod) ? (
                            <Smartphone className="h-4 w-4 text-teal-600" />
                          ) : (
                            <CreditCard className="h-4 w-4 text-teal-600" />
                          )}
                          <span className="text-sm text-gray-500">
                            {formatPaymentMethod(payment.paymentMethod)}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className="text-sm text-gray-900 font-mono">
                          {maskAccountNumber(payment.accountNumber) || '-'}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium text-gray-900">
                        {formatCurrency(payment.amount, payment.currency)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${badgeClasses(payment.status)}`}>
                          {payment.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                        <button
                          onClick={() => {
                            setSelectedPayment(payment);
                            setModalOpen(true);
                          }}
                          className="text-teal-600 hover:text-teal-900 transition-colors inline-flex items-center gap-1"
                        >
                          <Eye className="h-4 w-4" />
                          <span>View</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-gray-200">
              {sortedPayments.map((payment) => (
                <div key={payment.id} className="p-4 hover:bg-gray-50 transition-colors">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <User className="h-4 w-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-900">
                          {payment.owner.name || payment.owner.email || 'N/A'}
                        </span>
                      </div>
                      {payment.property && (
                        <div className="flex items-center gap-2 text-sm text-gray-500">
                          <Building className="h-3 w-3" />
                          <span>{payment.property.title}</span>
                        </div>
                      )}
                    </div>
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${badgeClasses(payment.status)}`}>
                      {payment.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm mb-3">
                    <div>
                      <span className="text-gray-500">Invoice:</span>
                      <code className="ml-1 text-gray-700 bg-gray-50 px-1.5 py-0.5 rounded text-xs font-mono">
                        {payment.invoiceNumber}
                      </code>
                      <span className="ml-1 text-[11px] text-gray-500">{payment.kind === "OWNER_PAYOUT" ? "Owner payout" : "Guest payment"}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-gray-500">Amount:</span>
                      <span className="ml-1 font-medium text-gray-900">
                        {formatCurrency(payment.amount, payment.currency)}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500">Date:</span>
                      <span className="ml-1 text-gray-700">{formatDateOnly(payment.date)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-gray-500">Method:</span>
                      <span className="ml-1 text-gray-700">{formatPaymentMethod(payment.paymentMethod)}</span>
                    </div>
                    <div>
                      <span className="text-gray-500">Account:</span>
                      <span className="ml-1 text-gray-700 font-mono">{maskAccountNumber(payment.accountNumber) || '-'}</span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedPayment(payment);
                      setModalOpen(true);
                    }}
                    className="w-full mt-2 px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs sm:text-sm text-teal-600 bg-gray-50 border border-teal-600 rounded-lg hover:bg-teal-50 transition-colors flex items-center justify-center gap-1.5 sm:gap-2"
                  >
                    <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span>View Details</span>
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Pagination */}
        {!loading && payments.length > 0 && (
          <div className="px-4 sm:px-6 py-3 border-t border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-gray-500">
              Showing {((page - 1) * pageSize) + 1} to {Math.min(page * pageSize, total)} of {total} payments
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1 text-sm border border-gray-300 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
              >
                Previous
              </button>
              <button
                onClick={() => setPage(p => p + 1)}
                disabled={page * pageSize >= total}
                className="px-3 py-1 text-sm border border-gray-300 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-100"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Modal: View Invoice Details */}
      {modalOpen && selectedPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(6px)" }}
        >
          <PaymentReceiptCard
            payment={selectedPayment}
            onClose={() => { setModalOpen(false); setSelectedPayment(null); }}
            onDownload={() => void generateReceiptPDF(selectedPayment).catch(() => setModalError('Failed to generate receipt. Please try again.'))}
            downloading={receiptDownloading}
            error={modalError}
            onDismissError={() => setModalError(null)}
            formatCurrency={formatCurrency}
            formatPaymentMethod={formatPaymentMethod}
            formatPaymentTimestamp={formatPaymentTimestamp}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The View card, laid out as the same NoLSAF receipt that "Download receipt"
 * prints: green header, receipt number with a status stamp, detail sections,
 * and the verification QR in the footer. Guest payments and owner payouts use
 * their own wording, and an owner payout lists every transfer attempt.
 */
function PaymentReceiptCard({
  payment, onClose, onDownload, downloading, error, onDismissError,
  formatCurrency, formatPaymentMethod, formatPaymentTimestamp,
}: {
  payment: InvoicePayment;
  onClose: () => void;
  onDownload: () => void;
  downloading: boolean;
  error: string | null;
  onDismissError: () => void;
  formatCurrency: (amount: number, currency?: string) => string;
  formatPaymentMethod: (method?: string | null) => string;
  formatPaymentTimestamp: (value?: string | null) => string;
}) {
  const payout = payment.kind === "OWNER_PAYOUT";
  const paid = payment.status === "PAID";
  const hasReceipt = paid && !!payment.receiptNumber;
  const stamp = paid
    ? { text: "PAID", color: "#02665e", border: "#8dc7b7", bg: "rgba(255,255,255,0.8)" }
    : payment.status === "APPROVED"
      ? { text: "APPROVED", color: "#92400e", border: "#fcd34d", bg: "#fffbeb" }
      : { text: payment.status, color: "#475569", border: "#cbd5e1", bg: "#f8fafc" };
  const Row = ({ label, value, mono, strong, sub }: { label: string; value: React.ReactNode; mono?: boolean; strong?: boolean; sub?: React.ReactNode }) => (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <span className="w-[38%] shrink-0 text-[13px] text-[#5a6e69]">{label}</span>
      <span className={`min-w-0 text-right ${strong ? "text-xl font-bold text-[#02665e]" : "text-[13px] font-medium text-[#18332f]"} ${mono ? "break-all font-mono text-[12px]" : "break-words"}`}>
        {value}
        {sub ? <span className="mt-0.5 block text-[11px] font-normal text-[#5a6e69]">{sub}</span> : null}
      </span>
    </div>
  );
  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mt-3">
      <h4 className="m-0 rounded-t-md bg-[#f0f6f5] px-3 py-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[#02665e]">{title}</h4>
      <div className="px-3 py-1">{children}</div>
    </section>
  );
  const transfers = payment.transfers ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-detail-title"
      className="payment-detail-modal relative w-full min-w-0 max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5"
      style={{ fontFamily: '"Trebuchet MS", Trebuchet, Arial, sans-serif', color: "#18332f", boxSizing: "border-box" }}
    >
      {/* Faint brand watermark, as on the printed receipt */}
      <span aria-hidden className="pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[72px] font-extrabold tracking-[6px]" style={{ color: "rgba(2,102,94,0.05)", transform: "rotate(-18deg)" }}>NoLSAF</span>

      <div className="relative">
        <header className="flex items-start justify-between gap-3 rounded-lg bg-[#02665e] p-4">
          <div className="min-w-0">
            <p className="m-0 text-[22px] font-bold leading-tight text-white">NoLSAF</p>
            <p className="m-0 mt-1 text-[11px] font-semibold text-[#d1fae5]">Payment receipt</p>
            <p className="m-0 text-[11px] font-semibold text-[#d1fae5]">{payout ? "Owner payout" : "Guest payment"}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-solid border-white/25 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="relative mt-3 rounded-[10px] border border-solid border-[#c6ded8] bg-[#f0f8f6] px-4 py-3">
          <span className="absolute right-3 top-3 rounded-full border border-solid px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: stamp.color, borderColor: stamp.border, background: stamp.bg }}>{stamp.text}</span>
          <p className="m-0 text-[10px] uppercase tracking-[0.1em] text-[#5a6e69]">{hasReceipt ? "Receipt number" : "Invoice number"}</p>
          <h3 id="payment-detail-title" className="m-0 mt-1 break-all pr-24 text-base font-bold text-[#02665e]">{hasReceipt ? payment.receiptNumber : payment.invoiceNumber}</h3>
          <p className="m-0 mt-1 text-[11px] text-[#5a6e69]">
            {payout
              ? "Money NoLSAF sends to the owner for this booking."
              : "Money the guest paid NoLSAF for this booking. It does not confirm that the owner has been paid."}
          </p>
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="m-0 flex-1">{error}</p>
            <button type="button" onClick={onDismissError} aria-label="Dismiss" className="cursor-pointer border-0 bg-transparent p-0 text-red-700"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        <Section title="Payment information">
          <Row
            label={payout ? "Paid to owner" : "Paid by guest"}
            value={formatCurrency(payment.amount, payment.currency)}
            strong
            sub={!payout && payment.ownerShare != null
              ? `Owner share ${formatCurrency(payment.ownerShare, payment.currency)}${payment.commission != null ? ` · NoLSAF commission ${formatCurrency(payment.commission, payment.currency)}` : ""}`
              : undefined}
          />
          <Row label="Payment method" value={formatPaymentMethod(payment.paymentMethod)} />
          {payment.paymentMethod?.toUpperCase() === "BANK" ? <Row label="Bank name" value={payment.bankName || "Not recorded"} /> : null}
          <Row label={payout ? "Paid to account" : "Payer account"} value={payment.accountNumber || "Not recorded"} mono />
          {payment.paymentRef ? <Row label="Merchant reference" value={payment.paymentRef} mono /> : null}
          <Row label="Provider reference" value={payment.providerReference || "Not recorded"} mono />
          <Row label="Invoice issued" value={formatPaymentTimestamp(payment.issuedAt)} />
          {payout ? <Row label="Payout approved" value={formatPaymentTimestamp(payment.approvedAt)} sub={payment.approvedBy?.name ? `by ${payment.approvedBy.name}` : undefined} /> : null}
          <Row label={payout ? "Owner paid" : "Payment confirmed"} value={formatPaymentTimestamp(payment.paidAt)} />
        </Section>

        <Section title="Invoice details">
          <Row label="Invoice number" value={payment.invoiceNumber} mono />
          <Row label="Owner" value={payment.owner.name || payment.owner.email || "Not recorded"} sub={payment.owner.phone || undefined} />
          <Row label="Property" value={payment.property?.title || "Not recorded"} />
        </Section>

        {payout && (
          <Section title="Transfers to the owner">
            {transfers.length === 0 ? (
              <p className="m-0 py-1.5 text-[13px] text-[#5a6e69]">No transfer has been recorded for this payout yet.</p>
            ) : transfers.map((t) => {
              const tone = t.status === "PAID" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : t.status === "FAILED" ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-slate-50 text-slate-600";
              return (
                <div key={`${t.reference}-${t.amount}`} className="border-0 border-b border-solid border-[#e6efed] py-2 last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#18332f]">{formatCurrency(t.amount, t.currency)}{t.route === "WITHDRAWAL" ? " · withdrawal" : ""}</span>
                    <span className={`rounded-full border border-solid px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tone}`}>{t.status}</span>
                  </div>
                  <p className="m-0 mt-0.5 text-[11px] text-[#5a6e69]">{[t.method ? formatPaymentMethod(t.method) : null, t.account, formatPaymentTimestamp(t.paidAt || t.failedAt || t.createdAt)].filter(Boolean).join(" · ")}</p>
                  <p className="m-0 break-all font-mono text-[11px] text-[#5a6e69]">{t.reference}{t.providerReference ? ` · ${t.providerReference}` : ""}</p>
                  {t.message ? <p className="m-0 mt-0.5 text-[11px] text-red-700">{t.message}</p> : null}
                </div>
              );
            })}
          </Section>
        )}

        {!payout && payment.paymentEvent && (
          <Section title="Provider confirmation">
            <Row label="Provider" value={payment.paymentEvent.provider} />
            <Row label="Event ID" value={payment.paymentEvent.eventId} mono />
            <Row label="Recorded" value={formatPaymentTimestamp(payment.paymentEvent.createdAt)} />
          </Section>
        )}

        <footer className="mt-4 flex items-start justify-between gap-4 border-0 border-t border-solid border-slate-300/60 pt-3">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[12px] font-bold text-black">NoLSAF</p>
            <p className="m-0 mt-1 text-[11px] text-[#334155]">Quality Stay For Every Wallet</p>
            <p className="m-0 mt-1 text-[11px] text-[#334155]">
              {payout ? "Owner payout receipt. Transfers above show every attempt, failed ones included." : "Guest payment receipt. Owner payout is shown on the matching owner payout record."}
            </p>
          </div>
          {hasReceipt ? (
            <div className="shrink-0 text-center">
              <Image
                src={`/api/admin/invoices/${payment.invoiceId}/receipt.png`}
                alt="Receipt QR code"
                width={100}
                height={100}
                unoptimized
                className="block h-[100px] w-[100px] object-contain"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              />
              <p className="m-0 mt-1.5 text-[11px] font-extrabold text-[#334155]">Scan to verify</p>
            </div>
          ) : null}
        </footer>

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {hasReceipt ? (
            <button
              type="button"
              disabled={downloading}
              aria-busy={downloading}
              onClick={onDownload}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border-0 bg-[#02665e] px-4 py-2 text-sm font-semibold text-white hover:bg-[#015750] disabled:cursor-wait disabled:opacity-60"
            >
              <Download className="h-4 w-4" />{downloading ? "Preparing receipt…" : "Download receipt"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-solid border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
