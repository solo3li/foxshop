import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Compass, Home } from 'lucide-react';

interface NotFoundPageProps {
  homePath?: string;
  homeLabel?: string;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  homePath = '/orders',
  homeLabel = 'العودة للرئيسية',
}) => {
  const navigate = useNavigate();

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6" dir="rtl">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-pink-50 text-primary border border-pink-100 mx-auto flex items-center justify-center">
          <Compass className="w-8 h-8" />
        </div>
        <div>
          <div className="text-4xl font-black text-slate-900">404</div>
          <h2 className="text-base font-black text-slate-800 mt-1">الصفحة غير موجودة</h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            الرابط الذي تحاول فتحه غير متاح أو قد تم نقله. يمكنك الرجوع للخلف أو العودة للصفحة الرئيسية.
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => navigate(homePath, { replace: true })}
            className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>{homeLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>رجوع</span>
          </button>
        </div>
      </div>
    </div>
  );
};
