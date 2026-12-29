'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/lib/config';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useAddressStore } from '@/store/addressStore';
import { catalogService } from '@/services/catalogService';
import { OutlinedFloatingInput } from '@/components/auth/OutlinedFloatingInput';
import type { DeliveryZone } from '@/types/models';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

interface GeocodeSuggestion {
  display_name: string;
  lat: number;
  lng: number;
  is_in_zone?: boolean;
  zone_name?: string | null;
}

function getZoneCenter(zone: DeliveryZone): { lat: number; lng: number } | null {
  if (zone.center && Number.isFinite(zone.center.latitude) && Number.isFinite(zone.center.longitude)) {
    return { lat: Number(zone.center.latitude), lng: Number(zone.center.longitude) };
  }
  const poly = zone.polygon_coordinates;
  if (Array.isArray(poly) && poly.length >= 3) {
    let sumLat = 0;
    let sumLng = 0;
    let count = 0;
    for (const pt of poly) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const a = Number(pt[0]);
        const b = Number(pt[1]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          sumLat += a;
          sumLng += b;
          count += 1;
        }
      }
    }
    if (count > 0) return { lat: sumLat / count, lng: sumLng / count };
  }
  return null;
}

export function AddressPickerModal() {
  const open = useUiStore((s) => s.addressModalOpen);
  const setOpen = useUiStore((s) => s.setAddressModalOpen);
  const { t, locale, isRtl } = useT();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const addresses = useAddressStore((s) => s.addresses);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const setActiveAddress = useAddressStore((s) => s.setActiveAddress);
  const addAddress = useAddressStore((s) => s.addAddress);
  const deleteAddress = useAddressStore((s) => s.deleteAddress);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const lookupSeqRef = useRef(0);

  const [mode, setMode] = useState<'pick' | 'map'>('pick');
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [loadingZones, setLoadingZones] = useState(false);

  // Instant place search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  // Map + address form state
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: activeAddress?.latitude || APP_CONFIG.defaultCoordinates.latitude,
    lng: activeAddress?.longitude || APP_CONFIG.defaultCoordinates.longitude,
  });
  const [mapZoom, setMapZoom] = useState<number>(15);
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [inCoverage, setInCoverage] = useState<boolean>(true);
  const [checkingPoint, setCheckingPoint] = useState(false);

  const [title, setTitle] = useState('');
  const [street, setStreet] = useState('');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [apartment, setApartment] = useState('');
  const [instructions, setInstructions] = useState('');
  const [streetError, setStreetError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const Chevron = isRtl ? ChevronLeft : ChevronRight;
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const defaultFallbackCoords = useMemo(() => {
    if (activeAddress?.latitude && activeAddress?.longitude) {
      return { lat: Number(activeAddress.latitude), lng: Number(activeAddress.longitude) };
    }
    for (const z of zones) {
      const c = getZoneCenter(z);
      if (c) return c;
    }
    return {
      lat: APP_CONFIG.defaultCoordinates.latitude,
      lng: APP_CONFIG.defaultCoordinates.longitude,
    };
  }, [activeAddress, zones]);

  // Sync native <dialog> top-layer modal open/close
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Load served delivery zones whenever modal opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingZones(true);
    catalogService
      .getZones()
      .then((res) => {
        if (cancelled) return;
        const raw = res.data;
        const list = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.results)
          ? raw.results
          : Array.isArray(raw?.zones)
          ? raw.zones
          : [];
        setZones(list.filter((z) => z.is_active !== false));
      })
      .finally(() => {
        if (!cancelled) setLoadingZones(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Debounced instant geocode search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!open || q.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      const bias = activeAddress
        ? { lat: activeAddress.latitude, lng: activeAddress.longitude }
        : defaultFallbackCoords;
      const res = await catalogService.geocodeSearch(q, bias.lat, bias.lng);
      setSearching(false);
      setSearchResults(res.data?.results || []);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchQuery, open, activeAddress, defaultFallbackCoords]);

  const inspectPoint = useCallback(
    async (lat: number, lng: number, presetStreet?: string) => {
      const seq = ++lookupSeqRef.current;
      setCheckingPoint(true);
      const [zoneRes, revRes] = await Promise.all([
        catalogService.detectZone(lat, lng),
        presetStreet ? Promise.resolve(null) : catalogService.reverseGeocode(lat, lng),
      ]);
      if (seq !== lookupSeqRef.current) return;
      setCheckingPoint(false);

      const matched = zoneRes.data?.matched_zone || null;
      const allZones = zoneRes.data?.zones || zones;
      setZoneName(matched?.name || null);
      setInCoverage(allZones.length === 0 ? true : Boolean(matched));

      if (presetStreet) {
        setStreet(presetStreet);
        setStreetError(null);
      } else if (revRes?.data) {
        const resolved = (revRes.data.display_name || revRes.data.street || '').trim();
        if (resolved) {
          setStreet(resolved);
          setStreetError(null);
        }
      }
    },
    [zones]
  );

  const openMapAt = useCallback(
    (lat: number, lng: number, zoomLevel: number, presetStreet?: string) => {
      setCoords({ lat, lng });
      setMapZoom(zoomLevel);
      setMode('map');
      void inspectPoint(lat, lng, presetStreet);
    },
    [inspectPoint]
  );

  const handleUseCurrentLocation = (fromMap = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error(
        locale === 'en'
          ? 'Location services are unavailable in this browser'
          : 'المتصفح لا يدعم تحديد الموقع تلقائياً'
      );
      if (!fromMap) {
        openMapAt(defaultFallbackCoords.lat, defaultFallbackCoords.lng, 14);
      }
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        openMapAt(pos.coords.latitude, pos.coords.longitude, 16);
      },
      () => {
        setLocating(false);
        toast.error(
          locale === 'en'
            ? 'Could not detect your location. Please pick it on the map.'
            : 'تعذر الوصول لموقعك الحالي، يمكنك اختياره بسهولة على الخريطة.'
        );
        if (!fromMap) {
          openMapAt(defaultFallbackCoords.lat, defaultFallbackCoords.lng, 14);
        }
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleOpenMapFresh = () => {
    // If user already has an active address, start there; otherwise try GPS then first active zone
    if (activeAddress?.latitude && activeAddress?.longitude) {
      openMapAt(Number(activeAddress.latitude), Number(activeAddress.longitude), 15);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLocating(false);
          openMapAt(pos.coords.latitude, pos.coords.longitude, 15);
        },
        () => {
          setLocating(false);
          openMapAt(defaultFallbackCoords.lat, defaultFallbackCoords.lng, 14);
        },
        { enableHighAccuracy: false, timeout: 4500 }
      );
      return;
    }
    openMapAt(defaultFallbackCoords.lat, defaultFallbackCoords.lng, 14);
  };

  const handleSelectZone = (zone: DeliveryZone) => {
    const center = getZoneCenter(zone);
    if (!center) return;
    // Direct jump to zone center at zoom 14 — no GPS hijack!
    openMapAt(center.lat, center.lng, 14);
  };

  const handleSelectSearchSuggestion = (item: GeocodeSuggestion) => {
    setSearchQuery('');
    setSearchResults([]);
    openMapAt(item.lat, item.lng, 16, item.display_name);
  };

  const handleClose = () => {
    setMode('pick');
    setSearchQuery('');
    setSearchResults([]);
    setStreetError(null);
    setOpen(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inCoverage) {
      toast.error(
        locale === 'en'
          ? 'Delivery is not available in this area yet. Please choose a covered zone.'
          : 'التوصيل غير متوفر في هذه المنطقة حالياً، يرجى اختيار موقع داخل منطقة مغطاة.'
      );
      return;
    }
    if (!street.trim()) {
      setStreetError(
        locale === 'en'
          ? 'Please enter the street or neighborhood name'
          : 'يرجى إدخال اسم الشارع أو الحي'
      );
      setShakeKey((k) => k + 1);
      return;
    }

    setSaving(true);
    const res = await addAddress(
      {
        title: title.trim() || zoneName || (locale === 'en' ? 'Home' : 'المنزل'),
        street: street.trim(),
        building_number: building.trim() || undefined,
        floor: floor.trim() || undefined,
        apartment_number: apartment.trim() || undefined,
        delivery_instructions: instructions.trim() || undefined,
        latitude: coords.lat,
        longitude: coords.lng,
        is_default: true,
      },
      isAuthenticated
    );
    setSaving(false);

    if (res.ok) {
      toast.success(locale === 'en' ? 'Delivery address saved' : 'تم حفظ عنوان التوصيل بنجاح');
      handleClose();
    } else {
      toast.error(res.error || (locale === 'en' ? 'Could not save address' : 'تعذر حفظ العنوان'));
    }
  };

  // Fallback light-dismiss for Safari / browsers without HTMLDialogElement closedby
  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = dialogRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const quickLabels =
    locale === 'en'
      ? ['Home', 'Work', 'Other']
      : ['المنزل', 'العمل', 'عنوان آخر'];

  const savedList = addresses.length > 0 ? addresses : activeAddress ? [activeAddress] : [];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="address-modal-title"
      onClose={() => {
        if (open) handleClose();
      }}
      onPointerDown={(e) => {
        if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
          return;
        }
        pressedOutsideRef.current = isOutsideDialog(e);
      }}
      onPointerUp={(e) => {
        if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
          return;
        }
        if (pressedOutsideRef.current && isOutsideDialog(e)) {
          handleClose();
        }
        pressedOutsideRef.current = false;
      }}
      {...({ closedby: 'any' } as any)}
      className="nawlny-dialog m-auto w-[calc(100%-1.5rem)] max-w-xl"
    >
      <div className="bg-card rounded-3xl border border-subtle shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 h-16 border-b border-subtle flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'map' && (
              <button
                type="button"
                onClick={() => setMode('pick')}
                aria-label={locale === 'en' ? 'Back' : 'رجوع'}
                className="w-9 h-9 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center shrink-0 transition-colors"
              >
                <BackIcon className="w-[18px] h-[18px]" />
              </button>
            )}
            <h1 id="address-modal-title" className="font-extrabold text-base text-main truncate">
              {mode === 'pick'
                ? locale === 'en'
                  ? 'Delivery address'
                  : 'أين تريد التوصيل؟'
                : locale === 'en'
                ? 'Confirm pin & details'
                : 'تأكيد الموقع وتفاصيل العنوان'}
            </h1>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={locale === 'en' ? 'Close' : 'إغلاق'}
            className="w-9 h-9 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {mode === 'pick' ? (
            <>
              {/* Instant Search Input (Uber Eats / Noon style) */}
              <div className="relative">
                <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-4 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  enterKeyHint="search"
                  placeholder={
                    locale === 'en'
                      ? 'Search street, compound, or landmark...'
                      : 'ابحث عن الشارع، الكمبوند، أو أقرب معلم...'
                  }
                  className="w-full h-12 rounded-2xl bg-surface border border-subtle focus:border-[#D70F64] focus:ring-[3px] focus:ring-[#D70F64]/12 ps-11 pe-10 text-sm font-medium text-main placeholder:text-muted outline-none transition-all"
                />
                {searching ? (
                  <Loader2 className="w-4 h-4 text-brand animate-spin absolute top-1/2 -translate-y-1/2 end-3.5" />
                ) : searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                    }}
                    aria-label="مسح البحث"
                    className="w-6 h-6 rounded-full bg-surface-2 text-sub flex items-center justify-center absolute top-1/2 -translate-y-1/2 end-3"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Search autocomplete results */}
              {searchQuery.trim().length >= 2 && (
                <div className="rounded-2xl border border-subtle bg-card divide-y divide-[var(--border-subtle)] overflow-hidden">
                  {searching && searchResults.length === 0 ? (
                    <div className="p-4 text-xs text-sub text-center">
                      {locale === 'en' ? 'Searching places...' : 'جاري البحث عن الأماكن...'}
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="p-4 text-xs text-sub text-center">
                      {locale === 'en'
                        ? 'No matching places found — try picking directly on the map.'
                        : 'لم نعثر على نتائج مطابقة — يمكنك التحديد مباشرة على الخريطة.'}
                    </div>
                  ) : (
                    searchResults.map((item, idx) => (
                      <button
                        key={`${item.lat}-${item.lng}-${idx}`}
                        type="button"
                        onClick={() => handleSelectSearchSuggestion(item)}
                        className="w-full px-4 py-3 text-start hover:bg-surface transition-colors flex items-start gap-3"
                      >
                        <MapPin className="w-4 h-4 text-brand shrink-0 mt-1" />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold text-main line-clamp-2">
                            {item.display_name}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            {item.is_in_zone === false ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400">
                                {locale === 'en' ? 'Outside coverage' : 'خارج نطاق التوصيل'}
                              </span>
                            ) : (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                {item.zone_name
                                  ? locale === 'en'
                                    ? `Covered · ${item.zone_name}`
                                    : `ضمن التغطية · ${item.zone_name}`
                                  : locale === 'en'
                                  ? 'Covered'
                                  : 'ضمن التغطية'}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Clean hairline quick actions (zero technical GPS jargon) */}
              <div className="rounded-2xl border border-subtle bg-card divide-y divide-[var(--border-subtle)] overflow-hidden">
                <button
                  type="button"
                  disabled={locating}
                  onClick={() => handleUseCurrentLocation(false)}
                  className="w-full px-4 py-3.5 hover:bg-surface transition-colors flex items-center gap-3.5 text-start"
                >
                  <div className="w-10 h-10 rounded-full bg-brand-soft text-brand flex items-center justify-center shrink-0">
                    {locating ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" />
                    ) : (
                      <Navigation className="w-[18px] h-[18px]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-extrabold text-main">
                      {locale === 'en' ? 'Use my current location' : 'استخدم موقعي الحالي'}
                    </div>
                    <div className="text-xs text-sub">
                      {locale === 'en'
                        ? 'Detect your neighborhood automatically'
                        : 'تحديد موقعك تلقائياً لعرض أقرب المتاجر'}
                    </div>
                  </div>
                  <Chevron className="w-4 h-4 text-muted shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={handleOpenMapFresh}
                  className="w-full px-4 py-3.5 hover:bg-surface transition-colors flex items-center gap-3.5 text-start"
                >
                  <div className="w-10 h-10 rounded-full bg-surface text-main flex items-center justify-center shrink-0">
                    <MapIcon className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-extrabold text-main">
                      {locale === 'en' ? 'Pin location on map' : 'تحديد الموقع على الخريطة'}
                    </div>
                    <div className="text-xs text-sub">
                      {locale === 'en'
                        ? 'Drop a pin anywhere inside our delivery zones'
                        : 'حرّك الدبوس بدقة على باب العمارة أو الفيلا'}
                    </div>
                  </div>
                  <Chevron className="w-4 h-4 text-muted shrink-0" />
                </button>
              </div>

              {/* Dynamic served delivery zones */}
              {(loadingZones || zones.length > 0) && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-extrabold text-sub uppercase tracking-wide">
                      {locale === 'en' ? 'Available delivery areas' : 'مناطق التوصيل المتاحة'}
                    </h2>
                    {loadingZones && <Loader2 className="w-3.5 h-3.5 text-muted animate-spin" />}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {zones.map((z) => (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => handleSelectZone(z)}
                        className="px-3.5 py-2 rounded-full bg-surface hover:bg-brand-soft hover:text-brand border border-subtle hover:border-[#D70F64]/40 text-xs font-bold text-main transition-colors inline-flex items-center gap-1.5"
                      >
                        <MapPin className="w-3.5 h-3.5 text-brand" />
                        <span>{z.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Saved addresses */}
              {savedList.length > 0 && (
                <div className="space-y-2.5">
                  <h2 className="text-xs font-extrabold text-sub uppercase tracking-wide">
                    {locale === 'en' ? 'Saved addresses' : 'العناوين المحفوظة'}
                  </h2>
                  <div className="space-y-2">
                    {savedList.map((addr) => {
                      const selected = activeAddress?.id === addr.id;
                      return (
                        <div
                          key={addr.id}
                          onClick={() => {
                            setActiveAddress(addr);
                            handleClose();
                          }}
                          className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                            selected
                              ? 'border-[#D70F64] bg-brand-soft/70'
                              : 'border-subtle bg-card hover:bg-surface'
                          }`}
                        >
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              selected ? 'bg-brand text-white' : 'bg-surface text-sub'
                            }`}
                          >
                            {selected ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <MapPin className="w-4 h-4" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-extrabold text-sm text-main">{addr.title}</div>
                            <div className="text-xs text-sub mt-0.5 line-clamp-2">{addr.street}</div>
                          </div>
                          {isAuthenticated && !String(addr.id).startsWith('guest-') && (
                            <button
                              type="button"
                              aria-label={locale === 'en' ? 'Delete address' : 'حذف العنوان'}
                              onClick={(e) => {
                                e.stopPropagation();
                                void deleteAddress(addr.id);
                              }}
                              className="p-1.5 text-muted hover:text-red-500 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSave} noValidate className="space-y-4">
              {/* Interactive Map */}
              <div className="relative">
                <DynamicMap
                  center={coords}
                  zoom={mapZoom}
                  pickable
                  onPick={(c) => {
                    setCoords(c);
                    void inspectPoint(c.lat, c.lng);
                  }}
                  markers={[{ lat: coords.lat, lng: coords.lng, kind: 'pin', color: '#D70F64' }]}
                  className="w-full h-60 rounded-2xl overflow-hidden border border-subtle"
                />
                <button
                  type="button"
                  disabled={locating}
                  onClick={() => handleUseCurrentLocation(true)}
                  className="absolute top-3 end-3 z-[500] px-3 py-2 rounded-xl bg-card/95 backdrop-blur-sm border border-subtle text-xs font-extrabold text-main shadow-md flex items-center gap-1.5 hover:bg-surface transition-colors"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 text-brand animate-spin" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5 text-brand" />
                  )}
                  <span>{locale === 'en' ? 'My location' : 'موقعي الحالي'}</span>
                </button>
              </div>

              {/* Coverage status banner */}
              {checkingPoint ? (
                <div className="text-xs font-bold px-3.5 py-2.5 rounded-2xl bg-surface text-sub flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-brand shrink-0" />
                  <span>
                    {locale === 'en'
                      ? 'Checking delivery coverage & address...'
                      : 'جاري التحقق من التغطية وتحديد اسم الشارع...'}
                  </span>
                </div>
              ) : inCoverage ? (
                zoneName && (
                  <div className="text-xs font-bold px-3.5 py-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {locale === 'en'
                        ? `Inside delivery zone: ${zoneName}`
                        : `ضمن منطقة التوصيل: ${zoneName}`}
                    </span>
                  </div>
                )
              ) : (
                <div className="text-xs font-bold px-3.5 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {locale === 'en'
                        ? 'Delivery is not available here yet. Pick one of our covered areas below or tap inside the zone.'
                        : 'التوصيل غير متوفر في هذه النقطة حالياً. اختر إحدى المناطق المتاحة أدناه أو حرّك الدبوس داخل التغطية.'}
                    </span>
                  </div>
                  {zones.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {zones.map((z) => (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => handleSelectZone(z)}
                          className="px-2.5 py-1 rounded-full bg-card text-main text-[11px] font-bold border border-subtle hover:border-[#D70F64]"
                        >
                          {z.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Quick address label pills */}
              <div className="flex flex-wrap gap-2">
                {quickLabels.map((lbl) => {
                  const active = title === lbl;
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setTitle(lbl)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition-colors ${
                        active
                          ? 'bg-brand text-white border-transparent'
                          : 'bg-surface text-sub border-subtle hover:text-main'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              <OutlinedFloatingInput
                id="addr-title"
                name="address-label"
                label={locale === 'en' ? 'Address label (e.g. Home, Work)' : 'تسمية العنوان (المنزل، العمل...)'}
                value={title}
                onChange={setTitle}
                clearable
              />

              <OutlinedFloatingInput
                id="addr-street"
                name="street-address"
                label={locale === 'en' ? 'Street & neighborhood' : 'الشارع والحي'}
                value={street}
                onChange={(v) => {
                  setStreet(v);
                  if (streetError) setStreetError(null);
                }}
                autoComplete="street-address"
                clearable
                required
                error={streetError}
                shakeKey={shakeKey}
              />

              <div className="grid grid-cols-3 gap-2.5">
                <OutlinedFloatingInput
                  id="addr-building"
                  name="building"
                  label={locale === 'en' ? 'Bldg' : 'عمارة'}
                  value={building}
                  onChange={setBuilding}
                />
                <OutlinedFloatingInput
                  id="addr-floor"
                  name="floor"
                  label={locale === 'en' ? 'Floor' : 'دور'}
                  value={floor}
                  onChange={setFloor}
                />
                <OutlinedFloatingInput
                  id="addr-apt"
                  name="apartment"
                  label={locale === 'en' ? 'Apt' : 'شقة'}
                  value={apartment}
                  onChange={setApartment}
                />
              </div>

              <OutlinedFloatingInput
                id="addr-notes"
                name="delivery-notes"
                label={locale === 'en' ? 'Notes for captain (optional)' : 'ملاحظات للكابتن (اختياري)'}
                value={instructions}
                onChange={setInstructions}
                clearable
              />

              <button
                type="submit"
                disabled={saving || !inCoverage || checkingPoint}
                className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-50 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('loading')}</span>
                  </>
                ) : !inCoverage ? (
                  <span>{locale === 'en' ? 'Outside delivery coverage' : 'خارج مناطق التوصيل'}</span>
                ) : (
                  <span>{locale === 'en' ? 'Confirm & save address' : 'تأكيد وحفظ العنوان'}</span>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </dialog>
  );
}
