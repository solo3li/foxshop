'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Home,
  LayoutDashboard,
  Loader2,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Store,
  Truck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/lib/config';
import { findZoneForPoint, getZoneCenter } from '@/lib/geo';
import { catalogService } from '@/services/catalogService';
import { useAuthStore } from '@/store/authStore';
import { useT } from '@/store/uiStore';
import {
  formatEgyptianPhoneInput,
  getPasswordRules,
  getPasswordStrength,
  getUsernameRules,
  looksLikePhoneInput,
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateNationalId,
  validateOptionalEmail,
  validatePersonName,
  validateUsername,
} from '@/lib/authValidation';
import { useUsernameAvailability } from '@/hooks/useUsernameAvailability';
import {
  OutlinedFloatingInput,
  OutlinedFloatingTextarea,
} from '@/components/auth/OutlinedFloatingInput';
import { WebStepShell } from '@/components/auth/WebStepShell';
import { ImageUploadCard } from '@/components/partner/ImageUploadCard';
import type { DeliveryZone } from '@/types/models';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

const TAGER_PORTAL_URL = 'https://tager-nawlny.169.58.32.179.nip.io';

type PartnerView = 'hub' | 'apply';
type DocType = 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';

interface MerchantStore {
  id: string;
  name: string;
  description?: string;
  logo?: string | null;
  cover_image?: string | null;
  store_type?: string;
  business_kind?: string;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string;
  address_text?: string;
  min_order_amount?: string | number;
  estimated_prep_time_minutes?: number;
  is_active: boolean;
  is_busy: boolean;
}

interface PartnerStatusResult {
  store_name?: string;
  status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
  rejection_reason?: string;
  message?: string;
}

const STORE_TYPES = [
  { code: 'RESTAURANT', ar: 'مطعم', en: 'Restaurant' },
  { code: 'SUPERMARKET', ar: 'سوبرماركت', en: 'Supermarket' },
  { code: 'PHARMACY', ar: 'صيدلية', en: 'Pharmacy' },
  { code: 'CAFE', ar: 'كافيه ومشروبات', en: 'Cafe' },
  { code: 'SWEETS', ar: 'حلويات ومخبوزات', en: 'Sweets & Bakery' },
  { code: 'BUTCHERY_VEG', ar: 'لحوم وخضار وفاكهة', en: 'Fresh & Meat' },
  { code: 'FLOWERS_GIFTS', ar: 'زهور وهدايا', en: 'Flowers & Gifts' },
  { code: 'GENERAL_RETAIL', ar: 'متجر عام ومنتجات', en: 'Retail Store' },
] as const;

function PartnerContent() {
  const params = useSearchParams();
  const initialView: PartnerView = params.get('mode') === 'apply' ? 'apply' : 'hub';

  const { t, locale } = useT();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [view, setView] = useState<PartnerView>(initialView);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [shakeKey, setShakeKey] = useState(0);

  // ================= HUB STATE (MATCHING app/src/app/stores.tsx) =================
  const [myStores, setMyStores] = useState<MerchantStore[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [loadingStores, setLoadingStores] = useState(false);

  // Store quick editor state
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editType, setEditType] = useState('RESTAURANT');
  const [editAddr, setEditAddr] = useState('');
  const [editPrep, setEditPrep] = useState('25');
  const [editMinOrder, setEditMinOrder] = useState('0');
  const [editStatus, setEditStatus] = useState<'OPEN' | 'BUSY' | 'CLOSED'>('OPEN');
  const [savingStore, setSavingStore] = useState(false);

  // Inline application status tracker
  const [statusQuery, setStatusQuery] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusResult, setStatusResult] = useState<PartnerStatusResult | null>(null);

  // ================= 5-STEP APPLY WIZARD STATE =================
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [linkCurrentAccount, setLinkCurrentAccount] = useState<boolean>(false);
  const [businessKind, setBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [docType, setDocType] = useState<DocType>('NATIONAL_ID');
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [deliveryMode, setDeliveryMode] = useState<'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'>('PLATFORM_MANAGED');

  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    phone_number: '',
    whatsapp_number: '',
    email: '',
    username: '',
    password: '',
    confirm_password: '',
    owner_national_id: '',
    store_name: '',
    store_type: 'RESTAURANT',
    description: '',
    address_text: '',
    commercial_register: '',
    tax_number: '',
    payout_bank_details: '',
  });

  const [files, setFiles] = useState<Record<string, File | null>>({
    owner_personal_photo: null,
    owner_id_document_front: null,
    owner_id_document_back: null,
    storefront_photo: null,
    interior_photo: null,
    commercial_register_photo: null,
    tax_card_photo: null,
    product_sample_photo_1: null,
    product_sample_photo_2: null,
    logo: null,
  });

  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: APP_CONFIG.defaultCoordinates.latitude,
    lng: APP_CONFIG.defaultCoordinates.longitude,
  });
  const [mapZoom, setMapZoom] = useState(16);
  const [mapFlyKey, setMapFlyKey] = useState(0);
  const [isMapMoving, setIsMapMoving] = useState(false);
  const [mapSearch, setMapSearch] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<
    Array<{ display_name: string; lat: number; lng: number; is_in_zone?: boolean; zone_name?: string | null }>
  >([]);
  const [mapSearching, setMapSearching] = useState(false);
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [inCoverage, setInCoverage] = useState(true);
  const [checkingPoint, setCheckingPoint] = useState(false);
  const [locating, setLocating] = useState(false);
  const revTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revSeqRef = useRef(0);

  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState<{
    storeName: string;
    zoneName?: string | null;
  } | null>(null);

  const populateEditor = useCallback((s: MerchantStore) => {
    setEditName(s.name || '');
    setEditDesc(s.description || '');
    setEditType(s.store_type || 'RESTAURANT');
    setEditAddr(s.address_text || '');
    setEditPrep(String(s.estimated_prep_time_minutes ?? 25));
    setEditMinOrder(String(s.min_order_amount ?? 0));
    setEditStatus(s.is_active === false ? 'CLOSED' : s.is_busy ? 'BUSY' : 'OPEN');
  }, []);

  const loadMyStores = useCallback(async () => {
    if (!isAuthenticated) {
      setMyStores([]);
      setSelectedStoreId(null);
      return;
    }
    setLoadingStores(true);
    const res = await catalogService.getMyStores();
    setLoadingStores(false);
    if (res.data && Array.isArray(res.data)) {
      setMyStores(res.data);
      if (res.data.length > 0) {
        const cur = res.data.find((x) => x.id === selectedStoreId) || res.data[0];
        setSelectedStoreId(cur.id);
        populateEditor(cur);
      }
    }
  }, [isAuthenticated, selectedStoreId, populateEditor]);

  useEffect(() => {
    void loadMyStores();
  }, [isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-link & prefill when signed in
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    setLinkCurrentAccount(true);
    setForm((prev) => ({
      ...prev,
      first_name: prev.first_name || user.first_name || '',
      last_name: prev.last_name || user.last_name || '',
      phone_number:
        prev.phone_number || (user.phone_number ? formatEgyptianPhoneInput(user.phone_number) : ''),
      email: prev.email || user.email || '',
    }));
  }, [isAuthenticated, user]);

  // Load served delivery zones
  useEffect(() => {
    catalogService.getZones().then((res) => {
      const raw = res.data;
      const list = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.results)
        ? raw.results
        : Array.isArray(raw?.zones)
        ? raw.zones
        : [];
      const active = list.filter((z) => z.is_active !== false);
      setZones(active);
      if (active.length > 0) {
        const c = getZoneCenter(active[0]);
        if (c) {
          setCoords(c);
          setZoneName(active[0].name);
          setZoneId(active[0].id);
          setInCoverage(true);
        }
      }
    });
  }, []);

  const activeStore = myStores.find((s) => s.id === selectedStoreId) || null;

  const usernameCheck = useUsernameAvailability(
    form.username,
    view === 'apply' && step === 1 && !linkCurrentAccount
  );

  // ================= HUB HANDLERS =================
  const handleStoreStatusToggle = async (next: 'OPEN' | 'BUSY' | 'CLOSED') => {
    if (!activeStore) return;
    setEditStatus(next);
    const res = await catalogService.updateMyStoreStatus(activeStore.id, next);
    if (res.data) {
      setMyStores((prev) =>
        prev.map((s) =>
          s.id === activeStore.id
            ? { ...s, is_active: next !== 'CLOSED', is_busy: next === 'BUSY' }
            : s
        )
      );
      toast.success(locale === 'en' ? 'Store status updated' : 'تم تحديث حالة المتجر');
    } else {
      toast.error(res.error || 'Error');
    }
  };

  const handleSaveStoreEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStore) return;
    if (!editName.trim()) {
      toast.error(locale === 'en' ? 'Store name is required' : 'اسم المتجر مطلوب');
      return;
    }
    setSavingStore(true);
    const fd = new FormData();
    fd.append('name', editName.trim());
    fd.append('description', editDesc.trim());
    fd.append('store_type', editType);
    fd.append('address_text', editAddr.trim());
    fd.append('estimated_prep_time_minutes', String(Math.max(5, parseInt(editPrep, 10) || 25)));
    fd.append('min_order_amount', String(Math.max(0, parseFloat(editMinOrder) || 0)));
    const res = await catalogService.updateMyStore(activeStore.id, fd);
    setSavingStore(false);
    if (res.data) {
      setMyStores((prev) => prev.map((s) => (s.id === activeStore.id ? res.data : s)));
      populateEditor(res.data);
      toast.success(locale === 'en' ? 'Store updated' : 'تم حفظ بيانات المتجر بنجاح');
    } else {
      toast.error(res.error || (locale === 'en' ? 'Could not save' : 'تعذر حفظ التعديلات'));
    }
  };

  const handleLookupStatus = async (e?: React.FormEvent, rawOverride?: string) => {
    e?.preventDefault();
    const raw = (rawOverride ?? statusQuery).trim();
    if (!raw && !isAuthenticated) {
      setStatusError(
        locale === 'en'
          ? 'Enter the mobile number or username used in your application.'
          : 'أدخل رقم الموبايل أو اسم المستخدم المسجّل في الطلب.'
      );
      return;
    }

    setStatusError(null);
    setStatusResult(null);
    setCheckingStatus(true);

    const paramsObj: { phone?: string; username?: string } = {};
    if (raw) {
      if (looksLikePhoneInput(raw)) {
        paramsObj.phone = normalizeEgyptianPhone(raw) || normalizeDigits(raw).replace(/\s+/g, '');
      } else {
        paramsObj.username = raw;
      }
    }

    const res = await catalogService.checkPartnerStatus(
      Object.keys(paramsObj).length ? paramsObj : undefined
    );
    setCheckingStatus(false);

    if (res.data) {
      setStatusResult({
        store_name: res.data.store_name,
        status: res.data.status,
        rejection_reason: res.data.rejection_reason,
        message: res.data.message,
      });
    } else {
      setStatusError(
        res.error ||
          (locale === 'en'
            ? 'No store application found for these details.'
            : 'لم يتم العثور على طلب متجر بهذه البيانات.')
      );
    }
  };

  // Debounced place search inside Step 3 map
  useEffect(() => {
    const q = mapSearch.trim();
    if (view !== 'apply' || step !== 3 || q.length < 2) {
      setMapSearchResults([]);
      setMapSearching(false);
      return;
    }
    setMapSearching(true);
    const timer = setTimeout(async () => {
      const res = await catalogService.geocodeSearch(q, coords.lat, coords.lng);
      setMapSearching(false);
      setMapSearchResults(res.data?.results || []);
    }, 280);
    return () => clearTimeout(timer);
  }, [mapSearch, view, step, coords.lat, coords.lng]);

  // ================= MAP & WIZARD HANDLERS =================
  const inspectStoreCoords = useCallback(
    (lat: number, lng: number, presetAddress?: string, immediate = false) => {
      if (revTimerRef.current) clearTimeout(revTimerRef.current);

      let covered = true;
      if (zones.length > 0) {
        const localMatch = findZoneForPoint(lat, lng, zones);
        covered = Boolean(localMatch);
        setZoneName(localMatch?.name || null);
        setZoneId(localMatch?.id || null);
        setInCoverage(covered);
      }

      if (presetAddress) {
        setForm((prev) => ({ ...prev, address_text: presetAddress }));
        setErrors((prev) => ({ ...prev, address_text: null }));
      }

      const run = async () => {
        const seq = ++revSeqRef.current;
        if (zones.length > 0 && !covered) {
          setCheckingPoint(false);
          return;
        }
        setCheckingPoint(true);
        const [zRes, rRes] = await Promise.all([
          zones.length === 0 ? catalogService.detectZone(lat, lng) : Promise.resolve(null),
          presetAddress ? Promise.resolve(null) : catalogService.reverseGeocode(lat, lng),
        ]);
        if (seq !== revSeqRef.current) return;
        setCheckingPoint(false);

        if (zRes?.data) {
          const matched = zRes.data.matched_zone || null;
          const allZones = zRes.data.zones || [];
          setZoneName(matched?.name || null);
          setZoneId(matched?.id || null);
          setInCoverage(allZones.length === 0 ? true : Boolean(matched));
        }
        if (!presetAddress && rRes?.data) {
          const resolved = (rRes.data.display_name || rRes.data.street || '').trim();
          if (resolved) {
            setForm((prev) => ({ ...prev, address_text: resolved }));
            setErrors((prev) => ({ ...prev, address_text: null }));
          }
        }
      };

      if (immediate) {
        void run();
      } else {
        setCheckingPoint(true);
        revTimerRef.current = setTimeout(() => {
          void run();
        }, 320);
      }
    },
    [zones]
  );

  useEffect(() => {
    return () => {
      if (revTimerRef.current) clearTimeout(revTimerRef.current);
    };
  }, []);

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error(locale === 'en' ? 'Location unavailable' : 'المتصفح لا يدعم تحديد الموقع');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(next);
        setMapZoom(17);
        setMapFlyKey((k) => k + 1);
        inspectStoreCoords(next.lat, next.lng, undefined, true);
      },
      () => {
        setLocating(false);
        toast.error(locale === 'en' ? 'Could not access location' : 'تعذر تحديد موقعك الحالي');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string | null> = {};

    if (step === 1) {
      errs.first_name = validatePersonName(
        form.first_name,
        locale === 'en' ? 'First name' : 'الاسم الأول',
        true,
        locale
      );
      errs.last_name = validatePersonName(
        form.last_name,
        locale === 'en' ? 'Last name' : 'اسم العائلة',
        false,
        locale
      );
      errs.phone_number = validateEgyptianPhone(form.phone_number, locale);
      if (!sameWhatsapp) {
        errs.whatsapp_number = validateEgyptianPhone(form.whatsapp_number, locale);
      }
      errs.email = validateOptionalEmail(form.email, locale);

      if (!linkCurrentAccount) {
        errs.username =
          validateUsername(form.username, locale) ||
          (usernameCheck.status === 'taken'
            ? locale === 'en'
              ? 'Username already taken'
              : 'اسم المستخدم مستخدم بالفعل'
            : null);
        errs.password =
          form.password.length < 6
            ? locale === 'en'
              ? 'Min 6 characters'
              : 'كلمة المرور 6 أحرف على الأقل'
            : null;
        errs.confirm_password = validateConfirmPassword(form.password, form.confirm_password, locale);
      }
    } else if (step === 2) {
      errs.owner_national_id = validateNationalId(form.owner_national_id, docType, locale);
      if (!files.owner_personal_photo) {
        errs.owner_personal_photo =
          locale === 'en' ? 'Personal photo is required' : 'الصورة الشخصية للمالك مطلوبة';
      }
      if (!files.owner_id_document_front) {
        errs.owner_id_document_front =
          locale === 'en' ? 'Front of ID is required' : 'صورة وجه إثبات الهوية مطلوبة';
      }
      if (docType === 'NATIONAL_ID' && !files.owner_id_document_back) {
        errs.owner_id_document_back =
          locale === 'en' ? 'Back of ID is required' : 'صورة ظهر البطاقة الشخصية مطلوبة';
      }
    } else if (step === 3) {
      if (form.store_name.trim().length < 2) {
        errs.store_name =
          locale === 'en' ? 'Enter a valid store name' : 'أدخل اسم المتجر أو المشروع (حرفين على الأقل)';
      }
      if (form.address_text.trim().length < 4) {
        errs.address_text =
          locale === 'en' ? 'Enter the full street address' : 'أدخل عنوان المتجر بالتفصيل';
      }
      if (!inCoverage) {
        errs.map =
          locale === 'en'
            ? 'Selected pin is outside covered zones'
            : 'الموقع المحدد خارج مناطق التغطية الحالية';
      }
      if (businessKind === 'COMMERCIAL_STORE' && !files.storefront_photo) {
        errs.storefront_photo =
          locale === 'en'
            ? 'Storefront photo is required for commercial stores'
            : 'صورة واجهة المحل مطلوبة للمتاجر التجارية';
      }
      if (businessKind === 'HOME_BASED' && !files.product_sample_photo_1) {
        errs.product_sample_photo_1 =
          locale === 'en'
            ? 'At least one product sample photo is required'
            : 'صورة واحدة على الأقل لعينة من منتجاتك مطلوبة';
      }
    }

    setErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setShakeKey((k) => k + 1);
      return;
    }
    setStep((s) => (s < 5 ? ((s + 1) as 1 | 2 | 3 | 4 | 5) : 5));
  };

  const handleSubmitApplication = async () => {
    setFormError(null);
    const fd = new FormData();
    const phoneE164 = normalizeEgyptianPhone(form.phone_number) || form.phone_number.trim();
    const waSource = sameWhatsapp ? form.phone_number : form.whatsapp_number;
    const waE164 = normalizeEgyptianPhone(waSource) || phoneE164;

    if (linkCurrentAccount && isAuthenticated) {
      fd.append('link_current_account', 'true');
    } else {
      fd.append('username', form.username.trim());
      fd.append('password', form.password);
    }
    fd.append('first_name', form.first_name.trim());
    if (form.last_name.trim()) fd.append('last_name', form.last_name.trim());
    fd.append('phone_number', phoneE164);
    fd.append('whatsapp_number', waE164);
    if (form.email.trim()) fd.append('email', form.email.trim());

    fd.append('owner_id_document_type', docType);
    fd.append(
      'owner_national_id',
      normalizeDigits(form.owner_national_id).replace(/\s+/g, '').trim()
    );

    fd.append('business_kind', businessKind);
    fd.append('store_name', form.store_name.trim());
    fd.append('store_type', form.store_type);
    if (form.description.trim()) fd.append('description', form.description.trim());
    fd.append('address_text', form.address_text.trim());
    fd.append('latitude', coords.lat.toFixed(6));
    fd.append('longitude', coords.lng.toFixed(6));
    if (zoneId) fd.append('delivery_zone_id', zoneId);
    fd.append('delivery_mode', deliveryMode);
    if (form.commercial_register.trim()) {
      fd.append('commercial_register', form.commercial_register.trim());
    }
    if (form.tax_number.trim()) fd.append('tax_number', form.tax_number.trim());
    if (form.payout_bank_details.trim()) {
      fd.append('payout_bank_details', form.payout_bank_details.trim());
    }

    Object.entries(files).forEach(([key, file]) => {
      if (file) fd.append(key, file);
    });

    setSubmitting(true);
    const res = await catalogService.registerPartner(fd);
    setSubmitting(false);

    if (res.status >= 200 && res.status < 300) {
      setSubmittedInfo({
        storeName: res.data?.store_name || form.store_name.trim(),
        zoneName: res.data?.detected_zone?.name || zoneName,
      });
      toast.success(
        locale === 'en' ? 'Partner application submitted!' : 'تم إرسال طلب انضمام متجرك للمراجعة بنجاح!'
      );
      if (isAuthenticated) {
        void loadMyStores();
      }
    } else {
      setFormError(
        res.error ||
          (locale === 'en' ? 'Could not submit application' : 'تعذر إرسال الطلب، راجع البيانات')
      );
    }
  };

  const pwStrength = getPasswordStrength(form.password, locale);
  const strengthColor =
    pwStrength.level === 'strong'
      ? 'bg-emerald-500'
      : pwStrength.level === 'medium'
      ? 'bg-amber-500'
      : pwStrength.level === 'weak'
      ? 'bg-red-500'
      : 'bg-surface-2';

  const nidDigits = normalizeDigits(form.owner_national_id).replace(/\s+/g, '');

  const storeTypeLabel = useMemo(() => {
    const found = STORE_TYPES.find((s) => s.code === form.store_type);
    return found ? (locale === 'en' ? found.en : found.ar) : form.store_type;
  }, [form.store_type, locale]);

  const stepMeta: Record<1 | 2 | 3 | 4 | 5, { title: string; subtitle: string }> = {
    1: {
      title: locale === 'en' ? 'Owner & account details' : 'بيانات صاحب النشاط',
      subtitle:
        locale === 'en'
          ? 'Who owns the store and how should our team reach you?'
          : 'بيانات التواصل معك وربط حساب إدارة المتجر.',
    },
    2: {
      title: locale === 'en' ? 'Identity verification' : 'توثيق هوية المالك',
      subtitle:
        locale === 'en'
          ? 'Required once for secure payouts and store activation.'
          : 'توثيق سريع لمرة واحدة لحماية مبيعاتك وتفعيل المتجر.',
    },
    3: {
      title: locale === 'en' ? 'Store info & pin on map' : 'بيانات النشاط والموقع',
      subtitle:
        locale === 'en'
          ? 'Set your store category, exact pin, and verification photos.'
          : 'اختر نوع النشاط وحدد موقع المتجر بدقة داخل منطقة التوصيل.',
    },
    4: {
      title: locale === 'en' ? 'Delivery & payout setup' : 'نظام التوصيل والتحصيل',
      subtitle:
        locale === 'en'
          ? 'Choose Nawlny fleet or your own fleet (10% reduced commission).'
          : 'اختر التوصيل عبر كباتن ناولني أو بأسطولك الخاص بعمولة مخفضة 10%.',
    },
    5: {
      title: locale === 'en' ? 'Review & submit' : 'مراجعة الطلب وإرساله',
      subtitle:
        locale === 'en'
          ? 'Check your details before sending to our operations team.'
          : 'راجع ملخص بياناتك قبل إرسالها لفريق العمليات للاعتماد.',
    },
  };

  // ==================== VIEW A: PARTNER HUB («متاجري والشراكة» — MATCHING app/src/app/stores.tsx) ====================
  if (view === 'hub') {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-card sm:bg-surface/60 dark:sm:bg-app flex flex-col items-center sm:px-4 sm:py-10">
        <div className="w-full sm:max-w-[500px] bg-card sm:rounded-3xl sm:border sm:border-subtle sm:shadow-[0_12px_40px_rgba(0,0,0,0.06)] px-5 py-6 sm:p-8 space-y-6">
          {loadingStores ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="w-7 h-7 text-brand animate-spin" />
            </div>
          ) : myStores.length > 0 && activeStore ? (
            /* ===== AUTHENTICATED MERCHANT WITH LINKED STORE(S) ===== */
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-xl font-extrabold text-main">
                  {locale === 'en' ? 'My Stores & Partnership' : 'متاجري والشراكة'}
                </h1>
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedInfo(null);
                    setStep(1);
                    setView('apply');
                  }}
                  className="h-9 px-3.5 rounded-full bg-brand-soft text-brand text-xs font-extrabold inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                >
                  <Plus className="w-4 h-4" />
                  <span>{locale === 'en' ? 'New store' : 'متجر جديد'}</span>
                </button>
              </div>

              {myStores.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {myStores.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedStoreId(s.id);
                        populateEditor(s);
                      }}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition-colors ${
                        s.id === activeStore.id
                          ? 'bg-brand text-white border-transparent'
                          : 'bg-surface text-main border-subtle'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}

              {/* Approval Banner */}
              {(() => {
                const st = activeStore.approval_status || (activeStore.is_active ? 'APPROVED' : 'PENDING');
                if (st === 'APPROVED') {
                  return (
                    <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div>
                          <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                            {locale === 'en' ? 'Your store is approved & active' : 'متجرك معتمد ونشط'}
                          </div>
                          <p className="text-xs text-sub mt-0.5">
                            {locale === 'en'
                              ? 'Manage orders, menu, and offers from the Merchant Portal.'
                              : 'يمكنك استقبال الطلبات وإدارة المنيو والعروض من بوابة التاجر.'}
                          </p>
                        </div>
                        <a
                          href={TAGER_PORTAL_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors"
                        >
                          <span>{locale === 'en' ? 'Open Merchant Portal' : 'فتح بوابة التاجر'}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                }
                if (st === 'REJECTED') {
                  return (
                    <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-start gap-3">
                      <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-extrabold text-red-600 dark:text-red-400">
                          {locale === 'en' ? 'Store application rejected' : 'تم رفض طلب المتجر'}
                        </div>
                        <p className="text-xs text-sub mt-0.5">
                          {activeStore.rejection_reason ||
                            (locale === 'en'
                              ? 'Please contact support or reapply.'
                              : 'يرجى التواصل مع الدعم الفني أو إعادة التقديم.')}
                        </p>
                      </div>
                    </div>
                  );
                }
                return (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3">
                    <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-extrabold text-amber-700 dark:text-amber-400">
                        {locale === 'en'
                          ? 'Store application under review'
                          : 'طلب المتجر قيد المراجعة والتدقيق'}
                      </div>
                      <p className="text-xs text-sub mt-0.5">
                        {locale === 'en'
                          ? 'Our team is reviewing your documents and will notify you once activated.'
                          : 'يراجع فريق ناولني المستندات الآن وسيصلك إشعار فور الاعتماد والتفعيل.'}
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Live Store Status Switcher */}
              <div className="space-y-2">
                <span className="text-xs font-extrabold text-sub block">
                  {locale === 'en' ? 'Live store availability' : 'حالة استقبال الطلبات'}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['OPEN', 'مفتوح', 'Open'],
                      ['BUSY', 'مشغول', 'Busy'],
                      ['CLOSED', 'مغلق', 'Closed'],
                    ] as const
                  ).map(([val, ar, en]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => void handleStoreStatusToggle(val)}
                      className={`h-10 rounded-xl text-xs font-extrabold border transition-colors ${
                        editStatus === val
                          ? 'border-[#D70F64] bg-brand-soft text-brand'
                          : 'border-subtle bg-surface text-sub hover:text-main'
                      }`}
                    >
                      {locale === 'en' ? en : ar}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean Store Editor */}
              <form onSubmit={handleSaveStoreEdits} className="space-y-3.5 pt-2 border-t border-subtle">
                <OutlinedFloatingInput
                  label={locale === 'en' ? 'Store name' : 'اسم المتجر'}
                  value={editName}
                  onChange={setEditName}
                  required
                  clearable
                />
                <OutlinedFloatingTextarea
                  label={locale === 'en' ? 'Description' : 'وصف المتجر'}
                  value={editDesc}
                  onChange={setEditDesc}
                  rows={2}
                />
                <OutlinedFloatingInput
                  label={locale === 'en' ? 'Address' : 'العنوان'}
                  value={editAddr}
                  onChange={setEditAddr}
                  clearable
                />
                <div className="grid grid-cols-2 gap-3">
                  <OutlinedFloatingInput
                    label={locale === 'en' ? 'Prep time (min)' : 'وقت التحضير (دقيقة)'}
                    value={editPrep}
                    onChange={(v) => setEditPrep(normalizeDigits(v).replace(/\D/g, ''))}
                    inputMode="numeric"
                    dir="ltr"
                  />
                  <OutlinedFloatingInput
                    label={locale === 'en' ? 'Min order (EGP)' : 'الحد الأدنى (ج.م)'}
                    value={editMinOrder}
                    onChange={(v) => setEditMinOrder(normalizeDigits(v).replace(/[^\d.]/g, ''))}
                    inputMode="decimal"
                    dir="ltr"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingStore}
                  className="w-full h-[50px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-opacity"
                >
                  {savingStore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>{locale === 'en' ? 'Save store details' : 'حفظ بيانات المتجر'}</span>
                </button>
              </form>
            </div>
          ) : (
            /* ===== CLEAN PARTNER VALUE PROPOSITION + INLINE STATUS LOOKUP (IDENTICAL TO app/src/app/stores.tsx) ===== */
            <div className="space-y-6">
              <div className="space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center">
                  <Store className="w-6 h-6" />
                </div>
                <h1 className="text-2xl font-extrabold text-main leading-snug tracking-tight">
                  {locale === 'en'
                    ? 'Join Nawlny Partners & start selling today'
                    : 'انضم لشركاء ناولني وابدأ البيع اليوم'}
                </h1>
                <p className="text-sm text-sub leading-relaxed">
                  {locale === 'en'
                    ? 'Whether you run a restaurant, supermarket, pharmacy, or home business — apply in minutes.'
                    : 'سواء كان لديك مطعم، سوبرماركت، صيدلية، أو مشروع منزلي — سجّل خلال دقائق بخطوات بسيطة.'}
                </p>
              </div>

              {/* 3 Clean Hairline Benefit Rows */}
              <div className="border-y border-subtle divide-y divide-[var(--border-subtle)]">
                <div className="py-4 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                    <Truck className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-extrabold text-main">
                      {locale === 'en' ? 'Full delivery flexibility' : 'مرونة كاملة في التوصيل'}
                    </div>
                    <p className="text-xs text-sub mt-0.5 leading-relaxed">
                      {locale === 'en'
                        ? 'Use Nawlny captains or your own fleet with only 10% reduced commission.'
                        : 'اعتمد على أسطول ناولني أو استخدم أسطولك الخاص بعمولة 10% فقط.'}
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-surface text-main flex items-center justify-center shrink-0">
                    <Wallet className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-extrabold text-main">
                      {locale === 'en' ? 'Transparent payouts' : 'تحصيل وتسويات شفافة'}
                    </div>
                    <p className="text-xs text-sub mt-0.5 leading-relaxed">
                      {locale === 'en'
                        ? 'Clear statements with direct payout via InstaPay or bank account.'
                        : 'فواتير دورية واضحة وتحويل مباشر عبر InstaPay أو حسابك البنكي.'}
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-surface text-main flex items-center justify-center shrink-0">
                    <LayoutDashboard className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-extrabold text-main">
                      {locale === 'en' ? 'Real-time Merchant Portal' : 'بوابة تاجر متكاملة لحظياً'}
                    </div>
                    <p className="text-xs text-sub mt-0.5 leading-relaxed">
                      {locale === 'en'
                        ? 'Manage live orders, menu, discounts, and reviews from phone or desktop.'
                        : 'إدارة الطلبات والمنيو والعروض والتقييمات من هاتفك أو الكمبيوتر.'}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSubmittedInfo(null);
                  setStep(1);
                  setView('apply');
                }}
                className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-opacity"
              >
                {locale === 'en'
                  ? 'Start registering your store'
                  : 'ابدأ تسجيل متجرك أو مشروعك'}
              </button>

              {/* Quiet Inline Application Status Lookup */}
              <div className="pt-5 border-t border-subtle space-y-3.5">
                <div className="space-y-1">
                  <h2 className="text-sm font-extrabold text-main">
                    {locale === 'en'
                      ? 'Already applied? Check your status'
                      : 'قدّمت طلباً سابقاً؟ تابع حالته فوراً'}
                  </h2>
                  <p className="text-xs text-sub">
                    {locale === 'en'
                      ? 'Enter the mobile number or username from your application.'
                      : 'أدخل رقم الموبايل أو اسم المستخدم للاستعلام عن حالة المراجعة.'}
                  </p>
                </div>

                <form onSubmit={handleLookupStatus} className="space-y-3">
                  <OutlinedFloatingInput
                    label={locale === 'en' ? 'Mobile number or username' : 'رقم الموبايل أو اسم المستخدم'}
                    value={statusQuery}
                    onChange={(v) => {
                      setStatusQuery(looksLikePhoneInput(v) ? formatEgyptianPhoneInput(v) : v);
                      if (statusError) setStatusError(null);
                    }}
                    dir={looksLikePhoneInput(statusQuery) ? 'ltr' : 'auto'}
                    placeholder="010 1234 5678"
                    clearable
                    error={statusError}
                  />
                  <button
                    type="submit"
                    disabled={checkingStatus}
                    className="w-full h-11 rounded-2xl bg-surface hover:bg-surface-2 border border-subtle text-main text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {checkingStatus ? (
                      <Loader2 className="w-4 h-4 animate-spin text-brand" />
                    ) : (
                      <Search className="w-4 h-4 text-sub" />
                    )}
                    <span>{locale === 'en' ? 'Check application status' : 'استعلام عن حالة الطلب'}</span>
                  </button>
                </form>

                {statusResult && (
                  <div
                    className={`p-4 rounded-2xl border space-y-3 ${
                      statusResult.status === 'ACTIVE'
                        ? 'bg-emerald-500/10 border-emerald-500/25'
                        : statusResult.status === 'PENDING'
                        ? 'bg-amber-500/10 border-amber-500/25'
                        : 'bg-red-500/10 border-red-500/25'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {statusResult.status === 'ACTIVE' ? (
                        <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : statusResult.status === 'PENDING' ? (
                        <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-sm font-extrabold text-main">
                          {statusResult.store_name || (locale === 'en' ? 'Your Store' : 'متجرك')}
                        </div>
                        <p className="text-xs text-sub leading-relaxed">{statusResult.message}</p>
                        {statusResult.rejection_reason && (
                          <p className="text-xs font-bold text-red-600 dark:text-red-400">
                            {locale === 'en' ? 'Reason: ' : 'السبب: '}
                            {statusResult.rejection_reason}
                          </p>
                        )}
                      </div>
                    </div>

                    {statusResult.status === 'ACTIVE' ? (
                      <a
                        href={TAGER_PORTAL_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>{locale === 'en' ? 'Open Merchant Portal' : 'فتح بوابة التاجر الآن'}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : statusResult.status === 'REJECTED' || statusResult.status === 'SUSPENDED' ? (
                      <Link
                        href="/support"
                        className="w-full h-10 rounded-xl bg-card border border-subtle text-main text-xs font-extrabold flex items-center justify-center"
                      >
                        {locale === 'en' ? 'Contact support' : 'التواصل مع الدعم الفني'}
                      </Link>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== VIEW B: FULL-BLEED 5-STEP STORE REGISTRATION WIZARD ====================
  if (submittedInfo) {
    return (
      <WebStepShell
        step={5}
        totalSteps={5}
        maxWidthClass="max-w-[480px]"
        title={locale === 'en' ? 'Application received!' : 'تم استلام طلب متجرك بنجاح!'}
        subtitle={
          locale === 'en'
            ? `Your store "${submittedInfo.storeName}" is now under review by our operations team.`
            : `متجرك «${submittedInfo.storeName}» قيد المراجعة الآن من قِبل فريق العمليات، وسيتم تفعيله فور الاعتماد.`
        }
      >
        <div className="space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          {submittedInfo.zoneName && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
              <MapPin className="w-3.5 h-3.5" />
              <span>{submittedInfo.zoneName}</span>
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                const lookupKey = form.phone_number || form.username;
                setStatusQuery(lookupKey);
                setView('hub');
                void handleLookupStatus(undefined, lookupKey);
              }}
              className="flex-1 h-12 rounded-2xl bg-brand text-white text-sm font-extrabold"
            >
              {locale === 'en' ? 'Track application status' : 'متابعة حالة الطلب'}
            </button>
            <a
              href={TAGER_PORTAL_URL}
              target="_blank"
              rel="noreferrer"
              className="h-12 px-5 rounded-2xl bg-surface hover:bg-surface-2 text-main text-sm font-bold inline-flex items-center justify-center gap-1.5 border border-subtle"
            >
              <span>{locale === 'en' ? 'Merchant Portal' : 'بوابة التاجر'}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </WebStepShell>
    );
  }

  return (
    <WebStepShell
      step={step}
      totalSteps={5}
      maxWidthClass="max-w-[480px]"
      onBack={() => {
        setFormError(null);
        if (step > 1) {
          setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : 1));
        } else {
          setView('hub');
        }
      }}
      title={stepMeta[step].title}
      subtitle={stepMeta[step].subtitle}
    >
      {formError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {/* STEP 1: OWNER & SMART ACCOUNT LINKING */}
      {step === 1 && (
        <form onSubmit={handleNextStep} noValidate className="space-y-4">
          {isAuthenticated && user && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-extrabold text-main">
                      {linkCurrentAccount
                        ? locale === 'en'
                          ? `Linking directly to your account (@${user.username})`
                          : `سيتم ربط المتجر بحسابك الحالي مباشرة (@${user.username})`
                        : locale === 'en'
                        ? 'Creating a separate merchant account'
                        : 'إنشاء حساب تاجر منفصل جديد'}
                    </div>
                    <div className="text-[11px] text-sub mt-0.5">
                      {linkCurrentAccount
                        ? locale === 'en'
                          ? 'No need to create a new username or password.'
                          : 'لا حاجة لإنشاء يوزر أو كلمة مرور جديدة.'
                        : locale === 'en'
                        ? 'Switch back to link your signed-in account.'
                        : 'يمكنك العودة للربط المباشر بحسابك الحالي.'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLinkCurrentAccount((v) => !v)}
                  className="text-[11px] font-extrabold text-brand hover:underline shrink-0"
                >
                  {linkCurrentAccount
                    ? locale === 'en'
                      ? 'Separate login'
                      : 'حساب منفصل'
                    : locale === 'en'
                    ? 'Link mine'
                    : 'ربط بحسابي'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <OutlinedFloatingInput
              label={locale === 'en' ? 'First name' : 'الاسم الأول'}
              value={form.first_name}
              onChange={(v) => {
                setForm((p) => ({ ...p, first_name: v }));
                setErrors((p) => ({ ...p, first_name: null }));
              }}
              autoComplete="given-name"
              required
              clearable
              error={errors.first_name}
              shakeKey={shakeKey}
            />
            <OutlinedFloatingInput
              label={locale === 'en' ? 'Last name' : 'اسم العائلة'}
              value={form.last_name}
              onChange={(v) => {
                setForm((p) => ({ ...p, last_name: v }));
                setErrors((p) => ({ ...p, last_name: null }));
              }}
              autoComplete="family-name"
              clearable
              error={errors.last_name}
              shakeKey={shakeKey}
            />
          </div>

          <OutlinedFloatingInput
            label={locale === 'en' ? 'Egyptian mobile number' : 'رقم الموبايل المصري'}
            value={form.phone_number}
            onChange={(v) => {
              setForm((p) => ({ ...p, phone_number: formatEgyptianPhoneInput(v) }));
              setErrors((p) => ({ ...p, phone_number: null }));
            }}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            required
            clearable
            placeholder="010 1234 5678"
            status={normalizeEgyptianPhone(form.phone_number) ? 'valid' : 'idle'}
            error={errors.phone_number}
            shakeKey={shakeKey}
          />

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-surface border border-subtle cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sameWhatsapp}
              onChange={(e) => setSameWhatsapp(e.target.checked)}
              className="w-4 h-4 accent-[#D70F64] rounded"
            />
            <span className="text-xs font-bold text-main">
              {locale === 'en'
                ? 'WhatsApp number is the same as mobile number'
                : 'رقم الواتساب هو نفس رقم الموبايل'}
            </span>
          </label>

          {!sameWhatsapp && (
            <OutlinedFloatingInput
              label={locale === 'en' ? 'WhatsApp number' : 'رقم الواتساب'}
              value={form.whatsapp_number}
              onChange={(v) => {
                setForm((p) => ({ ...p, whatsapp_number: formatEgyptianPhoneInput(v) }));
                setErrors((p) => ({ ...p, whatsapp_number: null }));
              }}
              type="tel"
              inputMode="tel"
              dir="ltr"
              required
              clearable
              placeholder="010 1234 5678"
              status={normalizeEgyptianPhone(form.whatsapp_number) ? 'valid' : 'idle'}
              error={errors.whatsapp_number}
              shakeKey={shakeKey}
            />
          )}

          <OutlinedFloatingInput
            label={locale === 'en' ? 'Email (optional)' : 'البريد الإلكتروني (اختياري)'}
            value={form.email}
            onChange={(v) => {
              setForm((p) => ({ ...p, email: v }));
              setErrors((p) => ({ ...p, email: null }));
            }}
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            autoCapitalize="none"
            dir="ltr"
            clearable
            error={errors.email}
            shakeKey={shakeKey}
          />

          {!linkCurrentAccount && (
            <div className="pt-3 border-t border-subtle space-y-4">
              <div className="text-xs font-extrabold text-sub">
                {locale === 'en' ? 'Merchant Portal login credentials' : 'بيانات الدخول لبوابة التاجر'}
              </div>
              <OutlinedFloatingInput
                label={locale === 'en' ? 'Username (English)' : 'اسم المستخدم (إنجليزي)'}
                value={form.username}
                onChange={(v) => {
                  setForm((p) => ({ ...p, username: v.replace(/\s+/g, '') }));
                  setErrors((p) => ({ ...p, username: null }));
                }}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                dir="ltr"
                required
                clearable
                status={
                  usernameCheck.status === 'checking'
                    ? 'checking'
                    : usernameCheck.status === 'available'
                    ? 'valid'
                    : usernameCheck.status === 'taken'
                    ? 'invalid'
                    : 'idle'
                }
                statusMessage={usernameCheck.message}
                error={errors.username}
                rules={getUsernameRules(form.username, locale)}
                showRules={Boolean(form.username) && Boolean(validateUsername(form.username, locale))}
                shakeKey={shakeKey}
              />

              <div className="space-y-2">
                <OutlinedFloatingInput
                  label={locale === 'en' ? 'Password' : 'كلمة المرور'}
                  value={form.password}
                  onChange={(v) => {
                    setForm((p) => ({ ...p, password: v }));
                    setErrors((p) => ({ ...p, password: null }));
                  }}
                  isPassword
                  autoComplete="new-password"
                  required
                  error={errors.password}
                  rules={getPasswordRules(form.password, locale)}
                  showRules={Boolean(form.password)}
                  shakeKey={shakeKey}
                />
                {form.password && (
                  <div className="px-1 space-y-1">
                    <div className="grid grid-cols-4 gap-1.5 h-1.5">
                      {[1, 2, 3, 4].map((i) => (
                        <div
                          key={i}
                          className={`rounded-full ${
                            i <= pwStrength.score ? strengthColor : 'bg-surface-2'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-bold text-sub">{pwStrength.label}</span>
                  </div>
                )}
              </div>

              <OutlinedFloatingInput
                label={locale === 'en' ? 'Confirm password' : 'تأكيد كلمة المرور'}
                value={form.confirm_password}
                onChange={(v) => {
                  setForm((p) => ({ ...p, confirm_password: v }));
                  setErrors((p) => ({ ...p, confirm_password: null }));
                }}
                isPassword
                autoComplete="new-password"
                required
                status={
                  form.password.length >= 6 && form.confirm_password === form.password
                    ? 'valid'
                    : form.confirm_password && form.confirm_password !== form.password
                    ? 'invalid'
                    : 'idle'
                }
                error={errors.confirm_password}
                shakeKey={shakeKey}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={!linkCurrentAccount && usernameCheck.status === 'checking'}
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Continue to verification' : 'التالي: توثيق الهوية'}
          </button>
        </form>
      )}

      {/* STEP 2: OWNER KYC */}
      {step === 2 && (
        <form onSubmit={handleNextStep} noValidate className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['NATIONAL_ID', 'بطاقة قومي', 'National ID'],
                ['PASSPORT', 'جواز سفر', 'Passport'],
                ['BIRTH_CERTIFICATE', 'شهادة ميلاد', 'Birth Cert'],
              ] as const
            ).map(([val, ar, en]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDocType(val)}
                className={`h-10 rounded-xl text-xs font-extrabold border transition-colors ${
                  docType === val
                    ? 'border-[#D70F64] bg-brand-soft text-brand'
                    : 'border-subtle bg-surface text-sub hover:text-main'
                }`}
              >
                {locale === 'en' ? en : ar}
              </button>
            ))}
          </div>

          <OutlinedFloatingInput
            label={
              docType === 'PASSPORT'
                ? locale === 'en'
                  ? 'Passport number'
                  : 'رقم جواز السفر'
                : locale === 'en'
                ? 'Egyptian National ID (14 digits)'
                : 'الرقم القومي المصري (14 رقماً)'
            }
            value={form.owner_national_id}
            onChange={(v) => {
              const next =
                docType === 'PASSPORT'
                  ? v.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
                  : normalizeDigits(v).replace(/\D/g, '').slice(0, 14);
              setForm((p) => ({ ...p, owner_national_id: next }));
              setErrors((p) => ({ ...p, owner_national_id: null }));
            }}
            inputMode={docType === 'PASSPORT' ? 'text' : 'numeric'}
            dir="ltr"
            required
            clearable
            counter={docType === 'NATIONAL_ID' ? { current: nidDigits.length, max: 14 } : undefined}
            status={!validateNationalId(form.owner_national_id, docType, locale) ? 'valid' : 'idle'}
            error={errors.owner_national_id}
            shakeKey={shakeKey}
          />

          <div className="space-y-2.5">
            <ImageUploadCard
              label={locale === 'en' ? 'Owner personal photo' : 'صورة شخصية واضحة للمالك'}
              hint={locale === 'en' ? 'Clear portrait photo' : 'صورة حديثة واضحة للوجه'}
              required
              file={files.owner_personal_photo}
              onChange={(f) => {
                setFiles((p) => ({ ...p, owner_personal_photo: f }));
                setErrors((p) => ({ ...p, owner_personal_photo: null }));
              }}
              error={errors.owner_personal_photo}
            />
            <ImageUploadCard
              label={locale === 'en' ? 'ID document (Front)' : 'صورة إثبات الهوية (الأمام)'}
              hint={locale === 'en' ? 'All 4 corners visible' : 'تأكد من وضوح الرقم والبيانات'}
              required
              file={files.owner_id_document_front}
              onChange={(f) => {
                setFiles((p) => ({ ...p, owner_id_document_front: f }));
                setErrors((p) => ({ ...p, owner_id_document_front: null }));
              }}
              error={errors.owner_id_document_front}
            />
            {docType === 'NATIONAL_ID' && (
              <ImageUploadCard
                label={locale === 'en' ? 'National ID (Back)' : 'صورة ظهر البطاقة الشخصية'}
                hint={locale === 'en' ? 'Required for National ID' : 'مطلوبة لبطاقة الرقم القومي'}
                required
                file={files.owner_id_document_back}
                onChange={(f) => {
                  setFiles((p) => ({ ...p, owner_id_document_back: f }));
                  setErrors((p) => ({ ...p, owner_id_document_back: null }));
                }}
                error={errors.owner_id_document_back}
              />
            )}
          </div>

          <button
            type="submit"
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Continue to store info' : 'التالي: بيانات المتجر والموقع'}
          </button>
        </form>
      )}

      {/* STEP 3: STORE INFO & MAP */}
      {step === 3 && (
        <form onSubmit={handleNextStep} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setBusinessKind('COMMERCIAL_STORE')}
              className={`p-3.5 rounded-2xl border text-start transition-all ${
                businessKind === 'COMMERCIAL_STORE'
                  ? 'border-[#D70F64] bg-brand-soft/70'
                  : 'border-subtle bg-surface'
              }`}
            >
              <Store className="w-5 h-5 text-brand mb-1.5" />
              <div className="text-xs font-extrabold text-main">
                {locale === 'en' ? 'Commercial Store' : 'متجر تجاري'}
              </div>
              <div className="text-[11px] text-sub mt-0.5">
                {locale === 'en' ? 'Shop, restaurant, pharmacy' : 'مطعم، ماركت، صيدلية، محل'}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setBusinessKind('HOME_BASED')}
              className={`p-3.5 rounded-2xl border text-start transition-all ${
                businessKind === 'HOME_BASED'
                  ? 'border-[#D70F64] bg-brand-soft/70'
                  : 'border-subtle bg-surface'
              }`}
            >
              <Home className="w-5 h-5 text-brand mb-1.5" />
              <div className="text-xs font-extrabold text-main">
                {locale === 'en' ? 'Home Business' : 'مشروع منزلي'}
              </div>
              <div className="text-[11px] text-sub mt-0.5">
                {locale === 'en' ? 'Home kitchen, handmade' : 'أكل بيتي، حلويات، هاند ميد'}
              </div>
            </button>
          </div>

          <OutlinedFloatingInput
            label={locale === 'en' ? 'Store or project name' : 'اسم المتجر أو المشروع'}
            value={form.store_name}
            onChange={(v) => {
              setForm((p) => ({ ...p, store_name: v }));
              setErrors((p) => ({ ...p, store_name: null }));
            }}
            required
            clearable
            error={errors.store_name}
            shakeKey={shakeKey}
          />

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-sub px-1 block">
              {locale === 'en' ? 'Business category' : 'تصنيف النشاط'}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {STORE_TYPES.map((st) => {
                const active = form.store_type === st.code;
                return (
                  <button
                    key={st.code}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, store_type: st.code }))}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-brand text-white border-transparent'
                        : 'bg-surface text-sub border-subtle hover:text-main'
                    }`}
                  >
                    {locale === 'en' ? st.en : st.ar}
                  </button>
                );
              })}
            </div>
          </div>

          {zones.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-sub px-1 block">
                {locale === 'en' ? 'Jump to covered area' : 'انتقل سريعاً لمنطقة متاحة'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {zones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => {
                      const c = getZoneCenter(z);
                      if (!c) return;
                      setCoords(c);
                      setMapZoom(15);
                      setMapFlyKey((k) => k + 1);
                      inspectStoreCoords(c.lat, c.lng, undefined, true);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors inline-flex items-center gap-1 ${
                      zoneId === z.id
                        ? 'border-[#D70F64] bg-brand-soft text-brand'
                        : 'border-subtle bg-surface text-main'
                    }`}
                  >
                    <MapPin className="w-3 h-3 text-brand" />
                    <span>{z.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick place search above map */}
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="search"
              value={mapSearch}
              onChange={(e) => setMapSearch(e.target.value)}
              placeholder={
                locale === 'en'
                  ? 'Search street or landmark to move pin...'
                  : 'ابحث عن الشارع أو المعلم لتحريك الدبوس...'
              }
              className="w-full h-11 rounded-2xl bg-surface border border-subtle focus:border-[#D70F64] ps-10 pe-9 text-xs font-semibold text-main placeholder:text-muted outline-none"
            />
            {mapSearching ? (
              <Loader2 className="w-4 h-4 text-brand animate-spin absolute top-1/2 -translate-y-1/2 end-3" />
            ) : mapSearch ? (
              <button
                type="button"
                onClick={() => {
                  setMapSearch('');
                  setMapSearchResults([]);
                }}
                aria-label="مسح"
                className="w-6 h-6 rounded-full bg-surface-2 text-sub flex items-center justify-center absolute top-1/2 -translate-y-1/2 end-2.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}

            {mapSearch.trim().length >= 2 && mapSearchResults.length > 0 && (
              <div className="absolute top-[calc(100%+6px)] inset-x-0 z-[520] max-h-48 overflow-y-auto rounded-2xl border border-subtle bg-card shadow-xl divide-y divide-[var(--border-subtle)]">
                {mapSearchResults.map((item, idx) => (
                  <button
                    key={`${item.lat}-${item.lng}-${idx}`}
                    type="button"
                    onClick={() => {
                      setMapSearch('');
                      setMapSearchResults([]);
                      setCoords({ lat: item.lat, lng: item.lng });
                      setMapZoom(17);
                      setMapFlyKey((k) => k + 1);
                      inspectStoreCoords(item.lat, item.lng, item.display_name, true);
                    }}
                    className="w-full px-3.5 py-2.5 text-start hover:bg-surface flex items-start gap-2"
                  >
                    <MapPin className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
                    <span className="text-xs font-bold text-main line-clamp-2">{item.display_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            <DynamicMap
              center={coords}
              zoom={mapZoom}
              centerPin
              flyToKey={mapFlyKey}
              zones={zones}
              inCoverage={inCoverage}
              onMovingChange={setIsMapMoving}
              onCenterChange={(c) => {
                setCoords(c);
                inspectStoreCoords(c.lat, c.lng, undefined, false);
              }}
              className="w-full h-72 rounded-2xl overflow-hidden border border-subtle"
            />
            <button
              type="button"
              disabled={locating}
              onClick={handleUseCurrentLocation}
              aria-label={locale === 'en' ? 'My current location' : 'موقعي الحالي'}
              title={locale === 'en' ? 'My current location' : 'موقعي الحالي'}
              className="absolute bottom-3 end-3 z-[460] w-11 h-11 rounded-full bg-card border border-subtle text-main shadow-lg flex items-center justify-center hover:bg-surface transition-colors"
            >
              {locating ? (
                <Loader2 className="w-5 h-5 text-brand animate-spin" />
              ) : (
                <Crosshair className="w-5 h-5 text-main" />
              )}
            </button>
          </div>

          {isMapMoving || checkingPoint ? (
            <div className="text-xs font-bold text-sub flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand" />
              <span>
                {isMapMoving
                  ? locale === 'en'
                    ? 'Move map so pin points to your store...'
                    : 'حرّك الخريطة لوضع الدبوس على باب متجرك...'
                  : locale === 'en'
                  ? 'Checking zone...'
                  : 'جاري التحقق من التغطية...'}
              </span>
            </div>
          ) : inCoverage && zoneName ? (
            <div className="text-xs font-bold px-3 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {locale === 'en' ? `Covered zone: ${zoneName}` : `ضمن منطقة التغطية: ${zoneName}`}
              </span>
            </div>
          ) : !inCoverage ? (
            <div className="text-xs font-bold px-3 py-2.5 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {locale === 'en'
                  ? 'This location is outside our covered areas. Tap a zone above.'
                  : 'هذا الموقع خارج مناطق التغطية الحالية. اضغط على إحدى المناطق أعلاه.'}
              </span>
            </div>
          ) : null}

          <OutlinedFloatingInput
            label={locale === 'en' ? 'Detailed address' : 'العنوان بالتفصيل'}
            value={form.address_text}
            onChange={(v) => {
              setForm((p) => ({ ...p, address_text: v }));
              setErrors((p) => ({ ...p, address_text: null }));
            }}
            autoComplete="street-address"
            required
            clearable
            error={errors.address_text}
            shakeKey={shakeKey}
          />

          <OutlinedFloatingTextarea
            label={locale === 'en' ? 'Short description (optional)' : 'نبذة قصيرة عن نشاطك (اختياري)'}
            value={form.description}
            onChange={(v) => setForm((p) => ({ ...p, description: v }))}
            rows={2}
          />

          <div className="space-y-2.5 pt-1">
            {businessKind === 'COMMERCIAL_STORE' ? (
              <>
                <ImageUploadCard
                  label={locale === 'en' ? 'Storefront & sign photo' : 'صورة واجهة المحل واللافتة'}
                  hint={locale === 'en' ? 'Required for commercial stores' : 'مطلوبة للمتاجر التجارية'}
                  required
                  file={files.storefront_photo}
                  onChange={(f) => {
                    setFiles((p) => ({ ...p, storefront_photo: f }));
                    setErrors((p) => ({ ...p, storefront_photo: null }));
                  }}
                  error={errors.storefront_photo}
                />
                <ImageUploadCard
                  label={locale === 'en' ? 'Interior photo (optional)' : 'صورة المكان من الداخل (اختياري)'}
                  file={files.interior_photo}
                  onChange={(f) => setFiles((p) => ({ ...p, interior_photo: f }))}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <OutlinedFloatingInput
                    label={locale === 'en' ? 'Commercial register (opt)' : 'رقم السجل التجاري (اختياري)'}
                    value={form.commercial_register}
                    onChange={(v) => setForm((p) => ({ ...p, commercial_register: v }))}
                  />
                  <OutlinedFloatingInput
                    label={locale === 'en' ? 'Tax ID (opt)' : 'الرقم الضريبي (اختياري)'}
                    value={form.tax_number}
                    onChange={(v) => setForm((p) => ({ ...p, tax_number: v }))}
                  />
                </div>
              </>
            ) : (
              <>
                <ImageUploadCard
                  label={locale === 'en' ? 'Product sample photo 1' : 'صورة عينة من منتجاتك (1)'}
                  hint={locale === 'en' ? 'Required for home businesses' : 'مطلوبة للمشاريع المنزلية'}
                  required
                  file={files.product_sample_photo_1}
                  onChange={(f) => {
                    setFiles((p) => ({ ...p, product_sample_photo_1: f }));
                    setErrors((p) => ({ ...p, product_sample_photo_1: null }));
                  }}
                  error={errors.product_sample_photo_1}
                />
                <ImageUploadCard
                  label={locale === 'en' ? 'Product sample photo 2 (optional)' : 'صورة عينة إضافية (اختياري)'}
                  file={files.product_sample_photo_2}
                  onChange={(f) => setFiles((p) => ({ ...p, product_sample_photo_2: f }))}
                />
              </>
            )}
            <ImageUploadCard
              label={locale === 'en' ? 'Store logo (optional)' : 'شعار المتجر / اللوجو (اختياري)'}
              file={files.logo}
              onChange={(f) => setFiles((p) => ({ ...p, logo: f }))}
            />
          </div>

          <button
            type="submit"
            disabled={!inCoverage || checkingPoint}
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-50 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Continue to delivery mode' : 'التالي: نظام التوصيل'}
          </button>
        </form>
      )}

      {/* STEP 4: DELIVERY MODE & PAYOUT */}
      {step === 4 && (
        <form onSubmit={handleNextStep} noValidate className="space-y-4">
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setDeliveryMode('PLATFORM_MANAGED')}
              className={`w-full p-4 rounded-2xl border text-start transition-all space-y-1.5 ${
                deliveryMode === 'PLATFORM_MANAGED'
                  ? 'border-[#D70F64] bg-brand-soft/65'
                  : 'border-subtle bg-surface hover:bg-surface-2'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm text-main">
                  <Truck className="w-4 h-4 text-brand" />
                  <span>{locale === 'en' ? 'Delivered by Nawlny Fleet' : 'التوصيل عبر كباتن ناولني'}</span>
                </div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-brand text-white">
                  {locale === 'en' ? 'Recommended' : 'موصى به'}
                </span>
              </div>
              <p className="text-xs text-sub leading-relaxed">
                {locale === 'en'
                  ? 'Zero driver management — Nawlny dispatches captains, tracks live routes, and settles cash automatically.'
                  : 'لا تشغل بالك بالكباتن — ناولني يتولى التوجيه التلقائي، التتبع المباشر للعميل، وتسوية الحسابات.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode('STORE_OWN_FLEET')}
              className={`w-full p-4 rounded-2xl border text-start transition-all space-y-1.5 ${
                deliveryMode === 'STORE_OWN_FLEET'
                  ? 'border-[#D70F64] bg-brand-soft/65'
                  : 'border-subtle bg-surface hover:bg-surface-2'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm text-main">
                  <Bike className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{locale === 'en' ? 'Store Own Delivery Fleet' : 'التوصيل بأسطول المتجر الخاص'}</span>
                </div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                  {locale === 'en' ? '10% Commission' : 'عمولة 10% فقط'}
                </span>
              </div>
              <p className="text-xs text-sub leading-relaxed">
                {locale === 'en'
                  ? 'Use your own drivers with customer OTP verification, plus one-tap fallback to request a Nawlny captain during peak hours.'
                  : 'اعتمد على مناديبك مع تأكيد التسليم بكود OTP للعميل، مع زر فوري لطلب كابتن من ناولني أوقات الضغط.'}
              </p>
            </button>
          </div>

          <OutlinedFloatingInput
            label={
              locale === 'en'
                ? 'Payout details — InstaPay / Vodafone Cash / Bank (optional)'
                : 'بيانات التحويل — إنستاباي / محفظة / بنك (اختياري)'
            }
            value={form.payout_bank_details}
            onChange={(v) => setForm((p) => ({ ...p, payout_bank_details: v }))}
            clearable
          />

          <button
            type="submit"
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-all"
          >
            {locale === 'en' ? 'Review application' : 'التالي: المراجعة النهائية'}
          </button>
        </form>
      )}

      {/* STEP 5: REVIEW & SUBMIT */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-surface border border-subtle divide-y divide-[var(--border-subtle)] text-xs">
            <div className="p-3.5 flex items-center justify-between gap-2">
              <span className="text-sub font-bold">{locale === 'en' ? 'Owner' : 'المالك'}</span>
              <span className="font-extrabold text-main">
                {`${form.first_name} ${form.last_name}`.trim()}
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between gap-2">
              <span className="text-sub font-bold">{locale === 'en' ? 'Account' : 'الحساب'}</span>
              <span className="font-extrabold text-main">
                {linkCurrentAccount && user
                  ? `@${user.username} (${locale === 'en' ? 'linked' : 'مرتبط بحسابك'})`
                  : `@${form.username}`}
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between gap-2">
              <span className="text-sub font-bold">{locale === 'en' ? 'Store' : 'المتجر'}</span>
              <span className="font-extrabold text-main">
                {form.store_name} · {storeTypeLabel}
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between gap-2">
              <span className="text-sub font-bold">{locale === 'en' ? 'Zone' : 'المنطقة'}</span>
              <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                {zoneName || (locale === 'en' ? 'Selected on map' : 'محدد على الخريطة')}
              </span>
            </div>
            <div className="p-3.5 flex items-center justify-between gap-2">
              <span className="text-sub font-bold">{locale === 'en' ? 'Delivery' : 'التوصيل'}</span>
              <span className="font-extrabold text-main">
                {deliveryMode === 'STORE_OWN_FLEET'
                  ? locale === 'en'
                    ? 'Own Fleet (10%)'
                    : 'أسطول المتجر الخاص (10%)'
                  : locale === 'en'
                  ? 'Nawlny Fleet'
                  : 'كباتن ناولني'}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitApplication}
            className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('loading')}</span>
              </>
            ) : (
              <span>{locale === 'en' ? 'Submit partner application' : 'إرسال طلب الشراكة للمراجعة'}</span>
            )}
          </button>
        </div>
      )}
    </WebStepShell>
  );
}

export default function PartnerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-brand animate-spin" />
        </div>
      }
    >
      <PartnerContent />
    </Suspense>
  );
}
