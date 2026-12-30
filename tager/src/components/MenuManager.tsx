import React, { useCallback, useEffect, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Search,
  Package,
  Plus,
  Pencil,
  Trash2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  X,
  RefreshCw,
  Tag,
  UploadCloud,
  Star,
  Scale,
  Boxes,
  SlidersHorizontal,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import { useMenuStore } from '../store/menuStore';
import { formatEGP } from '../utils/format';
import { ModifierLibraryTab, LinkModifiersModal } from './ModifierLibraryTab';
import type { MenuItem, MenuCategory } from '../types';

const toLocalDateTimeInput = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fromLocalDateTimeInput = (val: string): string | null => {
  if (!val.trim()) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const getDefaultWeightParams = (unit: string) => {
  switch (unit) {
    case 'KG':
      return { weight_step: '0.25', min_order_quantity: '0.25' };
    case 'GRAM':
      return { weight_step: '250', min_order_quantity: '250' };
    case 'LITER':
      return { weight_step: '0.5', min_order_quantity: '0.5' };
    default:
      return { weight_step: '1', min_order_quantity: '1' };
  }
};

const PRICING_UNITS: Array<{ value: string; label: string }> = [
  { value: 'PIECE', label: 'بالقطعة / الوجبة' },
  { value: 'KG', label: 'بالكيلوجرام (كجم)' },
  { value: 'GRAM', label: 'بالجرام' },
  { value: 'LITER', label: 'باللتر' },
];

const getUnitShortLabel = (unit?: string): string => {
  switch (unit) {
    case 'KG':
      return 'كجم';
    case 'GRAM':
      return 'جرام';
    case 'LITER':
      return 'لتر';
    default:
      return 'قطعة';
  }
};

const MenuItemThumb: React.FC<{ src: string | null; alt: string; isPopular?: boolean }> = ({
  src,
  alt,
  isPopular,
}) => {
  const [failed, setFailed] = useState(false);
  const url = normalizeMediaUrl(src);

  return (
    <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center relative">
      {url && !failed ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Package size={24} className="text-slate-300" />
      )}
      {isPopular && (
        <span
          className="absolute top-1 right-1 bg-amber-500 text-white p-0.5 rounded shadow-sm flex items-center justify-center"
          title="صنف مميز"
        >
          <Star size={10} className="fill-white" />
        </span>
      )}
    </div>
  );
};

export const MenuManager: React.FC = () => {
  const categories = useMenuStore((s) => s.categories);
  const items = useMenuStore((s) => s.items);
  const modifierGroups = useMenuStore((s) => s.modifierGroups);
  const selectedCategoryId = useMenuStore((s) => s.selectedCategoryId);
  const isLoading = useMenuStore((s) => s.isLoading);
  const setSelectedCategoryId = useMenuStore((s) => s.setSelectedCategoryId);
  const fetchCategories = useMenuStore((s) => s.fetchCategories);
  const fetchMenuItems = useMenuStore((s) => s.fetchMenuItems);
  const fetchModifierGroups = useMenuStore((s) => s.fetchModifierGroups);
  const createCategory = useMenuStore((s) => s.createCategory);
  const updateCategory = useMenuStore((s) => s.updateCategory);
  const deleteCategory = useMenuStore((s) => s.deleteCategory);
  const createMenuItem = useMenuStore((s) => s.createMenuItem);
  const updateMenuItem = useMenuStore((s) => s.updateMenuItem);
  const deleteMenuItem = useMenuStore((s) => s.deleteMenuItem);
  const toggleAvailability = useMenuStore((s) => s.toggleAvailability);

  const { tab: routeMenuTab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const activeTab: 'catalog' | 'modifiers' = routeMenuTab === 'modifiers' ? 'modifiers' : 'catalog';
  const setActiveTab = useCallback(
    (next: 'catalog' | 'modifiers') => {
      navigate(next === 'modifiers' ? '/menu/modifiers' : '/menu');
    },
    [navigate]
  );
  const [linkModifiersTarget, setLinkModifiersTarget] = useState<
    { type: 'category'; category: MenuCategory } | { type: 'item'; item: MenuItem } | null
  >(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyDiscounted, setOnlyDiscounted] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Category Modal State
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<MenuCategory | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryOrder, setCategoryOrder] = useState(0);
  const [categoryDiscountType, setCategoryDiscountType] = useState<'NONE' | 'PERCENT'>('NONE');
  const [categoryDiscountValue, setCategoryDiscountValue] = useState('');
  const [categoryDiscountStartsAt, setCategoryDiscountStartsAt] = useState('');
  const [categoryDiscountEndsAt, setCategoryDiscountEndsAt] = useState('');
  const [categorySubmitting, setCategorySubmitting] = useState(false);

  // Item Modal State
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    description: '',
    base_price: '',
    discount_type: 'NONE',
    discount_value: '',
    discount_starts_at: '',
    discount_ends_at: '',
    category: '',
    pricing_unit: 'PIECE',
    weight_step: '1',
    min_order_quantity: '1',
    barcode: '',
    sku: '',
    is_stock_tracked: false,
    stock_quantity: '0',
    image: '',
    is_available: true,
    is_popular: false,
  });
  const [itemSubmitting, setItemSubmitting] = useState(false);
  const [previewImgError, setPreviewImgError] = useState(false);

  // Image Upload State
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [uploadMode, setUploadMode] = useState<'file' | 'url'>('file');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Delete Confirmations
  const [itemToDelete, setItemToDelete] = useState<MenuItem | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<MenuCategory | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    fetchCategories();
    fetchMenuItems();
    fetchModifierGroups();
  }, [fetchCategories, fetchMenuItems, fetchModifierGroups]);

  // --- Category Handlers ---
  const handleOpenAddCategory = () => {
    setEditingCategory(null);
    setCategoryName('');
    setCategoryOrder(categories.length);
    setCategoryDiscountType('NONE');
    setCategoryDiscountValue('');
    setCategoryDiscountStartsAt('');
    setCategoryDiscountEndsAt('');
    setIsCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (e: React.MouseEvent, cat: MenuCategory) => {
    e.stopPropagation();
    setEditingCategory(cat);
    setCategoryName(cat.name);
    setCategoryOrder(cat.order || 0);
    setCategoryDiscountType(cat.discount_type === 'PERCENT' ? 'PERCENT' : 'NONE');
    setCategoryDiscountValue(
      cat.discount_value && Number(cat.discount_value) > 0 ? String(cat.discount_value) : ''
    );
    setCategoryDiscountStartsAt(toLocalDateTimeInput(cat.discount_starts_at));
    setCategoryDiscountEndsAt(toLocalDateTimeInput(cat.discount_ends_at));
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) return;

    const discountPayload = {
      discount_type: categoryDiscountType,
      discount_value:
        categoryDiscountType === 'PERCENT' ? Number(categoryDiscountValue || 0) : 0,
      discount_starts_at:
        categoryDiscountType === 'PERCENT' ? fromLocalDateTimeInput(categoryDiscountStartsAt) : null,
      discount_ends_at:
        categoryDiscountType === 'PERCENT' ? fromLocalDateTimeInput(categoryDiscountEndsAt) : null,
    };

    setCategorySubmitting(true);
    let success = false;
    if (editingCategory) {
      success = await updateCategory(
        editingCategory.id,
        categoryName.trim(),
        categoryOrder,
        discountPayload
      );
    } else {
      success = await createCategory(categoryName.trim(), categoryOrder, discountPayload);
    }
    setCategorySubmitting(false);

    if (success) {
      setIsCategoryModalOpen(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!categoryToDelete) return;
    setDeletingId(categoryToDelete.id);
    await deleteCategory(categoryToDelete.id);
    setDeletingId(null);
    setCategoryToDelete(null);
  };

  // --- Item Handlers ---
  const handleOpenAddItem = () => {
    setEditingItem(null);
    setItemForm({
      name: '',
      description: '',
      base_price: '',
      discount_type: 'NONE',
      discount_value: '',
      discount_starts_at: '',
      discount_ends_at: '',
      category: selectedCategoryId || categories[0]?.id || '',
      pricing_unit: 'PIECE',
      weight_step: '1',
      min_order_quantity: '1',
      barcode: '',
      sku: '',
      is_stock_tracked: false,
      stock_quantity: '0',
      image: '',
      is_available: true,
      is_popular: false,
    });
    setImageUploadError(null);
    setPreviewImgError(false);
    setIsUploadingImage(false);
    setUploadMode('file');
    setIsItemModalOpen(true);
  };

  const handleOpenEditItem = (item: MenuItem) => {
    const unit = item.pricing_unit || 'PIECE';
    const defaults = getDefaultWeightParams(unit);
    setEditingItem(item);
    setItemForm({
      name: item.name,
      description: item.description || '',
      base_price: String(item.base_price),
      discount_type: item.discount_type || 'NONE',
      discount_value:
        item.discount_value && Number(item.discount_value) > 0 ? String(item.discount_value) : '',
      discount_starts_at: toLocalDateTimeInput(item.discount_starts_at),
      discount_ends_at: toLocalDateTimeInput(item.discount_ends_at),
      category: (item.category || item.category_id || '') as string,
      pricing_unit: unit,
      weight_step: String(item.weight_step ?? defaults.weight_step),
      min_order_quantity: String(item.min_order_quantity ?? defaults.min_order_quantity),
      barcode: item.barcode || '',
      sku: item.sku || '',
      is_stock_tracked: Boolean(item.is_stock_tracked),
      stock_quantity: String(item.stock_quantity ?? 0),
      image: item.image || '',
      is_available: item.is_available,
      is_popular: item.is_popular,
    });
    setImageUploadError(null);
    setPreviewImgError(false);
    setIsUploadingImage(false);
    setUploadMode(
      item.image && item.image.startsWith('http') && !item.image.includes('/media/') ? 'url' : 'file'
    );
    setIsItemModalOpen(true);
  };

  const handleFileChange = async (file: File) => {
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
      setImageUploadError('صيغة الملف غير مدعومة. يرجى اختيار صورة بصيغة JPG أو PNG أو WEBP.');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setImageUploadError('حجم الصورة كبير جداً، الحد الأقصى هو 10 ميجابايت.');
      return;
    }

    setImageUploadError(null);
    setPreviewImgError(false);
    setIsUploadingImage(true);

    const res = await api.uploadMenuItemImage(file);
    setIsUploadingImage(false);

    if (res.data?.url) {
      setItemForm((prev) => ({ ...prev, image: res.data!.url }));
    } else {
      setImageUploadError(res.error || 'تعذر رفع الصورة، يرجى المحاولة مرة أخرى.');
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleRemoveImage = () => {
    setItemForm((prev) => ({ ...prev, image: '' }));
    setImageUploadError(null);
    setPreviewImgError(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.name.trim() || !itemForm.base_price || !itemForm.category) return;

    setItemSubmitting(true);
    const parsedStock = parseFloat(itemForm.stock_quantity);
    const parsedStep = parseFloat(itemForm.weight_step);
    const parsedMinQty = parseFloat(itemForm.min_order_quantity);
    const defaults = getDefaultWeightParams(itemForm.pricing_unit);

    const payload: Partial<MenuItem> = {
      name: itemForm.name.trim(),
      description: itemForm.description.trim(),
      base_price: itemForm.base_price,
      discount_type: itemForm.discount_type,
      discount_value:
        itemForm.discount_type === 'NONE' ? 0 : Number(itemForm.discount_value || 0),
      discount_starts_at:
        itemForm.discount_type === 'NONE' ? null : fromLocalDateTimeInput(itemForm.discount_starts_at),
      discount_ends_at:
        itemForm.discount_type === 'NONE' ? null : fromLocalDateTimeInput(itemForm.discount_ends_at),
      category: itemForm.category,
      pricing_unit: itemForm.pricing_unit,
      weight_step:
        Number.isFinite(parsedStep) && parsedStep > 0
          ? Math.round(parsedStep * 100) / 100
          : Number(defaults.weight_step),
      min_order_quantity:
        Number.isFinite(parsedMinQty) && parsedMinQty > 0
          ? Math.round(parsedMinQty * 100) / 100
          : Number(defaults.min_order_quantity),
      barcode: itemForm.barcode.trim(),
      sku: itemForm.sku.trim(),
      is_stock_tracked: itemForm.is_stock_tracked,
      stock_quantity:
        itemForm.is_stock_tracked && Number.isFinite(parsedStock)
          ? Math.max(0, Math.round(parsedStock * 100) / 100)
          : 0,
      image: itemForm.image.trim() || null,
      is_available: itemForm.is_available,
      is_popular: itemForm.is_popular,
    };

    let success = false;
    if (editingItem) {
      success = await updateMenuItem(editingItem.id, payload);
    } else {
      success = await createMenuItem(payload);
    }
    setItemSubmitting(false);

    if (success) {
      setIsItemModalOpen(false);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete) return;
    setDeletingId(itemToDelete.id);
    await deleteMenuItem(itemToDelete.id);
    setDeletingId(null);
    setItemToDelete(null);
  };

  const handleToggle = async (id: string) => {
    setTogglingId(id);
    await toggleAvailability(id);
    setTogglingId(null);
  };

  const discountedItemsCount = items.filter((item) => Boolean(item.has_discount)).length;

  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      item.name.toLowerCase().includes(q) || (item.description || '').toLowerCase().includes(q);

    const itemCatId = (item.category || item.category_id) as string;
    const matchesCategory = selectedCategoryId ? itemCatId === selectedCategoryId : true;
    const matchesOffer = onlyDiscounted ? Boolean(item.has_discount) : true;

    return matchesSearch && matchesCategory && matchesOffer;
  });

  const previewUrl = normalizeMediaUrl(itemForm.image);

  return (
    <div className="flex-1 p-4 md:p-6 overflow-y-auto space-y-6">
      {/* Top Header & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
            <Package size={22} className="text-primary" />
            <span>كتالوج المنتجات والمخزون</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            إدارة التصنيفات والمنتجات، والتحكم الفوري في توفر الأصناف والكميات.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'catalog'
                  ? 'bg-white text-primary shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              الأصناف ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('modifiers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                activeTab === 'modifiers'
                  ? 'bg-white text-primary shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <SlidersHorizontal size={13} />
              <span>مكتبة الإضافات ({modifierGroups.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleOpenAddCategory}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          >
            <Plus size={16} className="text-primary" />
            <span>تصنيف جديد</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddItem}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-primary/20"
          >
            <Plus size={16} />
            <span>إضافة منتج جديد</span>
          </button>
        </div>
      </div>

      {activeTab === 'modifiers' ? (
        <ModifierLibraryTab />
      ) : (
        <>
      {/* Category Pills & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
          <button
            type="button"
            onClick={() => {
              setSelectedCategoryId(null);
              setOnlyDiscounted(false);
            }}
            className={`
              px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5
              ${
                selectedCategoryId === null && !onlyDiscounted
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }
            `}
          >
            <span>جميع الأصناف</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                selectedCategoryId === null && !onlyDiscounted ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              {items.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setOnlyDiscounted((v) => !v)}
            className={`
              px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 border
              ${
                onlyDiscounted
                  ? 'bg-rose-50 text-primary border-primary/30'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }
            `}
          >
            <span>أصناف عليها عروض</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-white border border-slate-200 text-slate-700">
              {discountedItemsCount}
            </span>
          </button>

          {categories.map((cat) => {
            const isSelected = selectedCategoryId === cat.id;
            return (
              <div
                key={cat.id}
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`
                  group px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-2 cursor-pointer border
                  ${
                    isSelected
                      ? 'bg-primary text-white border-primary shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }
                `}
              >
                <span>{cat.name}</span>
                {(cat.active_discount_percent ?? 0) > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-rose-50 text-primary border border-rose-200'
                    }`}
                  >
                    -{cat.active_discount_percent}%
                  </span>
                )}
                {cat.discount_disabled_by_supervisor && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                    موقوف رقابياً
                  </span>
                )}
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {cat.items_count ?? items.filter((it) => (it.category || it.category_id) === cat.id).length}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLinkModifiersTarget({ type: 'category', category: cat });
                    }}
                    className={`p-1 rounded transition-colors flex items-center gap-0.5 ${
                      isSelected
                        ? 'text-white/85 hover:text-white hover:bg-white/20'
                        : 'text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50'
                    }`}
                    title="ربط إضافات القسم"
                  >
                    <SlidersHorizontal size={12} />
                    {(cat.modifier_groups_count ?? 0) > 0 && (
                      <span className="text-[9px] font-black">{cat.modifier_groups_count}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleOpenEditCategory(e, cat)}
                    className={`p-1 rounded transition-colors ${
                      isSelected
                        ? 'text-white/80 hover:text-white hover:bg-white/20'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200'
                    }`}
                    title="تعديل التصنيف"
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCategoryToDelete(cat);
                    }}
                    className={`p-1 rounded transition-colors ${
                      isSelected
                        ? 'text-white/85 hover:text-white hover:bg-white/20'
                        : 'text-rose-500 hover:text-rose-700 hover:bg-rose-50'
                    }`}
                    title="حذف التصنيف"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-64 shrink-0">
          <Search size={15} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث بالاسم أو الوصف..."
            className="w-full pr-9 pl-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 transition-all"
          />
        </div>
      </div>

      {/* Grid of Menu Items */}
      {isLoading ? (
        <div className="py-24 text-center text-slate-400 font-bold text-sm flex flex-col items-center justify-center">
          <RefreshCw size={28} className="animate-spin text-primary mb-3" />
          <span>جاري تحميل قائمة المنتجات...</span>
        </div>
      ) : filteredItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredItems.map((item) => {
            const itemCat = categories.find((c) => c.id === (item.category || item.category_id));
            const isWeighted = Boolean(item.pricing_unit && item.pricing_unit !== 'PIECE');

            return (
              <div
                key={item.id}
                className={`
                  bg-white rounded-2xl border p-4 shadow-sm transition-all flex flex-col justify-between gap-3 hover:shadow-md
                  ${item.is_available ? 'border-slate-200' : 'border-rose-200 bg-rose-50/15'}
                `}
              >
                <div>
                  <div className="flex items-start gap-3">
                    <MenuItemThumb src={item.image} alt={item.name} isPopular={item.is_popular} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <h4 className="font-extrabold text-sm text-slate-800 truncate">{item.name}</h4>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLinkModifiersTarget({ type: 'item', item })}
                            className="p-1 rounded-md text-indigo-500 hover:text-indigo-700 hover:bg-indigo-50 transition-colors"
                            title="ربط الإضافات والخيارات"
                          >
                            <SlidersHorizontal size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditItem(item)}
                            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                            title="تعديل المنتج"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setItemToDelete(item)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="حذف المنتج"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {itemCat && (
                        <span className="text-[10px] text-slate-400 font-bold block mt-0.5">
                          {itemCat.name}
                        </span>
                      )}

                      <p className="text-xs text-slate-500 line-clamp-2 mt-1">{item.description}</p>

                      <div className="flex items-center justify-between flex-wrap gap-1.5 mt-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-primary">
                            {formatEGP(item.has_discount && item.effective_price !== undefined ? item.effective_price : item.base_price)}
                            {isWeighted && (
                              <span className="text-[10px] font-bold text-slate-500">
                                {' '}
                                / {getUnitShortLabel(item.pricing_unit)}
                              </span>
                            )}
                          </span>
                          {item.has_discount && item.original_price && item.effective_price !== undefined && item.original_price > item.effective_price && (
                            <>
                              <span className="text-[11px] font-semibold text-slate-400 line-through">
                                {formatEGP(item.original_price)}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-primary border border-rose-200">
                                -{item.discount_percent}%{item.discount_source === 'CATEGORY' ? ' (قسم)' : ''}
                              </span>
                            </>
                          )}
                          {item.discount_disabled_by_supervisor && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                              الخصم موقوف من الإشراف
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 flex-wrap">
                          {isWeighted && (
                            <span className="text-[10px] text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5">
                              <Scale size={10} />
                              <span>
                                {getUnitShortLabel(item.pricing_unit)} (خطوة {item.weight_step ?? 1})
                              </span>
                            </span>
                          )}
                          {(item.modifier_groups?.length ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => setLinkModifiersTarget({ type: 'item', item })}
                              className="text-[10px] text-teal-700 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 hover:bg-teal-100"
                            >
                              <SlidersHorizontal size={10} />
                              <span>{item.modifier_groups!.length} إضافات</span>
                            </button>
                          )}
                          {item.is_stock_tracked && (() => {
                            const qty = Number(item.stock_quantity ?? 0);
                            const badgeTone =
                              qty <= 0
                                ? 'text-rose-700 bg-rose-50 border-rose-200'
                                : qty <= 5
                                ? 'text-amber-700 bg-amber-50 border-amber-200'
                                : 'text-indigo-700 bg-indigo-50 border-indigo-200';
                            return (
                              <span
                                className={`text-[10px] border px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 ${badgeTone}`}
                              >
                                <Boxes size={10} />
                                <span>
                                  مخزون: {qty} {getUnitShortLabel(item.pricing_unit)}
                                </span>
                              </span>
                            );
                          })()}
                          {item.sku && (
                            <span className="text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-bold">
                              SKU: {item.sku}
                            </span>
                          )}
                          {item.is_popular && (
                            <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-bold">
                              مميز
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Accessible Availability Toggle Switch */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span
                    className={`text-xs font-bold flex items-center gap-1 ${
                      item.is_available ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {item.is_available ? (
                      <>
                        <CheckCircle2 size={14} />
                        <span>متوفر للطلب</span>
                      </>
                    ) : (
                      <>
                        <XCircle size={14} />
                        <span>غير متوفر</span>
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.is_available}
                    aria-label={item.is_available ? `إيقاف توفر ${item.name}` : `تفعيل توفر ${item.name}`}
                    onClick={() => handleToggle(item.id)}
                    disabled={togglingId === item.id}
                    className={`
                      w-12 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors duration-200 ease-in-out
                      ${item.is_available ? 'bg-emerald-500 justify-start' : 'bg-slate-300 justify-end'}
                      ${togglingId === item.id ? 'opacity-50 cursor-wait' : ''}
                    `}
                  >
                    <span className="bg-white w-4 h-4 rounded-full shadow-md block transition-transform" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-20 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
          <AlertCircle size={36} className="mx-auto mb-2 text-slate-300" />
          <p className="font-bold text-sm text-slate-600">
            لم يتم العثور على أي منتجات تطابق البحث أو التصنيف
          </p>
          <p className="text-xs text-slate-400 mt-1">
            يمكنك إضافة منتج جديد بالضغط على زر إضافة منتج جديد
          </p>
        </div>
      )}
        </>
      )}

      {/* Category Modal (Add / Edit) */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-sm flex items-center gap-2">
                <Tag size={18} className="text-primary" />
                <span>{editingCategory ? 'تعديل التصنيف' : 'إضافة تصنيف جديد'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم التصنيف <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثال: مشويات، مخبوزات، مشروبات..."
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  الترتيب في القائمة
                </label>
                <input
                  type="number"
                  min={0}
                  value={categoryOrder}
                  onChange={(e) => setCategoryOrder(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  الأرقام الأقل تظهر أولاً في قائمة العميل.
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-700">خصم جماعي على أصناف القسم</span>
                  {editingCategory?.discount_disabled_by_supervisor && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                      موقوف من الإشراف
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">حالة الخصم</label>
                    <select
                      value={categoryDiscountType}
                      onChange={(e) => setCategoryDiscountType(e.target.value as 'NONE' | 'PERCENT')}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                    >
                      <option value="NONE">بدون خصم</option>
                      <option value="PERCENT">نسبة مئوية (%)</option>
                    </select>
                  </div>

                  {categoryDiscountType === 'PERCENT' && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">نسبة الخصم (%)</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        step="1"
                        required
                        placeholder="مثال: 15"
                        value={categoryDiscountValue}
                        onChange={(e) => setCategoryDiscountValue(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                      />
                    </div>
                  )}
                </div>

                {categoryDiscountType === 'PERCENT' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">تاريخ البداية (اختياري)</label>
                      <input
                        type="datetime-local"
                        value={categoryDiscountStartsAt}
                        onChange={(e) => setCategoryDiscountStartsAt(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">تاريخ الانتهاء (اختياري)</label>
                      <input
                        type="datetime-local"
                        value={categoryDiscountEndsAt}
                        onChange={(e) => setCategoryDiscountEndsAt(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={categorySubmitting}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {categorySubmitting && <RefreshCw size={14} className="animate-spin" />}
                  <span>{editingCategory ? 'حفظ التعديلات' : 'إضافة التصنيف'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Item Modal (Add / Edit) */}
      {isItemModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="font-extrabold text-slate-800 text-sm flex items-center gap-2">
                <Package size={18} className="text-primary" />
                <span>{editingItem ? 'تعديل المنتج' : 'إضافة منتج جديد للكتالوج'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsItemModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  اسم المنتج أو الصنف <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="أدخل اسم المنتج أو الصنف"
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    التصنيف <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={itemForm.category}
                    onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  >
                    <option value="">اختر التصنيف...</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    السعر الأساسي (ج.م) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="0.00"
                    value={itemForm.base_price}
                    onChange={(e) => setItemForm({ ...itemForm, base_price: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                </div>
              </div>

              {/* Item Discount Controls */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-extrabold text-slate-700">العروض والخصم على الصنف</span>
                  {editingItem?.discount_disabled_by_supervisor && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                      موقوف حالياً من الإشراف
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">نوع الخصم</label>
                    <select
                      value={itemForm.discount_type}
                      onChange={(e) => setItemForm({ ...itemForm, discount_type: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                    >
                      <option value="NONE">بدون خصم (أو يطبق خصم القسم)</option>
                      <option value="PERCENT">خصم بنسبة مئوية (%)</option>
                      <option value="FIXED_PRICE">سعر عرض خاص (ج.م)</option>
                    </select>
                  </div>

                  {itemForm.discount_type !== 'NONE' && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {itemForm.discount_type === 'PERCENT' ? 'نسبة الخصم (%)' : 'سعر العرض النهائي (ج.م)'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={itemForm.discount_type === 'PERCENT' ? '99' : undefined}
                        required
                        placeholder={itemForm.discount_type === 'PERCENT' ? 'مثال: 20' : 'مثال: 85'}
                        value={itemForm.discount_value}
                        onChange={(e) => setItemForm({ ...itemForm, discount_value: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                      />
                    </div>
                  )}
                </div>

                {itemForm.discount_type !== 'NONE' && (() => {
                  const bp = parseFloat(itemForm.base_price) || 0;
                  const dv = parseFloat(itemForm.discount_value) || 0;
                  const finalP =
                    itemForm.discount_type === 'PERCENT'
                      ? Math.max(0, bp * (1 - dv / 100))
                      : dv;
                  const pct = bp > 0 && finalP < bp ? Math.round(((bp - finalP) / bp) * 100) : 0;
                  return (
                    <div className="space-y-2.5">
                      {bp > 0 && dv > 0 && finalP < bp && (
                        <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                          <span>سعر البيع بعد الخصم: {formatEGP(finalP)}</span>
                          <span>توفير {pct}%</span>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">بداية العرض (اختياري)</label>
                          <input
                            type="datetime-local"
                            value={itemForm.discount_starts_at}
                            onChange={(e) => setItemForm({ ...itemForm, discount_starts_at: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">نهاية العرض (اختياري)</label>
                          <input
                            type="datetime-local"
                            value={itemForm.discount_ends_at}
                            onChange={(e) => setItemForm({ ...itemForm, discount_ends_at: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Multi-vertical: Pricing Unit & Stock Tracking */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    وحدة التسعير
                  </label>
                  <select
                    value={itemForm.pricing_unit}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      const defaults = getDefaultWeightParams(nextUnit);
                      setItemForm({
                        ...itemForm,
                        pricing_unit: nextUnit,
                        weight_step: defaults.weight_step,
                        min_order_quantity: defaults.min_order_quantity,
                      });
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  >
                    {PRICING_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الكمية بالمخزون ({getUnitShortLabel(itemForm.pricing_unit)})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!itemForm.is_stock_tracked}
                      value={itemForm.stock_quantity}
                      onChange={(e) => setItemForm({ ...itemForm, stock_quantity: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              {/* Weight / Quantity Steps & Barcode/SKU */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    خطوة الزيادة ({getUnitShortLabel(itemForm.pricing_unit)})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={itemForm.weight_step}
                    onChange={(e) => setItemForm({ ...itemForm, weight_step: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الحد الأدنى للطلب ({getUnitShortLabel(itemForm.pricing_unit)})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={itemForm.min_order_quantity}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, min_order_quantity: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الباركود (Barcode)
                  </label>
                  <input
                    type="text"
                    placeholder="اختياري (مثال: 6221234567890)"
                    value={itemForm.barcode}
                    onChange={(e) => setItemForm({ ...itemForm, barcode: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    كود الصنف (SKU)
                  </label>
                  <input
                    type="text"
                    placeholder="اختياري (مثال: BEEF-500)"
                    value={itemForm.sku}
                    onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  الوصف والمكونات
                </label>
                <textarea
                  rows={2}
                  placeholder="تفاصيل المنتج، المواصفات أو المكونات"
                  value={itemForm.description}
                  onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 resize-none"
                />
              </div>

              {/* Image Upload */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">صورة المنتج</label>
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setUploadMode('file')}
                      className={`px-2 py-0.5 rounded-md transition-all ${
                        uploadMode === 'file'
                          ? 'bg-white text-primary shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      رفع من الجهاز
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadMode('url')}
                      className={`px-2 py-0.5 rounded-md transition-all ${
                        uploadMode === 'url'
                          ? 'bg-white text-primary shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      رابط خارجي
                    </button>
                  </div>
                </div>

                {uploadMode === 'file' ? (
                  <div>
                    {itemForm.image ? (
                      <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 p-2.5 flex items-center gap-3">
                        <div className="w-20 h-20 rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-300 flex items-center justify-center">
                          {previewUrl && !previewImgError ? (
                            <img
                              src={previewUrl}
                              alt="معاينة الصنف"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                              onError={() => setPreviewImgError(true)}
                            />
                          ) : (
                            <Package size={24} className="text-slate-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 mb-1">
                            <CheckCircle2 size={14} />
                            <span>تم تجهيز الصورة بنجاح</span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mb-2">{itemForm.image}</p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold transition-colors flex items-center gap-1"
                            >
                              <RefreshCw size={12} />
                              <span>تغيير الصورة</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleRemoveImage}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold transition-colors flex items-center gap-1"
                            >
                              <Trash2 size={12} />
                              <span>حذف</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => fileInputRef.current?.click()}
                        className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all ${
                          isDragging
                            ? 'border-primary bg-primary/5 scale-[0.99]'
                            : 'border-slate-300 hover:border-primary/50 hover:bg-slate-50/80 bg-slate-50/40'
                        }`}
                      >
                        {isUploadingImage ? (
                          <div className="flex flex-col items-center justify-center py-2">
                            <RefreshCw size={28} className="text-primary animate-spin mb-2" />
                            <p className="text-xs font-bold text-slate-700">جارٍ رفع الصورة ومعالجتها...</p>
                            <p className="text-[11px] text-slate-400 mt-0.5">يرجى الانتظار لحظات</p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center">
                            <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2">
                              <UploadCloud size={24} />
                            </div>
                            <p className="text-xs font-bold text-slate-800">
                              اضغط لاختيار صورة من جهازك{' '}
                              <span className="text-slate-400 font-normal">أو اسحبها إلى هنا</span>
                            </p>
                            <p className="text-[10px] text-slate-400 mt-1">
                              الصيغ المدعومة: JPG، PNG، WEBP (حجم أقصى 10 ميجابايت)
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          handleFileChange(e.target.files[0]);
                        }
                      }}
                      accept="image/png,image/jpeg,image/webp,image/gif,image/jpg"
                      className="hidden"
                    />
                  </div>
                ) : (
                  <div>
                    <div className="relative">
                      <input
                        type="url"
                        placeholder="https://example.com/image.jpg"
                        value={itemForm.image}
                        onChange={(e) => {
                          setPreviewImgError(false);
                          setItemForm({ ...itemForm, image: e.target.value });
                        }}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20"
                      />
                      {itemForm.image && (
                        <button
                          type="button"
                          onClick={handleRemoveImage}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                    {previewUrl && !previewImgError && (
                      <div className="mt-2 flex items-center gap-2 p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                        <img
                          src={previewUrl}
                          alt="معاينة الرابط"
                          loading="lazy"
                          decoding="async"
                          className="w-10 h-10 rounded-md object-cover bg-slate-200"
                          onError={() => setPreviewImgError(true)}
                        />
                        <span className="text-[11px] text-slate-500 truncate flex-1">
                          معاينة الرابط المباشر
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {imageUploadError && (
                  <p className="text-[11px] text-rose-500 font-bold mt-1.5 flex items-center gap-1">
                    <AlertCircle size={13} />
                    <span>{imageUploadError}</span>
                  </p>
                )}
              </div>

              {/* Flags */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={itemForm.is_stock_tracked}
                    onChange={(e) =>
                      setItemForm({ ...itemForm, is_stock_tracked: e.target.checked })
                    }
                    className="rounded text-primary focus:ring-primary h-4 w-4 border-slate-300"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    تتبع كمية المخزون المتبقية تلقائياً
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={itemForm.is_available}
                    onChange={(e) => setItemForm({ ...itemForm, is_available: e.target.checked })}
                    className="rounded text-primary focus:ring-primary h-4 w-4 border-slate-300"
                  />
                  <span className="text-xs font-bold text-slate-700">المنتج متوفر للطلب الآن</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={itemForm.is_popular}
                    onChange={(e) => setItemForm({ ...itemForm, is_popular: e.target.checked })}
                    className="rounded text-amber-500 focus:ring-amber-400 h-4 w-4 border-slate-300"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    تمييز المنتج كصنف مفضل وشائع
                  </span>
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsItemModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={itemSubmitting}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  {itemSubmitting && <RefreshCw size={14} className="animate-spin" />}
                  <span>{editingItem ? 'حفظ التعديلات' : 'إضافة المنتج'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Item Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-slate-800 text-base">تأكيد حذف المنتج</h4>
              <p className="text-xs text-slate-500 mt-1">
                هل أنت متأكد من رغبتك في حذف <strong>({itemToDelete.name})</strong> من القائمة نهائياً؟
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteItem}
                disabled={deletingId === itemToDelete.id}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all flex items-center gap-1.5"
              >
                {deletingId === itemToDelete.id && <RefreshCw size={14} className="animate-spin" />}
                <span>نعم، احذف المنتج</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Category Confirmation Modal */}
      {categoryToDelete && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 size={24} />
            </div>
            <div>
              <h4 className="font-extrabold text-slate-800 text-base">تأكيد حذف التصنيف</h4>
              <p className="text-xs text-slate-500 mt-1">
                هل أنت متأكد من رغبتك في حذف تصنيف <strong>({categoryToDelete.name})</strong>؟ سيؤثر هذا على المنتجات المرتبطة به.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCategoryToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCategory}
                disabled={deletingId === categoryToDelete.id}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all flex items-center gap-1.5"
              >
                {deletingId === categoryToDelete.id && <RefreshCw size={14} className="animate-spin" />}
                <span>نعم، احذف التصنيف</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <LinkModifiersModal
        target={linkModifiersTarget}
        onClose={() => setLinkModifiersTarget(null)}
      />
    </div>
  );
};
