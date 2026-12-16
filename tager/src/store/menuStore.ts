import { create } from 'zustand';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { MenuItem, MenuCategory, MerchantModifierGroup } from '../types';

export interface ModifierGroupPayload {
  name: string;
  is_required?: boolean;
  max_selections?: number;
  sort_order?: number;
  category_ids?: string[];
  item_ids?: string[];
  modifiers: Array<{ id?: string; name: string; price_delta: number; is_available?: boolean; sort_order?: number }>;
}

export interface CategoryDiscountFields {
  discount_type?: 'NONE' | 'PERCENT' | string;
  discount_value?: number | string;
  discount_starts_at?: string | null;
  discount_ends_at?: string | null;
}

interface MenuState {
  categories: MenuCategory[];
  items: MenuItem[];
  modifierGroups: MerchantModifierGroup[];
  selectedCategoryId: string | null;
  isLoading: boolean;
  error: string | null;

  setSelectedCategoryId: (id: string | null) => void;
  fetchCategories: () => Promise<void>;
  createCategory: (name: string, order?: number, discount?: CategoryDiscountFields) => Promise<boolean>;
  updateCategory: (id: string, name: string, order?: number, discount?: CategoryDiscountFields) => Promise<boolean>;
  deleteCategory: (id: string) => Promise<boolean>;

  fetchMenuItems: () => Promise<void>;
  createMenuItem: (data: Partial<MenuItem> | FormData) => Promise<boolean>;
  updateMenuItem: (id: string, data: Partial<MenuItem> | FormData) => Promise<boolean>;
  deleteMenuItem: (id: string) => Promise<boolean>;
  toggleAvailability: (itemId: string) => Promise<boolean>;
  quickUpdateStock: (itemId: string, stockQuantity: number, isStockTracked?: boolean) => Promise<boolean>;

  fetchModifierGroups: () => Promise<void>;
  createModifierGroup: (data: ModifierGroupPayload) => Promise<boolean>;
  updateModifierGroup: (id: string, data: Partial<ModifierGroupPayload>) => Promise<boolean>;
  deleteModifierGroup: (id: string) => Promise<boolean>;
  toggleModifierAvailability: (groupId: string, modifierId: string) => Promise<boolean>;
  updateCategoryModifiers: (categoryId: string, modifierGroupIds: string[]) => Promise<boolean>;
  updateItemModifiers: (itemId: string, modifierGroupIds: string[]) => Promise<boolean>;
}

export const useMenuStore = create<MenuState>((set, get) => ({
  categories: [],
  items: [],
  modifierGroups: [],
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

  createCategory: async (name, order = 0, discount) => {
    const res = await api.createCategory({ name, order, ...(discount || {}) });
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

  updateCategory: async (id, name, order, discount) => {
    const payload: { name: string; order?: number } & CategoryDiscountFields = {
      name,
      ...(discount || {}),
    };
    if (order !== undefined) {
      payload.order = order;
    }
    const res = await api.updateCategory(id, payload);
    if (res.data) {
      const next = get()
        .categories.map((c) => (c.id === id ? res.data! : c))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      set({ categories: next, error: null });
      await get().fetchMenuItems();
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

  quickUpdateStock: async (itemId, stockQuantity, isStockTracked = true) => {
    const res = await api.quickUpdateStock(itemId, {
      stock_quantity: stockQuantity,
      is_stock_tracked: isStockTracked,
    });
    if (res.data) {
      set({
        items: get().items.map((item) => (item.id === itemId ? { ...item, ...res.data! } : item)),
        error: null,
      });
      toast.success('تم تحديث المخزون');
      return true;
    }
    const errMsg = res.error || 'تعذر تحديث المخزون';
    toast.error(errMsg);
    return false;
  },

  fetchModifierGroups: async () => {
    const res = await api.getModifierGroups();
    if (res.data) {
      set({ modifierGroups: res.data, error: null });
    } else if (res.error) {
      set({ error: res.error });
    }
  },

  createModifierGroup: async (data) => {
    const res = await api.createModifierGroup(data);
    if (res.data) {
      set({ modifierGroups: [...get().modifierGroups, res.data], error: null });
      await Promise.all([get().fetchCategories(), get().fetchMenuItems()]);
      toast.success('تم إنشاء مجموعة الإضافات بنجاح');
      return true;
    }
    const errMsg = res.error || 'تعذر إنشاء مجموعة الإضافات';
    toast.error(errMsg);
    return false;
  },

  updateModifierGroup: async (id, data) => {
    const res = await api.updateModifierGroup(id, data);
    if (res.data) {
      set({
        modifierGroups: get().modifierGroups.map((g) => (g.id === id ? res.data! : g)),
        error: null,
      });
      await Promise.all([get().fetchCategories(), get().fetchMenuItems()]);
      toast.success('تم تحديث مجموعة الإضافات');
      return true;
    }
    const errMsg = res.error || 'تعذر تحديث مجموعة الإضافات';
    toast.error(errMsg);
    return false;
  },

  deleteModifierGroup: async (id) => {
    const res = await api.deleteModifierGroup(id);
    if (!res.error) {
      set({
        modifierGroups: get().modifierGroups.filter((g) => g.id !== id),
        error: null,
      });
      await Promise.all([get().fetchCategories(), get().fetchMenuItems()]);
      toast.success('تم حذف مجموعة الإضافات');
      return true;
    }
    const errMsg = res.error || 'تعذر حذف مجموعة الإضافات';
    toast.error(errMsg);
    return false;
  },

  toggleModifierAvailability: async (groupId, modifierId) => {
    const prev = get().modifierGroups;
    set({
      modifierGroups: prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              modifiers: g.modifiers.map((m) =>
                m.id === modifierId ? { ...m, is_available: !m.is_available } : m
              ),
            }
          : g
      ),
    });
    const res = await api.toggleModifierAvailability(groupId, modifierId);
    if (res.data) {
      set({
        modifierGroups: get().modifierGroups.map((g) =>
          g.id === groupId
            ? {
                ...g,
                modifiers: g.modifiers.map((m) =>
                  m.id === modifierId ? { ...m, is_available: res.data!.is_available } : m
                ),
              }
            : g
        ),
      });
      await get().fetchMenuItems();
      return true;
    }
    set({ modifierGroups: prev });
    toast.error(res.error || 'تعذر تحديث توفر الإضافة');
    return false;
  },

  updateCategoryModifiers: async (categoryId, modifierGroupIds) => {
    const res = await api.updateCategoryModifiers(categoryId, modifierGroupIds);
    if (res.data) {
      set({
        categories: get().categories.map((c) => (c.id === categoryId ? { ...c, ...res.data! } : c)),
      });
      await Promise.all([get().fetchMenuItems(), get().fetchModifierGroups()]);
      toast.success('تم تحديث إضافات التصنيف بنجاح');
      return true;
    }
    toast.error(res.error || 'تعذر تحديث إضافات التصنيف');
    return false;
  },

  updateItemModifiers: async (itemId, modifierGroupIds) => {
    const res = await api.updateItemModifiers(itemId, modifierGroupIds);
    if (res.data) {
      set({
        items: get().items.map((item) => (item.id === itemId ? res.data! : item)),
      });
      await get().fetchModifierGroups();
      toast.success('تم تحديث إضافات الصنف بنجاح');
      return true;
    }
    toast.error(res.error || 'تعذر تحديث إضافات الصنف');
    return false;
  },
}));
