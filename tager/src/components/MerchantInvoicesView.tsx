import React, { useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Receipt,
  Printer,
  Download,
  RefreshCw,
  Upload,
  CheckCircle2,
  Clock,
  AlertCircle,
  Copy,
  Eye,
  X,
  Loader2,
  FileText,
} from 'lucide-react';
import { api } from '../api/client';
import type { PlatformFinanceInfo, VendorInvoiceItem } from '../types';
import { formatEGP } from '../utils/format';

const escapeHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  ISSUED: { label: 'بانتظار التسوية / السداد', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  UNDER_REVIEW: { label: 'جاري مراجعة الإيصال', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  PAID: { label: 'تم السداد والتسوية', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

export const MerchantInvoicesView: React.FC = () => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedInvoice, setSelectedInvoice] = useState<VendorInvoiceItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);

  // Payment proof submission form
  const [paymentMethod, setPaymentMethod] = useState<'INSTAPAY' | 'BANK_TRANSFER' | 'CASH'>('INSTAPAY');
  const [paymentRef, setPaymentRef] = useState('');
  const [merchantNotes, setMerchantNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['merchant-invoices', statusFilter],
    queryFn: async () => {
      const res = await api.getMerchantInvoices(statusFilter);
      if (res.error || !res.data) {
        throw new Error(res.error || 'تعذر تحميل الفواتير');
      }
      return res.data;
    },
  });

  const invoices = data?.invoices ?? [];
  const summary = data?.summary ?? {
    total_due_from_vendor: 0,
    total_payable_to_vendor: 0,
    total_paid: 0,
    pending_count: 0,
  };
  const platformFinance: PlatformFinanceInfo | undefined = data?.platform_finance;

  const openDetail = useCallback(async (inv: VendorInvoiceItem) => {
    setSelectedInvoice(inv);
    setPaymentRef(inv.payment_reference || '');
    setMerchantNotes(inv.merchant_notes || '');
    setReceiptFile(null);
    setIsLoadingDetail(true);
    const res = await api.getMerchantInvoiceDetail(inv.id);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
    }
    setIsLoadingDetail(false);
  }, []);

  const handleCopy = (val: string, label: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    toast.success(`تم نسخ ${label}`);
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    if (!paymentRef.trim() && !receiptFile) {
      toast.error('يرجى إدخال الرقم المرجعي أو رفع صورة الإيصال');
      return;
    }
    setIsSubmitting(true);
    const fd = new FormData();
    fd.append('payment_method_used', paymentMethod);
    fd.append('payment_reference', paymentRef.trim());
    fd.append('merchant_notes', merchantNotes.trim());
    if (receiptFile) {
      fd.append('payment_receipt', receiptFile);
    }

    const res = await api.submitInvoicePayment(selectedInvoice.id, fd);
    setIsSubmitting(false);
    if (res.data?.invoice) {
      toast.success(res.data.message);
      setSelectedInvoice(res.data.invoice);
      setReceiptFile(null);
      queryClient.invalidateQueries({ queryKey: ['merchant-invoices'] });
    } else {
      toast.error(res.error || 'تعذر إرسال الإيصال');
    }
  };

  const exportCsv = (list: VendorInvoiceItem[]) => {
    const headers = [
      'رقم الفاتورة', 'من', 'إلى', 'طلبات كاش', 'مبيعات كاش',
      'طلبات أونلاين', 'مبيعات أونلاين', 'إجمالي المبيعات',
      'العمولة %', 'صافي العمولة', 'الضريبة VAT', 'المرتجعات', 'تكلفة مشاوير المرتجعات', 'تعويض كوبونات', 'صافي الفاتورة', 'الاتجاه', 'الحالة',
    ];
    const rows = list.map((inv) => [
      inv.invoice_number, inv.start_date, inv.end_date,
      inv.cod_orders_count, inv.cod_gross_sales, inv.online_orders_count, inv.online_gross_sales,
      inv.total_gross_sales, inv.commission_rate, inv.net_commission, inv.vat_amount,
      inv.returns_deductions, inv.return_logistics_deductions ?? 0, inv.platform_coupon_credits, inv.net_amount, inv.direction_display, inv.status_display,
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my_invoices_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printInvoice = (inv: VendorInvoiceItem) => {
    const win = window.open('', '_blank', 'width=900,height=950');
    if (!win) {
      toast.info('يرجى السماح بالنوافذ المنبثقة لطباعة الفاتورة');
      return;
    }
    const ordersHtml = (inv.orders || [])
      .map(
        (o) => `<tr><td>#${escapeHtml(o.order_number)}</td><td>${escapeHtml(o.created_at?.slice(0, 16).replace('T', ' '))}</td><td>${escapeHtml(o.payment_method)}</td><td>${escapeHtml(o.subtotal.toFixed(2))}</td></tr>`
      )
      .join('');
    const adjHtml = (inv.adjustments || [])
      .map((a) => `<tr><td>${escapeHtml(a.title)}</td><td>تسوية</td><td>${escapeHtml(a.amount.toFixed(2))}</td></tr>`)
      .join('');

    win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" />
      <title>فاتورة #${escapeHtml(inv.invoice_number)}</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#0f172a}
        .head{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:14px;margin-bottom:18px}
        h1{color:#D70F64;margin:0 0 6px;font-size:20px}
        table{width:100%;border-collapse:collapse;margin-bottom:16px;font-size:12px}
        th,td{border:1px solid #e2e8f0;padding:8px;text-align:right}
        th{background:#f1f5f9}
        .tot{background:#fdf2f8;font-weight:bold;font-size:14px}
      </style></head><body>
      <div class="head">
        <div>
          <h1>${escapeHtml(platformFinance?.platform_legal_name || 'ناولني لخدمات التوصيل')}</h1>
          <div>${escapeHtml(inv.restaurant_name)}</div>
          <div>الحالة: <strong>${escapeHtml(inv.status_display)}</strong></div>
        </div>
        <div style="text-align:left">
          <div style="font-size:16px;font-weight:bold">#${escapeHtml(inv.invoice_number)}</div>
          <div>${escapeHtml(inv.start_date)} ← ${escapeHtml(inv.end_date)}</div>
        </div>
      </div>
      ${
        platformFinance &&
        (platformFinance.platform_instapay_name ||
          platformFinance.platform_instapay_phone ||
          platformFinance.platform_instapay_address ||
          platformFinance.platform_bank_account)
          ? `<div style="border:1px solid #e2e8f0;padding:10px 12px;border-radius:8px;margin-bottom:14px;font-size:12px">
              <strong>بيانات التحصيل للمنصة:</strong>
              ${platformFinance.platform_instapay_name ? ` | اسم حساب InstaPay: ${escapeHtml(platformFinance.platform_instapay_name)}` : ''}
              ${platformFinance.platform_instapay_phone ? ` | هاتف التحويل: ${escapeHtml(platformFinance.platform_instapay_phone)}` : ''}
              ${platformFinance.platform_instapay_address ? ` | عنوان InstaPay: ${escapeHtml(platformFinance.platform_instapay_address)}` : ''}
              ${platformFinance.platform_bank_name ? ` | البنك: ${escapeHtml(platformFinance.platform_bank_name)}` : ''}
              ${platformFinance.platform_bank_account ? ` | الحساب/IBAN: ${escapeHtml(platformFinance.platform_bank_account)}` : ''}
            </div>`
          : ''
      }
      <table><thead><tr><th>البيان</th><th>تفاصيل</th><th>المبلغ (${escapeHtml(inv.currency)})</th></tr></thead><tbody>
        <tr><td>مبيعات الكاش (COD)</td><td>${inv.cod_orders_count} طلب</td><td>${inv.cod_gross_sales.toFixed(2)}</td></tr>
        <tr><td>المبيعات الإلكترونية</td><td>${inv.online_orders_count} طلب</td><td>+${inv.online_gross_sales.toFixed(2)}</td></tr>
        <tr><td>إجمالي مبيعات الفترة</td><td>${inv.orders_count} طلب</td><td><strong>${inv.total_gross_sales.toFixed(2)}</strong></td></tr>
        <tr><td>عمولة المنصة (${inv.commission_rate}%)</td><td>صافي بعد المخصوم مسبقاً</td><td>-${inv.net_commission.toFixed(2)}</td></tr>
        ${inv.vat_amount > 0 ? `<tr><td>ضريبة VAT (${inv.vat_rate}%)</td><td>على العمولة</td><td>-${inv.vat_amount.toFixed(2)}</td></tr>` : ''}
        ${inv.platform_coupon_credits > 0 ? `<tr><td>تعويض كوبونات المنصة</td><td>مضاف لك</td><td>+${inv.platform_coupon_credits.toFixed(2)}</td></tr>` : ''}
        ${inv.returns_deductions > 0 ? `<tr><td>مرتجعات محملة على المتجر</td><td>مرتجعات</td><td>-${inv.returns_deductions.toFixed(2)}</td></tr>` : ''}
        ${(inv.return_logistics_deductions ?? 0) > 0 ? `<tr><td>تكلفة مشاوير المرتجعات</td><td>لوجستيات</td><td>-${(inv.return_logistics_deductions ?? 0).toFixed(2)}</td></tr>` : ''}
        ${adjHtml}
        <tr class="tot"><td colspan="2">${escapeHtml(inv.direction_display)}</td><td>${inv.net_amount.toFixed(2)} ${escapeHtml(inv.currency)}</td></tr>
      </tbody></table>
      ${ordersHtml ? `<h3>كشف الطلبات (${inv.orders?.length || 0})</h3><table><thead><tr><th>رقم الطلب</th><th>التاريخ</th><th>الدفع</th><th>المبلغ</th></tr></thead><tbody>${ordersHtml}</tbody></table>` : ''}
      <script>window.onload=function(){window.print()}</script></body></html>`);
    win.document.close();
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5 max-w-7xl mx-auto w-full">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-rose-600">عمولات مستحقة للمنصة عليك</p>
          <p className="text-xl font-black text-rose-700 mt-1">{formatEGP(summary.total_due_from_vendor)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-emerald-600">مستحقات لك عند المنصة</p>
          <p className="text-xl font-black text-emerald-700 mt-1">{formatEGP(summary.total_payable_to_vendor)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-slate-500">إجمالي الفواتير المسددة</p>
          <p className="text-xl font-black text-slate-900 mt-1">{formatEGP(summary.total_paid)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-amber-700">فواتير بانتظار الإجراء</p>
          <p className="text-xl font-black text-amber-800 mt-1">{summary.pending_count}</p>
        </div>
      </div>

      {/* Platform Bank/InstaPay Info Card */}
      {platformFinance &&
        (platformFinance.platform_bank_account ||
          platformFinance.platform_instapay_address ||
          platformFinance.platform_instapay_phone ||
          platformFinance.platform_instapay_name) && (
        <div className="bg-gradient-to-l from-pink-50 to-white rounded-2xl border border-pink-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5 text-xs">
            <div className="font-black text-slate-900 text-sm">حسابات التحويل المعتمدة لسداد فواتير العمولات ({platformFinance.platform_legal_name})</div>
            <div className="flex flex-wrap gap-4 text-slate-700 font-semibold">
              {platformFinance.platform_instapay_name && (
                <span>اسم حساب InstaPay: <strong className="text-slate-900">{platformFinance.platform_instapay_name}</strong></span>
              )}
              {platformFinance.platform_instapay_phone && (
                <button
                  type="button"
                  onClick={() => handleCopy(platformFinance.platform_instapay_phone, 'رقم هاتف التحويل / InstaPay')}
                  className="inline-flex items-center gap-1 hover:text-primary"
                >
                  <span>رقم الهاتف: <strong dir="ltr">{platformFinance.platform_instapay_phone}</strong></span>
                  <Copy size={13} />
                </button>
              )}
              {platformFinance.platform_instapay_address && (
                <button
                  type="button"
                  onClick={() => handleCopy(platformFinance.platform_instapay_address, 'عنوان InstaPay')}
                  className="inline-flex items-center gap-1 hover:text-primary"
                >
                  <span>عنوان InstaPay: <strong dir="ltr">{platformFinance.platform_instapay_address}</strong></span>
                  <Copy size={13} />
                </button>
              )}
              {platformFinance.platform_bank_name && <span>البنك: <strong>{platformFinance.platform_bank_name}</strong></span>}
              {platformFinance.platform_bank_account && (
                <button
                  type="button"
                  onClick={() => handleCopy(platformFinance.platform_bank_account, 'رقم الحساب')}
                  className="inline-flex items-center gap-1 hover:text-primary"
                >
                  <span>الحساب/IBAN: <strong dir="ltr">{platformFinance.platform_bank_account}</strong></span>
                  <Copy size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {[
            { id: 'ALL', label: 'الكل' },
            { id: 'ISSUED', label: 'بانتظار السداد' },
            { id: 'UNDER_REVIEW', label: 'قيد المراجعة' },
            { id: 'PAID', label: 'مسددة' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition ${
                statusFilter === tab.id ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportCsv(invoices)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50"
          >
            <Download size={14} />
            <span>تصدير CSV</span>
          </button>
          <button
            type="button"
            onClick={() => refetch()}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
          >
            <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Invoices List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Receipt className="w-10 h-10 mx-auto opacity-40" />
            <p className="text-sm font-bold">لا توجد فواتير صادرة لمتجرك حتى الآن</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold">
                <tr>
                  <th className="py-3 px-4">رقم الفاتورة</th>
                  <th className="py-3 px-3">الفترة</th>
                  <th className="py-3 px-3">عدد الطلبات</th>
                  <th className="py-3 px-3">كاش</th>
                  <th className="py-3 px-3">إلكتروني</th>
                  <th className="py-3 px-3">العمولة + VAT</th>
                  <th className="py-3 px-3">الصافي</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4">عرض</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => {
                  const badge = STATUS_BADGES[inv.status] || { label: inv.status_display, cls: 'bg-slate-100 text-slate-700' };
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-black text-slate-900">#{inv.invoice_number}</td>
                      <td className="py-3 px-3 text-slate-500 font-semibold whitespace-nowrap">
                        {inv.start_date} ← {inv.end_date}
                      </td>
                      <td className="py-3 px-3 font-bold">{inv.orders_count}</td>
                      <td className="py-3 px-3 font-semibold">{formatEGP(inv.cod_gross_sales)}</td>
                      <td className="py-3 px-3 font-semibold">{formatEGP(inv.online_gross_sales)}</td>
                      <td className="py-3 px-3 text-slate-600 font-semibold">
                        {formatEGP(inv.net_commission + inv.vat_amount)} ({inv.commission_rate}%)
                      </td>
                      <td className="py-3 px-3">
                        <span className={`font-black ${inv.direction === 'PAYABLE_TO_VENDOR' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {formatEGP(inv.net_amount)}
                        </span>
                        <div className="text-[10px] text-slate-400 font-bold">{inv.direction_display}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-block px-2.5 py-1 rounded-full border text-[11px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => openDetail(inv)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Eye size={13} />
                          <span>فتح / سداد</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invoice Detail Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-base font-black text-slate-900">كشف الفاتورة #{selectedInvoice.invoice_number}</h3>
                <p className="text-xs text-slate-500 font-semibold">
                  {selectedInvoice.start_date} ← {selectedInvoice.end_date} • {selectedInvoice.status_display}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printInvoice(selectedInvoice)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Printer size={14} />
                  <span>طباعة / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="p-2 rounded-xl bg-slate-100 text-slate-600"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {isLoadingDetail && (
                <div className="flex items-center gap-2 text-slate-500 font-bold">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>جاري تحميل تفاصيل الطلبات...</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">مبيعات الكاش ({selectedInvoice.cod_orders_count})</div>
                  <div className="text-sm font-black mt-1">{formatEGP(selectedInvoice.cod_gross_sales)}</div>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">مبيعات أونلاين ({selectedInvoice.online_orders_count})</div>
                  <div className="text-sm font-black text-emerald-700 mt-1">+{formatEGP(selectedInvoice.online_gross_sales)}</div>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">عمولة ({selectedInvoice.commission_rate}%) + VAT</div>
                  <div className="text-sm font-black text-rose-700 mt-1">
                    -{formatEGP(selectedInvoice.net_commission + selectedInvoice.vat_amount)}
                  </div>
                </div>
                <div className="bg-pink-50 rounded-xl p-3 border border-pink-200">
                  <div className="text-pink-700 font-bold">{selectedInvoice.direction_display}</div>
                  <div className="text-base font-black text-primary mt-1">{formatEGP(selectedInvoice.abs_net_amount)}</div>
                </div>
              </div>

              {((selectedInvoice.returns_deductions ?? 0) > 0 || (selectedInvoice.return_logistics_deductions ?? 0) > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {selectedInvoice.returns_deductions > 0 && (
                    <div className="bg-orange-50 rounded-xl p-3 border border-orange-200 flex items-center justify-between">
                      <span className="font-bold text-orange-800">مرتجعات محملة على المتجر</span>
                      <span className="font-black text-rose-700">-{formatEGP(selectedInvoice.returns_deductions)}</span>
                    </div>
                  )}
                  {(selectedInvoice.return_logistics_deductions ?? 0) > 0 && (
                    <div className="bg-orange-50 rounded-xl p-3 border border-orange-200 flex items-center justify-between">
                      <span className="font-bold text-orange-800">تكلفة مشاوير المرتجعات</span>
                      <span className="font-black text-rose-700">-{formatEGP(selectedInvoice.return_logistics_deductions ?? 0)}</span>
                    </div>
                  )}
                </div>
              )}

              {selectedInvoice.rejection_reason && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-2">
                  <AlertCircle size={16} />
                  <span>تم رفض الإيصال السابق: {selectedInvoice.rejection_reason}</span>
                </div>
              )}

              {selectedInvoice.status === 'ISSUED' && selectedInvoice.direction === 'DUE_FROM_VENDOR' && (
                <form onSubmit={handleSubmitProof} className="bg-slate-50 rounded-2xl border border-slate-200 p-4 space-y-3">
                  <div className="font-black text-slate-900 text-sm flex items-center gap-2">
                    <Upload size={16} className="text-primary" />
                    <span>تأكيد سداد الفاتورة عبر التحويل البنكي / InstaPay</span>
                  </div>
                  {platformFinance &&
                    (platformFinance.platform_instapay_name ||
                      platformFinance.platform_instapay_phone ||
                      platformFinance.platform_instapay_address ||
                      platformFinance.platform_bank_account) && (
                      <div className="bg-white rounded-xl border border-pink-200 p-3 flex flex-wrap gap-3 text-[11px] font-bold text-slate-700">
                        {platformFinance.platform_instapay_name && (
                          <span>اسم الحساب: <strong className="text-slate-900">{platformFinance.platform_instapay_name}</strong></span>
                        )}
                        {platformFinance.platform_instapay_phone && (
                          <button
                            type="button"
                            onClick={() => handleCopy(platformFinance.platform_instapay_phone, 'رقم الهاتف')}
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <span>هاتف: <strong dir="ltr">{platformFinance.platform_instapay_phone}</strong></span>
                            <Copy size={12} />
                          </button>
                        )}
                        {platformFinance.platform_instapay_address && (
                          <button
                            type="button"
                            onClick={() => handleCopy(platformFinance.platform_instapay_address, 'عنوان InstaPay')}
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <span>InstaPay: <strong dir="ltr">{platformFinance.platform_instapay_address}</strong></span>
                            <Copy size={12} />
                          </button>
                        )}
                        {platformFinance.platform_bank_account && (
                          <button
                            type="button"
                            onClick={() => handleCopy(platformFinance.platform_bank_account, 'رقم الحساب')}
                            className="inline-flex items-center gap-1 text-slate-800 hover:underline"
                          >
                            <span>الحساب: <strong dir="ltr">{platformFinance.platform_bank_account}</strong></span>
                            <Copy size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold mb-1">وسيلة التحويل</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                      >
                        <option value="INSTAPAY">إنستاباي (InstaPay)</option>
                        <option value="BANK_TRANSFER">تحويل بنكي</option>
                        <option value="CASH">نقدي</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold mb-1">الرقم المرجعي للتحويل</label>
                      <input
                        type="text"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        placeholder="أدخل رقم العملية المرجعي..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold mb-1">صورة إيصال التحويل / السكرين شوت</label>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                        className="w-full text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">ملاحظات إضافية</label>
                      <input
                        type="text"
                        value={merchantNotes}
                        onChange={(e) => setMerchantNotes(e.target.value)}
                        placeholder="اختياري..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-xl bg-primary text-white font-extrabold flex items-center gap-1.5"
                  >
                    {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>إرسال إيصال التحويل للمراجعة</span>
                  </button>
                </form>
              )}

              {selectedInvoice.status === 'UNDER_REVIEW' && (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 font-bold flex items-center gap-2">
                  <Clock size={16} />
                  <span>تم استلام إيصال التحويل ({selectedInvoice.payment_reference || 'مرفق'}) وجاري مراجعته من الإدارة.</span>
                </div>
              )}

              {selectedInvoice.status === 'PAID' && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold flex items-center gap-2">
                  <CheckCircle2 size={16} />
                  <span>تم سداد وتسوية هذه الفاتورة بالكامل بتاريخ {selectedInvoice.paid_at?.slice(0, 10) || '-'}.</span>
                </div>
              )}

              {selectedInvoice.adjustments.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-black text-slate-800 flex items-center gap-1.5">
                    <FileText size={14} />
                    <span>التسويات والبنود الإضافية</span>
                  </div>
                  {selectedInvoice.adjustments.map((adj) => (
                    <div key={adj.id} className="flex justify-between bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                      <span className="font-bold">{adj.title}</span>
                      <span className={adj.amount >= 0 ? 'text-emerald-600 font-black' : 'text-rose-600 font-black'}>
                        {adj.amount >= 0 ? `+${formatEGP(adj.amount)}` : formatEGP(adj.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {selectedInvoice.orders && selectedInvoice.orders.length > 0 && (
                <div>
                  <h4 className="font-black text-slate-800 mb-2">كشف الطلبات المشمولة ({selectedInvoice.orders.length})</h4>
                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                        <tr>
                          <th className="py-2 px-3">رقم الطلب</th>
                          <th className="py-2 px-3">التاريخ</th>
                          <th className="py-2 px-3">وسيلة الدفع</th>
                          <th className="py-2 px-3">قيمة المنتجات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedInvoice.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="py-2 px-3 font-bold">#{o.order_number}</td>
                            <td className="py-2 px-3 text-slate-500">{o.created_at?.slice(0, 16).replace('T', ' ')}</td>
                            <td className="py-2 px-3">{o.payment_method}</td>
                            <td className="py-2 px-3 font-bold">{formatEGP(o.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
