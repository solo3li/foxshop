import React, { useCallback, useEffect, useState } from 'react';
import { ProgressiveImage } from './ProgressiveImage';
import {
  Ban,
  CheckCircle2,
  Edit3,
  Image as ImageIcon,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { api, normalizeMediaUrl } from '../api/client';
import type {
  SupervisorBannerItem,
  SupervisorBannersResponse,
  SupervisorOfferItem,
  SupervisorOffersResponse,
} from '../types';
import { formatDateEG, formatEGP } from '../utils/format';

interface OffersAndBannersPanelProps {
  mode: 'offers' | 'banners';
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const OffersAndBannersPanel: React.FC<OffersAndBannersPanelProps> = ({
  mode,
  onNotify,
}) => {
  // Store Offers State
  const [offersData, setOffersData] = useState<SupervisorOffersResponse | null>(null);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offerRestaurantFilter, setOfferRestaurantFilter] = useState('');
  const [offerStatusFilter, setOfferStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [offerSearch, setOfferSearch] = useState('');
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);

  // Banners State
  const [bannersData, setBannersData] = useState<SupervisorBannersResponse | null>(null);
  const [bannersLoading, setBannersLoading] = useState(false);
  const [busyBannerId, setBusyBannerId] = useState<string | null>(null);
  const [showBannerModal, setShowBannerModal] = useState(false);
  const [editingBanner, setEditingBanner] = useState<SupervisorBannerItem | null>(null);
  const [submittingBanner, setSubmittingBanner] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerForm, setBannerForm] = useState({
    title: '',
    subtitle: '',
    target_type: 'NONE' as 'NONE' | 'STORE' | 'SECTOR' | 'COUPON',
    target_restaurant: '',
    target_sector_code: '',
    coupon_code: '',
    sort_order: '0',
    is_active: true,
    starts_at: '',
    ends_at: '',
  });

  const loadOffers = useCallback(async () => {
    setOffersLoading(true);
    const res = await api.getStoreOffers({
      restaurant_id: offerRestaurantFilter || undefined,
      status: offerStatusFilter,
      search: offerSearch.trim() || undefined,
    });
    setOffersLoading(false);
    if (res.data) {
      setOffersData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  }, [offerRestaurantFilter, offerStatusFilter, offerSearch, onNotify]);

  const loadBanners = useCallback(async () => {
    setBannersLoading(true);
    const res = await api.getPromoBanners();
    setBannersLoading(false);
    if (res.data) {
      setBannersData(res.data);
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    if (mode === 'offers') {
      void loadOffers();
    } else {
      void loadBanners();
    }
  }, [mode, loadOffers, loadBanners]);

  const handleToggleOffer = async (offer: SupervisorOfferItem) => {
    const key = `${offer.target_kind}:${offer.target_id}`;
    setBusyOfferId(key);
    const res = await api.toggleStoreOffer({
      target_kind: offer.target_kind,
      target_id: offer.target_id,
      disable: !offer.discount_disabled_by_supervisor,
    });
    setBusyOfferId(null);
    if (res.data) {
      onNotify(res.data.message, 'success');
      await loadOffers();
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  };

  const openCreateBanner = () => {
    setEditingBanner(null);
    setBannerFile(null);
    setBannerForm({
      title: '',
      subtitle: '',
      target_type: 'NONE',
      target_restaurant: bannersData?.restaurants?.[0]?.id ?? '',
      target_sector_code: bannersData?.sectors?.[0]?.code ?? '',
      coupon_code: '',
      sort_order: String((bannersData?.banners?.length ?? 0) + 1),
      is_active: true,
      starts_at: '',
      ends_at: '',
    });
    setShowBannerModal(true);
  };

  const openEditBanner = (b: SupervisorBannerItem) => {
    setEditingBanner(b);
    setBannerFile(null);
    setBannerForm({
      title: b.title,
      subtitle: b.subtitle || '',
      target_type: b.target_type,
      target_restaurant: b.target_restaurant || '',
      target_sector_code: b.target_sector_code || '',
      coupon_code: b.coupon_code || '',
      sort_order: String(b.sort_order ?? 0),
      is_active: Boolean(b.is_active),
      starts_at: b.starts_at ? b.starts_at.slice(0, 16) : '',
      ends_at: b.ends_at ? b.ends_at.slice(0, 16) : '',
    });
    setShowBannerModal(true);
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerForm.title.trim()) {
      onNotify('يرجى إدخال عنوان البنر', 'error');
      return;
    }

    const fd = new FormData();
    fd.append('title', bannerForm.title.trim());
    fd.append('subtitle', bannerForm.subtitle.trim());
    fd.append('target_type', bannerForm.target_type);
    fd.append('sort_order', bannerForm.sort_order || '0');
    fd.append('is_active', String(bannerForm.is_active));
    if (bannerForm.target_type === 'STORE' && bannerForm.target_restaurant) {
      fd.append('target_restaurant', bannerForm.target_restaurant);
    }
    if (bannerForm.target_type === 'SECTOR' && bannerForm.target_sector_code) {
      fd.append('target_sector_code', bannerForm.target_sector_code);
    }
    if (bannerForm.target_type === 'COUPON' && bannerForm.coupon_code.trim()) {
      fd.append('coupon_code', bannerForm.coupon_code.trim().toUpperCase());
    }
    if (bannerForm.starts_at) {
      fd.append('starts_at', new Date(bannerForm.starts_at).toISOString());
    }
    if (bannerForm.ends_at) {
      fd.append('ends_at', new Date(bannerForm.ends_at).toISOString());
    }
    if (bannerFile) {
      fd.append('image', bannerFile);
    }

    setSubmittingBanner(true);
    const res = editingBanner
      ? await api.updatePromoBanner(editingBanner.id, fd)
      : await api.createPromoBanner(fd);
    setSubmittingBanner(false);

    if (res.data) {
      onNotify(res.data.message, 'success');
      setShowBannerModal(false);
      await loadBanners();
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  };

  const handleToggleBanner = async (b: SupervisorBannerItem) => {
    setBusyBannerId(b.id);
    const res = await api.togglePromoBanner(b.id);
    setBusyBannerId(null);
    if (res.data) {
      onNotify(res.data.message, 'success');
      await loadBanners();
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  };

  const handleDeleteBanner = async (b: SupervisorBannerItem) => {
    if (!window.confirm(`حذف البنر "${b.title}" نهائياً؟`)) return;
    setBusyBannerId(b.id);
    const res = await api.deletePromoBanner(b.id);
    setBusyBannerId(null);
    if (res.data) {
      onNotify(res.data.message, 'success');
      await loadBanners();
    } else if (res.error) {
      onNotify(res.error, 'error');
    }
  };

  if (mode === 'offers') {
    const offers = offersData?.offers || [];
    const summary = offersData?.summary;
    const restaurants = offersData?.restaurants || [];

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">عروض المنتجات الفعالة</div>
            <div className="text-xl font-black text-slate-900 mt-0.5">{summary?.active_item_offers ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">خصومات الأقسام الفعالة</div>
            <div className="text-xl font-black text-slate-900 mt-0.5">{summary?.active_category_offers ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">متاجر لديها عروض</div>
            <div className="text-xl font-black text-emerald-600 mt-0.5">{summary?.stores_with_offers ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">عروض موقوفة رقابياً</div>
            <div className="text-xl font-black text-rose-600 mt-0.5">{summary?.disabled_offers ?? 0}</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-52">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={offerSearch}
                onChange={(e) => setOfferSearch(e.target.value)}
                placeholder="بحث في العروض أو المتجر..."
                className="pr-9 pl-3 py-2 rounded-xl border border-slate-200 text-xs font-medium w-full focus:outline-none focus:border-primary"
              />
            </div>

            <select
              value={offerRestaurantFilter}
              onChange={(e) => setOfferRestaurantFilter(e.target.value)}
              className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-700"
            >
              <option value="">كل المتاجر</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            <select
              value={offerStatusFilter}
              onChange={(e) => setOfferStatusFilter(e.target.value as any)}
              className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white text-slate-700"
            >
              <option value="all">كل الحالات</option>
              <option value="active">الفعالة حالياً</option>
              <option value="disabled">الموقوفة رقابياً</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void loadOffers()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${offersLoading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {offersLoading && !offersData ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : offers.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-slate-200 rounded-2xl text-xs font-bold text-slate-500">
            لا توجد عروض منتجات أو خصومات أقسام مطابقة حالياً
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-2xl">
            <table className="w-full min-w-[680px] text-xs text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold whitespace-nowrap">
                <tr>
                  <th className="py-3 px-4">العنصر</th>
                  <th className="py-3 px-4">المتجر</th>
                  <th className="py-3 px-4">الخصم والسعر</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4">إجراء رقابي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {offers.map((offer) => {
                  const rowKey = `${offer.target_kind}:${offer.target_id}`;
                  const isBusy = busyOfferId === rowKey;
                  return (
                    <tr key={rowKey} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-extrabold text-slate-900">{offer.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {offer.target_kind === 'CATEGORY' ? 'خصم على القسم بالكامل' : `قسم: ${offer.category_name}`}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-700">{offer.restaurant_name}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-rose-50 text-primary font-black border border-rose-200">
                            -{offer.discount_percent}%
                          </span>
                          {offer.effective_price !== null && offer.original_price !== null && (
                            <span className="font-bold text-slate-800">
                              {formatEGP(offer.effective_price)}{' '}
                              <span className="line-through text-slate-400 font-normal">
                                {formatEGP(offer.original_price)}
                              </span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {offer.discount_disabled_by_supervisor ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold">
                            <Ban className="w-3 h-3" /> موقوف من الإشراف
                          </span>
                        ) : offer.is_effective_active ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                            <CheckCircle2 className="w-3 h-3" /> فعّال للعملاء
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">
                            خارج المدة المحددة
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleOffer(offer)}
                          className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1 transition disabled:opacity-50 ${
                            offer.discount_disabled_by_supervisor
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Power className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {offer.discount_disabled_by_supervisor ? 'إعادة السماح' : 'إيقاف العرض'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // Banners mode
  const banners = bannersData?.banners || [];
  const bannerRestaurants = bannersData?.restaurants || [];
  const bannerSectors = bannersData?.sectors || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-500">
          إدارة البنرات الترويجية التي تظهر في أعلى شاشة الرئيسية لتطبيق العميل ({banners.length})
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBanners()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${bannersLoading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={openCreateBanner}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-extrabold"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>بنر جديد</span>
          </button>
        </div>
      </div>

      {bannersLoading && !bannersData ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : banners.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-slate-200 rounded-2xl text-xs font-bold text-slate-500">
          لا توجد بنرات حالياً — أضف بنراً ترويجياً ليظهر للعملاء في الرئيسية
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {banners.map((b) => {
            const imgUrl = normalizeMediaUrl(b.image);
            const busy = busyBannerId === b.id;
            return (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="h-32 bg-slate-100 relative flex items-center justify-center overflow-hidden">
                    {imgUrl ? (
                      <ProgressiveImage src={imgUrl} alt={b.title} className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-8 h-8 text-slate-300" />
                    )}
                    <span
                      className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        b.is_currently_active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800/80 text-white'
                      }`}
                    >
                      {b.is_currently_active ? 'نشط' : b.is_active ? 'خارج المدة' : 'معطل'}
                    </span>
                  </div>
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-extrabold text-sm text-slate-900 truncate">{b.title}</h4>
                      <span className="text-[11px] font-bold text-slate-400">#{b.sort_order}</span>
                    </div>
                    {b.subtitle && <p className="text-xs text-slate-500 line-clamp-2">{b.subtitle}</p>}
                    <div className="text-[11px] font-bold text-slate-600 pt-1">
                      التوجيه: {b.target_type_display}
                      {b.target_restaurant_name ? ` (${b.target_restaurant_name})` : ''}
                      {b.target_sector_code ? ` (${b.target_sector_code})` : ''}
                      {b.coupon_code ? ` (${b.coupon_code})` : ''}
                    </div>
                    {(b.starts_at || b.ends_at) && (
                      <div className="text-[11px] text-slate-400">
                        {b.starts_at ? `من ${formatDateEG(b.starts_at, 'date')} ` : ''}
                        {b.ends_at ? `حتى ${formatDateEG(b.ends_at, 'date')}` : ''}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditBanner(b)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleBanner(b)}
                      className={`px-2.5 py-1.5 rounded-lg font-bold inline-flex items-center gap-1 ${
                        b.is_active
                          ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{b.is_active ? 'تعطيل' : 'تفعيل'}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteBanner(b)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="حذف"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showBannerModal && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !submittingBanner && setShowBannerModal(false)}
        >
          <form
            onSubmit={handleSaveBanner}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl border border-slate-200 w-full max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {editingBanner ? 'تعديل البنر الإعلاني' : 'إضافة بنر ترويجي للرئيسية'}
              </h3>
              <button
                type="button"
                onClick={() => !submittingBanner && setShowBannerModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">العنوان الرئيسي *</label>
              <input
                type="text"
                required
                placeholder="مثال: خصومات نهاية الأسبوع تصل إلى 30%"
                value={bannerForm.title}
                onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">النص الفرعي</label>
              <input
                type="text"
                placeholder="وصف مختصر للعرض..."
                value={bannerForm.subtitle}
                onChange={(e) => setBannerForm({ ...bannerForm, subtitle: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">الإجراء عند الضغط</label>
                <select
                  value={bannerForm.target_type}
                  onChange={(e) =>
                    setBannerForm({ ...bannerForm, target_type: e.target.value as any })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="NONE">عرض فقط</option>
                  <option value="STORE">فتح متجر محدد</option>
                  <option value="SECTOR">تصفح قطاع</option>
                  <option value="COUPON">عرض / نسخ كود كوبون</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">ترتيب الظهور</label>
                <input
                  type="number"
                  min={0}
                  value={bannerForm.sort_order}
                  onChange={(e) => setBannerForm({ ...bannerForm, sort_order: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
            </div>

            {bannerForm.target_type === 'STORE' && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">المتجر المستهدف</label>
                <select
                  value={bannerForm.target_restaurant}
                  onChange={(e) =>
                    setBannerForm({ ...bannerForm, target_restaurant: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="">اختر المتجر...</option>
                  {bannerRestaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {bannerForm.target_type === 'SECTOR' && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">القطاع المستهدف</label>
                <select
                  value={bannerForm.target_sector_code}
                  onChange={(e) =>
                    setBannerForm({ ...bannerForm, target_sector_code: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold bg-white"
                >
                  <option value="">اختر القطاع...</option>
                  {bannerSectors.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {bannerForm.target_type === 'COUPON' && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">كود الكوبون</label>
                <input
                  type="text"
                  placeholder="NAWLNY20"
                  value={bannerForm.coupon_code}
                  onChange={(e) =>
                    setBannerForm({ ...bannerForm, coupon_code: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold uppercase"
                />
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">صورة البنر (اختياري)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setBannerFile(e.target.files?.[0] || null)}
                className="w-full text-xs file:ml-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-bold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">بداية العرض (اختياري)</label>
                <input
                  type="datetime-local"
                  value={bannerForm.starts_at}
                  onChange={(e) => setBannerForm({ ...bannerForm, starts_at: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">نهاية العرض (اختياري)</label>
                <input
                  type="datetime-local"
                  value={bannerForm.ends_at}
                  onChange={(e) => setBannerForm({ ...bannerForm, ends_at: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={bannerForm.is_active}
                onChange={(e) => setBannerForm({ ...bannerForm, is_active: e.target.checked })}
              />
              <span className="font-bold text-slate-700">تفعيل البنر فوراً للعملاء</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submittingBanner}
                onClick={() => setShowBannerModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingBanner}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white font-extrabold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {submittingBanner && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingBanner ? 'حفظ التعديلات' : 'إضافة البنر'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
