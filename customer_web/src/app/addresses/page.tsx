'use client';

import React from 'react';
import { MapPin, Plus, Check, Trash2 } from 'lucide-react';
import { useAddressStore } from '@/store/addressStore';
import { useUiStore, useT } from '@/store/uiStore';

export default function AddressesPage() {
  const { t, locale } = useT();
  const addresses = useAddressStore((s) => s.addresses);
  const activeAddress = useAddressStore((s) => s.activeAddress);
  const setDefault = useAddressStore((s) => s.setDefault);
  const deleteAddress = useAddressStore((s) => s.deleteAddress);
  const setAddressModalOpen = useUiStore((s) => s.setAddressModalOpen);

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-main">{t('addresses')}</h1>
        <button
          onClick={() => setAddressModalOpen(true)}
          className="h-10 px-4 rounded-xl bg-brand text-white text-xs font-extrabold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          {locale === 'ar' ? 'إضافة عنوان' : 'Add address'}
        </button>
      </div>

      {addresses.length === 0 ? (
        <div className="rounded-3xl bg-surface p-12 text-center text-sub font-bold">
          {locale === 'ar' ? 'لا توجد عناوين محفوظة بعد' : 'No saved addresses yet'}
        </div>
      ) : (
        <div className="space-y-3">
          {addresses.map((addr) => {
            const isActive = activeAddress?.id === addr.id || addr.is_default;
            return (
              <div
                key={addr.id}
                className="p-4 rounded-2xl bg-card border border-subtle flex items-start gap-3"
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-brand text-white' : 'bg-surface text-sub'
                  }`}
                >
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold text-sm text-main">{addr.title}</div>
                  <div className="text-xs text-sub mt-0.5">{addr.street}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!addr.is_default && (
                    <button
                      onClick={() => setDefault(addr.id)}
                      className="h-8 px-3 rounded-lg bg-surface text-xs font-bold text-main flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {locale === 'ar' ? 'افتراضي' : 'Default'}
                    </button>
                  )}
                  <button
                    onClick={() => deleteAddress(addr.id)}
                    className="p-2 text-muted hover:text-red-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
