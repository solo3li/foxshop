import React, { useState } from 'react';
import { AlertTriangle, Ban, Clock, ShieldAlert, X, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../api/client';

export interface SuspendDriverTarget {
  id: string;
  name: string;
  username?: string;
  is_busy?: boolean;
  work_mode?: string;
}

interface SuspendDriverModalProps {
  driver: SuspendDriverTarget | null;
  isOpsManager: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

type SuspTab = 'TEMPORARY' | 'INDEFINITE' | 'PERMANENT';
type DurationPreset = 'REST_OF_TODAY' | '12H' | '24H' | '3D' | '7D' | '30D' | 'CUSTOM';

const DURATION_PRESETS: Array<{ id: DurationPreset; label: string }> = [
  { id: 'REST_OF_TODAY', label: 'باقي اليوم (قفل الشفت)' },
  { id: '12H', label: '12 ساعة' },
  { id: '24H', label: '24 ساعة' },
  { id: '3D', label: '3 أيام' },
  { id: '7D', label: 'أسبوع' },
  { id: '30D', label: '30 يوماً' },
  { id: 'CUSTOM', label: 'تاريخ مخصص' },
];

const QUICK_REASONS = [
  'شكوى متكررة من العملاء',
  'تأخر متكرر في تسليم الطلبات',
  'عدم توريد العهدة النقدية في الموعد',
  'مخالفة تعليمات وسياسات التوصيل',
  'مراجعة مستندات وهوية الكابتن',
];

export const SuspendDriverModal: React.FC<SuspendDriverModalProps> = ({
  driver,
  isOpsManager,
  onClose,
  onSuccess,
}) => {
  const [tab, setTab] = useState<SuspTab>('TEMPORARY');
  const [preset, setPreset] = useState<DurationPreset>('REST_OF_TODAY');
  const [customUntil, setCustomUntil] = useState('');
  const [reason, setReason] = useState('');
  const [confirmPermanent, setConfirmPermanent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!driver) return null;

  const isCurrentlyBusy =
    Boolean(driver.is_busy) ||
    driver.work_mode === 'DELIVERING_ORDER' ||
    driver.work_mode === 'RETURNING_ORDER';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReason = reason.trim();
    if (!cleanReason) {
      toast.error('يرجى كتابة أو اختيار سبب الإيقاف أولاً.');
      return;
    }
    if (tab === 'TEMPORARY' && preset === 'CUSTOM' && !customUntil) {
      toast.error('يرجى تحديد تاريخ وساعة انتهاء الإيقاف المؤقت.');
      return;
    }
    if (tab === 'PERMANENT') {
      if (!isOpsManager) {
        toast.error('التعطيل النهائي متاح للأدمن ومدير العمليات فقط.');
        return;
      }
      if (!confirmPermanent) {
        toast.error('يرجى تأكيد الموافقة على الحظر النهائي للحساب.');
        return;
      }
    }

    setSubmitting(true);
    const res = await api.suspendDriver(driver.id, {
      suspension_type: tab,
      reason: cleanReason,
      ...(tab === 'TEMPORARY' && preset !== 'CUSTOM' ? { duration_preset: preset } : {}),
      ...(tab === 'TEMPORARY' && preset === 'CUSTOM' ? { suspended_until: customUntil } : {}),
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      toast.error(res.error || 'تعذر تنفيذ إجراء الإيقاف حالياً.');
      return;
    }
    onSuccess(res.data.message || 'تم تطبيق الإيقاف بنجاح');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      dir="rtl"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                إيقاف / تعطيل حساب الكابتن
              </h3>
              <p className="text-xs text-slate-500 font-semibold">
                {driver.name} {driver.username ? `(@${driver.username})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Active Trip Graceful Deferral Notice */}
          {isCurrentlyBusy && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                الكابتن في رحلة نشطة حالياً — لن يتم قطع الطلب عن العميل؛ سيتم منع إسناد أي طلبات
                جديدة فوراً وتطبيق الإيقاف <strong>تلقائياً فور تسليم الطلب الحالي</strong>.
              </div>
            </div>
          )}

          {/* 3 Suspension Modes */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setTab('TEMPORARY')}
              className={`p-3 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                tab === 'TEMPORARY'
                  ? 'bg-amber-50 border-amber-400 text-amber-900 ring-2 ring-amber-200'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span className="text-xs font-extrabold">إيقاف مؤقت بمدة</span>
              <span className="text-[10px] opacity-75">يُرفع تلقائياً</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('INDEFINITE')}
              className={`p-3 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                tab === 'INDEFINITE'
                  ? 'bg-rose-50 border-rose-400 text-rose-900 ring-2 ring-rose-200'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ShieldAlert className="w-4 h-4" />
              <span className="text-xs font-extrabold">إيقاف مفتوح</span>
              <span className="text-[10px] opacity-75">لحين المراجعة</span>
            </button>

            <button
              type="button"
              onClick={() => isOpsManager && setTab('PERMANENT')}
              disabled={!isOpsManager}
              className={`p-3 rounded-xl border text-center transition flex flex-col items-center gap-1 ${
                !isOpsManager
                  ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed opacity-65'
                  : tab === 'PERMANENT'
                    ? 'bg-red-600 border-red-600 text-white shadow-sm'
                    : 'bg-white border-slate-200 text-red-700 hover:bg-red-50'
              }`}
            >
              {isOpsManager ? <Ban className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span className="text-xs font-extrabold">تعطيل نهائي</span>
              <span className="text-[10px] opacity-80">
                {isOpsManager ? 'حظر دائم' : 'للأدمن فقط'}
              </span>
            </button>
          </div>

          {/* Temporary Duration Picker */}
          {tab === 'TEMPORARY' && (
            <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-extrabold text-slate-700">مدة الإيقاف المؤقت:</div>
              <div className="flex flex-wrap gap-1.5">
                {DURATION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      preset === p.id
                        ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-amber-300'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {preset === 'CUSTOM' && (
                <div className="pt-1">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    تاريخ وساعة انتهاء الإيقاف (بتوقيت القاهرة):
                  </label>
                  <input
                    type="datetime-local"
                    value={customUntil}
                    onChange={(e) => setCustomUntil(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                    required
                  />
                </div>
              )}
            </div>
          )}

          {/* Reason Picker + Textarea */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold text-slate-700">
              سبب الإيقاف (إجباري — يظهر للكابتن وفي سجل العمليات):
            </label>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  onClick={() => setReason(qr)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                    reason === qr
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {qr}
                </button>
              ))}
            </div>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={255}
              placeholder="اكتب السبب بوضوح للكابتن..."
              className="w-full p-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-primary resize-none"
              required
            />
          </div>

          {/* Double Confirmation for Permanent Ban */}
          {tab === 'PERMANENT' && isOpsManager && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmPermanent}
                onChange={(e) => setConfirmPermanent(e.target.checked)}
                className="mt-0.5 rounded accent-red-600"
              />
              <span className="text-xs font-bold text-red-900">
                أؤكد تعطيل حساب هذا الكابتن نهائياً (حظر دائم) — لن يتمكن من العمل مرة أخرى إلا بقرار
                من الأدمن أو مدير العمليات.
              </span>
            </label>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || (tab === 'PERMANENT' && !confirmPermanent)}
              className={`px-5 py-2.5 rounded-xl text-white text-xs font-extrabold transition disabled:opacity-50 ${
                tab === 'TEMPORARY'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {submitting
                ? 'جاري التنفيذ...'
                : isCurrentlyBusy
                  ? 'جدولة الإيقاف بعد انتهاء الرحلة'
                  : tab === 'PERMANENT'
                    ? 'تأكيد التعطيل النهائي'
                    : tab === 'TEMPORARY'
                      ? 'تطبيق الإيقاف المؤقت'
                      : 'تطبيق الإيقاف عن العمل'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
