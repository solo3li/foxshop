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
import { toast } from 'sonner';
import type { SettlementRecord, PayoutRequestRecord } from '../types';
import { normalizeMediaUrl } from '../api/client';
import { formatDateEG, formatEGP } from '../utils/format';
import { ConfirmDialog } from './ConfirmDialog';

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
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null);

  const isSettlement = item.kind === 'settlement';
  const rec = item.record;
  const status = rec.status || 'APPROVED';
  const isPending = isSettlement ? status === 'PENDING_APPROVAL' : status === 'PENDING';
  const isApproved = status === 'APPROVED';

  const receiptUrl = isSettlement
    ? normalizeMediaUrl((rec as SettlementRecord).receipt_screenshot_url)
    : '';

  const executeAction = async (action: 'approve' | 'reject') => {
    setIsSubmitting(true);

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
    setPendingAction(null);

    if (res.success) {
      toast.success(res.message || 'تم تنفيذ الإجراء بنجاح');
      onBack();
    } else {
      toast.error(res.message || 'تعذر تنفيذ الإجراء');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition shrink-0"
          >
            <ArrowRight className="w-4 h-4 shrink-0" />
            <span>العودة إلى إدارة الكاش</span>
          </button>

          <div className="h-6 w-px bg-slate-200 hidden sm:block shrink-0" />

          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                isSettlement
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                  : 'bg-primary-50 text-primary border-primary-200'
              }`}
            >
              {isSettlement ? <ArrowDownLeft className="w-5 h-5" /> : <ArrowUpRight className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 break-words">
                {isSettlement ? 'تفاصيل سند التوريد النقدي' : 'تفاصيل طلب سحب الأرباح'}
              </h2>
              <p className="text-[11px] text-slate-500 font-mono break-all">{rec.id}</p>
            </div>
          </div>
        </div>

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
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
              <div>
                <p className="text-xs font-bold text-slate-500 mb-1">
                  {isSettlement ? 'المبلغ المورد' : 'مبلغ السحب المطلوب'}
                </p>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span
                    className={`text-2xl sm:text-3xl font-black ${
                      isSettlement ? 'text-emerald-600' : 'text-primary'
                    }`}
                  >
                    {isSettlement ? '+' : '-'}
                    {formatEGP(rec.amount, { decimals: 2, showCurrency: false })}
                  </span>
                  <span className="text-sm font-bold text-slate-500">ج.م</span>
                </div>
              </div>

              <div className="sm:text-left">
                <p className="text-xs font-bold text-slate-500 mb-1">تاريخ الإنشاء</p>
                <p className="text-sm font-mono font-bold text-slate-800">{formatDateEG(rec.created_at)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5">
                <p className="text-[11px] font-bold text-slate-500 mb-1">
                  {isSettlement ? 'العهدة قبل التوريد' : 'رصيد المحفظة قبل'}
                </p>
                <p className="text-base font-extrabold font-mono text-slate-800">
                  {formatEGP(rec.balance_before, { decimals: 2 })}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-3.5">
                <p className="text-[11px] font-bold text-slate-500 mb-1">
                  {isSettlement ? 'العهدة بعد التوريد' : 'رصيد المحفظة بعد'}
                </p>
                <p className="text-base font-extrabold font-mono text-slate-800">
                  {formatEGP(rec.balance_after, { decimals: 2 })}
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
                        {formatDateEG((rec as SettlementRecord).approved_at)})
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-700 font-bold">
                    {(rec as PayoutRequestRecord).reviewed_by_name
                      ? `المراجع: ${(rec as PayoutRequestRecord).reviewed_by_name} (${formatDateEG(
                          (rec as PayoutRequestRecord).reviewed_at
                        )})`
                      : 'بانتظار مراجعة المشرف'}
                  </p>
                )}
              </div>
            </div>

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

          {isPending && (
            <div className="bg-white border-2 border-amber-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">اتخاذ قرار بشأن هذه العملية</h3>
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

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setPendingAction('approve')}
                  disabled={isSubmitting}
                  className="flex-1 min-w-[160px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSettlement ? 'اعتماد التوريد' : 'موافقة وتأكيد التحويل'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPendingAction('reject')}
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

        {/* Receipt Screenshot */}
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h3 className="text-sm font-extrabold text-slate-900 mb-3 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-slate-500" />
              <span>صورة الإيصال / المرفق</span>
            </h3>

            {receiptUrl ? (
              <div className="space-y-2">
                <div
                  onClick={() => setZoomImage(receiptUrl)}
                  className="relative group cursor-pointer rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                >
                  <img
                    src={receiptUrl}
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

      {/* Confirmation Dialog */}
      <ConfirmDialog
        isOpen={pendingAction !== null}
        title={
          pendingAction === 'approve'
            ? isSettlement
              ? 'تأكيد اعتماد التوريد النقدي'
              : 'تأكيد الموافقة على طلب السحب'
            : isSettlement
            ? 'تأكيد رفض التوريد النقدي'
            : 'تأكيد رفض طلب السحب'
        }
        description={
          pendingAction === 'approve'
            ? `هل أنت متأكد من اعتماد مبلغ ${formatEGP(rec.amount, { decimals: 2 })} للكابتن (${rec.driver_name})؟`
            : `هل أنت متأكد من رفض هذه العملية بمبلغ ${formatEGP(rec.amount, { decimals: 2 })} للكابتن (${rec.driver_name})؟`
        }
        confirmLabel={pendingAction === 'approve' ? 'تأكيد الاعتماد' : 'تأكيد الرفض'}
        variant={pendingAction === 'approve' ? 'success' : 'danger'}
        isLoading={isSubmitting}
        onConfirm={() => pendingAction && executeAction(pendingAction)}
        onCancel={() => setPendingAction(null)}
      />

      {/* Lightbox Modal */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomImage(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImage(null)}
            className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomImage}
            alt="إيصال مكبر"
            className="max-w-full max-h-[90dvh] object-contain rounded-xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
