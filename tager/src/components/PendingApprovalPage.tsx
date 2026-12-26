import React, { useEffect, useState } from 'react';
import {
  BellRing,
  Clock,
  Home,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Store,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { centrifugo } from '../api/centrifugo';
import { registerTagerWebPush } from '../utils/webPush';

interface PendingApprovalPageProps {
  onBackToLogin: () => void;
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

  const isRejected = approvalStatus === 'REJECTED';
  const isHome = pendingBusinessKind === 'HOME_BASED';

  const handleManualCheck = async () => {
    setChecking(true);
    try {
      const result = await checkApprovalStatus();
      if (result === 'PENDING') {
        toast.info('الطلب لا يزال قيد المراجعة، سيتم دخولك تلقائياً فور الاعتماد.');
      } else if (result === 'REJECTED') {
        toast.error('تم رفض الطلب، يمكنك الاطلاع على السبب أدناه.');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleEnablePush = async () => {
    if (!pendingToken) return;
    const tok = await registerTagerWebPush(() => {
      void checkApprovalStatus();
    }, pendingToken);
    if (tok) toast.success('تم تفعيل إشعارات المتصفح بنجاح');
    else toast.info('تأكد من السماح بالإشعارات في إعدادات المتصفح');
  };

  // Realtime listener + 15s fallback poll
  useEffect(() => {
    if (!pendingToken) return;

    void checkApprovalStatus();
    const interval = window.setInterval(() => {
      void checkApprovalStatus();
    }, 15000);

    let unsub: (() => void) | undefined;
    if (pendingUserId) {
      centrifugo.connect(pendingToken);
      unsub = centrifugo.subscribe(`orders:merchant_${pendingUserId}`, (msg: any) => {
        const ev = msg?.event || msg?.data?.event;
        if (ev === 'STORE_APPROVED' || ev === 'STORE_REJECTED' || msg?.approval_status) {
          void checkApprovalStatus();
        }
      });
    }

    return () => {
      window.clearInterval(interval);
      unsub?.();
      centrifugo.close();
    };
  }, [pendingToken, pendingUserId, checkApprovalStatus]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-xl p-7 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center shadow-sm border border-slate-100 bg-slate-50">
          {isRejected ? (
            <XCircle className="w-9 h-9 text-rose-600" />
          ) : (
            <Clock className="w-9 h-9 text-amber-500 animate-pulse" />
          )}
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
            {isHome ? <Home size={13} className="text-violet-600" /> : <Store size={13} className="text-primary" />}
            <span>{pendingStoreName || 'طلبك'}</span>
            <span className="text-slate-400">•</span>
            <span>{isHome ? 'مشروع منزلي' : 'محل تجاري'}</span>
          </div>

          <h1 className="text-xl font-black text-slate-900">
            {isRejected ? 'تعذر قبول طلب الانضمام' : 'طلبك قيد المراجعة والتدقيق'}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            {isRejected
              ? 'يرجى مراجعة سبب الرفض أدناه، ويمكنك التواصل مع الدعم الفني أو إعادة التقديم بمستندات أوضح.'
              : 'يقوم فريق ناولني حالياً بمراجعة بيانات ومستندات نشاطك. ستدخل تلقائياً إلى لوحة التحكم فور اعتماد الطلب!'}
          </p>
        </div>

        {isRejected && rejectionReason && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-right flex items-start gap-2.5 text-xs text-rose-800">
            <ShieldAlert size={16} className="text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">سبب الرفض:</div>
              <p className="mt-0.5 leading-relaxed">{rejectionReason}</p>
            </div>
          </div>
        )}

        <div className="space-y-2.5 pt-2">
          <button
            type="button"
            onClick={handleManualCheck}
            disabled={checking}
            className="w-full py-3 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-md shadow-primary/20 disabled:opacity-60"
          >
            <RefreshCw size={15} className={checking ? 'animate-spin' : ''} />
            <span>{checking ? 'جاري التحقق...' : 'تحديث حالة الطلب الآن'}</span>
          </button>

          {!isRejected && (
            <button
              type="button"
              onClick={handleEnablePush}
              className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-2"
            >
              <BellRing size={15} />
              <span>تفعيل إشعار المتصفح فور الاعتماد</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              clearPendingApplication();
              onBackToLogin();
            }}
            className="w-full py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold flex items-center justify-center gap-2"
          >
            <LogOut size={14} />
            <span>العودة لتسجيل الدخول</span>
          </button>
        </div>
      </div>
    </div>
  );
};
