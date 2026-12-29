import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Beef,
  Bike,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Flame,
  Flower2,
  ImagePlus,
  Layers,
  Lock,
  MapPin,
  Phone,
  Pill,
  Save,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, normalizeMediaUrl } from '../api/client';
import { useAuthStore } from '../store/authStore';
import { formatEGP } from '../utils/format';
import { ProgressiveImage } from './ProgressiveImage';
import { StoreLocationPickerMap } from './StoreLocationPickerMap';

type SettingsSection = 'identity' | 'location' | 'operations' | 'finance';

export const SettingsPage: React.FC = () => {
  const { restaurant, updateRestaurantInfo } = useAuthStore();

  const [section, setSection] = useState<SettingsSection>('identity');
  const [isSaving, setIsSaving] = useState(false);

  // Identity & Media state
  const [name, setName] = useState(restaurant?.name || '');
  const [description, setDescription] = useState(restaurant?.description || '');
  const [whatsappNumber, setWhatsappNumber] = useState(restaurant?.whatsapp_number || '');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [clearLogo, setClearLogo] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [clearCover, setClearCover] = useState(false);

  // Location state
  const [addressText, setAddressText] = useState(restaurant?.address_text || restaurant?.address || '');
  const [latitude, setLatitude] = useState<number>(Number(restaurant?.latitude) || 30.15);
  const [longitude, setLongitude] = useState<number>(Number(restaurant?.longitude) || 31.615);
  const [isLocationInZone, setIsLocationInZone] = useState(true);

  // Operations & Fleet state
  const [storeType, setStoreType] = useState<string>(restaurant?.store_type || 'RESTAURANT');
  const [prepTime, setPrepTime] = useState<string>(String(restaurant?.estimated_prep_time_minutes || 25));
  const [deliveryFee, setDeliveryFee] = useState<string>(String(restaurant?.delivery_fee ?? 25));
  const [minOrderAmount, setMinOrderAmount] = useState<string>(String(restaurant?.min_order_amount ?? 0));
  const [deliveryRadiusKm, setDeliveryRadiusKm] = useState<string>(String(restaurant?.delivery_radius_km ?? 10));
  const [ownCustomerPricingMode, setOwnCustomerPricingMode] = useState<string>(
    restaurant?.own_fleet_customer_pricing_mode || 'PLATFORM_FORMULA'
  );
  const [ownDriverPayoutMode, setOwnDriverPayoutMode] = useState<string>(
    restaurant?.own_fleet_driver_payout_mode || 'SAME_AS_CUSTOMER'
  );
  const [ownDriverFixedPayout, setOwnDriverFixedPayout] = useState<string>(
    String(restaurant?.own_fleet_driver_fixed_payout ?? 20)
  );
  const [requestingModeSwitch, setRequestingModeSwitch] = useState(false);

  // Financial & Legal state
  const [payoutBankDetails, setPayoutBankDetails] = useState(restaurant?.payout_bank_details || '');
  const [commercialRegister, setCommercialRegister] = useState(restaurant?.commercial_register || '');
  const [taxNumber, setTaxNumber] = useState(restaurant?.tax_number || '');

  const [dynamicSectors, setDynamicSectors] = useState<Array<{ code: string; name: string; short_title?: string }>>([]);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate full merchant restaurant profile fresh on mount
  useEffect(() => {
    api.getMyRestaurants().then((res) => {
      const fresh = res.data?.[0];
      if (fresh) {
        updateRestaurantInfo(fresh);
      }
    });
    api.client
      .get<{ sectors?: Array<{ code: string; name: string; short_title?: string }> }>('/api/v1/customer/sectors/')
      .then((res) => {
        if (Array.isArray(res.data?.sectors) && res.data.sectors.length > 0) {
          setDynamicSectors(res.data.sectors);
        }
      })
      .catch(() => {});
  }, []);

  // Sync local form state whenever restaurant store hydrates
  useEffect(() => {
    if (!restaurant) return;
    setName(restaurant.name || '');
    setDescription(restaurant.description || '');
    setWhatsappNumber(restaurant.whatsapp_number || '');
    setAddressText(restaurant.address_text || restaurant.address || '');
    if (restaurant.latitude !== undefined && restaurant.latitude !== null) {
      const latN = Number(restaurant.latitude);
      if (Number.isFinite(latN)) setLatitude(latN);
    }
    if (restaurant.longitude !== undefined && restaurant.longitude !== null) {
      const lngN = Number(restaurant.longitude);
      if (Number.isFinite(lngN)) setLongitude(lngN);
    }
    setStoreType(restaurant.store_type || 'RESTAURANT');
    setPrepTime(String(restaurant.estimated_prep_time_minutes || 25));
    setDeliveryFee(String(restaurant.delivery_fee ?? 25));
    setMinOrderAmount(String(restaurant.min_order_amount ?? 0));
    setDeliveryRadiusKm(String(restaurant.delivery_radius_km ?? 10));
    setOwnCustomerPricingMode(restaurant.own_fleet_customer_pricing_mode || 'PLATFORM_FORMULA');
    setOwnDriverPayoutMode(restaurant.own_fleet_driver_payout_mode || 'SAME_AS_CUSTOMER');
    setOwnDriverFixedPayout(String(restaurant.own_fleet_driver_fixed_payout ?? 20));
    setPayoutBankDetails(restaurant.payout_bank_details || '');
    setCommercialRegister(restaurant.commercial_register || '');
    setTaxNumber(restaurant.tax_number || '');
  }, [
    restaurant?.id,
    restaurant?.name,
    restaurant?.payout_bank_details,
    restaurant?.whatsapp_number,
    restaurant?.delivery_mode,
    restaurant?.pending_delivery_mode,
    restaurant?.own_fleet_customer_pricing_mode,
    restaurant?.own_fleet_driver_payout_mode,
  ]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [logoPreview, coverPreview]);

  const defaultStoreTypesList = [
    { id: 'RESTAURANT', label: 'مطعم ومأكولات', icon: Store, desc: 'وجبات جاهزة، مطابخ سحابية، كافيهات' },
    { id: 'SUPERMARKET', label: 'سوبرماركت وبقالة', icon: ShoppingBag, desc: 'مواد غذائية وتموينات ومعلبات' },
    { id: 'PHARMACY', label: 'صيدلية ومستلزمات طبية', icon: Pill, desc: 'أدوية، عناية صحية، تجميل' },
    { id: 'BUTCHERY_VEG', label: 'ملحمة وخضروات طازجة', icon: Beef, desc: 'لحوم، دواجن، خضار وفواكه بالوزن' },
    { id: 'FLOWERS_GIFTS', label: 'زهور وهدايا', icon: Flower2, desc: 'باقات ورد، شوكولاتة، هدايا وتوزيعات' },
    { id: 'GENERAL_RETAIL', label: 'متاجر عامة وتجزئة', icon: Layers, desc: 'إلكترونيات، مستلزمات، ملابس' },
  ];

  const storeTypesList = useMemo(
    () =>
      dynamicSectors.length > 0
        ? dynamicSectors.map((sec) => {
            const matched = defaultStoreTypesList.find((d) => d.id === sec.code);
            return {
              id: sec.code,
              label: sec.name,
              icon: matched?.icon || Store,
              desc: matched?.desc || sec.short_title || 'قسم مضاف من لوحة الإدارة',
            };
          })
        : defaultStoreTypesList,
    [dynamicSectors]
  );

  if (!restaurant) {
    return <div className="p-8 text-center text-slate-400">جاري تحميل إعدادات المتجر...</div>;
  }

  const currentStatus: 'OPEN' | 'BUSY' | 'CLOSED' =
    restaurant.status || (restaurant.is_active === false ? 'CLOSED' : restaurant.is_busy ? 'BUSY' : 'OPEN');

  const effectiveLogoSrc = clearLogo
    ? null
    : logoPreview || (restaurant.logo ? normalizeMediaUrl(restaurant.logo) : null);

  const effectiveCoverSrc = clearCover
    ? null
    : coverPreview || (restaurant.cover_image ? normalizeMediaUrl(restaurant.cover_image) : null);

  const handlePickLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast.error('حجم صورة اللوجو يجب أن لا يتجاوز 6 ميجابايت');
      return;
    }
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setClearLogo(false);
  };

  const handlePickCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast.error('حجم صورة البانر يجب أن لا يتجاوز 8 ميجابايت');
      return;
    }
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
    setClearCover(false);
  };

  const handleSaveAll = async () => {
    if (!name.trim()) {
      setSection('identity');
      return toast.error('يرجى إدخال اسم المتجر.');
    }
    if (!isLocationInZone) {
      setSection('location');
      return toast.error('موقع المتجر المحدد خارج مناطق التغطية المفعّلة — يرجى تحريك الدبوس داخل منطقة تغطية.');
    }
    const prepNum = Number(prepTime);
    if (!Number.isFinite(prepNum) || prepNum < 5 || prepNum > 180) {
      setSection('operations');
      return toast.error('وقت التحضير يجب أن يكون بين 5 و 180 دقيقة.');
    }

    const activeDeliveryMode = restaurant.delivery_mode || 'PLATFORM_MANAGED';
    const zoneFeeFloor = Number(restaurant.zone_customer_min_delivery_fee || 0);
    if (
      activeDeliveryMode === 'STORE_OWN_FLEET' &&
      ownCustomerPricingMode === 'FIXED' &&
      (Number(deliveryFee) || 0) < zoneFeeFloor
    ) {
      setSection('operations');
      return toast.error(`رسوم التوصيل الثابتة يجب أن لا تقل عن الحد الأدنى للمنصة (${zoneFeeFloor} ج.م).`);
    }

    const fd = new FormData();
    fd.append('name', name.trim());
    fd.append('description', description.trim());
    fd.append('whatsapp_number', whatsappNumber.trim());
    fd.append('address_text', addressText.trim());
    fd.append('latitude', latitude.toFixed(6));
    fd.append('longitude', longitude.toFixed(6));
    fd.append('store_type', storeType);
    fd.append('estimated_prep_time_minutes', String(Math.round(prepNum)));
    fd.append('payout_bank_details', payoutBankDetails.trim());
    fd.append('commercial_register', commercialRegister.trim());
    fd.append('tax_number', taxNumber.trim());

    if (activeDeliveryMode === 'STORE_OWN_FLEET') {
      fd.append('own_fleet_customer_pricing_mode', ownCustomerPricingMode);
      fd.append('own_fleet_driver_payout_mode', ownDriverPayoutMode);
      fd.append('own_fleet_driver_fixed_payout', String(Math.max(0, Number(ownDriverFixedPayout) || 0)));
      fd.append('delivery_fee', String(Math.max(zoneFeeFloor, Number(deliveryFee) || 0)));
      fd.append('min_order_amount', String(Math.max(0, Number(minOrderAmount) || 0)));
      fd.append('delivery_radius_km', String(Math.min(50, Math.max(1, Number(deliveryRadiusKm) || 10))));
    }

    if (logoFile) {
      fd.append('logo', logoFile);
    } else if (clearLogo) {
      fd.append('clear_logo', 'true');
    }

    if (coverFile) {
      fd.append('cover_image', coverFile);
    } else if (clearCover) {
      fd.append('clear_cover_image', 'true');
    }

    setIsSaving(true);
    const res = await api.updateRestaurantSettings(restaurant.id, fd);
    setIsSaving(false);

    if (res.data) {
      updateRestaurantInfo(res.data);
      setLogoFile(null);
      setCoverFile(null);
      setLogoPreview(null);
      setCoverPreview(null);
      setClearLogo(false);
      setClearCover(false);
      toast.success('تم حفظ جميع إعدادات وبيانات المتجر بنجاح');
    } else {
      toast.error(res.error || 'تعذر حفظ إعدادات المتجر');
    }
  };

  return (
    <div className="flex-1 p-4 md:p-6 overflow-y-auto max-w-5xl mx-auto w-full space-y-5" dir="rtl">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Store size={22} className="text-primary" />
            <span>إعدادات وملف المتجر</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            تعديل الهوية البصرية (اللوجو والبانر)، الموقع الجغرافي، إعدادات التشغيل والأسطول، وبيانات التحويل البنكي والفواتير.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={isSaving}
          className="px-5 py-2.5 rounded-xl bg-primary hover:bg-pink-700 text-white text-xs font-black transition flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
        >
          <Save size={16} />
          <span>{isSaving ? 'جاري الحفظ...' : 'حفظ التغييرات'}</span>
        </button>
      </div>

      {/* Live Customer Storefront Preview Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="relative h-36 sm:h-44 bg-gradient-to-l from-slate-800 via-slate-700 to-pink-900 overflow-hidden">
          {effectiveCoverSrc ? (
            <ProgressiveImage
              src={effectiveCoverSrc}
              alt="بانر المتجر"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-white/60 text-xs font-bold gap-1">
              <ImagePlus className="w-6 h-6" />
              <span>أضف صورة بانر جذابة لمتجرك (يظهر أعلى صفحة المتجر للعملاء)</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />

          {/* Quick Banner Edit Buttons */}
          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white text-slate-900 text-[11px] font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-primary" />
              <span>{effectiveCoverSrc ? 'تغيير البانر' : 'رفع بانر'}</span>
            </button>
            {effectiveCoverSrc && (
              <button
                type="button"
                onClick={() => {
                  setCoverFile(null);
                  setCoverPreview(null);
                  setClearCover(true);
                }}
                className="p-1.5 rounded-xl bg-rose-600/90 hover:bg-rose-700 text-white shadow-sm cursor-pointer"
                title="إزالة البانر"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-bold">
            معاينة حية كما يراها العميل
          </span>
        </div>

        <div className="px-5 pb-5 -mt-8 relative flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-end gap-3.5 min-w-0">
            <div className="relative group shrink-0">
              <div className="w-20 h-20 rounded-2xl bg-white border-4 border-white shadow-md overflow-hidden flex items-center justify-center">
                {effectiveLogoSrc ? (
                  <ProgressiveImage
                    src={effectiveLogoSrc}
                    alt={name || restaurant.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Store className="w-8 h-8 text-slate-300" />
                )}
              </div>
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="absolute -bottom-1 -left-1 w-7 h-7 rounded-full bg-primary hover:bg-pink-700 text-white border-2 border-white shadow flex items-center justify-center cursor-pointer"
                title="تغيير الشعار (اللوجو)"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="pt-9 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-black text-slate-900 truncate">{name || restaurant.name}</h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    currentStatus === 'CLOSED'
                      ? 'bg-rose-100 text-rose-700'
                      : currentStatus === 'BUSY'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {currentStatus === 'CLOSED' ? 'مغلق' : currentStatus === 'BUSY' ? 'مشغول' : 'مفتوح الآن'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                {description || 'أضف وصفاً مختصراً لمتجرك لجذب العملاء...'}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] font-bold text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-primary" /> {prepTime || 25} دقيقة
                </span>
                <span>•</span>
                <span>{storeTypesList.find((s) => s.id === storeType)?.label || storeType}</span>
                <span>•</span>
                <span className="text-indigo-700">
                  {restaurant.delivery_mode === 'STORE_OWN_FLEET' ? 'أسطول المتجر الخاص' : 'أسطول ناولني'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-mono">
              #{restaurant.id.slice(0, 8).toUpperCase()}
            </span>
          </div>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          onChange={handlePickLogo}
          className="hidden"
        />
        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          onChange={handlePickCover}
          className="hidden"
        />
      </div>

      {/* Section Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'identity', label: 'الهوية والمعلومات', icon: Store },
            { id: 'location', label: 'الموقع الجغرافي', icon: MapPin },
            { id: 'operations', label: 'التشغيل والأسطول', icon: Truck },
            { id: 'finance', label: 'المالية والقانونية', icon: CreditCard },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold border transition flex items-center gap-2 shrink-0 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Section 1: Identity & Media */}
      {section === 'identity' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Logo Control Box */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                  {effectiveLogoSrc ? (
                    <img src={effectiveLogoSrc} alt="logo" className="w-full h-full object-cover" />
                  ) : (
                    <Store className="w-6 h-6 text-slate-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900">شعار المتجر (اللوجو)</div>
                  <div className="text-[11px] text-slate-500">مربع 512×512 بكسل مفضّل (PNG/JPG)</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  تغيير
                </button>
                {effectiveLogoSrc && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoFile(null);
                      setLogoPreview(null);
                      setClearLogo(true);
                    }}
                    className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 cursor-pointer"
                    title="حذف اللوجو"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Cover Control Box */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-20 h-14 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                  {effectiveCoverSrc ? (
                    <img src={effectiveCoverSrc} alt="cover" className="w-full h-full object-cover" />
                  ) : (
                    <ImagePlus className="w-6 h-6 text-slate-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900">صورة الغلاف (البانر)</div>
                  <div className="text-[11px] text-slate-500">أفقي 1200×450 بكسل (تظهر في صفحة المتجر)</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  تغيير
                </button>
                {effectiveCoverSrc && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoverFile(null);
                      setCoverPreview(null);
                      setClearCover(true);
                    }}
                    className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 cursor-pointer"
                    title="حذف البانر"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-extrabold text-slate-700 block">اسم المتجر *</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم المتجر كما يظهر للعملاء"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold"
              />
              <p className="text-[10px] text-slate-400">عند تعديل اسم المتجر يتم تسجيل التغيير وإشعار إدارة العمليات تلقائياً.</p>
            </div>

            <div className="space-y-1.5">
              <label className="font-extrabold text-slate-700 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                <span>رقم الواتساب للتواصل والتشغيل</span>
              </label>
              <input
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="مثال: 01012345678"
                dir="ltr"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold text-right"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label className="font-extrabold text-slate-700 block">وصف المتجر والنبذة التعريفية</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="اكتب نبذة مختصرة عن منتجاتك، الأصناف المميزة، أو جودة التحضير..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-medium"
              />
            </div>
          </div>
        </div>
      )}

      {/* Section 2: Location & Map */}
      {section === 'location' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" />
              <span>العنوان وموقع المتجر على الخريطة</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              تحديد الموقع الدقيق يضمن وصول الكابتن لباب المتجر مباشرةً وحساب مسافة التوصيل للعميل بدقة. يجب أن يكون الموقع داخل إحدى مناطق التغطية المفعّلة.
            </p>
          </div>

          <div className="space-y-1.5 text-xs">
            <label className="font-extrabold text-slate-700 block">العنوان التفصيلي للمتجر *</label>
            <input
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              placeholder="الشارع، رقم العمارة، علامة مميزة..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold"
            />
          </div>

          <StoreLocationPickerMap
            latitude={latitude}
            longitude={longitude}
            onChange={(lat, lng, detectedAddr) => {
              setLatitude(lat);
              setLongitude(lng);
              if (detectedAddr) setAddressText(detectedAddr);
            }}
            onZoneValidityChange={(valid) => setIsLocationInZone(valid)}
          />
        </div>
      )}

      {/* Section 3: Operations & Fleet */}
      {section === 'operations' && (
        <div className="space-y-5">
          {/* Live Status Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div>
              <h4 className="font-black text-sm text-slate-800">حالة المتجر واستقبال الطلبات</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                تحكم في فتح وإغلاق المتجر أو تفعيل وضع الذروة وضغط التجهيز فوراً في أي وقت.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => useAuthStore.getState().updateStoreStatus('OPEN')}
                className={`p-3.5 rounded-xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                  currentStatus === 'OPEN'
                    ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <CheckCircle2 size={20} className="text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold text-xs text-slate-800 block">مفتوح للطلبات</span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">يستقبل طلبات العملاء كالمعتاد</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => useAuthStore.getState().updateStoreStatus('BUSY')}
                className={`p-3.5 rounded-xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                  currentStatus === 'BUSY'
                    ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-200'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <Flame size={20} className="text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold text-xs text-slate-800 block">مشغول مؤقتاً</span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">تنبيه العملاء باحتمال تأخر التجهيز</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => useAuthStore.getState().updateStoreStatus('CLOSED')}
                className={`p-3.5 rounded-xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                  currentStatus === 'CLOSED'
                    ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-200'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="w-5 h-5 rounded-full border-2 border-rose-500 flex items-center justify-center mt-0.5 shrink-0">
                  <span className="w-2.5 h-0.5 bg-rose-500 rounded" />
                </div>
                <div>
                  <span className="font-bold text-xs text-slate-800 block">مغلق حالياً</span>
                  <span className="text-[11px] text-slate-400 block mt-0.5">إيقاف استقبال طلبات جديدة فوراً</span>
                </div>
              </button>
            </div>
          </div>

          {/* Prep time & Delivery Pricing Rules */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <h4 className="font-black text-sm text-slate-800 flex items-center gap-2">
              <Clock size={18} className="text-primary" />
              <span>وقت التحضير وتسعير التوصيل</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="space-y-1.5">
                <label className="font-extrabold text-slate-700 block">متوسط وقت التحضير (دقيقة)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={prepTime}
                  onChange={(e) => setPrepTime(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-extrabold text-slate-700 flex items-center gap-1">
                  <span>الحد الأدنى للسلة (المنطقة)</span>
                  <Lock className="w-3 h-3 text-slate-400" />
                </label>
                <input
                  type="text"
                  disabled
                  value={`${Math.max(Number(restaurant.zone_min_order_amount || 0), Number(minOrderAmount || 0))} ج.م`}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold bg-slate-50 text-slate-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-extrabold text-slate-700 flex items-center gap-1">
                  <span>نطاق التوصيل (كم)</span>
                  {restaurant.delivery_mode !== 'STORE_OWN_FLEET' && <Lock className="w-3 h-3 text-slate-400" />}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step="0.5"
                  value={deliveryRadiusKm}
                  disabled={restaurant.delivery_mode !== 'STORE_OWN_FLEET'}
                  onChange={(e) => setDeliveryRadiusKm(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-bold disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>
            </div>

            {restaurant.delivery_mode === 'STORE_OWN_FLEET' ? (
              <div className="pt-3 border-t border-slate-100 space-y-4 text-xs">
                {/* 1. Customer Delivery Fee Pricing */}
                <div className="p-4 rounded-xl bg-indigo-50/50 border border-indigo-200 space-y-3">
                  <div className="font-black text-indigo-950">
                    1) تسعير رسوم التوصيل الظاهرة للعميل (بحد أدنى {Number(restaurant.zone_customer_min_delivery_fee || 0)} ج.م)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setOwnCustomerPricingMode('PLATFORM_FORMULA')}
                      className={`p-3 rounded-xl border text-right cursor-pointer ${
                        ownCustomerPricingMode === 'PLATFORM_FORMULA'
                          ? 'bg-white border-indigo-600 ring-2 ring-indigo-200'
                          : 'bg-white/60 border-slate-200'
                      }`}
                    >
                      <div className="font-black text-slate-900">معادلة المنصة (بدون دعم)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        تُحسب حسب المسافة بمعادلة المنطقة وبحد أدنى {Number(restaurant.zone_customer_min_delivery_fee || 0)} ج.م.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOwnCustomerPricingMode('FIXED')}
                      className={`p-3 rounded-xl border text-right cursor-pointer ${
                        ownCustomerPricingMode === 'FIXED'
                          ? 'bg-white border-indigo-600 ring-2 ring-indigo-200'
                          : 'bg-white/60 border-slate-200'
                      }`}
                    >
                      <div className="font-black text-slate-900">سعر توصيل ثابت للمتجر</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        تحدد مبلغاً ثابتاً لا يقل عن {Number(restaurant.zone_customer_min_delivery_fee || 0)} ج.م لكل طلب.
                      </div>
                    </button>
                  </div>
                  {ownCustomerPricingMode === 'FIXED' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="font-bold text-slate-700">مبلغ التوصيل الثابت للعميل (ج.م):</label>
                      <input
                        type="number"
                        min={Number(restaurant.zone_customer_min_delivery_fee || 0)}
                        max={500}
                        step="0.5"
                        value={deliveryFee}
                        onChange={(e) => setDeliveryFee(e.target.value)}
                        className="w-32 px-3 py-2 rounded-xl border border-indigo-300 bg-white font-black"
                      />
                    </div>
                  )}
                </div>

                {/* 2. Internal Store Captain Payout Pricing */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="font-black text-slate-900">
                    2) تسعير أجر طياري متجرك الخاص (داخلي لتقاريرك — لا يُحسب على المنصة)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'SAME_AS_CUSTOMER', label: 'نفس رسوم التوصيل للعميل', desc: 'يأخذ الطيار نفس رسوم التوصيل.' },
                        { id: 'FIXED', label: 'سعر ثابت لكل طلب', desc: 'مبلغ ثابت تحدده لطياريك.' },
                        { id: 'PLATFORM_FORMULA', label: 'معادلة أجر طياري المنصة', desc: 'تُحسب تلقائياً حسب المسافة.' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOwnDriverPayoutMode(opt.id)}
                        className={`p-3 rounded-xl border text-right cursor-pointer ${
                          ownDriverPayoutMode === opt.id
                            ? 'bg-white border-primary ring-2 ring-primary/20'
                            : 'bg-white/60 border-slate-200'
                        }`}
                      >
                        <div className="font-black text-slate-900">{opt.label}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                  {ownDriverPayoutMode === 'FIXED' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="font-bold text-slate-700">أجر الطيار الثابت للطلب (ج.م):</label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        step="0.5"
                        value={ownDriverFixedPayout}
                        onChange={(e) => setOwnDriverFixedPayout(e.target.value)}
                        className="w-32 px-3 py-2 rounded-xl border border-slate-300 bg-white font-black"
                      />
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    نظام المحاسبة للأسطول الخاص: تُحتسب عمولة المنصة الصافية كنسبة ثابتة على إجمالي الفاتورة (المنتجات + رسوم التوصيل)، بدون أي تكلفة أو دعم توصيل على المنصة، مع الالتزام بالحد الأدنى للسلة في المنطقة ({Number(restaurant.zone_min_order_amount || 150)} ج.م).
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-600 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                <span>
                  بما أن متجرك يعمل بأسطول منصة ناولني، تُدار رسوم التوصيل والحد الأدنى تلقائياً وفق تسعيرة المنطقة (حالياً: {formatEGP(restaurant.delivery_fee)}).
                </span>
              </div>
            )}
          </div>

          {/* Store Sector Selection */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div>
              <h4 className="font-black text-sm text-slate-800 flex items-center gap-2">
                <Layers size={18} className="text-primary" />
                <span>قطاع ونشاط المتجر</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                حدد التصنيف التجاري لمتجرك لتفعيل الخصائص المخصصة (مثل الأوزان المتغيرة للملاحم والخضار).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {storeTypesList.map((st) => {
                const IconComp = st.icon;
                const isSelected = storeType === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStoreType(st.id)}
                    className={`p-3.5 rounded-xl border text-right transition-all flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-pink-50/60 border-primary ring-2 ring-primary/20 shadow-sm'
                        : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-xl shrink-0 ${
                        isSelected ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'
                      }`}
                    >
                      <IconComp size={18} />
                    </div>
                    <div>
                      <span className="font-extrabold text-xs text-slate-900 block">{st.label}</span>
                      <span className="text-[10px] text-slate-500 block mt-0.5 leading-snug">{st.desc}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Delivery Mode Approval-Gated Section */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-black text-sm text-slate-800 flex items-center gap-2">
                  <Truck size={18} className="text-indigo-600" />
                  <span>نموذج التوصيل والأسطول (يتطلب موافقة الإدارة للتبديل)</span>
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  التبديل بين «كباتن منصة ناولني» و«أسطول المتجر الخاص» يتم بعد موافقة الأدمن أو السوبرفايزر لضمان دقة المحاسبة والتشغيل.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-black">
                النظام الحالي: {restaurant.delivery_mode === 'STORE_OWN_FLEET' ? 'أسطول المتجر الخاص' : 'كباتن منصة ناولني'}
              </span>
            </div>

            {restaurant.pending_delivery_mode ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-black text-amber-900">
                    طلبك للتحويل إلى «{restaurant.pending_delivery_mode === 'STORE_OWN_FLEET' ? 'أسطول المتجر الخاص' : 'كباتن منصة ناولني'}» قيد مراجعة الإدارة الآن
                  </div>
                  {restaurant.delivery_mode_request_note && (
                    <div className="text-[11px] text-amber-800">ملاحظتك: {restaurant.delivery_mode_request_note}</div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={requestingModeSwitch}
                  onClick={async () => {
                    setRequestingModeSwitch(true);
                    const r = await api.requestDeliveryModeChange(restaurant.id, { cancel: true });
                    setRequestingModeSwitch(false);
                    if (r.error) toast.error(r.error);
                    else if (r.data?.restaurant) {
                      updateRestaurantInfo(r.data.restaurant);
                      toast.success('تم إلغاء طلب تبديل نظام التوصيل');
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                >
                  إلغاء الطلب
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {restaurant.delivery_mode_rejection_reason && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">
                    آخر طلب تبديل تم رفضه: {restaurant.delivery_mode_rejection_reason}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: 'PLATFORM_MANAGED' as const,
                        label: 'كباتن منصة ناولني',
                        icon: Bike,
                        desc: 'إسناد وتوجيه آلي لكباتن المنصة عبر الرادار المباشر ومتابعة كاملة من مشرفي العمليات.',
                      },
                      {
                        id: 'STORE_OWN_FLEET' as const,
                        label: 'أسطول المتجر الخاص',
                        icon: Truck,
                        desc: 'إدارة وتوزيع طلباتك على كباتنك الخاصين مع خريطة متابعة حية وتجميع حتى 5 طلبات + زر Overflow.',
                      },
                    ]
                  ).map((dm) => {
                    const IconComp = dm.icon;
                    const isCurrent = (restaurant.delivery_mode || 'PLATFORM_MANAGED') === dm.id;
                    return (
                      <div
                        key={dm.id}
                        className={`p-4 rounded-xl border text-right flex flex-col justify-between gap-3 ${
                          isCurrent
                            ? 'bg-indigo-50/50 border-indigo-500 ring-2 ring-indigo-200 shadow-sm'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`p-2.5 rounded-xl shrink-0 ${
                              isCurrent ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
                            }`}
                          >
                            <IconComp size={20} />
                          </div>
                          <div>
                            <span className="font-extrabold text-xs text-slate-900 block">{dm.label}</span>
                            <span className="text-[11px] text-slate-500 block mt-1 leading-relaxed">{dm.desc}</span>
                          </div>
                        </div>
                        {isCurrent ? (
                          <span className="inline-flex items-center gap-1 self-start text-[10px] font-black px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" /> مفعّل حالياً
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={requestingModeSwitch}
                            onClick={async () => {
                              const note = window.prompt(
                                `أدخل سبباً أو ملاحظة لطلب التحويل إلى «${dm.label}» (اختياري):`
                              );
                              if (note === null) return;
                              setRequestingModeSwitch(true);
                              const r = await api.requestDeliveryModeChange(restaurant.id, {
                                target_mode: dm.id,
                                note: note.trim(),
                              });
                              setRequestingModeSwitch(false);
                              if (r.error) toast.error(r.error);
                              else if (r.data?.restaurant) {
                                updateRestaurantInfo(r.data.restaurant);
                                toast.success(r.data.message);
                              }
                            }}
                            className="self-start px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                          >
                            {requestingModeSwitch ? 'جاري الإرسال...' : `طلب التحويل إلى ${dm.label}`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section 4: Financial & Legal Info */}
      {section === 'finance' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5 text-xs">
          <div>
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary" />
              <span>البيانات المالية والقانونية (تظهر في الفواتير والتسويات)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              تُستخدم هذه البيانات لتحويل مستحقات متجرك وإصدار فواتير التسوية الشهرية/الأسبوعية.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              لأمان معاملاتك المالية: عند تعديل بيانات التحويل البنكي أو InstaPay يتم تسجيل التعديل في السجل وإرسال إشعار فوري لإدارة العمليات والمراجعة المالية.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="font-extrabold text-slate-700 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                <span>بيانات التحويل البنكي / InstaPay (IBAN أو حساب أو محفظة)</span>
              </label>
              <input
                value={payoutBankDetails}
                onChange={(e) => setPayoutBankDetails(e.target.value)}
                placeholder="مثال: InstaPay: store@instapay أو البنك الأهلي المصري IBAN: EG..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-extrabold text-slate-700 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                <span>رقم السجل التجاري (اختياري)</span>
              </label>
              <input
                value={commercialRegister}
                onChange={(e) => setCommercialRegister(e.target.value)}
                placeholder="رقم السجل التجاري"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-extrabold text-slate-700 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-500" />
                <span>رقم التسجيل الضريبي (اختياري)</span>
              </label>
              <input
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                placeholder="مثال: 123-456-789"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none font-bold"
              />
            </div>
          </div>

          {/* Read-Only Platform Commission Info */}
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-600 font-bold">
              <Lock className="w-4 h-4 text-slate-400" />
              <span>نسبة عمولة المنصة التعاقدية (تُدار من الإدارة فقط):</span>
            </div>
            <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-800 font-black">
              {restaurant.commission_rate !== null && restaurant.commission_rate !== undefined
                ? `${restaurant.commission_rate}% (نسبة خاصة)`
                : 'النسبة الافتراضية للمنصة'}
            </span>
          </div>
        </div>
      )}

      {/* Bottom Save Footer */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-500 font-bold">
          التغييرات تُحفظ وتظهر للعملاء في تطبيق وويب ناولني فوراً بعد الضغط على «حفظ التغييرات».
        </span>
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={isSaving}
          className="px-6 py-2.5 rounded-xl bg-primary hover:bg-pink-700 text-white text-xs font-black transition flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
        >
          <Save size={16} />
          <span>{isSaving ? 'جاري الحفظ...' : 'حفظ التغييرات'}</span>
        </button>
      </div>
    </div>
  );
};
