import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { MenuItem, MenuCategory } from '../types';

interface MenuState {
  categories: MenuCategory[];
  items: MenuItem[];
  selectedCategoryId: string | null;
  isLoading: boolean;
  error: string | null;

  setSelectedCategoryId: (id: string | null) => void;
  fetchCategories: () => Promise<void>;
  createCategory: (name: string, order?: number) => Promise<boolean>;
  updateCategory: (id: string, name: string, order?: number) => Promise<boolean>;
  deleteCategory: (id: string) => Promise<boolean>;

  fetchMenuItems: () => Promise<void>;
  createMenuItem: (data: Partial<MenuItem> | FormData) => Promise<boolean>;
  updateMenuItem: (id: string, data: Partial<MenuItem> | FormData) => Promise<boolean>;
  deleteMenuItem: (id: string) => Promise<boolean>;
  toggleAvailability: (itemId: string) => Promise<boolean>;
}

export const useMenuStore = create<MenuState>((set, get) => ({
  categories: [],
  items: [],
  selectedCategoryId: null,
  isLoading: false,
  error: null,

  setSelectedCategoryId: (id) => {
    set({ selectedCategoryId: id });
  },

  fetchCategories: async () => {
    const res = await api.getCategories();
    if (res.data) {
      const sorted = [...res.data].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      set({ categories: sorted, error: null });
    } else if (res.error) {
      set({ error: res.error });
    }
  },

  createCategory: async (name, order = 0) => {
    const res = await api.createCategory({ name, order });
    if (res.data) {
      const next = [...get().categories, res.data].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      set({ categories: next, error: null });
      toast.success('تم إضافة التصنيف بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر إضافة التصنيف';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  updateCategory: async (id, name, order) => {
    const payload: { name: string; order?: number } = { name };
    if (order !== undefined) {
      payload.order = order;
    }
    const res = await api.updateCategory(id, payload);
    if (res.data) {
      const next = get()
        .categories.map((c) => (c.id === id ? res.data! : c))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      set({ categories: next, error: null });
      toast.success('تم تحديث التصنيف بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر تحديث التصنيف';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  deleteCategory: async (id) => {
    const res = await api.deleteCategory(id);
    if (!res.error) {
      set({
        categories: get().categories.filter((c) => c.id !== id),
        selectedCategoryId: get().selectedCategoryId === id ? null : get().selectedCategoryId,
        error: null,
      });
      await get().fetchMenuItems();
      toast.success('تم حذف التصنيف بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر حذف التصنيف';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  fetchMenuItems: async () => {
    set({ isLoading: true, error: null });
    const res = await api.getMenuItems();
    if (res.data) {
      set({ items: res.data, isLoading: false, error: null });
    } else {
      const errMsg = res.error || 'تعذر تحميل المنتجات';
      set({ error: errMsg, isLoading: false });
      toast.error(errMsg);
    }
  },

  createMenuItem: async (data) => {
    const res = await api.createMenuItem(data);
    if (res.data) {
      set({ items: [res.data, ...get().items], error: null });
      await get().fetchCategories();
      toast.success('تم إضافة المنتج بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر إضافة المنتج';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  updateMenuItem: async (id, data) => {
    const res = await api.updateMenuItem(id, data);
    if (res.data) {
      set({
        items: get().items.map((item) => (item.id === id ? res.data! : item)),
        error: null,
      });
      await get().fetchCategories();
      toast.success('تم حفظ تعديلات المنتج');
      return true;
    }
    const errMsg = res.error || 'تعذر تحديث المنتج';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  deleteMenuItem: async (id) => {
    const res = await api.deleteMenuItem(id);
    if (!res.error) {
      set({
        items: get().items.filter((item) => item.id !== id),
        error: null,
      });
      await get().fetchCategories();
      toast.success('تم حذف المنتج بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر حذف المنتج';
    set({ error: errMsg });
    toast.error(errMsg);
    return false;
  },

  toggleAvailability: async (itemId) => {
    const prev = get().items;
    set({
      items: prev.map((item) =>
        item.id === itemId ? { ...item, is_available: !item.is_available } : item
      ),
    });

    const res = await api.toggleItemAvailability(itemId);
    if (res.data) {
      set({
        items: get().items.map((item) =>
          item.id === itemId ? { ...item, is_available: res.data!.is_available } : item
        ),
        error: null,
      });
      return true;
    } else {
      const errMsg = res.error || 'تعذر تحديث حالة التوفر';
      set({ items: prev, error: errMsg });
      toast.error(errMsg);
      return false;
    }
  },
}));
