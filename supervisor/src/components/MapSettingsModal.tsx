import React, { useEffect, useState } from 'react';
import {
  Map,
  Route,
  Search,
  KeyRound,
  Loader2,
  X,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { api } from '../api/client';
import { refreshLiveMapConfig } from '../utils/mapConfig';

interface MapSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const MapSettingsModal: React.FC<MapSettingsModalProps> = ({
  isOpen,
  onClose,
  onNotify,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [hasServerKey, setHasServerKey] = useState(false);
  const [maskedKey, setMaskedKey] = useState('');
  const [version, setVersion] = useState(1);
  const [effectiveTiles, setEffectiveTiles] = useState<'OSM' | 'GOOGLE'>('OSM');

  const [tilesProvider, setTilesProvider] = useState<'OSM' | 'GOOGLE'>('OSM');
  const [routingProvider, setRoutingProvider] = useState<'OSRM' | 'GOOGLE'>('OSRM');
  const [geocodingProvider, setGeocodingProvider] = useState<'NOMINATIM' | 'GOOGLE'>('NOMINATIM');
  const [autoFallback, setAutoFallback] = useState(true);
  const [serverKeyInput, setServerKeyInput] = useState('');
  const [clientKeyInput, setClientKeyInput] = useState('');
  const [clearServerKey, setClearServerKey] = useState(false);

  const [testResults, setTestResults] = useState<{
    tiles: { ok: boolean; detail: string };
    directions: { ok: boolean; detail: string };
    geocoding: { ok: boolean; detail: string };
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setTestResults(null);
    setServerKeyInput('');
    setClearServerKey(false);
    api.getMapSettings().then((res) => {
      setLoading(false);
      const ms = res.data?.map_settings;
      if (ms) {
        setCanEdit(ms.can_edit);
        setTilesProvider(ms.map_tiles_provider);
        setEffectiveTiles(ms.effective_map_tiles_provider);
        setRoutingProvider(ms.routing_provider);
        setGeocodingProvider(ms.geocoding_provider);
        setAutoFallback(ms.map_auto_fallback_to_osm);
        setVersion(ms.map_config_version);
        setHasServerKey(ms.has_google_server_key);
        setMaskedKey(ms.google_maps_server_key_masked || '');
        setClientKeyInput(ms.google_maps_client_key || '');
      } else if (res.error) {
        onNotify?.(res.error, 'error');
      }
    });
  }, [isOpen, onNotify]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    const payload: Record<string, any> = {
      map_tiles_provider: tilesProvider,
      routing_provider: routingProvider,
      geocoding_provider: geocodingProvider,
      map_auto_fallback_to_osm: autoFallback,
      google_maps_client_key: clientKeyInput.trim(),
    };
    if (clearServerKey) {
      payload.clear_google_server_key = true;
    } else if (serverKeyInput.trim()) {
      payload.google_maps_server_key = serverKeyInput.trim();
    }

    const res = await api.updateMapSettings(payload);
    setSaving(false);
    if (res.data?.map_settings) {
      const ms = res.data.map_settings;
      setHasServerKey(ms.has_google_server_key);
      setMaskedKey(ms.google_maps_server_key_masked || '');
      setEffectiveTiles(ms.effective_map_tiles_provider);
      setVersion(ms.map_config_version);
      setServerKeyInput('');
      setClearServerKey(false);
      void refreshLiveMapConfig();
      onNotify?.(res.data.message || 'تم حفظ إعدادات الخرائط وبث التحديث لحظياً', 'success');
      onClose();
    } else {
      onNotify?.(res.error || 'تعذر حفظ إعدادات الخرائط', 'error');
    }
  };

  const handleTestGoogle = async () => {
    setTesting(true);
    setTestResults(null);
    const res = await api.testGoogleMapsKey(serverKeyInput.trim() || undefined);
    setTesting(false);
    if (res.data?.results) {
      setTestResults(res.data.results);
    } else {
      onNotify?.(res.error || 'تعذر فحص مفتاح Google Maps', 'error');
    }
  };

  const toggleCard = (
    active: boolean,
    title: string,
    desc: string,
    badge: string,
    onClick: () => void,
    disabled: boolean,
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`text-right p-3 rounded-2xl border transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
        active
          ? 'bg-primary/5 border-primary ring-2 ring-primary/15'
          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className={`text-xs font-extrabold ${active ? 'text-primary' : 'text-slate-800'}`}>
          {title}
        </span>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
            active ? 'bg-primary text-white' : 'bg-slate-200 text-slate-600'
          }`}
        >
          {badge}
        </span>
      </div>
      <p className="text-[11px] text-slate-500 leading-relaxed">{desc}</p>
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-[150] bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-4"
      dir="rtl"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 p-4 sm:p-5 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Map className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">
                إعدادات الخرائط والتوجيه والبحث (تبديل لحظي)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                إصدار الإعداد الحالي: <strong className="font-mono">v{version}</strong> • العرض الفعلي:{' '}
                <strong className={effectiveTiles === 'GOOGLE' ? 'text-blue-600' : 'text-emerald-600'}>
                  {effectiveTiles === 'GOOGLE' ? 'Google Maps' : 'OpenStreetMap'}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 flex-1 min-h-0 overflow-y-auto text-xs">
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
            </div>
          ) : (
            <>
              {!canEdit && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-bold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>للعرض فقط — تعديل مزود الخرائط ومفاتيح API متاح لمدير العمليات والأدمن فقط.</span>
                </div>
              )}

              {/* 1. Map Tiles Provider */}
              <div className="space-y-2">
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Map className="w-4 h-4 text-primary" />
                  <span>1. شكل الخريطة والبلاطات (Map Tiles)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {toggleCard(
                    tilesProvider === 'OSM',
                    'OpenStreetMap (مجاني)',
                    'خرائط OSM الحالية بكاش Redis + MinIO بدون أي تكلفة شهرية.',
                    'مجاني',
                    () => setTilesProvider('OSM'),
                    !canEdit,
                  )}
                  {toggleCard(
                    tilesProvider === 'GOOGLE',
                    'Google Maps (2D Tiles API)',
                    'تبديل فوري على كل التطبيقات المثبتة بدون إعادة بناء APK/IPA.',
                    'مدفوع',
                    () => setTilesProvider('GOOGLE'),
                    !canEdit,
                  )}
                </div>
              </div>

              {/* 2. Routing Provider */}
              <div className="space-y-2">
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Route className="w-4 h-4 text-primary" />
                  <span>2. حساب المسارات والطرق (Routing)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {toggleCard(
                    routingProvider === 'OSRM',
                    'OSRM المحلي (مجاني)',
                    'يستخدم حاوية foxshop_osrm المحلية لرسم الشوارع وحساب المسافات.',
                    'مجاني',
                    () => setRoutingProvider('OSRM'),
                    !canEdit,
                  )}
                  {toggleCard(
                    routingProvider === 'GOOGLE',
                    'Google Directions API',
                    'دقة أعلى في اتجاهات الشوارع المصرية وأوقات الوصول.',
                    'مدفوع',
                    () => setRoutingProvider('GOOGLE'),
                    !canEdit,
                  )}
                </div>
              </div>

              {/* 3. Geocoding Provider */}
              <div className="space-y-2">
                <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Search className="w-4 h-4 text-primary" />
                  <span>3. البحث والعنوان العكسي (Geocoding)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {toggleCard(
                    geocodingProvider === 'NOMINATIM',
                    'PostGIS + Photon / Nominatim',
                    'بحث محلي سريع ومجاني مع كاش Redis وMeilisearch.',
                    'مجاني',
                    () => setGeocodingProvider('NOMINATIM'),
                    !canEdit,
                  )}
                  {toggleCard(
                    geocodingProvider === 'GOOGLE',
                    'Google Geocoding API',
                    'تطابق أقوى لأسماء الأماكن والمعالم العربية والمحلية.',
                    'مدفوع',
                    () => setGeocodingProvider('GOOGLE'),
                    !canEdit,
                  )}
                </div>
              </div>

              {/* Fallback Toggle */}
              <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={autoFallback}
                  onChange={(e) => setAutoFallback(e.target.checked)}
                  className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500 disabled:opacity-60"
                />
                <div>
                  <div className="font-extrabold text-emerald-900">
                    رجوع تلقائي إلى OSM / OSRM / Nominatim عند تعذر Google
                  </div>
                  <p className="text-[11px] text-emerald-800/80 mt-0.5">
                    موصى به دائماً لمنع أي توقف في الخرائط أو حساب المسارات إذا انتهى الرصيد أو كان المفتاح غير مفعّل.
                  </p>
                </div>
              </label>

              {/* Google Maps API Keys */}
              {canEdit && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-primary" />
                      <span>مفاتيح Google Maps API</span>
                    </div>
                    <button
                      type="button"
                      disabled={testing || (!hasServerKey && !serverKeyInput.trim())}
                      onClick={() => void handleTestGoogle()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                      <span>{testing ? 'جاري الفحص...' : 'اختبار الاتصال بـ Google'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Server Key (للبلاطات + المسارات + البحث)
                      </label>
                      <input
                        type="password"
                        dir="ltr"
                        value={serverKeyInput}
                        disabled={clearServerKey}
                        onChange={(e) => setServerKeyInput(e.target.value)}
                        placeholder={
                          hasServerKey ? `محفوظ حالياً: ${maskedKey} (اتركه فارغاً للإبقاء)` : 'AIzaSy...'
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs disabled:opacity-50"
                      />
                      {hasServerKey && (
                        <label className="inline-flex items-center gap-1.5 mt-1 text-[11px] text-rose-600 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearServerKey}
                            onChange={(e) => setClearServerKey(e.target.checked)}
                          />
                          <span>مسح المفتاح السري المحفوظ</span>
                        </label>
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Client Key (عام للويب — اختياري)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={clientKeyInput}
                        onChange={(e) => setClientKeyInput(e.target.value)}
                        placeholder="AIzaSy..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs"
                      />
                    </div>
                  </div>

                  {!hasServerKey && (tilesProvider === 'GOOGLE' || routingProvider === 'GOOGLE' || geocodingProvider === 'GOOGLE') && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        لم يتم حفظ Server Key بعد — سيبقى النظام يعمل على البديل المحلي تلقائياً حتى تضيف مفتاحاً صالحاً.
                      </span>
                    </div>
                  )}

                  {testResults && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      {[
                        { label: 'Map Tiles API', res: testResults.tiles },
                        { label: 'Directions API', res: testResults.directions },
                        { label: 'Geocoding API', res: testResults.geocoding },
                      ].map((row) => (
                        <div
                          key={row.label}
                          className={`p-2.5 rounded-xl border text-[11px] ${
                            row.res.ok
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          <div className="font-extrabold flex items-center gap-1">
                            {row.res.ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{row.label}</span>
                          </div>
                          <div className="mt-1 break-words opacity-90">{row.res.detail}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            إغلاق
          </button>
          {canEdit && (
            <button
              type="submit"
              disabled={loading || saving}
              className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-extrabold disabled:opacity-50 flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>حفظ وبث التبديل لحظياً</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
