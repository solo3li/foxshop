'use client';

import React, { use, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Check,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  MapPin,
  MessageCircle,
  Phone,
  Receipt,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { toast } from 'sonner';
import { orderService } from '@/services/orderService';
import { centrifugo } from '@/services/centrifugo';
import { buildExternalGoogleMapsUrl } from '@/lib/media';
import { ORDER_STATUS_META } from '@/lib/sectors';
import { formatCurrency } from '@/lib/config';
import { useMapConfigStore } from '@/store/mapConfigStore';
import { useT } from '@/store/uiStore';
import type { MapMarkerPoint } from '@/components/map/DynamicMap';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

const TIMELINE_STEPS = [
  {
    key: 'PENDING',
    ar: 'تم استلام الطلب',
    en: 'Order received',
    subAr: 'بانتظار تأكيد المتجر',
    subEn: 'Waiting for store confirmation',
    minStep: 0,
  },
  {
    key: 'PREPARING',
    ar: 'جاري التجهيز',
    en: 'Being prepared',
    subAr: 'المتجر يحضّر طلبك الآن',
    subEn: 'The store is preparing your order',
    minStep: 1,
  },
  {
    key: 'ON_THE_WAY',
    ar: 'الكابتن في الطريق إليك',
    en: 'Captain on the way',
    subAr: 'طلبك في طريقه لباب بيتك',
    subEn: 'Heading directly to your doorstep',
    minStep: 4,
  },
  {
    key: 'DELIVERED',
    ar: 'تم التسليم بنجاح',
    en: 'Delivered',
    subAr: 'بالهناء والشفاء!',
    subEn: 'Enjoy your order!',
    minStep: 5,
  },
];

export default function OrderTrackingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t, locale, isRtl } = useT();
  const queryClient = useQueryClient();
  const mapConfig = useMapConfigStore((s) => s.config);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const [liveDriverCoords, setLiveDriverCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data: order, isLoading } = useQuery({
    queryKey: ['order-tracking', id],
    queryFn: async () => (await orderService.getOrderDetails(id)).data,
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (!id) return;
    centrifugo.connect();
    const unsub = centrifugo.subscribe(`orders:order_${id}`, (data) => {
      if (!data) return;
      if (data.latitude != null && data.longitude != null && !data.location_hidden) {
        setLiveDriverCoords({ lat: Number(data.latitude), lng: Number(data.longitude) });
      }
      if (
        data.event !== 'DRIVER_LOCATION' &&
        (data.status || data.trip_status || data.event === 'RETURN_UPDATED')
      ) {
        queryClient.invalidateQueries({ queryKey: ['order-tracking', id] });
      }
    });
    return () => unsub();
  }, [id, queryClient]);

  const restLoc = useMemo(() => {
    const lat = Number(order?.restaurant_latitude);
    const lng = Number(order?.restaurant_longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : null;
  }, [order?.restaurant_latitude, order?.restaurant_longitude]);

  const custLoc = useMemo(() => {
    const lat = Number(order?.delivery_address_snapshot?.latitude);
    const lng = Number(order?.delivery_address_snapshot?.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : null;
  }, [order?.delivery_address_snapshot?.latitude, order?.delivery_address_snapshot?.longitude]);

  const driverLoc = useMemo(() => {
    if (liveDriverCoords) return liveDriverCoords;
    const lat = Number(order?.delivery_info?.driver_latitude);
    const lng = Number(order?.delivery_info?.driver_longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : null;
  }, [liveDriverCoords, order?.delivery_info?.driver_latitude, order?.delivery_info?.driver_longitude]);

  const externalMapsUrl = useMemo(() => {
    const status = order?.status || '';
    if (status === 'ON_THE_WAY' || status === 'OUT_FOR_DELIVERY') {
      return buildExternalGoogleMapsUrl({
        origin: driverLoc || restLoc,
        destination: custLoc,
      });
    }
    return buildExternalGoogleMapsUrl({
      origin: driverLoc || restLoc,
      destination: custLoc,
      waypoints: driverLoc && restLoc ? [restLoc] : undefined,
    });
  }, [order?.status, driverLoc, restLoc, custLoc]);

  const markers = useMemo<MapMarkerPoint[]>(() => {
    const pts: MapMarkerPoint[] = [];
    if (restLoc) pts.push({ ...restLoc, kind: 'store', color: '#18181B', label: order?.restaurant_name });
    if (custLoc) {
      pts.push({
        ...custLoc,
        kind: 'customer',
        color: '#059669',
        label: locale === 'ar' ? 'عنوانك' : 'Your location',
      });
    }
    if (driverLoc) {
      pts.push({
        ...driverLoc,
        kind: 'driver',
        color: '#D70F64',
        label: order?.delivery_info?.driver_name || (locale === 'ar' ? 'الكابتن' : 'Captain'),
      });
    }
    return pts;
  }, [restLoc, custLoc, driverLoc, order?.restaurant_name, order?.delivery_info?.driver_name, locale]);

  const copyText = async (key: string, val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {}
  };

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="h-14 rounded-2xl bg-surface animate-pulse" />
        <div className="h-[360px] rounded-3xl bg-surface animate-pulse" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-3xl mx-auto p-12 text-center text-sub font-bold">
        {locale === 'ar' ? 'تعذر العثور على الطلب' : 'Order not found'}
      </div>
    );
  }

  const meta = ORDER_STATUS_META[order.status] || ORDER_STATUS_META.PENDING;
  const center = driverLoc || custLoc || restLoc || { lat: 30.1496, lng: 31.6305 };
  const showInAppMap = mapConfig.customer_show_in_app_map;
  const showExternalBtn = mapConfig.customer_show_external_google_maps_btn && Boolean(custLoc);
  const isDelivered = order.status === 'DELIVERED';
  const isCancelled = order.status === 'CANCELLED';

  const activeStepIdx = isDelivered
    ? 3
    : meta.step >= 4
    ? 2
    : meta.step >= 1
    ? 1
    : 0;

  const cleanDriverPhone = (order.delivery_info?.driver_phone || '').replace(/[^0-9]/g, '');

  return (
    <div className="max-w-6xl mx-auto px-4 py-4 sm:py-6 space-y-5">
      {/* Compact Clean Header (no wrapped long order number!) */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Link
            href={`/orders/${order.id}`}
            aria-label={locale === 'ar' ? 'رجوع' : 'Back'}
            className="w-10 h-10 rounded-full bg-surface hover:bg-surface-2 flex items-center justify-center shrink-0 transition-colors mt-0.5"
          >
            <BackIcon className="w-5 h-5 text-main" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-main leading-tight">
              {locale === 'ar' ? 'تتبع الطلب المباشر' : 'Live Order Tracking'}
            </h1>
            <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-sub">
              <span className="font-bold text-main truncate max-w-[180px] sm:max-w-none">
                {order.restaurant_name}
              </span>
              <span className="text-muted">·</span>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'order',
                    order.order_number,
                    locale === 'ar' ? 'تم نسخ رقم الطلب' : 'Order number copied'
                  )
                }
                dir="ltr"
                className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-sub hover:text-brand transition-colors"
              >
                <span>#{order.order_number}</span>
                {copiedKey === 'order' ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Copy className="w-3 h-3 text-muted" />
                )}
              </button>
            </div>
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold shrink-0"
          style={{ color: meta.color, backgroundColor: meta.bg }}
        >
          {!isDelivered && !isCancelled && (
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: meta.color }}
            />
          )}
          <span>{locale === 'ar' ? meta.ar : meta.en}</span>
        </span>
      </div>

      {/* Responsive 2-column desktop / smooth vertical mobile */}
      <div
        className={
          showInAppMap ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : 'max-w-2xl mx-auto space-y-4'
        }
      >
        {showInAppMap && (
          <div className="lg:col-span-7">
            <div className="relative">
              <DynamicMap
                center={center}
                zoom={14}
                hideZoomControl
                markers={markers}
                encodedPolyline={order.delivery_info?.route_polyline}
                className="w-full h-[310px] sm:h-[440px] rounded-3xl overflow-hidden border border-subtle shadow-sm"
              />
              {/* Clean Floating Google Maps Pill (replaces huge loud blue bar!) */}
              {showExternalBtn && (
                <a
                  href={externalMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute bottom-3 end-3 z-[450] h-9 px-3.5 rounded-full bg-card/95 backdrop-blur-sm border border-subtle shadow-md text-xs font-extrabold text-main hover:text-brand inline-flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                  <span>{locale === 'ar' ? 'خرائط Google' : 'Google Maps'}</span>
                </a>
              )}
            </div>
          </div>
        )}

        <div className={showInAppMap ? 'lg:col-span-5 space-y-4' : 'space-y-4'}>
          {!showInAppMap && showExternalBtn && (
            <div className="p-4 rounded-3xl bg-card border border-subtle flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <MapPin className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-sub">
                  {locale === 'ar' ? 'افتح المسار الحي عبر خرائط Google' : 'Open route in Google Maps'}
                </p>
              </div>
              <a
                href={externalMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 rounded-xl bg-surface hover:bg-surface-2 border border-subtle text-xs font-extrabold text-main inline-flex items-center gap-1.5 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                <span>{locale === 'ar' ? 'فتح' : 'Open'}</span>
              </a>
            </div>
          )}

          {/* Delivery OTP Card (when active) */}
          {order.delivery_info?.delivery_otp && !isDelivered && !isCancelled && (
            <div className="p-4 rounded-3xl bg-brand-soft/60 border border-[#D70F64]/20 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-card text-brand flex items-center justify-center shrink-0 shadow-xs">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-brand">
                    {locale === 'ar' ? 'رمز استلام الطلب (OTP)' : 'Delivery PIN (OTP)'}
                  </div>
                  <p className="text-[11px] text-sub mt-0.5 leading-relaxed">
                    {locale === 'ar'
                      ? 'أعطه للكابتن فقط عند استلام طلبك.'
                      : 'Share with captain only upon receiving your order.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    'otp',
                    order.delivery_info!.delivery_otp!,
                    locale === 'ar' ? 'تم نسخ رمز الاستلام' : 'PIN copied'
                  )
                }
                dir="ltr"
                className="px-3.5 py-2 rounded-2xl bg-brand text-white font-mono text-base font-extrabold tracking-widest shrink-0 shadow-xs"
              >
                {order.delivery_info.delivery_otp}
              </button>
            </div>
          )}

          {/* Privacy-safe batch delivery notice */}
          {Boolean(order.delivery_info?.stops_ahead && order.delivery_info.stops_ahead > 0) && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-start gap-2.5">
              <Bike className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {order.delivery_info?.batch_delivery_message ||
                  (locale === 'ar'
                    ? 'الكابتن في طريقه لتسليم طلب قريب أولاً ثم سيتجه إليك مباشرة.'
                    : 'Your captain is delivering a nearby order on the way to you.')}
              </span>
            </div>
          )}

          {/* Connected Vertical Progress Stepper */}
          {!isCancelled && (
            <div className="p-5 rounded-3xl bg-card border border-subtle">
              <h2 className="font-extrabold text-sm text-main mb-4">
                {locale === 'ar' ? 'مراحل الطلب' : 'Order Progress'}
              </h2>
              <div>
                {TIMELINE_STEPS.map((st, idx) => {
                  const done = idx < activeStepIdx || isDelivered;
                  const current = idx === activeStepIdx && !isDelivered;
                  const isLast = idx === TIMELINE_STEPS.length - 1;
                  return (
                    <div key={st.key} className="flex items-stretch gap-3.5">
                      <div className="w-6 flex flex-col items-center">
                        {done ? (
                          <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-3 h-3" strokeWidth={3} />
                          </div>
                        ) : current ? (
                          <div className="w-6 h-6 rounded-full bg-[#D70F64]/15 flex items-center justify-center shrink-0">
                            <span className="w-2.5 h-2.5 rounded-full bg-brand animate-pulse" />
                          </div>
                        ) : (
                          <div className="w-5 h-5 rounded-full border-2 border-subtle bg-card shrink-0 mt-0.5" />
                        )}
                        {!isLast && (
                          <div
                            className={`w-[1.5px] flex-1 min-h-[22px] my-1 ${
                              done ? 'bg-emerald-500/50' : 'bg-surface-2'
                            }`}
                          />
                        )}
                      </div>
                      <div className={`flex-1 ${isLast ? 'pb-0' : 'pb-4'}`}>
                        <div
                          className={`text-sm ${
                            done || current ? 'font-extrabold text-main' : 'font-semibold text-muted'
                          }`}
                        >
                          {locale === 'ar' ? st.ar : st.en}
                        </div>
                        {(current || (done && isLast)) && (
                          <p className="text-xs text-sub mt-0.5">
                            {locale === 'ar' ? st.subAr : st.subEn}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Captain Contact Card */}
          <div className="p-4 sm:p-5 rounded-3xl bg-card border border-subtle space-y-3">
            {order.delivery_info?.driver_name ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                    <Bike className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-sub">
                      {locale === 'ar' ? 'كابتن التوصيل' : 'Delivery Captain'}
                    </div>
                    <div className="font-extrabold text-sm text-main truncate">
                      {order.delivery_info.driver_name}
                    </div>
                  </div>
                </div>
                {order.delivery_info.driver_phone && (
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`tel:${order.delivery_info.driver_phone}`}
                      aria-label={locale === 'ar' ? 'اتصال' : 'Call'}
                      className="h-10 px-3.5 rounded-xl bg-brand text-white text-xs font-extrabold inline-flex items-center gap-1.5 hover:opacity-95"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{locale === 'ar' ? 'اتصال' : 'Call'}</span>
                    </a>
                    {cleanDriverPhone && (
                      <a
                        href={`https://wa.me/${cleanDriverPhone}?text=${encodeURIComponent(
                          `مرحباً، بخصوص الطلب #${order.order_number}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="WhatsApp"
                        className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center hover:bg-emerald-500/20"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-surface text-brand flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-main">
                    {locale === 'ar' ? 'كابتن التوصيل' : 'Delivery Captain'}
                  </div>
                  <div className="text-xs text-sub">
                    {locale === 'ar'
                      ? 'جارٍ إسناد الطلب لأقرب كابتن متاح...'
                      : 'Assigning the nearest available captain...'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Store + Address + Total Quick Card */}
          <div className="p-4 sm:p-5 rounded-3xl bg-card border border-subtle space-y-2.5 text-sm">
            <div className="flex items-center gap-2 font-extrabold text-main">
              <Store className="w-4 h-4 text-brand shrink-0" />
              <span className="truncate">{order.restaurant_name}</span>
            </div>
            {order.delivery_address_snapshot?.street && (
              <div className="flex items-start gap-2 text-xs text-sub">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{order.delivery_address_snapshot.street}</span>
              </div>
            )}
            <div className="pt-2.5 border-t border-subtle flex items-center justify-between font-extrabold">
              <span className="text-sub">{t('total')}</span>
              <span className="text-brand text-base">
                {formatCurrency(order.total_amount, locale)}
              </span>
            </div>
          </div>

          {/* Action Row: Full Invoice + Support */}
          <div className="grid grid-cols-2 gap-2.5">
            <Link
              href={`/orders/${order.id}`}
              className="h-11 rounded-2xl bg-card border border-subtle hover:bg-surface text-xs font-extrabold text-main flex items-center justify-center gap-1.5 transition-colors"
            >
              <Receipt className="w-4 h-4 text-brand" />
              <span>{locale === 'ar' ? 'الفاتورة الكاملة' : 'Full invoice'}</span>
            </Link>
            <Link
              href="/support"
              className="h-11 rounded-2xl bg-card border border-subtle hover:bg-surface text-xs font-extrabold text-main flex items-center justify-center gap-1.5 transition-colors"
            >
              <HelpCircle className="w-4 h-4 text-sub" />
              <span>{locale === 'ar' ? 'الدعم الفني' : 'Support'}</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
