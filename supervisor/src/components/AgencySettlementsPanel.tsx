import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  Landmark,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { api, type AgencySettlementRecord } from '../api/client';

interface Props {
  canSettle: boolean;
  agencyIdFilter?: string;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onOpenAgency?: (agencyId: string) => void;
  onMutated?: () => void;
}

const fmtEGP = (val: number) => `${Number(val || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

export const AgencySettlementsPanel: React.FC<Props> = ({
  canSettle,
  agencyIdFilter,
  onNotify,
  onOpenAgency,
  onMutated,
}) => {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<AgencySettlementRecord[]>([]);
  const [kpis, setKpis] = useState({
    pending_review_count: 0,
    pending_withdrawals_count: 0,
    pending_withdrawals_total: 0,
    pending_cod_reviews_count: 0,
    pending_cod_reviews_total: 0,
    issued_count: 0,
    issued_total: 0,
    paid_count: 0,
    paid_payout_total: 0,
    paid_cod_total: 0,
  });

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [directionFilter, setDirectionFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Approve modal state
  const [approveTarget, setApproveTarget] = useState<AgencySettlementRecord | null>(null);
  const [approveMethod, setApproveMethod] = useState<'INSTAPAY' | 'BANK_TRANSFER' | 'CASH'>('INSTAPAY');
  const [approveRef, setApproveRef] = useState('');
  const [approveFile, setApproveFile] = useState<File | null>(null);
  const [approveNotes, setApproveNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Reject modal state
  const [rejectTarget, setRejectTarget] = useState<AgencySettlementRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Lightbox
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadSettlements = useCallback(async () => {
    setLoading(true);
    const res = await api.getAllAgencySettlements({
      status: statusFilter,
      direction: directionFilter,
      agency_id: agencyIdFilter,
      search,
    });
    if (res.data) {
      setRows(res.data.settlements || []);
      if (res.data.kpis) setKpis(res.data.kpis);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
    setLoading(false);
  }, [statusFilter, directionFilter, agencyIdFilter, search, onNotify]);

  useEffect(() => {
    void loadSettlements();
  }, [loadSettlements]);

  const openApproveModal = (row: AgencySettlementRecord) => {
    const defaultPm =
      row.payment_method_used === 'BANK_TRANSFER'
        ? 'BANK_TRANSFER'
        : row.payment_method_used === 'CASH'
          ? 'CASH'
          : 'INSTAPAY';
    setApproveMethod(defaultPm);
    setApproveRef(row.payment_reference || '');
    setApproveFile(null);
    setApproveNotes('');
    setApproveTarget(row);
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;

    const needsProof =
      (approveMethod === 'INSTAPAY' || approveMethod === 'BANK_TRANSFER') &&
      !approveFile &&
      !approveRef.trim() &&
      !approveTarget.payment_receipt_url;

    if (needsProof) {
      onNotify('في حالة إنستاباي أو التحويل البنكي، يجب رفع صورة الإيصال أو إدخال الرقم المرجعي للتحويل.', 'error');
      return;
    }

    const fd = new FormData();
    fd.append('action', 'approve');
    fd.append('payment_method_used', approveMethod);
    if (approveRef.trim()) fd.append('payment_reference', approveRef.trim());
    if (approveFile) fd.append('payment_receipt', approveFile);
    if (approveNotes.trim()) fd.append('notes', approveNotes.trim());

    setSubmittingReview(true);
    const res = await api.reviewAgencySettlement(approveTarget.id, fd);
    setSubmittingReview(false);
    if (res.error) {
      onNotify(res.error, 'error');
      return;
    }
    onNotify(res.data?.message || 'تم اعتماد الفاتورة بنجاح', 'success');
    setApproveTarget(null);
    await loadSettlements();
    onMutated?.();
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      onNotify('يرجى كتابة سبب الرفض ليظهر لمدير المكتب.', 'error');
      return;
    }
    setSubmittingReview(true);
    const res = await api.reviewAgencySettlement(rejectTarget.id, {
      action: 'reject',
      reason: rejectReason.trim(),
    });
    setSubmittingReview(false);
    if (res.error) {
      onNotify(res.error, 'error');
      return;
    }
    onNotify(res.data?.message || 'تم رفض الطلب', 'info');
    setRejectTarget(null);
    setRejectReason('');
    await loadSettlements();
    onMutated?.();
  };

  const copyText = (val: string, label: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    onNotify(`تم نسخ ${label}`, 'success');
  };

  return (
    <div className="space-y-4" dir="rtl">
      {!canSettle && (
        <div className="px-4 py-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>عرض للقراءة فقط — اعتماد أو رفض طلبات سحب المكاتب وإيصالات التسوية متاح للأدمن ومدير العمليات فقط.</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-xs">
          <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
            <ArrowDownCircle className="w-3.5 h-3.5" /> طلبات سحب مكاتب (للمراجعة)
          </span>
          <p className="text-xl font-black text-emerald-700 mt-1">{fmtEGP(kpis.pending_withdrawals_total)}</p>
          <span className="text-[10px] font-bold text-slate-500">{kpis.pending_withdrawals_count} طلب بانتظار التحويل</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-xs">
          <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
            <ArrowUpCircle className="w-3.5 h-3.5" /> إيصالات توريد COD (للمراجعة)
          </span>
          <p className="text-xl font-black text-amber-700 mt-1">{fmtEGP(kpis.pending_cod_reviews_total)}</p>
          <span className="text-[10px] font-bold text-slate-500">{kpis.pending_cod_reviews_count} إيصال بانتظار التأكيد</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500">فواتير صادرة بانتظار السداد</span>
          <p className="text-xl font-black text-indigo-700 mt-1">{fmtEGP(kpis.issued_total)}</p>
          <span className="text-[10px] font-bold text-slate-500">{kpis.issued_count} فاتورة مفتوحة</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500">تسويات مكتملة ومدفوعة</span>
          <p className="text-xl font-black text-slate-900 mt-1">{kpis.paid_count} فاتورة</p>
          <span className="text-[10px] font-bold text-emerald-600">إجمالي أجر المكاتب: {fmtEGP(kpis.paid_payout_total)}</span>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
          {(
            [
              { id: 'ALL', label: 'كل الحالات' },
              { id: 'UNDER_REVIEW', label: `قيد المراجعة (${kpis.pending_review_count})` },
              { id: 'ISSUED', label: `صادرة (${kpis.issued_count})` },
              { id: 'PAID', label: `مدفوعة (${kpis.paid_count})` },
              { id: 'REJECTED', label: 'مرفوضة' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl border cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}

          <span className="mx-1 text-slate-300">|</span>

          {(
            [
              { id: 'ALL', label: 'كل الاتجاهات' },
              { id: 'PAYABLE_TO_AGENCY', label: 'طلبات سحب للمكاتب' },
              { id: 'DUE_FROM_AGENCY', label: 'توريد عهدة للمنصة' },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDirectionFilter(d.id)}
              className={`px-3 py-1.5 rounded-xl border cursor-pointer ${
                directionFilter === d.id
                  ? 'bg-primary text-white border-primary'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم الفاتورة، المكتب، أو المرجع..."
              className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold focus:outline-none focus:border-primary"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadSettlements()}
            className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Invoices & Withdrawal Requests Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <FileText className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="text-xs font-black text-slate-500">لا توجد فواتير تسوية أو طلبات سحب مطابقة للفلتر.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4">الفاتورة والمكتب</th>
                  <th className="py-3 px-4">النوع والاتجاه</th>
                  <th className="py-3 px-4">تفاصيل الدفعة</th>
                  <th className="py-3 px-4">الصافي</th>
                  <th className="py-3 px-4">حساب التحويل والإيصال</th>
                  <th className="py-3 px-4">الحالة والإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const isPayable = row.direction === 'PAYABLE_TO_AGENCY';
                  const isDue = row.direction === 'DUE_FROM_AGENCY';
                  const isOpen = ['UNDER_REVIEW', 'ISSUED', 'PENDING'].includes(row.status);

                  return (
                    <tr key={row.id} className="align-top hover:bg-slate-50/60">
                      <td className="py-3.5 px-4 space-y-1">
                        <div className="font-mono font-black text-slate-900">{row.invoice_number}</div>
                        <button
                          type="button"
                          onClick={() => onOpenAgency?.(row.agency_id)}
                          className="inline-flex items-center gap-1 font-black text-primary hover:underline cursor-pointer"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>{row.agency_name}</span>
                        </button>
                        <div className="text-[10px] text-slate-400">
                          {row.period_label} • {row.created_at ? new Date(row.created_at).toLocaleDateString('ar-EG') : ''}
                        </div>
                        {row.rejection_reason && (
                          <div className="mt-1 px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-[10px] font-bold text-rose-700 flex items-start gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{row.rejection_reason}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                            isPayable
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : isDue
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isPayable ? 'سحب مستحقات للمكتب' : isDue ? 'توريد عهدة للمنصة' : 'متعادل'}
                        </span>
                        <div className="text-[10px] text-slate-400 font-bold">
                          {row.initiated_by_agency ? 'مرفوع من بوابة المكتب' : 'صادر من الإدارة'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 space-y-0.5 text-[11px]">
                        <div className="font-bold text-slate-700">{row.trips_count} رحلة مكتملة</div>
                        <div className="text-amber-700 font-bold">COD: {fmtEGP(row.cod_collected)}</div>
                        <div className="text-emerald-700 font-bold">أجر المكتب: {fmtEGP(row.payout_due)}</div>
                        {row.adjustments !== 0 && (
                          <div className="text-slate-500">تعديلات: {fmtEGP(row.adjustments)}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div
                          className={`text-sm font-black ${
                            isPayable ? 'text-emerald-700' : isDue ? 'text-amber-700' : 'text-slate-700'
                          }`}
                        >
                          {fmtEGP(row.abs_net_amount)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold">
                          {isPayable ? 'يُحوَّل للمكتب' : isDue ? 'يُورَّد للمنصة' : 'صفر'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 space-y-1 text-[11px]">
                        {row.payment_method_display && (
                          <div className="font-bold text-slate-800">{row.payment_method_display}</div>
                        )}
                        {row.agency_payout_account && isPayable && (
                          <div className="flex items-center gap-1 text-indigo-700 font-bold">
                            <Landmark className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[180px]" title={row.agency_payout_account}>
                              {row.agency_payout_account}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(row.agency_payout_account || '', 'حساب المكتب')}
                              className="p-0.5 hover:bg-indigo-100 rounded cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                        {row.payment_reference && (
                          <div className="font-mono text-[10px] text-slate-500">مرجع: {row.payment_reference}</div>
                        )}
                        {row.payment_receipt_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewUrl(row.payment_receipt_url || null)}
                            className="inline-flex items-center gap-1 text-[11px] font-black text-primary hover:underline cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" /> عرض الإيصال
                          </button>
                        )}
                      </td>

                      <td className="py-3.5 px-4 space-y-2">
                        {row.status === 'PAID' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-black">
                              <CheckCircle2 className="w-3 h-3" /> تمت التسوية
                            </span>
                            {row.reviewed_by_name && (
                              <div className="text-[10px] text-slate-400 mt-0.5">بواسطة: {row.reviewed_by_name}</div>
                            )}
                          </div>
                        ) : row.status === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-black">
                            <XCircle className="w-3 h-3" /> مرفوضة
                          </span>
                        ) : (
                          <>
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                                row.status === 'UNDER_REVIEW'
                                  ? 'bg-indigo-50 text-indigo-700'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              <Clock className="w-3 h-3" /> {row.status_display}
                            </span>

                            {canSettle && isOpen && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => openApproveModal(row)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black cursor-pointer"
                                >
                                  {isPayable ? 'تأكيد التحويل ورفع الإيصال' : 'اعتماد وتصفية'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectReason('');
                                    setRejectTarget(row);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[10px] font-black cursor-pointer"
                                >
                                  رفض
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Approve / Transfer Proof Modal */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmApprove}
            className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-200"
            dir="rtl"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm text-slate-900">
                  {approveTarget.direction === 'PAYABLE_TO_AGENCY'
                    ? 'تأكيد تحويل مستحقات المكتب ورفع الإيصال'
                    : 'اعتماد إيصال توريد العهدة وتصفية الرحلات'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {approveTarget.invoice_number} • {approveTarget.agency_name} ({approveTarget.trips_count} رحلة)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">المبلغ الصافي:</span>
                  <strong className="text-base text-slate-900">{fmtEGP(approveTarget.abs_net_amount)}</strong>
                </div>
                {approveTarget.direction === 'PAYABLE_TO_AGENCY' && approveTarget.agency_payout_account && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                    <span className="text-indigo-700 font-bold">حساب استلام المكتب:</span>
                    <div className="flex items-center gap-1.5 font-mono font-black text-slate-900">
                      <span>{approveTarget.agency_payout_account}</span>
                      <button
                        type="button"
                        onClick={() => copyText(approveTarget.agency_payout_account || '', 'حساب المكتب')}
                        className="p-1 rounded bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="font-black text-slate-700 block">طريقة التحويل / السداد</label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'INSTAPAY', label: 'إنستاباي' },
                      { id: 'BANK_TRANSFER', label: 'تحويل بنكي' },
                      { id: 'CASH', label: 'نقدي (كاش)' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setApproveMethod(m.id)}
                      className={`py-2 px-3 rounded-xl border text-xs font-black cursor-pointer ${
                        approveMethod === m.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-black text-slate-700 block">
                  الرقم المرجعي للتحويل{' '}
                  {approveMethod !== 'CASH' && !approveTarget.payment_receipt_url ? '(إجباري أو صورة الإيصال)' : '(اختياري)'}
                </label>
                <input
                  value={approveRef}
                  onChange={(e) => setApproveRef(e.target.value)}
                  placeholder="أدخل الرقم المرجعي للتحويل"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-black text-slate-700 block">
                  صورة إيصال التحويل{' '}
                  {approveMethod !== 'CASH' && !approveTarget.payment_receipt_url ? '(إجباري أو الرقم المرجعي)' : '(اختياري)'}
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setApproveFile(e.target.files?.[0] || null)}
                  className="w-full px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-slate-50"
                />
                {approveTarget.payment_receipt_url && !approveFile && (
                  <p className="text-[11px] text-emerald-700 font-bold">مرفق بالفعل إيصال من المكتب (يمكنك رفعه مجدداً لاستبداله).</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="font-black text-slate-700 block">ملاحظات الاعتماد (اختياري)</label>
                <textarea
                  rows={2}
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApproveTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {submittingReview ? 'جاري الاعتماد...' : 'تأكيد الاعتماد وإغلاق الفاتورة'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-200"
            dir="rtl"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-sm text-rose-700">رفض فاتورة التسوية ({rejectTarget.invoice_number})</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600">
                {rejectTarget.initiated_by_agency
                  ? 'سيتم رفض الطلب وإعادة الرحلات المرتبطة به إلى الرصيد غير المسوّى ليتمكن المكتب من إعادة الرفع.'
                  : 'سيتم رفض الإيصال وإعادة الفاتورة لحالة بانتظار السداد ليتمكن المكتب من رفع إيصال صحيح.'}
              </p>
              <div>
                <label className="font-black text-slate-700 block mb-1">سبب الرفض (يظهر لمدير المكتب) *</label>
                <textarea
                  required
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="مثال: صورة الإيصال غير واضحة أو المبلغ غير مطابق..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {submittingReview ? 'جاري التنفيذ...' : 'تأكيد الرفض'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Receipt Preview Lightbox */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="font-black text-xs text-slate-900">صورة إيصال التحويل</span>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex justify-center max-h-[75vh] overflow-auto">
              <img src={previewUrl} alt="إيصال التحويل" className="max-w-full rounded-xl shadow" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
