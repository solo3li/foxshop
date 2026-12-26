import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { api } from '../api/client';
import type { PlatformFinanceInfo } from '../types';

interface PaymentSettingsModalProps {
  isOpen: boolean;
  initialFinance?: PlatformFinanceInfo | null;
  onClose: () => void;
  onSaved: (updated: PlatformFinanceInfo, message: string) => void;
  onError: (msg: string) => void;
}

export const PaymentSettingsModal: React.FC<PaymentSettingsModalProps> = ({
  isOpen,
  initialFinance,
  onClose,
  onSaved,
  onError,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    platform_instapay_name: '',
    platform_instapay_phone: '',
    platform_instapay_address: '',
    platform_bank_name: '',
    platform_bank_account: '',
    platform_legal_name: '',
    platform_tax_number: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    if (initialFinance) {
      setForm({
        platform_instapay_name: initialFinance.platform_instapay_name || '',
        platform_instapay_phone: initialFinance.platform_instapay_phone || '',
        platform_instapay_address: initialFinance.platform_instapay_address || '',
        platform_bank_name: initialFinance.platform_bank_name || '',
        platform_bank_account: initialFinance.platform_bank_account || '',
        platform_legal_name: initialFinance.platform_legal_name || '',
        platform_tax_number: initialFinance.platform_tax_number || '',
      });
    } else {
      setLoading(true);
      api.getPaymentSettings().then((res) => {
        setLoading(false);
        const pf = res.data?.platform_finance;
        if (pf) {
          setForm({
            platform_instapay_name: pf.platform_instapay_name || '',
            platform_instapay_phone: pf.platform_instapay_phone || '',
            platform_instapay_address: pf.platform_instapay_address || '',
            platform_bank_name: pf.platform_bank_name || '',
            platform_bank_account: pf.platform_bank_account || '',
            platform_legal_name: pf.platform_legal_name || '',
            platform_tax_number: pf.platform_tax_number || '',
          });
        } else if (res.error) {
          onError(res.error);
        }
      });
    }
  }, [isOpen, initialFinance, onError]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.updatePaymentSettings(form);
    setSaving(false);
    if (res.data) {
      onSaved(res.data.platform_finance, res.data.message || 'تم تحديث بيانات التحصيل و InstaPay بنجاح');
      onClose();
    } else {
      onError(res.error || 'تعذر حفظ بيانات التحصيل');
    }
  };

  return (
    <div className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-black text-slate-900">تعديل بيانات التحصيل و InstaPay للمنصة</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              تظهر هذه البيانات مباشرة للمتاجر عند سداد الفواتير وفي ملفات الفواتير المطبوعة
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم صاحب حساب InstaPay</label>
              <input
                type="text"
                value={form.platform_instapay_name}
                onChange={(e) => setForm((s) => ({ ...s, platform_instapay_name: e.target.value }))}
                placeholder="مثال: شركة ناولني لخدمات التوصيل"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">رقم الهاتف للتحويل / InstaPay</label>
              <input
                type="text"
                dir="ltr"
                value={form.platform_instapay_phone}
                onChange={(e) => setForm((s) => ({ ...s, platform_instapay_phone: e.target.value }))}
                placeholder="010xxxxxxxx"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">عنوان InstaPay (IPA)</label>
              <input
                type="text"
                dir="ltr"
                value={form.platform_instapay_address}
                onChange={(e) => setForm((s) => ({ ...s, platform_instapay_address: e.target.value }))}
                placeholder="nawlny.settlement@instapay"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">اسم البنك</label>
              <input
                type="text"
                value={form.platform_bank_name}
                onChange={(e) => setForm((s) => ({ ...s, platform_bank_name: e.target.value }))}
                placeholder="مثال: البنك التجاري الدولي CIB"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">رقم الحساب البنكي / IBAN</label>
              <input
                type="text"
                dir="ltr"
                value={form.platform_bank_account}
                onChange={(e) => setForm((s) => ({ ...s, platform_bank_account: e.target.value }))}
                placeholder="1000xxxxxxxx"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">الاسم القانوني للمنصة</label>
              <input
                type="text"
                value={form.platform_legal_name}
                onChange={(e) => setForm((s) => ({ ...s, platform_legal_name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">الرقم الضريبي للمنصة</label>
              <input
                type="text"
                dir="ltr"
                value={form.platform_tax_number}
                onChange={(e) => setForm((s) => ({ ...s, platform_tax_number: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-primary"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={loading || saving}
            className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-extrabold disabled:opacity-50 flex items-center gap-1.5"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>حفظ وتحديث لدى المتاجر فوراً</span>
          </button>
        </div>
      </form>
    </div>
  );
};
