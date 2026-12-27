'use client';

import React, { use, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  Phone,
  CheckCircle2,
  MapPin,
  Store,
  Bike,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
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
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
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
      if (data.event !== 'DRIVER_LOCATION' && (data.status || data.trip_status || data.event === 'RETURN_UPDATED')) {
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
    if (status === 'OUT_FOR_DELIVERY') {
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
    if (custLoc) pts.push({ ...custLoc, kind: 'customer', color: '#059669', label: locale === 'ar' ? 'عنوانك' : 'Your location' });
    if (driverLoc) pts.push({ ...driverLoc, kind: 'driver', color: '#D70F64', label: order?.delivery_info?.driver_name || (locale === 'ar' ? 'الكابتن' : 'Captain') });
    return pts;
  }, [restLoc, custLoc, driverLoc, order?.restaurant_name, order?.delivery_info?.driver_name, locale]);

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto p-6">
        <div className="h-[420px] rounded-3xl bg-surface animate-pulse" />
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

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/orders"
            className="w-10 h-10 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center"
          >
            <BackIcon className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-xl font-extrabold text-main">
              {locale === 'ar' ? 'تتبع الطلب' : 'Track Order'} #{order.order_number}
            </h1>
            <p className="text-xs text-sub">{order.restaurant_name}</p>
          </div>
        </div>
        <span
          className="px-3.5 py-1.5 rounded-full text-xs font-extrabold"
          style={{ color: meta.color, backgroundColor: meta.bg }}
        >
          {locale === 'ar' ? meta.ar : meta.en}
        </span>
      </div>

      {/* Responsive layout: map + inline details side by side when map is enabled, full-page inline when disabled */}
      <div className={showInAppMap ? 'grid grid-cols-1 lg:grid-cols-12 gap-6' : 'max-w-3xl mx-auto space-y-5'}>
        {showInAppMap && (
          <div className="lg:col-span-7 space-y-3">
            <DynamicMap
              center={center}
              zoom={14}
              markers={markers}
              encodedPolyline={order.delivery_info?.route_polyline}
              className="w-full h-[380px] sm:h-[460px] rounded-3xl overflow-hidden border border-subtle shadow-sm"
            />
            {showExternalBtn && (
              <a
                href={externalMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                {t('openInGoogleMaps')}
              </a>
            )}
          </div>
        )}

        <div className={showInAppMap ? 'lg:col-span-5 space-y-4' : 'space-y-4'}>
          {!showInAppMap && showExternalBtn && (
            <div className="p-5 rounded-3xl bg-card border border-subtle text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
                <MapPin className="w-6 h-6" />
              </div>
              <p className="text-sm text-sub">
                {locale === 'ar'
                  ? 'يمكنك متابعة المسار الكامل للطلب مباشرة عبر خرائط Google.'
                  : 'Open the live route for your order directly in Google Maps.'}
              </p>
              <a
                href={externalMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold items-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                {t('openInGoogleMaps')}
              </a>
            </div>
          )}

          {/* Status Timeline */}
          <div className="p-5 rounded-3xl bg-card border border-subtle space-y-3">
            <h2 className="font-extrabold text-sm text-main">
              {locale === 'ar' ? 'مراحل الطلب' : 'Order Progress'}
            </h2>
            <div className="space-y-3">
              {TIMELINE_STEPS.map((st, idx) => {
                const stMeta = ORDER_STATUS_META[st];
                const reached = meta.step >= idx && meta.step >= 0;
                return (
                  <div key={st} className="flex items-center gap-3">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        reached ? 'bg-brand text-white' : 'bg-surface text-muted'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <span className={`text-sm ${reached ? 'font-extrabold text-main' : 'text-muted'}`}>
                      {locale === 'ar' ? stMeta.ar : stMeta.en}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Privacy-safe batch delivery notice */}
          {Boolean(order.delivery_info?.stops_ahead && order.delivery_info.stops_ahead > 0) && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-start gap-2.5">
              <Bike className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {order.delivery_info?.batch_delivery_message ||
                  (locale === 'ar'
                    ? 'الكابتن في طريقه لتسليم طلب قريب أولاً ثم سيتجه إليك مباشرة.'
                    : 'Your captain is delivering a nearby order on the way to you.')}
              </span>
            </div>
          )}

          {/* Driver Card */}
          {order.delivery_info?.driver_name && (
            <div className="p-5 rounded-3xl bg-card border border-subtle flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                <Bike className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs text-muted">{locale === 'ar' ? 'كابتن التوصيل' : 'Captain'}</div>
                <div className="font-extrabold text-sm text-main truncate">
                  {order.delivery_info.driver_name}
                </div>
              </div>
              {order.delivery_info.driver_phone && (
                <a
                  href={`tel:${order.delivery_info.driver_phone}`}
                  className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-600 flex items-center justify-center"
                >
                  <Phone className="w-5 h-5" />
                </a>
              )}
            </div>
          )}

          {/* Store & Total Summary */}
          <div className="p-5 rounded-3xl bg-card border border-subtle space-y-2.5 text-sm">
            <div className="flex items-center gap-2 font-bold text-main">
              <Store className="w-4 h-4 text-brand" />
              <span>{order.restaurant_name}</span>
            </div>
            {order.delivery_address_snapshot?.street && (
              <div className="flex items-start gap-2 text-xs text-sub">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{order.delivery_address_snapshot.street}</span>
              </div>
            )}
            <div className="pt-2 border-t border-subtle flex justify-between font-extrabold">
              <span>{t('total')}</span>
              <span className="text-brand">{formatCurrency(order.total_amount, locale)}</span>
            </div>
          </div>

          <Link
            href={`/orders/${order.id}`}
            className="block w-full h-11 rounded-2xl bg-surface hover:bg-surface-2 text-center leading-[44px] text-sm font-bold text-main"
          >
            {locale === 'ar' ? 'عرض الفاتورة الكاملة' : 'View full invoice'}
          </Link>
        </div>
      </div>
    </div>
  );
}
