import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
  Plus,
  Search,
  RefreshCw,
  Printer,
  Download,
  Send,
  CheckCircle2,
  XCircle,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  X,
  FileText,
  ExternalLink,
  AlertCircle,
  Landmark,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../api/client';
import type { PlatformFinanceInfo, VendorInvoiceItem } from '../types';
import { PaymentSettingsModal } from './PaymentSettingsModal';

interface Props {
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  initialRestaurantId?: string | null;
  isOpsManager?: boolean;
}

const escapeHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة داخلية', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  ISSUED: { label: 'صادرة للتاجر', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  UNDER_REVIEW: { label: 'بانتظار مراجعة الإيصال', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  PAID: { label: 'تم السداد والتسوية', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CANCELLED: { label: 'ملغاة', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};

export const VendorInvoicesPanel: React.FC<Props> = ({ onNotify, initialRestaurantId, isOpsManager = false }) => {
  const [invoices, setInvoices] = useState<VendorInvoiceItem[]>([]);
  const [summary, setSummary] = useState({
    total_count: 0,
    draft_count: 0,
    under_review_count: 0,
    due_from_vendors_total: 0,
    payable_to_vendors_total: 0,
  });
  const [restaurants, setRestaurants] = useState<
    Array<{ id: string; name: string; commission_rate: number | null; currency: string; is_active: boolean }>
  >([]);
  const [platformFinance, setPlatformFinance] = useState<PlatformFinanceInfo | null>(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [restaurantFilter, setRestaurantFilter] = useState(initialRestaurantId || 'ALL');

  useEffect(() => {
    if (initialRestaurantId) {
      setRestaurantFilter(initialRestaurantId);
    }
  }, [initialRestaurantId]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Generate Modal state
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [genStartDate, setGenStartDate] = useState(daysAgoIso(7));
  const [genEndDate, setGenEndDate] = useState(todayIso());
  const [genRestaurantId, setGenRestaurantId] = useState('ALL');
  const [genCommRate, setGenCommRate] = useState('');
  const [genVatRate, setGenVatRate] = useState('');
  const [genVisibleToMerchant, setGenVisibleToMerchant] = useState(true);
  const [genNotes, setGenNotes] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  // Detail Modal state
  const [selectedInvoice, setSelectedInvoice] = useState<VendorInvoiceItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [draftCommRate, setDraftCommRate] = useState('');
  const [draftVatRate, setDraftVatRate] = useState('');
  const [draftVisible, setDraftVisible] = useState(true);
  const [draftAdminNotes, setDraftAdminNotes] = useState('');
  const [adjTitle, setAdjTitle] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [reviewRef, setReviewRef] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Payment / InstaPay Settings Modal
  const [showPaymentSettingsModal, setShowPaymentSettingsModal] = useState(false);

  const openPaymentSettingsModal = () => {
    setShowPaymentSettingsModal(true);
  };

  const fetchInvoices = useCallback(async () => {
    setIsLoading(true);
    const res = await api.getInvoices({
      status: statusFilter,
      direction: directionFilter,
      restaurant_id: restaurantFilter,
      q: searchQuery.trim() || undefined,
    });
    if (res.data) {
      setInvoices(res.data.invoices || []);
      setSummary(res.data.summary);
      setRestaurants(res.data.restaurants || []);
      setPlatformFinance(res.data.platform_finance);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setIsLoading(false);
  }, [statusFilter, directionFilter, restaurantFilter, searchQuery, onNotify]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const openDetail = async (inv: VendorInvoiceItem) => {
    setSelectedInvoice(inv);
    setDraftCommRate(String(inv.commission_rate));
    setDraftVatRate(String(inv.vat_rate));
    setDraftVisible(inv.is_visible_to_merchant);
    setDraftAdminNotes(inv.admin_notes || '');
    setReviewRef(inv.payment_reference || '');
    setReviewNotes(inv.admin_notes || '');
    setRejectReason('');
    setIsLoadingDetail(true);
    const res = await api.getInvoiceDetail(inv.id);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      setPlatformFinance(res.data.platform_finance);
    }
    setIsLoadingDetail(false);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsGenerating(true);
    const res = await api.generateInvoices({
      start_date: genStartDate,
      end_date: genEndDate,
      restaurant_id: genRestaurantId === 'ALL' ? null : genRestaurantId,
      commission_rate: genCommRate.trim() !== '' ? genCommRate : null,
      vat_rate: genVatRate.trim() !== '' ? genVatRate : null,
      is_visible_to_merchant: genVisibleToMerchant,
      admin_notes: genNotes,
    });
    setIsGenerating(false);
    if (res.data) {
      onNotify(res.data.message, res.data.created_count > 0 ? 'success' : 'info');
      setShowGenerateModal(false);
      fetchInvoices();
    } else {
      onNotify(res.error || 'تعذر توليد الفواتير', 'error');
    }
  };

  const handleSaveDraftRates = async () => {
    if (!selectedInvoice) return;
    setActionBusy(true);
    const res = await api.updateDraftInvoice(selectedInvoice.id, {
      commission_rate: draftCommRate,
      vat_rate: draftVatRate,
      is_visible_to_merchant: draftVisible,
      admin_notes: draftAdminNotes,
    });
    setActionBusy(false);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      onNotify(res.data.message, 'success');
      fetchInvoices();
    } else {
      onNotify(res.error || 'فشل تحديث المسودة', 'error');
    }
  };

  const handleAddAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice || !adjTitle.trim() || !adjAmount.trim()) return;
    setActionBusy(true);
    const res = await api.addInvoiceAdjustment(selectedInvoice.id, { title: adjTitle.trim(), amount: adjAmount });
    setActionBusy(false);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      setAdjTitle('');
      setAdjAmount('');
      onNotify(res.data.message, 'success');
      fetchInvoices();
    } else {
      onNotify(res.error || 'تعذر إضافة البند', 'error');
    }
  };

  const handleDeleteAdjustment = async (adjId: string) => {
    if (!selectedInvoice) return;
    setActionBusy(true);
    const res = await api.deleteInvoiceAdjustment(selectedInvoice.id, adjId);
    setActionBusy(false);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      onNotify(res.data.message, 'success');
      fetchInvoices();
    } else {
      onNotify(res.error || 'تعذر حذف البند', 'error');
    }
  };

  const handleIssueInvoice = async () => {
    if (!selectedInvoice) return;
    setActionBusy(true);
    const res = await api.issueInvoice(selectedInvoice.id, draftVisible);
    setActionBusy(false);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      onNotify(res.data.message, 'success');
      fetchInvoices();
    } else {
      onNotify(res.error || 'تعذر إصدار الفاتورة', 'error');
    }
  };

  const handleDeleteDraft = async () => {
    if (!selectedInvoice) return;
    setActionBusy(true);
    const res = await api.deleteDraftInvoice(selectedInvoice.id);
    setActionBusy(false);
    if (res.data) {
      onNotify(res.data.message, 'success');
      setSelectedInvoice(null);
      fetchInvoices();
    } else {
      onNotify(res.error || 'تعذر حذف المسودة', 'error');
    }
  };

  const handleReviewPayment = async (action: 'approve' | 'reject') => {
    if (!selectedInvoice) return;
    setActionBusy(true);
    const res = await api.reviewInvoicePayment(selectedInvoice.id, {
      action,
      payment_reference: reviewRef,
      admin_notes: reviewNotes,
      rejection_reason: rejectReason,
    });
    setActionBusy(false);
    if (res.data?.invoice) {
      setSelectedInvoice(res.data.invoice);
      onNotify(res.data.message, 'success');
      fetchInvoices();
    } else {
      onNotify(res.error || 'فشل معالجة الدفع', 'error');
    }
  };

  const exportCsv = (list: VendorInvoiceItem[]) => {
    const headers = [
      'رقم الفاتورة',
      'المتجر',
      'من',
      'إلى',
      'طلبات كاش',
      'مبيعات كاش',
      'طلبات إلكترونية',
      'مبيعات إلكترونية',
      'إجمالي المبيعات',
      'نسبة العمولة %',
      'صافي العمولة',
      'الضريبة %',
      'قيمة الضريبة',
      'خصم المرتجعات',
      'تكلفة مشاوير المرتجعات',
      'تعويض الكوبونات',
      'تسويات يدوية',
      'صافي الفاتورة',
      'الاتجاه',
      'الحالة',
      'المرجع',
    ];
    const rows = list.map((inv) => [
      inv.invoice_number,
      inv.restaurant_name,
      inv.start_date,
      inv.end_date,
      inv.cod_orders_count,
      inv.cod_gross_sales,
      inv.online_orders_count,
      inv.online_gross_sales,
      inv.total_gross_sales,
      inv.commission_rate,
      inv.net_commission,
      inv.vat_rate,
      inv.vat_amount,
      inv.returns_deductions,
      inv.return_logistics_deductions ?? 0,
      inv.platform_coupon_credits,
      inv.adjustments_total,
      inv.net_amount,
      inv.direction_display,
      inv.status_display,
      inv.payment_reference || '-',
    ]);
    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vendor_invoices_${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printInvoice = (inv: VendorInvoiceItem) => {
    const win = window.open('', '_blank', 'width=900,height=950');
    if (!win) {
      onNotify('يرجى السماح بالنوافذ المنبثقة للطباعة', 'info');
      return;
    }
    const ordersHtml = (inv.orders || [])
      .map(
        (o) => `<tr>
          <td>#${escapeHtml(o.order_number)}</td>
          <td>${escapeHtml(o.created_at?.slice(0, 16).replace('T', ' '))}</td>
          <td>${escapeHtml(o.payment_method)}</td>
          <td>${escapeHtml(o.subtotal.toFixed(2))} ${escapeHtml(inv.currency)}</td>
          <td>${escapeHtml(o.discount_amount.toFixed(2))}</td>
        </tr>`
      )
      .join('');
    const adjHtml = (inv.adjustments || [])
      .map(
        (a) => `<tr><td>تسوية: ${escapeHtml(a.title)}</td><td>بند يدوي</td><td>${escapeHtml(a.amount.toFixed(2))}</td></tr>`
      )
      .join('');

    win.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" />
      <title>فاتورة ${escapeHtml(inv.invoice_number)}</title>
      <style>
        body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#0f172a}
        .head{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:14px;margin-bottom:18px}
        h1{color:#D70F64;margin:0 0 6px;font-size:20px}
        .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:18px}
        .box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font-size:12px;line-height:1.7}
        table{width:100%;border-collapse:collapse;margin-bottom:16px;font-size:12px}
        th,td{border:1px solid #e2e8f0;padding:8px;text-align:right}
        th{background:#f1f5f9}
        .tot{background:#fdf2f8;font-weight:bold;font-size:14px}
      </style></head><body>
      <div class="head">
        <div>
          <h1>${escapeHtml(platformFinance?.platform_legal_name || 'ناولني لخدمات التوصيل')}</h1>
          <div>${platformFinance?.platform_tax_number ? `الرقم الضريبي: ${escapeHtml(platformFinance.platform_tax_number)}` : ''}</div>
          <div>الحالة: <strong>${escapeHtml(inv.status_display)}</strong></div>
        </div>
        <div style="text-align:left">
          <div style="font-size:16px;font-weight:bold">#${escapeHtml(inv.invoice_number)}</div>
          <div>الفترة: ${escapeHtml(inv.start_date)} ← ${escapeHtml(inv.end_date)}</div>
        </div>
      </div>
      <div class="grid">
        <div class="box"><strong>المتجر / المطعم:</strong><br/>${escapeHtml(inv.restaurant_name)}<br/>
          ${inv.restaurant_tax_number ? `الرقم الضريبي: ${escapeHtml(inv.restaurant_tax_number)}<br/>` : ''}
          ${inv.restaurant_commercial_register ? `سجل تجاري: ${escapeHtml(inv.restaurant_commercial_register)}` : ''}
        </div>
        <div class="box"><strong>حساب التحصيل للمنصة:</strong><br/>
          ${platformFinance?.platform_instapay_name ? `اسم حساب InstaPay: ${escapeHtml(platformFinance.platform_instapay_name)}<br/>` : ''}
          ${platformFinance?.platform_instapay_phone ? `هاتف التحويل / InstaPay: ${escapeHtml(platformFinance.platform_instapay_phone)}<br/>` : ''}
          ${platformFinance?.platform_instapay_address ? `عنوان InstaPay: ${escapeHtml(platformFinance.platform_instapay_address)}<br/>` : ''}
          ${platformFinance?.platform_bank_name ? `البنك: ${escapeHtml(platformFinance.platform_bank_name)}<br/>` : ''}
          ${platformFinance?.platform_bank_account ? `الحساب/IBAN: ${escapeHtml(platformFinance.platform_bank_account)}` : ''}
        </div>
      </div>
      <table><thead><tr><th>البيان</th><th>تفاصيل</th><th>المبلغ (${escapeHtml(inv.currency)})</th></tr></thead><tbody>
        <tr><td>مبيعات الكاش (COD)</td><td>${inv.cod_orders_count} طلب</td><td>${inv.cod_gross_sales.toFixed(2)}</td></tr>
        <tr><td>المبيعات الإلكترونية (Card/Wallet)</td><td>${inv.online_orders_count} طلب</td><td>+${inv.online_gross_sales.toFixed(2)}</td></tr>
        <tr><td>إجمالي المبيعات</td><td>${inv.orders_count} طلب</td><td><strong>${inv.total_gross_sales.toFixed(2)}</strong></td></tr>
        <tr><td>عمولة المنصة (${inv.commission_rate}%)</td><td>على إجمالي المبيعات</td><td>-${inv.commission_amount.toFixed(2)}</td></tr>
        ${inv.already_deducted_commission > 0 ? `<tr><td>عمولة مخصومة مسبقاً من المحفظة</td><td>منع الازدواج</td><td>+${inv.already_deducted_commission.toFixed(2)}</td></tr>` : ''}
        ${inv.vat_amount > 0 ? `<tr><td>ضريبة القيمة المضافة (${inv.vat_rate}%)</td><td>على صافي العمولة</td><td>-${inv.vat_amount.toFixed(2)}</td></tr>` : ''}
        ${inv.platform_coupon_credits > 0 ? `<tr><td>تعويض كوبونات ممولة من المنصة</td><td>يُضاف للتاجر</td><td>+${inv.platform_coupon_credits.toFixed(2)}</td></tr>` : ''}
        ${inv.returns_deductions > 0 ? `<tr><td>مرتجعات محملة على المتجر</td><td>ORDER RETURN</td><td>-${inv.returns_deductions.toFixed(2)}</td></tr>` : ''}
        ${(inv.return_logistics_deductions ?? 0) > 0 ? `<tr><td>تكلفة مشاوير المرتجعات</td><td>RETURN LOGISTICS</td><td>-${(inv.return_logistics_deductions ?? 0).toFixed(2)}</td></tr>` : ''}
        ${adjHtml}
        <tr class="tot"><td colspan="2">${escapeHtml(inv.direction_display)}</td><td>${inv.net_amount.toFixed(2)} ${escapeHtml(inv.currency)}</td></tr>
      </tbody></table>
      ${ordersHtml ? `<h3>كشف الطلبات (${inv.orders?.length || 0})</h3><table><thead><tr><th>رقم الطلب</th><th>التاريخ</th><th>الدفع</th><th>المبلغ</th><th>الخصم</th></tr></thead><tbody>${ordersHtml}</tbody></table>` : ''}
      <script>window.onload=function(){window.print()}</script></body></html>`);
    win.document.close();
  };

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-slate-500">مسودات داخلية للمراجعة</p>
          <p className="text-xl sm:text-2xl font-black text-slate-900 mt-1">{summary.draft_count}</p>
        </div>
        <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-blue-600">إيصالات بانتظار المراجعة</p>
          <p className="text-xl sm:text-2xl font-black text-blue-700 mt-1">{summary.under_review_count}</p>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-rose-600">مستحق للمنصة على المتاجر</p>
          <p className="text-xl sm:text-2xl font-black text-rose-700 mt-1">{summary.due_from_vendors_total.toFixed(2)} ج.م</p>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
          <p className="text-xs font-bold text-emerald-600">مستحق للمتاجر عند المنصة</p>
          <p className="text-xl sm:text-2xl font-black text-emerald-700 mt-1">{summary.payable_to_vendors_total.toFixed(2)} ج.م</p>
        </div>
      </div>

      {/* Platform Collection / InstaPay Info Bar */}
      <div className="bg-gradient-to-l from-pink-50/80 to-white rounded-2xl border border-pink-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1.5 text-xs min-w-0">
          <div className="font-extrabold text-slate-900 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-primary shrink-0" />
            <span>حساب التحصيل و InstaPay الظاهر للمتاجر عند السداد ({platformFinance?.platform_legal_name || 'المنصة'})</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-700 font-semibold">
            <span className="break-all">
              اسم الحساب: <strong className="text-slate-900">{platformFinance?.platform_instapay_name || 'غير محدد'}</strong>
            </span>
            <span className="break-all">
              رقم الهاتف: <strong className="text-slate-900" dir="ltr">{platformFinance?.platform_instapay_phone || 'غير محدد'}</strong>
            </span>
            <span className="break-all">
              عنوان InstaPay: <strong className="text-primary" dir="ltr">{platformFinance?.platform_instapay_address || 'غير محدد'}</strong>
            </span>
            {platformFinance?.platform_bank_name && (
              <span className="break-words">
                البنك: <strong className="text-slate-900">{platformFinance.platform_bank_name}</strong>
              </span>
            )}
            {platformFinance?.platform_bank_account && (
              <span className="break-all">
                الحساب/IBAN: <strong className="text-slate-900" dir="ltr">{platformFinance.platform_bank_account}</strong>
              </span>
            )}
          </div>
        </div>
        {isOpsManager && (
          <button
            type="button"
            onClick={openPaymentSettingsModal}
            className="shrink-0 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold transition"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>تعديل بيانات InstaPay والتحويل</span>
          </button>
        )}
      </div>

      {/* Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full sm:flex-1 sm:min-w-[240px]">
          <div className="relative w-full sm:flex-1 sm:min-w-[180px] sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم الفاتورة أو المتجر..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
          >
            <option value="ALL">كل الحالات</option>
            <option value="DRAFT">مسودات داخلية</option>
            <option value="ISSUED">صادرة للتاجر</option>
            <option value="UNDER_REVIEW">قيد مراجعة الإيصال</option>
            <option value="PAID">مسددة</option>
          </select>
          <select
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
          >
            <option value="ALL">كل الاتجاهات</option>
            <option value="DUE_FROM_VENDOR">مستحق للمنصة (على المتجر)</option>
            <option value="PAYABLE_TO_VENDOR">مستحق للمتجر</option>
          </select>
          <select
            value={restaurantFilter}
            onChange={(e) => setRestaurantFilter(e.target.value)}
            className="w-full sm:w-auto sm:max-w-[180px] min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
          >
            <option value="ALL">كل المتاجر</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => exportCsv(invoices)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold flex items-center gap-1.5 text-slate-700"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={fetchInvoices}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
            title="تحديث"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowGenerateModal(true)}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>توليد فواتير فترة</span>
          </button>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {isLoading && invoices.length === 0 ? (
          <div className="py-16 flex items-center justify-center text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : invoices.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Receipt className="w-10 h-10 mx-auto opacity-40" />
            <p className="text-sm font-bold">لا توجد فواتير مطابقة للفلتر الحالي</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1020px] text-right text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-extrabold whitespace-nowrap">
                <tr>
                  <th className="py-3 px-4">رقم الفاتورة</th>
                  <th className="py-3 px-3">المتجر</th>
                  <th className="py-3 px-3">الفترة</th>
                  <th className="py-3 px-3">الطلبات</th>
                  <th className="py-3 px-3">مبيعات الكاش</th>
                  <th className="py-3 px-3">إلكتروني</th>
                  <th className="py-3 px-3">صافي العمولة + VAT</th>
                  <th className="py-3 px-3">الصافي النهائي</th>
                  <th className="py-3 px-3">الحالة</th>
                  <th className="py-3 px-4">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => {
                  const badge = STATUS_BADGES[inv.status] || STATUS_BADGES.DRAFT;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-4 font-black text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>#{inv.invoice_number}</span>
                          {!inv.is_visible_to_merchant && (
                            <span title="مخفية عن التاجر (داخلية فقط)">
                              <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-800">{inv.restaurant_name}</td>
                      <td className="py-3 px-3 text-slate-500 font-semibold whitespace-nowrap">
                        {inv.start_date} ← {inv.end_date}
                      </td>
                      <td className="py-3 px-3 font-bold">{inv.orders_count}</td>
                      <td className="py-3 px-3 text-slate-700 font-semibold">{inv.cod_gross_sales.toFixed(2)}</td>
                      <td className="py-3 px-3 text-slate-700 font-semibold">{inv.online_gross_sales.toFixed(2)}</td>
                      <td className="py-3 px-3 text-slate-600 font-semibold">
                        {(inv.net_commission + inv.vat_amount).toFixed(2)} ({inv.commission_rate}%)
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-black ${
                            inv.direction === 'PAYABLE_TO_VENDOR'
                              ? 'text-emerald-600'
                              : inv.direction === 'DUE_FROM_VENDOR'
                              ? 'text-rose-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {inv.net_amount > 0 ? `+${inv.net_amount.toFixed(2)}` : inv.net_amount.toFixed(2)} {inv.currency}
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
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>تفاصيل</span>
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

      {/* Generate Invoices Modal */}
      {showGenerateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleGenerate}
            className="bg-white rounded-3xl max-w-lg w-full max-h-[90dvh] overflow-y-auto border border-slate-200 shadow-2xl p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2 min-w-0">
                <Receipt className="w-5 h-5 text-primary shrink-0" />
                <span className="truncate">توليد مسودات فواتير لفترة مخصصة</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowGenerateModal(false)}
                className="p-1.5 rounded-lg bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">من تاريخ</label>
                <input
                  type="date"
                  required
                  value={genStartDate}
                  onChange={(e) => setGenStartDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  required
                  value={genEndDate}
                  onChange={(e) => setGenEndDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">المتجر المستهدف</label>
              <select
                value={genRestaurantId}
                onChange={(e) => setGenRestaurantId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                <option value="ALL">جميع المتاجر النشطة التي لديها طلبات غير مفوترة</option>
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.commission_rate != null ? `(عمولة خاصة ${r.commission_rate}%)` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نسبة عمولة مخصصة % (اختياري)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={genCommRate}
                  onChange={(e) => setGenCommRate(e.target.value)}
                  placeholder={`افتراضي: ${platformFinance?.platform_commission_percent ?? 15}%`}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ضريبة القيمة المضافة VAT %</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={genVatRate}
                  onChange={(e) => setGenVatRate(e.target.value)}
                  placeholder={`افتراضي: ${platformFinance?.commission_vat_percent ?? 0}%`}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={genVisibleToMerchant}
                onChange={(e) => setGenVisibleToMerchant(e.target.checked)}
              />
              <span>إظهار الفاتورة في لوحة التاجر عند اعتماد إصدارها (اتركه فارغاً لإدارة داخلية فقط)</span>
            </label>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات داخلية</label>
              <textarea
                rows={2}
                value={genNotes}
                onChange={(e) => setGenNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                placeholder="ملاحظات المحاسب / المشرف..."
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowGenerateModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isGenerating}
                className="px-5 py-2 rounded-xl bg-primary text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
              >
                {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>توليد المسودات</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Invoice Detail Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92dvh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-slate-900 break-words">
                  فاتورة #{selectedInvoice.invoice_number} — {selectedInvoice.restaurant_name}
                </h3>
                <p className="text-xs text-slate-500 font-semibold">
                  الفترة: {selectedInvoice.start_date} ← {selectedInvoice.end_date} • {selectedInvoice.status_display}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => printInvoice(selectedInvoice)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="p-2 rounded-xl bg-slate-100 text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
              {isLoadingDetail && (
                <div className="flex items-center gap-2 text-slate-500 font-bold">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>جاري تحميل تفاصيل الطلبات...</span>
                </div>
              )}

              {/* Accounting Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">مبيعات الكاش ({selectedInvoice.cod_orders_count})</div>
                  <div className="text-sm font-black text-slate-900 mt-1">
                    {selectedInvoice.cod_gross_sales.toFixed(2)} {selectedInvoice.currency}
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">مبيعات أونلاين ({selectedInvoice.online_orders_count})</div>
                  <div className="text-sm font-black text-emerald-700 mt-1">
                    +{selectedInvoice.online_gross_sales.toFixed(2)} {selectedInvoice.currency}
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div className="text-slate-500 font-semibold">
                    صافي العمولة ({selectedInvoice.commission_rate}%) + VAT ({selectedInvoice.vat_rate}%)
                  </div>
                  <div className="text-sm font-black text-rose-700 mt-1">
                    -{(selectedInvoice.net_commission + selectedInvoice.vat_amount).toFixed(2)} {selectedInvoice.currency}
                  </div>
                </div>
                <div className="bg-pink-50 rounded-xl p-3 border border-pink-200">
                  <div className="text-pink-700 font-bold">{selectedInvoice.direction_display}</div>
                  <div className="text-base font-black text-primary mt-1">
                    {selectedInvoice.net_amount.toFixed(2)} {selectedInvoice.currency}
                  </div>
                </div>
              </div>

              {((selectedInvoice.returns_deductions ?? 0) > 0 || (selectedInvoice.return_logistics_deductions ?? 0) > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {selectedInvoice.returns_deductions > 0 && (
                    <div className="bg-orange-50 rounded-xl p-3 border border-orange-200 flex items-center justify-between">
                      <span className="font-bold text-orange-800">مرتجعات محملة على المتجر</span>
                      <span className="font-black text-rose-700">
                        -{selectedInvoice.returns_deductions.toFixed(2)} {selectedInvoice.currency}
                      </span>
                    </div>
                  )}
                  {(selectedInvoice.return_logistics_deductions ?? 0) > 0 && (
                    <div className="bg-orange-50 rounded-xl p-3 border border-orange-200 flex items-center justify-between">
                      <span className="font-bold text-orange-800">تكلفة مشاوير المرتجعات (لوجستيات)</span>
                      <span className="font-black text-rose-700">
                        -{(selectedInvoice.return_logistics_deductions ?? 0).toFixed(2)} {selectedInvoice.currency}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Draft Editor */}
              {selectedInvoice.status === 'DRAFT' && (
                <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-4">
                  <div className="font-black text-amber-900 text-sm">تخصيص المسودة (مرئي للإدارة فقط حتى الإصدار)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold mb-1">نسبة العمولة %</label>
                      <input
                        type="number"
                        step="0.01"
                        value={draftCommRate}
                        onChange={(e) => setDraftCommRate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">الضريبة VAT %</label>
                      <input
                        type="number"
                        step="0.01"
                        value={draftVatRate}
                        onChange={(e) => setDraftVatRate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white font-bold"
                      />
                    </div>
                    <label className="flex items-center gap-2 font-bold pt-5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftVisible}
                        onChange={(e) => setDraftVisible(e.target.checked)}
                      />
                      <span>إظهارها للتاجر عند الإصدار</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={draftAdminNotes}
                      onChange={(e) => setDraftAdminNotes(e.target.value)}
                      placeholder="ملاحظات الإدارة..."
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-amber-200 bg-white"
                    />
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleSaveDraftRates}
                      className="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold"
                    >
                      حفظ وإعادة الحساب
                    </button>
                  </div>

                  {/* Adjustments */}
                  <div className="border-t border-amber-200 pt-3 space-y-2">
                    <div className="font-bold text-slate-800">بنود تسوية / خصومات أو مكافآت يدوية</div>
                    {selectedInvoice.adjustments.map((adj) => (
                      <div key={adj.id} className="flex items-center justify-between bg-white px-3 py-2 rounded-xl border border-amber-100">
                        <span className="font-bold">{adj.title}</span>
                        <div className="flex items-center gap-3">
                          <span className={adj.amount >= 0 ? 'text-emerald-600 font-black' : 'text-rose-600 font-black'}>
                            {adj.amount >= 0 ? `+${adj.amount.toFixed(2)}` : adj.amount.toFixed(2)} {selectedInvoice.currency}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteAdjustment(adj.id)}
                            className="text-rose-500 hover:text-rose-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <form onSubmit={handleAddAdjustment} className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={adjTitle}
                        onChange={(e) => setAdjTitle(e.target.value)}
                        placeholder="البيان (مثال: تعويض تأخير أو خصم)"
                        className="w-full sm:flex-1 sm:min-w-[180px] px-3 py-2 rounded-xl border border-amber-200 bg-white"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={adjAmount}
                        onChange={(e) => setAdjAmount(e.target.value)}
                        placeholder="المبلغ (+/-)"
                        className="flex-1 sm:flex-initial sm:w-32 px-3 py-2 rounded-xl border border-amber-200 bg-white font-bold"
                      />
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold"
                      >
                        + إضافة بند
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* Payment Proof / Review Box */}
              {(selectedInvoice.status === 'UNDER_REVIEW' || selectedInvoice.status === 'ISSUED' || selectedInvoice.status === 'PAID') && (
                <div className="bg-blue-50/60 border border-blue-200 rounded-2xl p-4 space-y-3">
                  <div className="font-black text-blue-900 text-sm flex items-center gap-2">
                    <FileText className="w-4 h-4" />
                    <span>بيانات التحويل وإيصال السداد</span>
                  </div>
                  {selectedInvoice.payment_reference && (
                    <div>
                      الرقم المرجعي: <strong>{selectedInvoice.payment_reference}</strong> ({selectedInvoice.payment_method_display || selectedInvoice.payment_method_used})
                    </div>
                  )}
                  {selectedInvoice.merchant_notes && (
                    <div className="text-slate-700">ملاحظة المتجر: {selectedInvoice.merchant_notes}</div>
                  )}
                  {selectedInvoice.rejection_reason && (
                    <div className="text-rose-700 font-bold flex items-center gap-1">
                      <AlertCircle className="w-4 h-4" /> سبب الرفض السابق: {selectedInvoice.rejection_reason}
                    </div>
                  )}
                  {selectedInvoice.payment_receipt_url && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <img
                        src={selectedInvoice.payment_receipt_url}
                        alt="إيصال السداد"
                        className="max-w-full max-h-40 rounded-xl border border-blue-200 object-contain bg-white"
                      />
                      <a
                        href={selectedInvoice.payment_receipt_url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-white border border-blue-200 text-blue-700 font-bold inline-flex items-center justify-center gap-1 shrink-0 w-full sm:w-auto"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح الإيصال كاملاً</span>
                      </a>
                    </div>
                  )}

                  {selectedInvoice.status !== 'PAID' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-blue-200">
                      <input
                        type="text"
                        value={reviewRef}
                        onChange={(e) => setReviewRef(e.target.value)}
                        placeholder="الرقم المرجعي للتحويل (عند الاعتماد)..."
                        className="px-3 py-2 rounded-xl border border-blue-200 bg-white"
                      />
                      <input
                        type="text"
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="ملاحظة المحاسب..."
                        className="px-3 py-2 rounded-xl border border-blue-200 bg-white"
                      />
                      {selectedInvoice.status === 'UNDER_REVIEW' && (
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="سبب الرفض (إن وجد)..."
                          className="sm:col-span-2 px-3 py-2 rounded-xl border border-rose-200 bg-white"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Orders Table */}
              {selectedInvoice.orders && selectedInvoice.orders.length > 0 && (
                <div>
                  <h4 className="font-black text-slate-800 mb-2">الطلبات المشمولة في الفاتورة ({selectedInvoice.orders.length})</h4>
                  <div className="border border-slate-200 rounded-xl max-h-56 overflow-auto">
                    <table className="w-full min-w-[520px] text-right text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold whitespace-nowrap">
                        <tr>
                          <th className="py-2 px-3">رقم الطلب</th>
                          <th className="py-2 px-3">الدفع</th>
                          <th className="py-2 px-3">قيمة المنتجات</th>
                          <th className="py-2 px-3">الخصم</th>
                          <th className="py-2 px-3">مخصومة من المحفظة؟</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedInvoice.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="py-2 px-3 font-bold">#{o.order_number}</td>
                            <td className="py-2 px-3">{o.payment_method}</td>
                            <td className="py-2 px-3 font-bold">{o.subtotal.toFixed(2)} {selectedInvoice.currency}</td>
                            <td className="py-2 px-3">{o.discount_amount.toFixed(2)}</td>
                            <td className="py-2 px-3">{o.is_commission_deducted ? 'نعم' : 'لا'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="px-4 sm:px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
              {selectedInvoice.status === 'DRAFT' ? (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleDeleteDraft}
                    className="px-4 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>حذف المسودة</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleIssueInvoice}
                    className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold flex items-center gap-1.5"
                  >
                    <Send className="w-4 h-4" />
                    <span>اعتماد وإصدار الفاتورة {draftVisible ? 'وإرسال إشعار للتاجر' : '(داخلية)'}</span>
                  </button>
                </>
              ) : selectedInvoice.status === 'UNDER_REVIEW' ? (
                <>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReviewPayment('reject')}
                    className="px-4 py-2 rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>رفض الإيصال وإعادته للتاجر</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReviewPayment('approve')}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>اعتماد الإيصال وتأكيد السداد</span>
                  </button>
                </>
              ) : selectedInvoice.status === 'ISSUED' ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleReviewPayment('approve')}
                  className="mr-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تأكيد تمام التحويل / السداد (PAID)</span>
                </button>
              ) : (
                <div className="mr-auto text-emerald-700 font-black flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>مكتملة ومسددة بتاريخ {selectedInvoice.paid_at?.slice(0, 10) || '-'}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <PaymentSettingsModal
        isOpen={showPaymentSettingsModal}
        initialFinance={platformFinance}
        onClose={() => setShowPaymentSettingsModal(false)}
        onSaved={(updated, message) => {
          setPlatformFinance(updated);
          onNotify(message, 'success');
        }}
        onError={(err) => onNotify(err, 'error')}
      />
    </div>
  );
};
