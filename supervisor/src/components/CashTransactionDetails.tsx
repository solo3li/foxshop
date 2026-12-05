import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  XCircle,
  Clock,
  Phone,
  FileText,
  Image as ImageIcon,
  ArrowDownLeft,
  ArrowUpRight,
  ZoomIn,
  X,
  UserCheck,
  Hash,
} from 'lucide-react';
import type { SettlementRecord, PayoutRequestRecord } from '../types';

export type CashDetailItem =
  | { kind: 'settlement'; record: SettlementRecord }
  | { kind: 'payout'; record: PayoutRequestRecord };

interface CashTransactionDetailsProps {
  item: CashDetailItem;
  onBack: () => void;
  onDecideSettlement?: (
    settlementId: string,
    action: 'approve' | 'reject',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onDecidePayout?: (
    payoutId: string,
    action: 'approve' | 'reject',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
}

export const CashTransactionDetails: React.FC<CashTransactionDetailsProps> = ({
  item,
  onBack,
  onDecideSettlement,
  onDecidePayout,
}) => {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  const isSettlement = item.kind === 'settlement';
  const rec = item.record;
  const status = rec.status || 'APPROVED';
  const isPending = isSettlement ? status === 'PENDING_APPROVAL' : status === 'PENDING';
  const isApproved = status === 'APPROVED';

  const handleAction = async (action: 'approve' | 'reject') => {
    setIsSubmitting(true);
    setFeedback(null);

    let res: { success: boolean; message: string } = {
      success: false,
      message: 'إجراء غير متاح',
    };

    if (isSettlement && onDecideSettlement) {
      res = await onDecideSettlement(rec.id, action, reason);
    } else if (!isSettlement && onDecidePayout) {
      res = await onDecidePayout(rec.id, action, reason);
    }

    setIsSubmitting(false);

    if (res.success) {
      setFeedback({ text: res.message, type: 'success' });
      setTimeout(() => {
        onBack();
      }, 900);
    } else {
      setFeedback({ text: res.message, type: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة إلى إدارة الكاش</span>
          </button>

          <div className="h-6 w-px bg-slate-200 hidden sm:block" />

          <div className="flex items-center gap-2">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                isSettlement
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                  : 'bg-indigo-50 text-indigo-600 border-indigo-200'
              }`}
            >
              {isSettlement ? (
                <ArrowDownLeft className="w-5 h-5" />
              ) : (
                <ArrowUpRight className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {isSettlement ? 'تفاصيل سند التوريد النقدي' : 'تفاصيل طلب سحب الأرباح'}
              </h2>
              <p className="text-[11px] text-slate-500 font-mono">{rec.id}</p>
            </div>
          </div>
        </div>

        {/* Status Badge */}
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border ${
            isPending
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : isApproved
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          }`}
        >
          {isPending ? (
            <Clock className="w-3.5 h-3.5" />
          ) : isApproved ? (
            <CheckCircle2 className="w-3.5 h-3.5" />
          ) : (
            <XCircle className="w-3.5 h-3.5" />
          )}
          <span>{rec.status_display || status}</span>
        </span>
      </div>

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Right Column (2 cols): Financial & Metadata */}
        <div className="lg:col-span-2 space-y-5">
          {/* Amount & Balances Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
              <div>
                <p className="text-xs font-bold text-slate-500 mb-1">
                  {isSettlement ? 'المبلغ المورد' : 'مبلغ السحب المطلوب'}
                </p>
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-3xl font-black ${
                      isSettlement ? 'text-emerald-600' : 'text-indigo-600'
                    }`}
                  >
                    {isSettlement ? '+' : '-'}
                    {rec.amount.toFixed(2)}
                  </span>
                  <span className="text-sm font-bold text-slate-500">ج.م</span>
                </div>
              </div>

              <div className="text-left">
                <p className="text-xs font-bold text-slate-500 mb-1">تاريخ الإنشاء</p>
                <p className="text-sm font-mono font-bold text-slate-800">{rec.created_at}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5">
                <p className="text-[11px] font-bold text-slate-500 mb-1">
                  {isSettlement ? 'العهدة قبل التوريد' : 'رصيد المحفظة قبل'}
                </p>
                <p className="text-base font-extrabold font-mono text-slate-800">
                  {rec.balance_before.toFixed(2)} ج.م
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5">
                <p className="text-[11px] font-bold text-slate-500 mb-1">
                  {isSettlement ? 'العهدة بعد التوريد' : 'رصيد المحفظة بعد'}
                </p>
                <p className="text-base font-extrabold font-mono text-slate-800">
                  {rec.balance_after.toFixed(2)} ج.م
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5">
                <p className="text-[11px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                  <Hash className="w-3 h-3" />
                  <span>رقم المرجع</span>
                </p>
                <p className="text-sm font-bold font-mono text-slate-800 break-all">
                  {rec.reference_number || '—'}
                </p>
              </div>
            </div>

            {/* Driver & Reviewer Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-bold text-slate-500">بيانات الكابتن</p>
                <p className="text-sm font-extrabold text-slate-900">{rec.driver_name}</p>
                <p className="text-xs text-slate-500 font-mono flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>{rec.driver_phone || '—'}</span>
                </p>
              </div>

              <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>المتابعة والاعتماد</span>
                </p>
                {isSettlement ? (
                  <>
                    <p className="text-xs text-slate-700 font-bold">
                      المصدر: {(rec as SettlementRecord).supervisor_name}
                    </p>
                    {(rec as SettlementRecord).approved_by_name && (
                      <p className="text-xs text-emerald-700 font-bold">
                        المعتمد: {(rec as SettlementRecord).approved_by_name} (
                        {(rec as SettlementRecord).approved_at})
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-700 font-bold">
                    {(rec as PayoutRequestRecord).reviewed_by_name
                      ? `المراجع: ${(rec as PayoutRequestRecord).reviewed_by_name} (${
                          (rec as PayoutRequestRecord).reviewed_at
                        })`
                      : 'بانتظار مراجعة المشرف'}
                  </p>
                )}
              </div>
            </div>

            {/* Notes / Rejection reason */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-2">
              <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-slate-400" />
                <span>الملاحظات / تفاصيل الحساب</span>
              </p>
              <p className="text-sm text-slate-800 whitespace-pre-wrap">
                {rec.notes || 'لا توجد ملاحظات مسجلة'}
              </p>
              {rec.rejection_reason && (
                <div className="mt-2 pt-2 border-t border-rose-200 text-xs text-rose-700 font-bold">
                  سبب الرفض: {rec.rejection_reason}
                </div>
              )}
            </div>
          </div>

          {/* Decision Box (if pending) */}
          {isPending && (
            <div className="bg-white border-2 border-amber-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  اتخاذ قرار بشأن هذه العملية
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isSettlement
                    ? 'عند الموافقة سيتم خصم المبلغ من عهدة الكابتن وتحديث رصيده فوراً.'
                    : 'عند الموافقة يتم تأكيد التحويل. عند الرفض يُرد المبلغ تلقائياً إلى محفظة الكابتن.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  ملاحظات المشرف أو سبب الرفض (اختياري)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="أدخل ملاحظة أو سبب الرفض..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-primary"
                />
              </div>

              {feedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold border ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => handleAction('approve')}
                  disabled={isSubmitting}
                  className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSettlement ? 'اعتماد التوريد' : 'موافقة وتأكيد التحويل'}</span>
                </button>

                <button
                  onClick={() => handleAction('reject')}
                  disabled={isSubmitting}
                  className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-extrabold transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" />
                  <span>{isSettlement ? 'رفض التوريد' : 'رفض ورد المبلغ للمحفظة'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Left Column: Receipt Screenshot (for settlements) */}
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-slate-500" />
              <span>صورة الإيصال / المرفق</span>
            </h3>

            {isSettlement && (rec as SettlementRecord).receipt_screenshot_url ? (
              <div className="space-y-2">
                <div
                  onClick={() =>
                    setZoomImage((rec as SettlementRecord).receipt_screenshot_url || null)
                  }
                  className="relative group cursor-pointer rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                >
                  <img
                    src={(rec as SettlementRecord).receipt_screenshot_url || ''}
                    alt="إيصال التوريد"
                    className="w-full max-h-80 object-contain"
                  />
                  <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/30 transition flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 bg-white text-slate-900 px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 shadow">
                      <ZoomIn className="w-4 h-4" />
                      <span>تكبير الصورة</span>
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 text-center">
                  اضغط على الصورة للتكبير والفحص
                </p>
              </div>
            ) : (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-slate-400 text-xs">
                {isSettlement
                  ? 'لا توجد صورة إيصال مرفقة لهذا السند'
                  : 'طلبات السحب لا تتطلب إيصال مرفق من الكابتن'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Lightbox Modal */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomImage(null)}
        >
          <button
            onClick={() => setZoomImage(null)}
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomImage}
            alt="إيصال مكبر"
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
