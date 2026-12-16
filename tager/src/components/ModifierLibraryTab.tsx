import React, { useState, useEffect } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  X,
  Check,
  Loader2,
  SlidersHorizontal,
  Layers,
  Tag,
  Package,
  AlertCircle,
} from 'lucide-react';
import { useMenuStore } from '../store/menuStore';
import type { MerchantModifierGroup, MenuCategory, MenuItem } from '../types';

interface OptionDraft {
  id?: string;
  name: string;
  price_delta: string;
  is_available: boolean;
}

export const ModifierLibraryTab: React.FC = () => {
  const {
    modifierGroups,
    categories,
    items,
    createModifierGroup,
    updateModifierGroup,
    deleteModifierGroup,
    toggleModifierAvailability,
  } = useMenuStore();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<MerchantModifierGroup | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<MerchantModifierGroup | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [isRequired, setIsRequired] = useState(false);
  const [maxSelections, setMaxSelections] = useState('1');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [options, setOptions] = useState<OptionDraft[]>([
    { name: '', price_delta: '0', is_available: true },
  ]);

  const openCreateModal = () => {
    setEditingGroup(null);
    setName('');
    setIsRequired(false);
    setMaxSelections('1');
    setCategoryIds([]);
    setItemIds([]);
    setOptions([{ name: '', price_delta: '0', is_available: true }]);
    setIsModalOpen(true);
  };

  const openEditModal = (group: MerchantModifierGroup) => {
    setEditingGroup(group);
    setName(group.name);
    setIsRequired(Boolean(group.is_required));
    setMaxSelections(String(group.max_selections || 1));
    setCategoryIds(group.category_ids || []);
    setItemIds(group.item_ids || []);
    setOptions(
      group.modifiers.length > 0
        ? group.modifiers.map((m) => ({
            id: m.id,
            name: m.name,
            price_delta: String(m.price_delta ?? 0),
            is_available: m.is_available !== false,
          }))
        : [{ name: '', price_delta: '0', is_available: true }]
    );
    setIsModalOpen(true);
  };

  const handleToggleOption = async (groupId: string, modId: string) => {
    const key = `${groupId}:${modId}`;
    setTogglingKey(key);
    await toggleModifierAvailability(groupId, modId);
    setTogglingKey(null);
  };

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void) => {
    if (list.includes(id)) {
      setter(list.filter((x) => x !== id));
    } else {
      setter([...list, id]);
    }
  };

  const handleAddOptionRow = () => {
    setOptions((prev) => [...prev, { name: '', price_delta: '0', is_available: true }]);
  };

  const handleRemoveOptionRow = (idx: number) => {
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedOptions = options
      .map((opt, idx) => ({
        ...(opt.id ? { id: opt.id } : {}),
        name: opt.name.trim(),
        price_delta: Math.max(0, Number(parseFloat(opt.price_delta || '0').toFixed(2)) || 0),
        is_available: opt.is_available,
        sort_order: idx,
      }))
      .filter((opt) => opt.name.length > 0);

    if (!name.trim() || cleanedOptions.length === 0) return;

    const payload = {
      name: name.trim(),
      is_required: isRequired,
      max_selections: Math.max(1, parseInt(maxSelections, 10) || 1),
      category_ids: categoryIds,
      item_ids: itemIds,
      modifiers: cleanedOptions,
    };

    setSubmitting(true);
    const ok = editingGroup
      ? await updateModifierGroup(editingGroup.id, payload)
      : await createModifierGroup(payload);
    setSubmitting(false);

    if (ok) {
      setIsModalOpen(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!groupToDelete) return;
    setDeletingId(groupToDelete.id);
    await deleteModifierGroup(groupToDelete.id);
    setDeletingId(null);
    setGroupToDelete(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h3 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
            <SlidersHorizontal size={18} className="text-primary" />
            <span>مكتبة الإضافات والخيارات المشتركة</span>
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            أنشئ مجموعات إضافات (مثل الأحجام، الصوصات، التقطيع، الخبز) واربطها بأقسام كاملة أو أصناف محددة، وتحكم بتوفر كل خيار بضغطة واحدة.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-primary/20 shrink-0"
        >
          <Plus size={16} />
          <span>مجموعة إضافات جديدة</span>
        </button>
      </div>

      {modifierGroups.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 bg-white rounded-2xl border border-slate-200 text-center px-6">
          <SlidersHorizontal size={42} className="text-slate-300 mb-3" />
          <h4 className="text-base font-extrabold text-slate-700">لا توجد مجموعات إضافات بعد</h4>
          <p className="text-xs text-slate-400 mt-1 mb-4 max-w-md">
            بدلاً من تكرار الإضافات لكل صنف، أنشئ مجموعة هنا (مثل "الصوصات" أو "اختر الحجم") واربطها بقسم كامل تلقائياً.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          >
            <Plus size={16} />
            <span>إنشاء أول مجموعة إضافات</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {modifierGroups.map((group) => (
            <div
              key={group.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-extrabold text-slate-800">{group.name}</h4>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          group.is_required
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {group.is_required ? 'إلزامي' : 'اختياري'}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                        حد أقصى: {group.max_selections}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {(group.category_names || []).map((catName, idx) => (
                        <span
                          key={`${group.id}-cat-${idx}`}
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200"
                        >
                          <Tag size={10} />
                          <span>قسم: {catName}</span>
                        </span>
                      ))}
                      {(group.item_names || []).map((itemName, idx) => (
                        <span
                          key={`${group.id}-item-${idx}`}
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200"
                        >
                          <Package size={10} />
                          <span>{itemName}</span>
                        </span>
                      ))}
                      {(!group.category_names?.length && !group.item_names?.length) && (
                        <span className="text-[11px] text-slate-400">غير مربوط بأقسام أو أصناف بعد</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(group)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-primary transition-colors"
                      title="تعديل المجموعة والربط"
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupToDelete(group)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                      title="حذف المجموعة"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Options list with instant 1-click availability toggle */}
                <div className="mt-3 space-y-2">
                  {group.modifiers.map((mod) => {
                    const isAvailable = mod.is_available !== false;
                    const busy = togglingKey === `${group.id}:${mod.id}`;
                    return (
                      <div
                        key={mod.id}
                        className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border transition-colors ${
                          isAvailable
                            ? 'bg-slate-50/70 border-slate-200'
                            : 'bg-rose-50/40 border-rose-200/70 opacity-75'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-bold truncate ${
                                isAvailable ? 'text-slate-800' : 'text-slate-500 line-through'
                              }`}
                            >
                              {mod.name}
                            </span>
                            <span className="text-[11px] font-bold text-primary shrink-0">
                              {Number(mod.price_delta) > 0
                                ? `+${Number(mod.price_delta).toFixed(2)} ج.م`
                                : 'مجاني'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleOption(group.id, mod.id)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all shrink-0 ${
                            isAvailable
                              ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                              : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                          }`}
                        >
                          {busy ? '...' : isAvailable ? 'متاح' : 'غير متاح'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modifier Group Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-800">
                {editingGroup ? `تعديل: ${editingGroup.name}` : 'مجموعة إضافات جديدة'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveGroup} className="p-4 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    اسم المجموعة *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: اختر الحجم، صوصات إضافية، نوع التقطيع"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    الحد الأقصى للاختيار
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={maxSelections}
                    onChange={(e) => setMaxSelections(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={isRequired}
                  onChange={(e) => setIsRequired(e.target.checked)}
                  className="w-4 h-4 accent-primary rounded"
                />
                <span>مجموعة إلزامية (يجب على العميل اختيار عنصر واحد على الأقل)</span>
              </label>

              {/* Options Builder */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800">الخيارات داخل المجموعة</span>
                  <button
                    type="button"
                    onClick={handleAddOptionRow}
                    className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                  >
                    <Plus size={14} />
                    <span>إضافة خيار</span>
                  </button>
                </div>

                {options.map((opt, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      required={idx === 0}
                      placeholder="اسم الخيار (مثال: تومية، كبير)"
                      value={opt.name}
                      onChange={(e) => {
                        const next = [...options];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setOptions(next);
                      }}
                      className="col-span-6 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      placeholder="السعر +"
                      value={opt.price_delta}
                      onChange={(e) => {
                        const next = [...options];
                        next[idx] = { ...next[idx], price_delta: e.target.value };
                        setOptions(next);
                      }}
                      className="col-span-3 px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...options];
                        next[idx] = { ...next[idx], is_available: !next[idx].is_available };
                        setOptions(next);
                      }}
                      className={`col-span-2 py-2 rounded-xl text-[10px] font-bold ${
                        opt.is_available
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {opt.is_available ? 'متاح' : 'معطل'}
                    </button>
                    {options.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOptionRow(idx)}
                        className="col-span-1 flex items-center justify-center p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Link Categories */}
              <div>
                <span className="block text-xs font-extrabold text-slate-800 mb-2">
                  تطبيق تلقائي على أقسام كاملة (اختياري)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => {
                    const active = categoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => toggleSelection(categoryIds, cat.id, setCategoryIds)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1 ${
                          active
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {active && <Check size={12} />}
                        <span>{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Link Specific Items */}
              <div>
                <span className="block text-xs font-extrabold text-slate-800 mb-2">
                  أو ربط بأصناف محددة (اختياري)
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                  {items.map((item) => {
                    const active = itemIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleSelection(itemIds, item.id, setItemIds)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                          active
                            ? 'bg-primary text-white border-primary'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {active && <Check size={11} />}
                        <span>{item.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark text-white shadow-md shadow-primary/20 flex items-center gap-1.5 disabled:opacity-50"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  <span>حفظ المجموعة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {groupToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl border border-slate-200 p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-3">
              <AlertCircle size={24} />
            </div>
            <h3 className="text-base font-extrabold text-slate-800 mb-1">حذف مجموعة الإضافات؟</h3>
            <p className="text-xs text-slate-500 mb-5">
              سيتم فك ربط و حذف "{groupToDelete.name}" من جميع الأقسام والأصناف.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setGroupToDelete(null)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingId === groupToDelete.id}
                onClick={handleDeleteGroup}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 flex items-center justify-center gap-1.5"
              >
                {deletingId === groupToDelete.id && <Loader2 size={14} className="animate-spin" />}
                <span>تأكيد الحذف</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface LinkModifiersModalProps {
  target: { type: 'category'; category: MenuCategory } | { type: 'item'; item: MenuItem } | null;
  onClose: () => void;
}

export const LinkModifiersModal: React.FC<LinkModifiersModalProps> = ({ target, onClose }) => {
  const { modifierGroups, updateCategoryModifiers, updateItemModifiers } = useMenuStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    if (target.type === 'category') {
      const linked = modifierGroups
        .filter((g) => (g.category_ids || []).includes(target.category.id))
        .map((g) => g.id);
      setSelectedIds(linked);
    } else {
      const linked = modifierGroups
        .filter((g) => (g.item_ids || []).includes(target.item.id))
        .map((g) => g.id);
      setSelectedIds(linked);
    }
  }, [target, modifierGroups]);

  if (!target) return null;

  const title =
    target.type === 'category'
      ? `إضافات قسم: ${target.category.name}`
      : `إضافات صنف: ${target.item.name}`;

  const toggle = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    const ok =
      target.type === 'category'
        ? await updateCategoryModifiers(target.category.id, selectedIds)
        : await updateItemModifiers(target.item.id, selectedIds);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
            <Layers size={16} className="text-primary" />
            <span>{title}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-2.5 max-h-80 overflow-y-auto">
          {modifierGroups.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">
              لا توجد مجموعات إضافات في المكتبة حالياً. أنشئ مجموعة من تبويب "مكتبة الإضافات والخيارات".
            </p>
          ) : (
            modifierGroups.map((group) => {
              const checked = selectedIds.includes(group.id);
              return (
                <label
                  key={group.id}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-primary/5 border-primary/40'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(group.id)}
                    className="w-4 h-4 mt-0.5 accent-primary rounded"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-extrabold text-slate-800">{group.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {group.modifiers.map((m) => m.name).join('، ')}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="p-4 border-t border-slate-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-dark text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            <span>حفظ الربط</span>
          </button>
        </div>
      </div>
    </div>
  );
};
