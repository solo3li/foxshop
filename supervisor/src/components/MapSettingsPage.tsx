import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Map as MapIcon,
  Route,
  Search,
  KeyRound,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
  Smartphone,
  Navigation,
  ExternalLink,
  History,
  Save,
  Eye,
  Bike,
  UserCheck,
} from 'lucide-react';
import { api, API_BASE_URL } from '../api/client';
import { createSupervisorBaseLayer, refreshLiveMapConfig } from '../utils/mapConfig';
import { escapeHtml } from '../utils/format';

interface MapSettingsPageProps {
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface AuditLogEntry {
  id: string;
  actor_name: string;
  actor_role: string;
  details: Record<string, any>;
  created_at: string | null;
}

interface HealthCheckResult {
  tiles: { ok: boolean; detail: string };
  directions: { ok: boolean; detail: string };
  geocoding: { ok: boolean; detail: string };
}

function decodePolyline(str: string): [number, number][] {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates: [number, number][] = [];
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    coordinates.push([lat / 1e5, lng / 1e5]);
  }
  return coordinates;
}

const CHANGE_LABELS: Record<string, string> = {
  map_tiles_provider: 'بلاطات الخريطة',
  routing_provider: 'مزود التوجيه',
  geocoding_provider: 'مزود البحث',
  map_auto_fallback_to_osm: 'الرجوع التلقائي لـ OSM',
  customer_show_in_app_map: 'خريطة العميل المباشرة',
  customer_show_external_google_maps_btn: 'زر Google للعميل',
  driver_show_in_app_map: 'خريطة الكابتن المباشرة',
  driver_show_external_nav_btn: 'زر الملاحة الخارجية للكابتن',
  driver_default_nav_app: 'تطبيق الملاحة الافتراضي',
  map_show_stores_customer: 'متاجر ناولني على خريطة العميل',
  map_show_stores_driver: 'متاجر ناولني على خريطة الكابتن',
  map_show_stores_supervisor: 'متاجر ناولني على خريطة المشرف',
  map_hide_stores_driver_on_trip: 'إخفاء المتاجر أثناء رحلة الكابتن',
  map_stores_color: 'لون متاجر ناولني على الخريطة',
  map_stores_style: 'شكل عرض متاجر ناولني',
  google_maps_client_key_updated: 'تحديث Client Key',
  google_maps_server_key_updated: 'تحديث Server Key',
  google_maps_server_key_cleared: 'مسح Server Key',
};

function formatChangeVal(val: any): string {
  if (typeof val === 'boolean') return val ? 'مفعّل' : 'موقوف';
  if (val === 'google') return 'Google Maps';
  if (val === 'waze') return 'Waze';
  if (val === 'apple') return 'Apple Maps';
  if (val === 'PIN_AND_LABEL') return 'نقطة + اسم';
  if (val === 'LABEL_ONLY') return 'اسم فقط';
  return String(val ?? '—');
}

function formatLogTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      numberingSystem: 'latn',
    });
  } catch {
    return iso;
  }
}

export const MapSettingsPage: React.FC<MapSettingsPageProps> = ({ onNotify }) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [canEdit, setCanEdit] = useState(false);
  const [hasServerKey, setHasServerKey] = useState(false);
  const [maskedKey, setMaskedKey] = useState('');
  const [version, setVersion] = useState(1);
  const [effectiveTiles, setEffectiveTiles] = useState<'OSM' | 'GOOGLE'>('OSM');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [tilesProvider, setTilesProvider] = useState<'OSM' | 'GOOGLE'>('OSM');
  const [routingProvider, setRoutingProvider] = useState<'OSRM' | 'GOOGLE'>('OSRM');
  const [geocodingProvider, setGeocodingProvider] = useState<'NOMINATIM' | 'GOOGLE'>('NOMINATIM');
  const [autoFallback, setAutoFallback] = useState(true);

  const [customerShowMap, setCustomerShowMap] = useState(true);
  const [customerShowExternalBtn, setCustomerShowExternalBtn] = useState(true);
  const [driverShowMap, setDriverShowMap] = useState(true);
  const [driverShowExternalBtn, setDriverShowExternalBtn] = useState(true);
  const [driverDefaultNavApp, setDriverDefaultNavApp] = useState<'google' | 'waze' | 'apple'>('google');

  const [showStoresCustomer, setShowStoresCustomer] = useState(true);
  const [showStoresDriver, setShowStoresDriver] = useState(true);
  const [showStoresSupervisor, setShowStoresSupervisor] = useState(true);
  const [hideStoresDriverOnTrip, setHideStoresDriverOnTrip] = useState(true);
  const [storesColor, setStoresColor] = useState('#D70F64');
  const [storesStyle, setStoresStyle] = useState<'PIN_AND_LABEL' | 'LABEL_ONLY'>('PIN_AND_LABEL');

  const [serverKeyInput, setServerKeyInput] = useState('');
  const [clientKeyInput, setClientKeyInput] = useState('');
  const [clearServerKey, setClearServerKey] = useState(false);

  const [testResults, setTestResults] = useState<HealthCheckResult | null>(null);
  const [recentLogs, setRecentLogs] = useState<AuditLogEntry[]>([]);

  const [previewMeta, setPreviewMeta] = useState<{
    leg1Km: number;
    leg1Min: number;
    leg2Km: number;
    leg2Min: number;
    provider: string;
    gmapsUrl: string;
  } | null>(null);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const previewMapRef = useRef<L.Map | null>(null);
  const previewTileRef = useRef<L.TileLayer | null>(null);
  const previewRouteLayerRef = useRef<L.LayerGroup | null>(null);

  const applyServerState = useCallback((ms: any, logs?: AuditLogEntry[]) => {
    setCanEdit(Boolean(ms.can_edit));
    setTilesProvider(ms.map_tiles_provider || 'OSM');
    setEffectiveTiles(ms.effective_map_tiles_provider || 'OSM');
    setRoutingProvider(ms.routing_provider || 'OSRM');
    setGeocodingProvider(ms.geocoding_provider || 'NOMINATIM');
    setAutoFallback(ms.map_auto_fallback_to_osm !== false);
    setCustomerShowMap(ms.customer_show_in_app_map !== false);
    setCustomerShowExternalBtn(ms.customer_show_external_google_maps_btn !== false);
    setDriverShowMap(ms.driver_show_in_app_map !== false);
    setDriverShowExternalBtn(ms.driver_show_external_nav_btn !== false);
    setDriverDefaultNavApp(ms.driver_default_nav_app || 'google');
    setShowStoresCustomer(ms.map_show_stores_customer !== false);
    setShowStoresDriver(ms.map_show_stores_driver !== false);
    setShowStoresSupervisor(ms.map_show_stores_supervisor !== false);
    setHideStoresDriverOnTrip(ms.map_hide_stores_driver_on_trip !== false);
    setStoresColor(ms.map_stores_color || '#D70F64');
    setStoresStyle(ms.map_stores_style === 'LABEL_ONLY' ? 'LABEL_ONLY' : 'PIN_AND_LABEL');
    setVersion(Number(ms.map_config_version || 1));
    setHasServerKey(Boolean(ms.has_google_server_key));
    setMaskedKey(ms.google_maps_server_key_masked || '');
    setClientKeyInput(ms.google_maps_client_key || '');
    setUpdatedAt(ms.updated_at || null);
    if (Array.isArray(logs)) {
      setRecentLogs(logs);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    const res = await api.getMapSettings();
    setLoading(false);
    if (res.data?.map_settings) {
      applyServerState(res.data.map_settings, res.data.recent_logs);
    } else if (res.error) {
      onNotify?.(res.error, 'error');
    }
  }, [applyServerState, onNotify]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const loadPreviewRoute = useCallback(async (provider: 'OSRM' | 'GOOGLE') => {
    setPreviewLoading(true);
    const res = await api.previewMapRoute(provider);
    setPreviewLoading(false);
    const data = res.data;
    const layer = previewRouteLayerRef.current;
    const map = previewMapRef.current;
    if (!data || !layer || !map) return;

    layer.clearLayers();
    const bounds = L.latLngBounds([]);

    const addMarker = (pt: { lat: number; lng: number; label: string }, color: string, shortText: string) => {
      bounds.extend([pt.lat, pt.lng]);
      const icon = L.divIcon({
        className: 'preview-pin',
        html: `<div style="display:flex;flex-direction:column;align-items:center;font-family:'Tajawal',sans-serif;">
          <div style="background:rgba(255,255,255,0.95);border:1px solid ${color};color:#0f172a;font-size:10px;font-weight:800;padding:1px 6px;border-radius:999px;white-space:nowrap;margin-bottom:2px;box-shadow:0 1px 4px rgba(0,0,0,0.12);">${escapeHtml(pt.label)}</div>
          <div style="width:22px;height:22px;border-radius:11px;background:${color};border:2px solid #fff;color:#fff;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${escapeHtml(shortText)}</div>
        </div>`,
        iconSize: [120, 44],
        iconAnchor: [60, 42],
      });
      layer.addLayer(L.marker([pt.lat, pt.lng], { icon }));
    };

    addMarker(data.origin, '#0284c7', 'ك');
    addMarker(data.store, '#D70F64', 'م');
    addMarker(data.customer, '#10B981', 'ع');

    if (data.leg1?.polyline) {
      const pts1 = decodePolyline(data.leg1.polyline);
      if (pts1.length > 1) {
        pts1.forEach((p) => bounds.extend(p));
        layer.addLayer(L.polyline(pts1, { color: '#D70F64', weight: 4.5, opacity: 0.92 }));
      }
    }
    if (data.leg2?.polyline) {
      const pts2 = decodePolyline(data.leg2.polyline);
      if (pts2.length > 1) {
        pts2.forEach((p) => bounds.extend(p));
        layer.addLayer(L.polyline(pts2, { color: '#475569', weight: 3.5, opacity: 0.72, dashArray: '6, 6' }));
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: true });
    }

    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${data.origin.lat},${data.origin.lng}&waypoints=${data.store.lat},${data.store.lng}&destination=${data.customer.lat},${data.customer.lng}&travelmode=driving`;

    setPreviewMeta({
      leg1Km: Number(data.leg1?.distance_km || 0),
      leg1Min: Number(data.leg1?.duration_mins || 0),
      leg2Km: Number(data.leg2?.distance_km || 0),
      leg2Min: Number(data.leg2?.duration_mins || 0),
      provider: data.leg1?.provider || data.requested_provider || provider,
      gmapsUrl,
    });
  }, []);

  // Init preview Leaflet map once data finishes loading
  useEffect(() => {
    if (loading || !previewContainerRef.current || previewMapRef.current) return;

    const map = L.map(previewContainerRef.current, {
      center: [30.149, 31.622],
      zoom: 13,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    const tileProvider = tilesProvider === 'GOOGLE' && hasServerKey ? 'GOOGLE' : 'OSM';
    previewTileRef.current = createSupervisorBaseLayer(L, { effective_map_tiles_provider: tileProvider, map_config_version: version } as any, 'light', tileProvider, version).addTo(map);

    previewRouteLayerRef.current = L.layerGroup().addTo(map);
    previewMapRef.current = map;

    void loadPreviewRoute(routingProvider);

    return () => {
      previewTileRef.current = null;
      previewRouteLayerRef.current = null;
      map.remove();
      previewMapRef.current = null;
    };
  }, [loading]);

  // Swap preview tile layer when user toggles tilesProvider
  useEffect(() => {
    const map = previewMapRef.current;
    if (!map) return;
    if (previewTileRef.current) {
      map.removeLayer(previewTileRef.current);
    }
    const tileProvider = tilesProvider === 'GOOGLE' && (hasServerKey || serverKeyInput.trim()) ? 'GOOGLE' : 'OSM';
    previewTileRef.current = createSupervisorBaseLayer(L, { effective_map_tiles_provider: tileProvider, map_config_version: version } as any, 'light', tileProvider, version).addTo(map);
    previewTileRef.current.bringToBack?.();
  }, [tilesProvider, hasServerKey, serverKeyInput, version]);

  // Reload preview route when user toggles routingProvider
  useEffect(() => {
    if (!previewMapRef.current || loading) return;
    void loadPreviewRoute(routingProvider);
  }, [routingProvider, loading, loadPreviewRoute]);

  const handleTestGoogle = async () => {
    setTesting(true);
    const res = await api.testGoogleMapsKey(serverKeyInput.trim() || undefined);
    setTesting(false);
    if (res.data?.results) {
      setTestResults(res.data.results);
      const okCount = Object.values(res.data.results).filter((r) => r.ok).length;
      onNotify?.(`تم فحص Google APIs: ${okCount}/3 خدمات متصلة بنجاح`, okCount === 3 ? 'success' : 'info');
    } else {
      onNotify?.(res.error || 'تعذر فحص مفتاح Google Maps', 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    const payload: Record<string, any> = {
      map_tiles_provider: tilesProvider,
      routing_provider: routingProvider,
      geocoding_provider: geocodingProvider,
      map_auto_fallback_to_osm: autoFallback,
      customer_show_in_app_map: customerShowMap,
      customer_show_external_google_maps_btn: customerShowExternalBtn,
      driver_show_in_app_map: driverShowMap,
      driver_show_external_nav_btn: driverShowExternalBtn,
      driver_default_nav_app: driverDefaultNavApp,
      map_show_stores_customer: showStoresCustomer,
      map_show_stores_driver: showStoresDriver,
      map_show_stores_supervisor: showStoresSupervisor,
      map_hide_stores_driver_on_trip: hideStoresDriverOnTrip,
      map_stores_color: storesColor,
      map_stores_style: storesStyle,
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
      applyServerState(res.data.map_settings, res.data.recent_logs);
      setServerKeyInput('');
      setClearServerKey(false);
      void refreshLiveMapConfig();
      onNotify?.(res.data.message || 'تم حفظ إعدادات الخرائط وبث التحديث لحظياً', 'success');
    } else {
      onNotify?.(res.error || 'تعذر حفظ إعدادات الخرائط', 'error');
    }
  };

  const renderProviderOption = (
    active: boolean,
    title: string,
    desc: string,
    badge: string,
    onClick: () => void,
    disabled: boolean
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`text-right p-3.5 rounded-2xl border transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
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

  const renderSwitchRow = (
    checked: boolean,
    onChange: (val: boolean) => void,
    title: string,
    desc: string,
    disabled: boolean
  ) => (
    <label
      className={`flex items-start justify-between gap-3 p-3.5 rounded-2xl border transition ${
        checked ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
      } ${disabled ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer hover:border-slate-300'}`}
    >
      <div className="min-w-0">
        <div className="text-xs font-extrabold text-slate-900">{title}</div>
        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{desc}</p>
      </div>
      <input
        type="checkbox"
        role="switch"
        className="ios-switch-lg shrink-0 mt-0.5"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-primary mx-auto mb-3" />
        <p className="text-xs font-bold text-slate-500">جارٍ تحميل إعدادات الخرائط والملاحة...</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-5 max-w-7xl mx-auto" dir="rtl">
      {/* Top Status & Quick Action Bar */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <MapIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                إعدادات الخرائط والملاحة والتتبع
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">
                v{version}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                  effectiveTiles === 'GOOGLE'
                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}
              >
                العرض الفعلي: {effectiveTiles === 'GOOGLE' ? 'Google Maps' : 'OpenStreetMap'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              تتحكم هذه الصفحة لحظياً في مزود الخرائط، المسارات، البحث، وأزرار فتح خرائط Google في تطبيقي العميل والكابتن بدون إعادة بناء.
              {updatedAt ? ` • آخر تحديث: ${formatLogTime(updatedAt)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              disabled={testing || (!hasServerKey && !serverKeyInput.trim())}
              onClick={() => void handleTestGoogle()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'جاري الفحص...' : 'اختبار الاتصال بـ Google'}</span>
            </button>
          )}
          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-extrabold shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>حفظ وبث التحديث لحظياً</span>
            </button>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>وضع القراءة فقط — تعديل مزود الخرائط ومفاتيح API وخيارات التطبيقات متاح لمدير العمليات والأدمن فقط.</span>
        </div>
      )}

      {/* Live Health Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            key: 'tiles' as const,
            title: 'بلاطات الخريطة (Map Tiles)',
            icon: MapIcon,
            active: tilesProvider === 'GOOGLE' ? 'Google 2D Tiles' : 'OpenStreetMap',
            effective: effectiveTiles === 'GOOGLE' ? 'يعمل الآن: Google' : 'يعمل الآن: OSM',
            result: testResults?.tiles,
          },
          {
            key: 'directions' as const,
            title: 'حساب المسارات (Directions)',
            icon: Route,
            active: routingProvider === 'GOOGLE' ? 'Google Directions API' : 'OSRM المحلي',
            effective: routingProvider === 'GOOGLE' && !hasServerKey ? 'احتياطي: OSRM' : `الأساسي: ${routingProvider}`,
            result: testResults?.directions,
          },
          {
            key: 'geocoding' as const,
            title: 'البحث والعناوين (Geocoding)',
            icon: Search,
            active: geocodingProvider === 'GOOGLE' ? 'Google Geocoding API' : 'Nominatim / PostGIS',
            effective: geocodingProvider === 'GOOGLE' && !hasServerKey ? 'احتياطي: Nominatim' : `الأساسي: ${geocodingProvider}`,
            result: testResults?.geocoding,
          },
        ].map((card) => {
          const Icon = card.icon;
          const ok = card.result?.ok;
          return (
            <div
              key={card.key}
              className={`bg-white rounded-2xl border p-4 shadow-sm flex flex-col gap-2 ${
                card.result
                  ? ok
                    ? 'border-emerald-200 bg-emerald-50/20'
                    : 'border-rose-200 bg-rose-50/20'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 truncate">{card.title}</div>
                </div>
                {card.result ? (
                  ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  )
                ) : (
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                )}
              </div>
              <div className="text-[11px] text-slate-600">
                المختار: <strong className="text-slate-900">{card.active}</strong>
              </div>
              <div className="text-[11px] text-slate-500">
                {card.result ? (
                  <span className={ok ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold break-words'}>
                    {card.result.detail}
                  </span>
                ) : (
                  card.effective
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Split: Providers & Feature Flags (right) + Live Preview Map (left) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-5">
          {/* 1. Providers Section */}
          <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <MapIcon className="w-4 h-4 text-primary" />
              <span>1. مزودو الخريطة والمسارات والبحث (مستقلين)</span>
            </h3>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">شكل الخريطة والبلاطات (Map Tiles)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {renderProviderOption(
                  tilesProvider === 'OSM',
                  'OpenStreetMap (مجاني)',
                  'كاش Redis + MinIO بدون أي تكلفة شهرية.',
                  'مجاني',
                  () => setTilesProvider('OSM'),
                  !canEdit
                )}
                {renderProviderOption(
                  tilesProvider === 'GOOGLE',
                  'Google Maps (2D Tiles API)',
                  'تبديل فوري على كل التطبيقات المثبتة بدون إعادة بناء.',
                  'مدفوع',
                  () => setTilesProvider('GOOGLE'),
                  !canEdit
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">حساب المسارات والطرق (Routing)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {renderProviderOption(
                  routingProvider === 'OSRM',
                  'OSRM المحلي (مجاني)',
                  'يستخدم حاوية foxshop_osrm المحلية لرسم الشوارع.',
                  'مجاني',
                  () => setRoutingProvider('OSRM'),
                  !canEdit
                )}
                {renderProviderOption(
                  routingProvider === 'GOOGLE',
                  'Google Directions API',
                  'دقة أعلى في اتجاهات الشوارع المصرية وأوقات الوصول.',
                  'مدفوع',
                  () => setRoutingProvider('GOOGLE'),
                  !canEdit
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">البحث والعنوان العكسي (Geocoding)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {renderProviderOption(
                  geocodingProvider === 'NOMINATIM',
                  'PostGIS + Photon / Nominatim',
                  'بحث محلي سريع ومجاني مع كاش Redis.',
                  'مجاني',
                  () => setGeocodingProvider('NOMINATIM'),
                  !canEdit
                )}
                {renderProviderOption(
                  geocodingProvider === 'GOOGLE',
                  'Google Geocoding API',
                  'تطابق أقوى لأسماء الأماكن والمعالم العربية والمحلية.',
                  'مدفوع',
                  () => setGeocodingProvider('GOOGLE'),
                  !canEdit
                )}
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={autoFallback}
                onChange={(e) => setAutoFallback(e.target.checked)}
                className="mt-0.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500 disabled:opacity-60"
              />
              <div>
                <div className="text-xs font-extrabold text-emerald-900">
                  رجوع تلقائي إلى OSM / OSRM / Nominatim عند تعذر Google
                </div>
                <p className="text-[11px] text-emerald-800/80 mt-0.5">
                  موصى به دائماً لمنع أي توقف في الخرائط أو المسارات إذا انتهى الرصيد أو كان أحد Google APIs غير مفعّل.
                </p>
              </div>
            </label>
          </div>

          {/* 2. Customer & Driver Remote Feature Flags */}
          <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-primary" />
              <span>2. التحكم عن بُعد في خرائط تطبيقي العميل والكابتن</span>
            </h3>

            <div className="space-y-2.5">
              <div className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>تطبيق العميل (تتبع الطلب المباشر)</span>
              </div>
              {renderSwitchRow(
                customerShowMap,
                setCustomerShowMap,
                'عرض الخريطة المباشرة داخل تطبيق العميل',
                'عند الإيقاف يظهر للعميل ملخص الحالة وزر الفتح في خرائط Google مباشرة بدون استهلاك بلاطات.',
                !canEdit
              )}
              {renderSwitchRow(
                customerShowExternalBtn,
                setCustomerShowExternalBtn,
                'إظهار زر «فتح المسار في خرائط Google» للعميل (بأسلوب InstaShop)',
                'يفتح المسار الذكي حسب مرحلة الطلب (كابتن → متجر → عميل قبل الاستلام، أو كابتن → عميل بعد الاستلام) مجاناً بدون أي استهلاك API.',
                !canEdit
              )}
            </div>

            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Bike className="w-3.5 h-3.5 text-primary" />
                <span>تطبيق الكابتن (الملاحة الحية)</span>
              </div>
              {renderSwitchRow(
                driverShowMap,
                setDriverShowMap,
                'عرض الخريطة المباشرة داخل تطبيق الكابتن',
                'تحكم لحظي في الخريطة التفاعلية داخل شاشة الرادار والتوصيل لدى الكابتن.',
                !canEdit
              )}
              {renderSwitchRow(
                driverShowExternalBtn,
                setDriverShowExternalBtn,
                'إظهار زر الملاحة الخارجية السريع للكابتن',
                'يُمكّن الكابتن من فتح الوجهة في Google Maps أو Waze أو Apple Maps بضغطة واحدة.',
                !canEdit
              )}

              <div className="pt-1">
                <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-sky-600" />
                  <span>تطبيق الملاحة الافتراضي للكباتن (يمكن لكل كابتن تخصيصه من إعداداته)</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'google' as const, label: 'Google Maps' },
                    { id: 'waze' as const, label: 'Waze' },
                    { id: 'apple' as const, label: 'Apple Maps' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setDriverDefaultNavApp(opt.id)}
                      className={`py-2 px-3 rounded-xl border text-xs font-extrabold transition cursor-pointer disabled:opacity-60 ${
                        driverDefaultNavApp === opt.id
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full border-2 border-white shadow-sm" style={{ backgroundColor: storesColor }} />
                  <span>تمييز متاجر ناولني على خريطة Martin (لكل تطبيق)</span>
                </div>
                <span className="text-[10px] font-bold text-slate-500">يطبق لحظياً</span>
              </div>

              <div className="space-y-2">
                {renderSwitchRow(
                  showStoresCustomer,
                  setShowStoresCustomer,
                  'إظهار متاجر ناولني على خريطة العميل',
                  'يعرض نقاط وأسماء متاجر ناولني النشطة ليتعرف العميل على المتاجر القريبة منه.',
                  !canEdit
                )}
                {renderSwitchRow(
                  showStoresDriver,
                  setShowStoresDriver,
                  'إظهار متاجر ناولني على خريطة الكابتن',
                  'مفيد للكابتن أثناء الانتظار لمعرفة مناطق تمركز المتاجر.',
                  !canEdit
                )}
                {showStoresDriver && renderSwitchRow(
                  hideStoresDriverOnTrip,
                  setHideStoresDriverOnTrip,
                  'إخفاؤها تلقائياً أثناء رحلة الكابتن النشطة',
                  'يمنع تداخل نقاط المتاجر الأخرى مع دبوس المتجر الحالي أثناء التوصيل.',
                  !canEdit
                )}
                {renderSwitchRow(
                  showStoresSupervisor,
                  setShowStoresSupervisor,
                  'إظهار متاجر ناولني على رادار المشرف',
                  'يعرض توزيع المتاجر النشطة بجانب الكباتن في لوحة التشغيل.',
                  !canEdit
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-600 block">لون تمييز المتاجر</label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {['#D70F64', '#EA580C', '#2563EB', '#059669', '#475569'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setStoresColor(hex)}
                        className={`w-7 h-7 rounded-full border-2 transition disabled:opacity-50 ${
                          storesColor.toUpperCase() === hex
                            ? 'border-slate-900 scale-110 shadow-sm'
                            : 'border-white ring-1 ring-slate-200'
                        }`}
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                    <input
                      type="color"
                      disabled={!canEdit}
                      value={/^#[0-9A-Fa-f]{6}$/.test(storesColor) ? storesColor : '#D70F64'}
                      onChange={(e) => setStoresColor(e.target.value.toUpperCase())}
                      className="w-8 h-7 rounded cursor-pointer border border-slate-200 disabled:opacity-50"
                      title="لون مخصص"
                    />
                    <span className="text-[11px] font-mono text-slate-500">{storesColor.toUpperCase()}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-600 block">شكل العرض</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setStoresStyle('PIN_AND_LABEL')}
                      className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition disabled:opacity-50 ${
                        storesStyle === 'PIN_AND_LABEL'
                          ? 'bg-primary/5 border-primary text-primary'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      نقطة + اسم
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setStoresStyle('LABEL_ONLY')}
                      className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition disabled:opacity-50 ${
                        storesStyle === 'LABEL_ONLY'
                          ? 'bg-primary/5 border-primary text-primary'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      اسم فقط
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. API Keys */}
          {canEdit && (
            <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-primary" />
                  <span>3. مفاتيح Google Maps API</span>
                </h3>
                {hasServerKey && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    Server Key محفوظ: <span className="font-mono">{maskedKey}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Server Key (للبلاطات + المسارات + البحث)
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={serverKeyInput}
                    disabled={clearServerKey}
                    onChange={(e) => setServerKeyInput(e.target.value)}
                    placeholder={
                      hasServerKey ? `محفوظ: ${maskedKey} (اتركه فارغاً للإبقاء)` : 'AIzaSy...'
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-xs disabled:opacity-50"
                  />
                  {hasServerKey && (
                    <label className="inline-flex items-center gap-1.5 mt-1.5 text-[11px] text-rose-600 font-semibold cursor-pointer">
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
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Client Key (عام للويب — اختياري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={clientKeyInput}
                    onChange={(e) => setClientKeyInput(e.target.value)}
                    placeholder="AIzaSy..."
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-xs"
                  />
                </div>
              </div>

              {!hasServerKey &&
                (tilesProvider === 'GOOGLE' || routingProvider === 'GOOGLE' || geocodingProvider === 'GOOGLE') && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>لم يتم حفظ Server Key بعد — سيعمل البديل المحلي تلقائياً حتى تضيف مفتاحاً صالحاً.</span>
                  </div>
                )}
            </div>
          )}
        </div>

        {/* Left Column: Live Interactive Preview Map + Audit Log */}
        <div className="xl:col-span-5 space-y-5">
          {/* Live Route & Tile Preview */}
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">معاينة حية للمسار والخريطة</h3>
                  <p className="text-[11px] text-slate-500">تجربة مدينة الشروق تتحدث فور تبديل المزود</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadPreviewRoute(routingProvider)}
                disabled={previewLoading}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-50 shrink-0 cursor-pointer"
                title="إعادة حساب مسار المعاينة"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${previewLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="relative isolate h-[320px] w-full bg-slate-100">
              <div ref={previewContainerRef} className="w-full h-full z-0" />
              {previewLoading && (
                <div className="absolute top-3 left-3 z-[400] bg-white/95 backdrop-blur-sm px-2.5 py-1 rounded-full border border-slate-200 shadow-sm text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin text-primary" />
                  <span>جارٍ حساب المسار...</span>
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50/70 border-t border-slate-100 space-y-3 text-xs">
              {previewMeta ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">
                      المزود المستخدم للمعاينة:{' '}
                      <strong className={previewMeta.provider === 'GOOGLE' ? 'text-blue-700' : 'text-emerald-700'}>
                        {previewMeta.provider}
                      </strong>
                    </span>
                    <div className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                        كابتن→متجر: {previewMeta.leg1Km} كم ({previewMeta.leg1Min} د)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">
                        متجر→عميل: {previewMeta.leg2Km} كم ({previewMeta.leg2Min} د)
                      </span>
                    </div>
                  </div>
                  <a
                    href={previewMeta.gmapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>تجربة فتح المسار في خرائط Google الخارجية</span>
                  </a>
                </>
              ) : (
                <div className="text-center text-slate-400">لم يتم تحميل مسار المعاينة بعد</div>
              )}
            </div>
          </div>

          {/* Audit Log */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center gap-2">
              <History className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-black text-slate-900">آخر تغييرات إعدادات الخرائط</h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
              {recentLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">لا توجد تعديلات مسجلة بعد</div>
              ) : (
                recentLogs.map((log) => {
                  const entries = Object.entries(log.details || {});
                  return (
                    <div key={log.id} className="p-3.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-800 truncate">{log.actor_name}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">{formatLogTime(log.created_at)}</span>
                      </div>
                      {entries.length === 0 ? (
                        <div className="text-[11px] text-slate-400">حفظ بدون تغيير قيم</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {entries.map(([k, v]) => {
                            const label = CHANGE_LABELS[k] || k;
                            const text =
                              v && typeof v === 'object' && 'from' in v && 'to' in v
                                ? `${label}: ${formatChangeVal(v.from)} ← ${formatChangeVal(v.to)}`
                                : label;
                            return (
                              <span
                                key={k}
                                className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold"
                              >
                                {text}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
};

export default MapSettingsPage;
