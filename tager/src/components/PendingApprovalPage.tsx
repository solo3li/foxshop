import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Building2,
  Check,
  ChevronLeft,
  Home,
  LogOut,
  RefreshCw,
  Store,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { centrifugo } from '../api/centrifugo';
import { registerTagerWebPush } from '../utils/webPush';

interface PendingApprovalPageProps {
  onBackToLogin: () => void;
}

function formatRelativeCheck(ts: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return 'الآن';
  if (diffSec < 60) return `منذ ${diffSec} ث`;
  const mins = Math.floor(diffSec / 60);
  if (mins === 1) return 'منذ دقيقة';
  if (mins === 2) return 'منذ دقيقتين';
  return `منذ ${mins} دقائق`;
}

export const PendingApprovalPage: React.FC<PendingApprovalPageProps> = ({ onBackToLogin }) => {
  const {
    pendingToken,
    pendingUserId,
    pendingStoreName,
    pendingBusinessKind,
    approvalStatus,
    rejectionReason,
    checkApprovalStatus,
    clearPendingApplication,
  } = useAuthStore();

  const [checking, setChecking] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number>(() => Date.now());
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const isRejected = approvalStatus === 'REJECTED';
  const isHome = pendingBusinessKind === 'HOME_BASED';
  const isAgency = pendingBusinessKind === 'FLEET_AGENCY';

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const syncStatus = useCallback(
    async (notify = false) => {
      const result = await checkApprovalStatus();
      const now = Date.now();
      setLastCheckedAt(now);
      setNowTick(now);
      if (notify) {
        if (result === 'PENDING') {
          toast.info('الطلب لا يزال قيد المراجعة — نحدّث الحالة تلقائياً.');
        } else if (result === 'REJECTED') {
          toast.error('تعذر قبول الطلب حالياً، راجع السبب أدناه.');
        }
      }
    },
    [checkApprovalStatus]
  );

  const handleManualCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await syncStatus(true);
    } finally {
      setChecking(false);
    }
  };

  const handleEnablePush = async () => {
    if (!pendingToken) return;
    const tok = await registerTagerWebPush(() => {
      void syncStatus(false);
    }, pendingToken);
    if (tok) {
      setPushEnabled(true);
      toast.success('تم تفعيل إشعارات المتصفح بنجاح');
    } else {
      toast.info('تأكد من السماح بالإشعارات في إعدادات المتصفح');
    }
  };

  // Realtime listener + 15s fallback poll
  useEffect(() => {
    if (!pendingToken) return;

    void syncStatus(false);
    const interval = window.setInterval(() => {
      void syncStatus(false);
    }, 15000);

    let unsub: (() => void) | undefined;
    if (pendingUserId) {
      centrifugo.connect(pendingToken);
      unsub = centrifugo.subscribe(`orders:merchant_${pendingUserId}`, (msg: any) => {
        const ev = msg?.event || msg?.data?.event;
        if (
          ev === 'STORE_APPROVED' ||
          ev === 'STORE_REJECTED' ||
          ev === 'AGENCY_APPROVED' ||
          ev === 'AGENCY_REJECTED' ||
          msg?.approval_status
        ) {
          void syncStatus(false);
        }
      });
    }

    return () => {
      window.clearInterval(interval);
      unsub?.();
      centrifugo.close();
    };
  }, [pendingToken, pendingUserId, syncStatus]);

  return (
    <div
      className="min-h-screen bg-white sm:bg-[#F7F7F8] flex flex-col sm:items-center sm:justify-center sm:p-6"
      dir="rtl"
    >
      <div className="w-full sm:max-w-[440px] bg-white sm:rounded-3xl sm:border sm:border-zinc-200/80 sm:shadow-[0_12px_40px_rgba(0,0,0,0.05)] px-6 py-6 sm:px-8 sm:py-7">
        {/* Top Bar */}
        <div className="flex items-center justify-between mb-7">
          <div className="flex items-center gap-2.5">
            <img
              src="/nawlny-logo.png"
              alt="Nawlny"
              className="w-7 h-7 rounded-lg object-cover"
            />
            <span className="text-sm font-extrabold text-zinc-900">ناولني للتجار</span>
          </div>

          <button
            type="button"
            onClick={() => {
              clearPendingApplication();
              onBackToLogin();
            }}
            className="text-xs font-bold text-zinc-500 hover:text-zinc-900 transition-colors"
          >
            تبديل الحساب
          </button>
        </div>

        {/* Editorial Status Header */}
        <div className="space-y-3 mb-7">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                isRejected
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-[#D70F64]/10 text-[#D70F64]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isRejected ? 'bg-rose-600' : 'bg-[#D70F64] animate-pulse'
                }`}
              />
              {isRejected ? 'لم يتم الاعتماد' : 'قيد المراجعة · تحديث تلقائي'}
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-zinc-100 text-zinc-600">
              {isAgency ? (
                <Building2 className="w-3 h-3" />
              ) : isHome ? (
                <Home className="w-3 h-3" />
              ) : (
                <Store className="w-3 h-3" />
              )}
              <span>{pendingStoreName || (isAgency ? 'مكتب التوصيل' : 'متجرك')}</span>
            </span>
          </div>

          <h1 className="text-2xl font-extrabold text-zinc-900 leading-snug tracking-tight">
            {isRejected
              ? 'تعذر قبول طلب الانضمام'
              : isAgency
                ? 'طلب مكتب التوصيل قيد المراجعة'
                : 'طلب متجرك قيد المراجعة'}
          </h1>

          <p className="text-sm text-zinc-500 leading-relaxed">
            {isRejected
              ? 'تمت مراجعة بيانات نشاطك وتعذر اعتماده حالياً. يمكنك الاطلاع على السبب أدناه أو التواصل معنا.'
              : 'يراجع فريقنا بيانات ومستندات نشاطك الآن. عادةً تتم المراجعة خلال ساعات قليلة، وستنتقل تلقائياً للوحة التحكم فور الاعتماد.'}
          </p>
        </div>

        {/* Clean 3-Step Vertical Timeline */}
        <div className="mb-6">
          {/* Step 1: Received */}
          <div className="flex items-stretch gap-3.5">
            <div className="w-6 flex flex-col items-center">
              <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3" strokeWidth={3} />
              </div>
              <div className="w-[1.5px] flex-1 min-h-[26px] bg-zinc-200 my-1.5" />
            </div>
            <div className="flex-1 pb-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-zinc-900">استلام الطلب والمستندات</span>
                <span className="text-[11px] font-bold text-emerald-600">مكتمل</span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                تم تسجيل بيانات النشاط ورفع صور التوثيق بنجاح.
              </p>
            </div>
          </div>

          {/* Step 2: Review */}
          <div className="flex items-stretch gap-3.5">
            <div className="w-6 flex flex-col items-center">
              {isRejected ? (
                <div className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <X className="w-3 h-3" strokeWidth={3} />
                </div>
              ) : (
                <div className="w-6 h-6 rounded-full bg-[#D70F64]/15 flex items-center justify-center shrink-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#D70F64] animate-pulse" />
                </div>
              )}
              <div className="w-[1.5px] flex-1 min-h-[26px] bg-zinc-200 my-1.5" />
            </div>
            <div className="flex-1 pb-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-zinc-900">
                  مراجعة بيانات النشاط والتوثيق
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    isRejected ? 'text-rose-600' : 'text-[#D70F64]'
                  }`}
                >
                  {isRejected ? 'مرفوض' : 'جاري الآن'}
                </span>
              </div>
              {isRejected ? (
                <div className="mt-2 p-3 rounded-xl bg-rose-50 border border-rose-200/80 text-xs text-rose-700 leading-relaxed font-medium">
                  {rejectionReason
                    ? `السبب: ${rejectionReason}`
                    : 'يرجى التواصل مع فريق الدعم الفني لمعرفة التفاصيل أو إعادة التقديم بمستندات أوضح.'}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                  نتحقق من الهوية والموقع داخل مناطق التوصيل المتاحة.
                </p>
              )}
            </div>
          </div>

          {/* Step 3: Activation */}
          <div className="flex items-stretch gap-3.5">
            <div className="w-6 flex flex-col items-center">
              <div className="w-5 h-5 rounded-full border-2 border-zinc-200 bg-white shrink-0 mt-0.5" />
            </div>
            <div className="flex-1 pb-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-zinc-400">
                  تفعيل المتجر وبدء استقبال الطلبات
                </span>
                <span className="text-[11px] font-bold text-zinc-400">التالي</span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                ستنتقل تلقائياً للوحة إدارة المتجر لإضافة منتجاتك.
              </p>
            </div>
          </div>
        </div>

        {/* Subtle Auto-Sync Row */}
        <div className="flex items-center justify-between py-3.5 border-y border-zinc-100">
          <span className="text-xs font-medium text-zinc-400">
            آخر تحقق: {formatRelativeCheck(lastCheckedAt, nowTick)}
          </span>
          <button
            type="button"
            onClick={handleManualCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#D70F64] hover:opacity-80 disabled:opacity-50 transition-opacity"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'جاري التحديث...' : 'تحديث'}</span>
          </button>
        </div>

        {/* Clean Hairline Actions */}
        <div className="divide-y divide-zinc-100">
          {!isRejected && (
            <button
              type="button"
              onClick={handleEnablePush}
              className="w-full py-4 flex items-center gap-3 text-right hover:bg-zinc-50/80 transition-colors rounded-xl px-1"
            >
              <div className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-zinc-900">تفعيل إشعارات المتصفح</div>
                <div className="text-xs text-zinc-500 mt-0.5">
                  يصلك تنبيه فوري لحظة اعتماد متجرك
                </div>
              </div>
              {pushEnabled ? (
                <span className="text-[11px] font-bold text-emerald-600">مفعّل</span>
              ) : (
                <ChevronLeft className="w-4 h-4 text-zinc-400 shrink-0" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              clearPendingApplication();
              onBackToLogin();
            }}
            className="w-full py-4 flex items-center gap-3 text-right hover:bg-zinc-50/80 transition-colors rounded-xl px-1"
          >
            <div className="w-9 h-9 rounded-full bg-zinc-100 text-zinc-600 flex items-center justify-center shrink-0">
              <LogOut className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-zinc-900">العودة لتسجيل الدخول</div>
              <div className="text-xs text-zinc-500 mt-0.5">الدخول بحساب تاجر آخر</div>
            </div>
            <ChevronLeft className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};
