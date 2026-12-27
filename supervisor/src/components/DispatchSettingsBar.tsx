import React, { useEffect, useState } from 'react';
import { Settings2, Layers, User, Hand, Save, ChevronDown, ChevronUp, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { api, type DispatchSettingsData } from '../api/client';

interface DispatchSettingsBarProps {
  onSettingsChange?: (cfg: DispatchSettingsData) => void;
}

const MODES: Array<{
  id: 'SINGLE' | 'SMART_BATCH' | 'MANUAL_ONLY';
  label: string;
  desc: string;
  icon: React.ElementType;
  activeClass: string;
}> = [
  {
    id: 'SINGLE',
    label: 'أوردر واحد',
    desc: 'كابتن لكل طلب',
    icon: User,
    activeClass: 'bg-slate-900 text-white border-slate-900',
  },
  {
    id: 'SMART_BATCH',
    label: 'تجميع ذكي',
    desc: 'عدة طلبات على نفس المسار',
    icon: Layers,
    activeClass: 'bg-primary text-white border-primary',
  },
  {
    id: 'MANUAL_ONLY',
    label: 'يدوي فقط',
    desc: 'إسناد من لوحة المشرف',
    icon: Hand,
    activeClass: 'bg-amber-600 text-white border-amber-600',
  },
];

export const DispatchSettingsBar: React.FC<DispatchSettingsBarProps> = ({ onSettingsChange }) => {
  const [cfg, setCfg] = useState<DispatchSettingsData | null>(null);
  const [draft, setDraft] = useState<DispatchSettingsData | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    api.getDispatchSettings().then((res) => {
      if (mounted && res.data) {
        setCfg(res.data);
        setDraft(res.data);
        onSettingsChange?.(res.data);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const savePatch = async (patch: Partial<DispatchSettingsData>) => {
    setSaving(true);
    const res = await api.updateDispatchSettings(patch);
    setSaving(false);
    if (res.data) {
      setCfg(res.data);
      setDraft(res.data);
      onSettingsChange?.(res.data);
      toast.success(res.data.message || 'تم تحديث نظام التوزيع');
    } else {
      toast.error(res.error || 'تعذر حفظ إعدادات التوزيع');
    }
  };

  if (!draft || !cfg) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Settings2 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900">نظام توزيع الطلبات (تحكم الأدمن والسوبرفايزر)</h3>
              {draft.surge_batch_active && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-700">
                  <Zap className="w-3 h-3" />
                  ذروة نشطة
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              الحد الحالي:{' '}
              <strong className="text-slate-800">{draft.effective_max_orders ?? draft.max_orders_per_driver}</strong>{' '}
              طلب/كابتن • حافز الطلب الإضافي:{' '}
              <strong className="text-slate-800">{draft.extra_drop_bonus} ج.م</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = draft.dispatch_mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={saving}
                onClick={() => void savePatch({ dispatch_mode: m.id })}
                className={`px-3 py-2 rounded-xl border text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  active
                    ? m.activeClass + ' shadow-sm'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title={m.desc}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{m.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <span>إعدادات الدمج</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">نطاق التجميع الذكي</label>
            <select
              value={draft.batch_scope}
              onChange={(e) => setDraft({ ...draft, batch_scope: e.target.value as 'SAME_STORE' | 'NEARBY_STORES' })}
              className="w-full h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            >
              <option value="SAME_STORE">نفس المتجر فقط</option>
              <option value="NEARBY_STORES">نفس المتجر + متاجر قريبة على المسار</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">الحد الأقصى للطلبات لكل كابتن (1–5)</label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDraft({ ...draft, max_orders_per_driver: n })}
                  className={`flex-1 h-9 rounded-xl font-black border cursor-pointer ${
                    draft.max_orders_per_driver === n
                      ? 'bg-primary text-white border-primary'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">حافز الطلب الإضافي (ج.م)</label>
            <input
              type="number"
              min={0}
              max={500}
              step="1"
              value={draft.extra_drop_bonus}
              onChange={(e) => setDraft({ ...draft, extra_drop_bonus: e.target.value })}
              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">أقصى مسافة بين متجرين (كم)</label>
            <input
              type="number"
              min={0.1}
              max={10}
              step="0.1"
              value={draft.max_pickup_distance_km}
              onChange={(e) => setDraft({ ...draft, max_pickup_distance_km: Number(e.target.value) })}
              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">أقصى زيادة مسافة (Detour كم)</label>
            <input
              type="number"
              min={0.2}
              max={15}
              step="0.1"
              value={draft.max_detour_km}
              onChange={(e) => setDraft({ ...draft, max_detour_km: Number(e.target.value) })}
              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-700 block">أقصى زيادة وقت (دقائق)</label>
            <input
              type="number"
              min={1}
              max={45}
              step="1"
              value={draft.max_detour_minutes}
              onChange={(e) => setDraft({ ...draft, max_detour_minutes: Number(e.target.value) })}
              className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            />
          </div>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.allow_supervisor_multi_assign}
              onChange={(e) => setDraft({ ...draft, allow_supervisor_multi_assign: e.target.checked })}
              className="w-4 h-4 accent-primary"
            />
            <span className="font-bold text-slate-700">السماح بالإسناد المتعدد يدوياً دائماً</span>
          </label>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.auto_batch_on_surge}
              onChange={(e) => setDraft({ ...draft, auto_batch_on_surge: e.target.checked })}
              className="w-4 h-4 accent-primary"
            />
            <span className="font-bold text-slate-700">تشغيل التجميع تلقائياً وقت الذروة</span>
          </label>

          <div className="md:col-span-2 lg:col-span-4 flex justify-end pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void savePatch({
                  batch_scope: draft.batch_scope,
                  max_orders_per_driver: draft.max_orders_per_driver,
                  max_pickup_distance_km: draft.max_pickup_distance_km,
                  max_detour_km: draft.max_detour_km,
                  max_detour_minutes: draft.max_detour_minutes,
                  extra_drop_bonus: draft.extra_drop_bonus,
                  allow_supervisor_multi_assign: draft.allow_supervisor_multi_assign,
                  auto_batch_on_surge: draft.auto_batch_on_surge,
                })
              }
              className="h-9 px-5 rounded-xl bg-primary hover:bg-primary-dark text-white font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ إعدادات الدمج'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
