'use client';

import { create } from 'zustand';
import { orderService } from '@/services/orderService';
import type { Address } from '@/types/models';

const ACTIVE_KEY = 'nawlny_web_active_address';

interface AddressState {
  addresses: Address[];
  activeAddress: Address | null;
  loading: boolean;
  hydrateGuest: () => void;
  fetchAddresses: () => Promise<void>;
  setActiveAddress: (addr: Address) => void;
  addAddress: (data: Partial<Address>, isAuthenticated: boolean) => Promise<{ ok: boolean; error?: string; address?: Address }>;
  deleteAddress: (id: string) => Promise<void>;
  setDefault: (id: string) => Promise<void>;
}

export const useAddressStore = create<AddressState>((set, get) => ({
  addresses: [],
  activeAddress: null,
  loading: false,

  hydrateGuest: () => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(ACTIVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Address;
        if (parsed?.latitude && parsed?.longitude) {
          set({ activeAddress: parsed });
        }
      }
    } catch {}
  },

  fetchAddresses: async () => {
    set({ loading: true });
    const res = await orderService.getAddresses();
    set({ loading: false });
    if (res.data) {
      const list = res.data;
      const def = list.find((a) => a.is_default) || list[0] || null;
      const current = get().activeAddress;
      const matched = current ? list.find((a) => a.id === current.id) : null;
      const nextActive = matched || def || current;
      if (nextActive) {
        try {
          localStorage.setItem(ACTIVE_KEY, JSON.stringify(nextActive));
        } catch {}
      }
      set({ addresses: list, activeAddress: nextActive });
    }
  },

  setActiveAddress: (addr) => {
    try {
      localStorage.setItem(ACTIVE_KEY, JSON.stringify(addr));
    } catch {}
    set({ activeAddress: addr });
  },

  addAddress: async (data, isAuthenticated) => {
    const roundedLat =
      data.latitude !== undefined ? Number(Number(data.latitude).toFixed(6)) : undefined;
    const roundedLng =
      data.longitude !== undefined ? Number(Number(data.longitude).toFixed(6)) : undefined;
    const cleanData: Partial<Address> = {
      ...data,
      ...(roundedLat !== undefined && Number.isFinite(roundedLat) ? { latitude: roundedLat } : {}),
      ...(roundedLng !== undefined && Number.isFinite(roundedLng) ? { longitude: roundedLng } : {}),
    };

    if (!isAuthenticated) {
      const guestAddr: Address = {
        id: `guest-${Date.now()}`,
        title: cleanData.title || 'Selected location',
        street: cleanData.street || '',
        building_number: cleanData.building_number,
        floor: cleanData.floor,
        apartment_number: cleanData.apartment_number,
        delivery_instructions: cleanData.delivery_instructions,
        latitude: Number(cleanData.latitude),
        longitude: Number(cleanData.longitude),
        is_default: true,
      };
      get().setActiveAddress(guestAddr);
      return { ok: true, address: guestAddr };
    }
    const res = await orderService.createAddress(cleanData);
    if (res.data) {
      const next = [...get().addresses, res.data];
      get().setActiveAddress(res.data);
      set({ addresses: next });
      return { ok: true, address: res.data };
    }
    return { ok: false, error: res.error || 'Could not save address' };
  },

  deleteAddress: async (id) => {
    await orderService.deleteAddress(id);
    const next = get().addresses.filter((a) => a.id !== id);
    const active = get().activeAddress;
    set({
      addresses: next,
      activeAddress: active?.id === id ? next[0] || null : active,
    });
  },

  setDefault: async (id) => {
    const res = await orderService.setDefaultAddress(id);
    if (res.data) {
      const next = get().addresses.map((a) => ({ ...a, is_default: a.id === id }));
      get().setActiveAddress(res.data);
      set({ addresses: next });
    }
  },
}));
