'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { X, MapPin, Plus, Crosshair, Check, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/lib/config';
import { useUiStore, useT } from '@/store/uiStore';
import { useAuthStore } from '@/store/authStore';
import { useAddressStore } from '@/store/addressStore';
import { catalogService } from '@/services/catalogService';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

export function AddressPickerModal() {
  const open = useUiStore((s) => s.addressModalOpen);
  const setOpen = useUiStore((s) => s.setAddressModalOpen);
  const { t, locale } = useT();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const addresses = useAddressStore((s) => s.addresses);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const setActiveAddress = useAddressStore((s) => s.setActiveAddress);
  const addAddress = useAddressStore((s) => s.addAddress);
  const deleteAddress = useAddressStore((s) => s.deleteAddress);

  const [mode, setMode] = useState<'list' | 'new'>('list');
  const [coords, setCoords] = useState({
    lat: activeAddress?.latitude || APP_CONFIG.defaultCoordinates.latitude,
    lng: activeAddress?.longitude || APP_CONFIG.defaultCoordinates.longitude,
  });
  const [title, setTitle] = useState('');
  const [street, setStreet] = useState('');
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [apartment, setApartment] = useState('');
  const [instructions, setInstructions] = useState('');
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const checkZone = async (lat: number, lng: number) => {
    const res = await catalogService.detectZone(lat, lng);
    setZoneName(res.data?.matched_zone?.name || null);
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      toast.error(locale === 'ar' ? 'المتصفح لا يدعم تحديد الموقع' : 'Geolocation unavailable');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        void checkZone(next.lat, next.lng);
      },
      () => toast.error(locale === 'ar' ? 'تعذر تحديد موقعك' : 'Could not detect location')
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!street.trim()) {
      toast.error(locale === 'ar' ? 'يرجى إدخال اسم الشارع أو المنطقة' : 'Enter street/area');
      return;
    }
    setSaving(true);
    const res = await addAddress(
      {
        title: title.trim() || (locale === 'ar' ? 'المنزل' : 'Home'),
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
      toast.success(locale === 'ar' ? 'تم حفظ العنوان' : 'Address saved');
      setMode('list');
      setOpen(false);
    } else {
      toast.error(res.error || 'Error');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="fixed inset-x-4 top-[6%] bottom-[6%] md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-xl md:max-h-[88vh] z-50 bg-card rounded-3xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 h-16 border-b border-subtle flex items-center justify-between shrink-0">
              <h2 className="font-extrabold text-base text-main flex items-center gap-2">
                <MapPin className="w-5 h-5 text-brand" />
                {mode === 'list'
                  ? t('selectAddress')
                  : locale === 'ar'
                  ? 'إضافة عنوان جديد'
                  : 'Add new address'}
              </h2>
              <button
                onClick={() => {
                  setMode('list');
                  setOpen(false);
                }}
                className="w-9 h-9 rounded-xl bg-surface hover:bg-surface-2 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {mode === 'list' ? (
                <div className="space-y-3">
                  <button
                    onClick={() => {
                      setMode('new');
                      void checkZone(coords.lat, coords.lng);
                    }}
                    className="w-full h-12 rounded-2xl bg-brand-soft text-brand font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
                  >
                    <Plus className="w-4 h-4" />
                    {locale === 'ar' ? 'تحديد عنوان جديد على الخريطة' : 'Pick a new address on map'}
                  </button>

                  {addresses.length === 0 && !activeAddress ? (
                    <p className="text-sm text-sub text-center py-8">
                      {locale === 'ar'
                        ? 'لا توجد عناوين محفوظة بعد. أضف عنوانك الأول للبدء.'
                        : 'No saved addresses yet. Add one to see nearby stores.'}
                    </p>
                  ) : (
                    (addresses.length > 0 ? addresses : activeAddress ? [activeAddress] : []).map(
                      (addr) => {
                        const selected = activeAddress?.id === addr.id;
                        return (
                          <div
                            key={addr.id}
                            onClick={() => {
                              setActiveAddress(addr);
                              setOpen(false);
                            }}
                            className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 ${
                              selected
                                ? 'border-[#D70F64] bg-brand-soft'
                                : 'border-subtle bg-surface hover:bg-surface-2'
                            }`}
                          >
                            <div
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                selected ? 'bg-brand text-white' : 'bg-card text-sub'
                              }`}
                            >
                              {selected ? <Check className="w-4 h-4" /> : <MapPin className="w-4 h-4" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="font-extrabold text-sm text-main">{addr.title}</div>
                              <div className="text-xs text-sub mt-0.5 line-clamp-2">{addr.street}</div>
                            </div>
                            {isAuthenticated && !String(addr.id).startsWith('guest-') && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void deleteAddress(addr.id);
                                }}
                                className="p-1.5 text-muted hover:text-red-500"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        );
                      }
                    )
                  )}
                </div>
              ) : (
                <form onSubmit={handleSave} className="space-y-3">
                  <div className="relative">
                    <DynamicMap
                      center={coords}
                      zoom={15}
                      pickable
                      onPick={(c) => {
                        setCoords(c);
                        void checkZone(c.lat, c.lng);
                      }}
                      markers={[{ lat: coords.lat, lng: coords.lng, kind: 'pin', color: '#D70F64' }]}
                      className="w-full h-56 rounded-2xl overflow-hidden"
                    />
                    <button
                      type="button"
                      onClick={handleUseGps}
                      className="absolute top-3 end-3 z-[500] px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-xs font-bold text-main shadow flex items-center gap-1.5"
                    >
                      <Crosshair className="w-3.5 h-3.5 text-brand" />
                      {locale === 'ar' ? 'موقعي' : 'My GPS'}
                    </button>
                  </div>

                  {zoneName && (
                    <div className="text-xs font-bold px-3 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                      {locale === 'ar' ? `ضمن منطقة التوصيل: ${zoneName}` : `In delivery zone: ${zoneName}`}
                    </div>
                  )}

                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={locale === 'ar' ? 'تسمية العنوان (مثال: المنزل، العمل)' : 'Label (e.g. Home, Work)'}
                    className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
                  />
                  <input
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    required
                    placeholder={locale === 'ar' ? 'الشارع والحي والمدينة *' : 'Street, neighborhood, city *'}
                    className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none focus:ring-2 focus:ring-[#D70F64]/25"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      value={building}
                      onChange={(e) => setBuilding(e.target.value)}
                      placeholder={locale === 'ar' ? 'عمارة' : 'Bldg'}
                      className="h-11 px-3 rounded-xl bg-surface text-sm outline-none"
                    />
                    <input
                      value={floor}
                      onChange={(e) => setFloor(e.target.value)}
                      placeholder={locale === 'ar' ? 'دور' : 'Floor'}
                      className="h-11 px-3 rounded-xl bg-surface text-sm outline-none"
                    />
                    <input
                      value={apartment}
                      onChange={(e) => setApartment(e.target.value)}
                      placeholder={locale === 'ar' ? 'شقة' : 'Apt'}
                      className="h-11 px-3 rounded-xl bg-surface text-sm outline-none"
                    />
                  </div>
                  <input
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder={locale === 'ar' ? 'ملاحظات للكابتن (اختياري)' : 'Delivery notes (optional)'}
                    className="w-full h-11 px-4 rounded-xl bg-surface text-sm outline-none"
                  />

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setMode('list')}
                      className="h-11 px-5 rounded-xl bg-surface text-sm font-bold text-sub"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 h-11 rounded-xl bg-brand text-white text-sm font-extrabold disabled:opacity-60"
                    >
                      {saving ? t('loading') : t('save')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
