import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  DollarSign,
  User,
  Clock,
  ShieldCheck,
  FileText,
  X,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import type { PendingApprovalItem } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { formatEGP, formatDateEG } from '../utils/format';

interface PendingApprovalsProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
  onRefreshBadge?: () => void;
}

export function PendingApprovals({ onNotify, onRefreshBadge }: PendingApprovalsProps) {
  const [approvals, setApprovals] = useState<PendingApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Confirm Approve Modal
  const [confirmingItem, setConfirmingItem] = useState<PendingApprovalItem | null>(null);

  // Rejection Modal
  const [rejectingItem, setRejectingItem] = useState<PendingApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadApprovals = async () => {
    setLoading(true);
    setError(null);
    const res = await api.getPendingApprovals();
    if (res.data) {
      setApprovals(res.data.pending_approvals || []);
      onRefreshBadge?.();
    } else {
      const msg = res.error || 'تعذر تحميل طلبات الاعتماد المعلقة';
      setError(msg);
      onNotify?.(msg, 'error');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadApprovals();
  }, []);

  const handleConfirmApprove = async () => {
    if (!confirmingItem) return;
    const item = confirmingItem;
    setProcessingId(item.id);
    const res = await api.reviewPendingApproval(item.id, 'approve');
    setProcessingId(null);

    if (res.data) {
      onNotify?.(res.data.message || 'تم اعتماد التسوية بنجاح', 'success');
      setApprovals((prev) => prev.filter((a) => a.id !== item.id));
      setConfirmingItem(null);
      onRefreshBadge?.();
    } else {
      onNotify?.(res.error || 'فشل اعتماد التسوية', 'error');
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingItem) return;

    setProcessingId(rejectingItem.id);
    const res = await api.reviewPendingApproval(rejectingItem.id, 'reject', rejectReason);
    setProcessingId(null);

    if (res.data) {
      onNotify?.(res.data.message || 'تم رفض التسوية', 'info');
      setApprovals((prev) => prev.filter((a) => a.id !== rejectingItem.id));
      setRejectingItem(null);
      setRejectReason('');
      onRefreshBadge?.();
    } else {
      onNotify?.(res.error || 'فشل رفض التسوية', 'error');
    }
  };

  const totalPendingAmount = approvals.reduce((acc, curr) => acc + curr.amount, 0);

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center text-white shadow-md shadow-primary/20 shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>صندوق الموافقات المعلقة</span>
              {approvals.length > 0 && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500 text-white font-bold shrink-0">
                  {approvals.length} معلقة
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              تسويات الكاش التي تتجاوز السقف التشغيلي للمشرف وتتطلب موافقة مدير العمليات
            </p>
          </div>
        </div>

        <button
          onClick={() => loadApprovals()}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium transition-colors cursor-pointer shrink-0 w-full sm:w-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الطلبات</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-amber-800 block mb-1">
              عدد الطلبات بانتظار الاعتماد
            </span>
            <span className="text-3xl font-extrabold text-amber-900">
              {approvals.length}
            </span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-600">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-emerald-50/60 border border-emerald-200 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-emerald-800 block mb-1">
              إجمالي المبالغ المعلقة للتوريد
            </span>
            <span className="text-3xl font-extrabold text-emerald-900">
              {formatEGP(totalPendingAmount)}
            </span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Approvals List */}
      {loading ? (
        <div className="py-20 text-center">
          <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
          <p className="text-slate-500 text-sm">جاري مراجعة الطلبات المعلقة...</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-700">{error}</p>
          <button
            onClick={() => loadApprovals()}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark transition"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : approvals.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <ShieldCheck className="w-14 h-14 text-emerald-500 mx-auto mb-3 opacity-80" />
          <h3 className="text-lg font-bold text-slate-800">
            جميع التسويات النقدية معتمدة ومحدثة
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            لا توجد أي سندات توريد معلقة تنتظر موافقة مدير العمليات حالياً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {approvals.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-amber-200 p-5 shadow-sm hover:shadow-md transition-shadow space-y-4"
            >
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 font-bold text-sm shrink-0">
                    {item.driver_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 text-sm truncate">
                      {item.driver_name}
                    </h3>
                    {item.driver_phone && (
                      <p className="text-xs text-slate-500 font-mono" dir="ltr">
                        {item.driver_phone}
                      </p>
                    )}
                  </div>
                </div>

                <div className="sm:text-left font-mono text-xs text-slate-400 shrink-0">
                  {formatDateEG(item.created_at)}
                </div>
              </div>

              {/* Amount Breakdown */}
              <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-slate-500 block mb-0.5">
                    المبلغ المطلوب توريده
                  </span>
                  <span className="text-xl sm:text-2xl font-black text-amber-600">
                    {formatEGP(item.amount)}
                  </span>
                </div>

                <div className="sm:text-left text-xs space-y-1">
                  <div className="text-slate-500">
                    الرصيد الحالي: <span className="font-bold text-slate-900">{formatEGP(item.balance_before)}</span>
                  </div>
                  <div className="text-emerald-600 font-bold">
                    الرصيد بعد التوريد: {formatEGP(item.balance_after)}
                  </div>
                </div>
              </div>

              {/* Submitter & Notes */}
              <div className="text-xs space-y-1 text-slate-600">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-primary" />
                  <span>المشرف مقدم الطلب: </span>
                  <span className="font-bold text-slate-800">{item.supervisor_name}</span>
                </div>
                {item.notes && (
                  <div className="flex items-start gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>ملاحظات: {item.notes}</span>
                  </div>
                )}
                {item.receipt_screenshot_url && normalizeMediaUrl(item.receipt_screenshot_url) && (
                  <a
                    href={normalizeMediaUrl(item.receipt_screenshot_url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block mt-2 rounded-xl overflow-hidden border border-slate-200 hover:opacity-90 transition"
                  >
                    <img
                      src={normalizeMediaUrl(item.receipt_screenshot_url)}
                      alt="إيصال التوريد"
                      loading="lazy"
                      decoding="async"
                      className="w-full max-h-40 object-cover"
                    />
                  </a>
                )}
              </div>

              {/* Decision Buttons */}
              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  onClick={() => setConfirmingItem(item)}
                  disabled={processingId === item.id}
                  className="flex-1 min-w-[160px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>اعتماد التوريد فوراً</span>
                </button>

                <button
                  onClick={() => {
                    setRejectingItem(item);
                    setRejectReason('');
                  }}
                  disabled={processingId === item.id}
                  className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4 inline mr-1" />
                  <span>رفض</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reject Modal */}
      {rejectingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-600" />
                <span>رفض سند التوريد</span>
              </h3>
              <button
                onClick={() => setRejectingItem(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              أنت على وشك رفض سند التوريد بمبلغ <span className="font-bold text-rose-600">{formatEGP(rejectingItem.amount)}</span> للكابتن ({rejectingItem.driver_name}). يرجى ذكر سبب الرفض لتسجيله في النظام:
            </p>

            <form onSubmit={handleRejectSubmit} className="space-y-4">
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="مثال: المبلغ غير مطابق للحوالة البنكية / خطأ في رقم السند..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
              />

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingItem(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-medium"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={processingId === rejectingItem.id}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 transition-all cursor-pointer"
                >
                  تأكيد الرفض
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmingItem)}
        title="اعتماد سند التوريد النقدي"
        description={
          confirmingItem
            ? `هل أنت متأكد من اعتماد توريد مبلغ ${formatEGP(confirmingItem.amount)} من الكابتن (${confirmingItem.driver_name})؟ سيتم خصم المبلغ من عهدة الكابتن فوراً.`
            : ''
        }
        confirmLabel="اعتماد التوريد"
        variant="success"
        isLoading={Boolean(confirmingItem && processingId === confirmingItem.id)}
        onConfirm={handleConfirmApprove}
        onCancel={() => !processingId && setConfirmingItem(null)}
      />
    </div>
  );
}
