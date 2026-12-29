'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bike,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Home,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { APP_CONFIG } from '@/lib/config';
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
import { ImageUploadCard } from '@/components/partner/ImageUploadCard';
import type { DeliveryZone } from '@/types/models';

const DynamicMap = dynamic(
  () => import('@/components/map/DynamicMap').then((m) => m.DynamicMap),
  { ssr: false }
);

const TAGER_PORTAL_URL = 'https://tager-nawlny.169.58.32.179.nip.io';
const DRIVER_APP_URL = 'https://driver-nawlny.169.58.32.179.nip.io';

type PartnerTab = 'store' | 'captain' | 'status';
type DocType = 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';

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

function getZoneCenter(zone: DeliveryZone): { lat: number; lng: number } | null {
  if (zone.center && Number.isFinite(zone.center.latitude) && Number.isFinite(zone.center.longitude)) {
    return { lat: Number(zone.center.latitude), lng: Number(zone.center.longitude) };
  }
  const poly = zone.polygon_coordinates;
  if (Array.isArray(poly) && poly.length >= 3) {
    let sLat = 0;
    let sLng = 0;
    let n = 0;
    for (const pt of poly) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const a = Number(pt[0]);
        const b = Number(pt[1]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          sLat += a;
          sLng += b;
          n += 1;
        }
      }
    }
    if (n > 0) return { lat: sLat / n, lng: sLng / n };
  }
  return null;
}

function PartnerContent() {
  const params = useSearchParams();
  const initialTab: PartnerTab =
    params.get('tab') === 'captain'
      ? 'captain'
      : params.get('tab') === 'status'
      ? 'status'
      : 'store';

  const { t, locale, isRtl } = useT();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const [tab, setTab] = useState<PartnerTab>(initialTab);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [shakeKey, setShakeKey] = useState(0);

  // ================= STORE PARTNER STATE (5 STEPS) =================
  const [storeStep, setStoreStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [linkCurrentAccount, setLinkCurrentAccount] = useState<boolean>(false);
  const [storeBusinessKind, setStoreBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [storeDocType, setStoreDocType] = useState<DocType>('NATIONAL_ID');
  const [storeSameWhatsapp, setStoreSameWhatsapp] = useState(true);
  const [storeDeliveryMode, setStoreDeliveryMode] = useState<'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'>('PLATFORM_MANAGED');

  const [storeForm, setStoreForm] = useState({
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

  const [storeFiles, setStoreFiles] = useState<Record<string, File | null>>({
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
  const [mapZoom, setMapZoom] = useState(14);
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [inCoverage, setInCoverage] = useState(true);
  const [checkingPoint, setCheckingPoint] = useState(false);
  const [locating, setLocating] = useState(false);

  const [storeErrors, setStoreErrors] = useState<Record<string, string | null>>({});
  const [storeFormError, setStoreFormError] = useState<string | null>(null);
  const [storeSubmitting, setStoreSubmitting] = useState(false);
  const [storeSubmittedInfo, setStoreSubmittedInfo] = useState<{
    storeName: string;
    zoneName?: string | null;
  } | null>(null);

  // ================= CAPTAIN STATE (4 STEPS) =================
  const [captainStep, setCaptainStep] = useState<1 | 2 | 3 | 4>(1);
  const [captainDocType, setCaptainDocType] = useState<DocType>('NATIONAL_ID');
  const [captainVehicle, setCaptainVehicle] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [captainSameWhatsapp, setCaptainSameWhatsapp] = useState(true);
  const [captainForm, setCaptainForm] = useState({
    first_name: '',
    last_name: '',
    phone_number: '',
    whatsapp_number: '',
    email: '',
    username: '',
    password: '',
    confirm_password: '',
    national_id: '',
    license_plate: '',
  });
  const [captainFiles, setCaptainFiles] = useState<Record<string, File | null>>({
    personal_photo: null,
    id_document_front: null,
    id_document_back: null,
    vehicle_photo: null,
    plate_photo: null,
    selfie_with_vehicle_photo: null,
  });
  const [captainErrors, setCaptainErrors] = useState<Record<string, string | null>>({});
  const [captainFormError, setCaptainFormError] = useState<string | null>(null);
  const [captainSubmitting, setCaptainSubmitting] = useState(false);
  const [captainSubmitted, setCaptainSubmitted] = useState(false);

  // ================= STATUS TRACKER STATE =================
  const [statusKind, setStatusKind] = useState<'store' | 'captain'>('store');
  const [statusQuery, setStatusQuery] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusResult, setStatusResult] = useState<{
    kind: 'store' | 'captain';
    title: string;
    status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
    message: string;
    rejection_reason?: string;
  } | null>(null);

  // Pre-fill authenticated user details & auto-enable link_current_account
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    setLinkCurrentAccount(true);
    setStoreForm((prev) => ({
      ...prev,
      first_name: prev.first_name || user.first_name || '',
      last_name: prev.last_name || user.last_name || '',
      phone_number: prev.phone_number || (user.phone_number ? formatEgyptianPhoneInput(user.phone_number) : ''),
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

  // Auto-check logged-in user's partner status when opening Status tab
  const runStatusCheck = useCallback(
    async (kind: 'store' | 'captain', rawInput?: string) => {
      setStatusLoading(true);
      setStatusError(null);
      setStatusResult(null);

      const q = (rawInput ?? statusQuery).trim();
      const paramsObj: { phone?: string; username?: string } = {};
      if (q) {
        if (looksLikePhoneInput(q)) {
          paramsObj.phone = normalizeEgyptianPhone(q) || normalizeDigits(q).replace(/\s+/g, '');
        } else {
          paramsObj.username = q;
        }
      }

      const res =
        kind === 'store'
          ? await catalogService.checkPartnerStatus(
              Object.keys(paramsObj).length ? paramsObj : undefined
            )
          : await catalogService.checkDriverStatus(
              Object.keys(paramsObj).length ? paramsObj : undefined
            );

      setStatusLoading(false);
      if (res.data) {
        const d = res.data as {
          store_name?: string;
          username?: string;
          status?: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
          message?: string;
          rejection_reason?: string;
        };
        setStatusResult({
          kind,
          title:
            kind === 'store'
              ? d.store_name || (locale === 'en' ? 'Your Store' : 'متجرك')
              : d.username || (locale === 'en' ? 'Captain Account' : 'حساب الكابتن'),
          status: d.status || 'PENDING',
          message: d.message || '',
          rejection_reason: d.rejection_reason,
        });
      } else {
        setStatusError(
          res.error ||
            (locale === 'en'
              ? 'No matching application found.'
              : 'لم يتم العثور على طلب مطابق لهذه البيانات.')
        );
      }
    },
    [statusQuery, locale]
  );

  useEffect(() => {
    if (tab === 'status' && statusKind === 'store' && isAuthenticated && !statusQuery && !statusResult) {
      void runStatusCheck('store', '');
    }
  }, [tab, statusKind, isAuthenticated, statusQuery, statusResult, runStatusCheck]);

  // Live username availability checks
  const storeUsernameCheck = useUsernameAvailability(
    storeForm.username,
    tab === 'store' && storeStep === 1 && !linkCurrentAccount
  );
  const captainUsernameCheck = useUsernameAvailability(
    captainForm.username,
    tab === 'captain' && captainStep === 1
  );

  // Map inspection helper
  const inspectStoreCoords = useCallback(
    async (lat: number, lng: number) => {
      setCheckingPoint(true);
      const [zRes, rRes] = await Promise.all([
        catalogService.detectZone(lat, lng),
        catalogService.reverseGeocode(lat, lng),
      ]);
      setCheckingPoint(false);
      const matched = zRes.data?.matched_zone || null;
      const allZones = zRes.data?.zones || zones;
      setZoneName(matched?.name || null);
      setZoneId(matched?.id || null);
      setInCoverage(allZones.length === 0 ? true : Boolean(matched));
      const resolved = (rRes.data?.display_name || rRes.data?.street || '').trim();
      if (resolved) {
        setStoreForm((prev) => ({ ...prev, address_text: resolved }));
        setStoreErrors((prev) => ({ ...prev, address_text: null }));
      }
    },
    [zones]
  );

  const handleStoreUseCurrentLocation = () => {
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
        setMapZoom(16);
        void inspectStoreCoords(next.lat, next.lng);
      },
      () => {
        setLocating(false);
        toast.error(locale === 'en' ? 'Could not access location' : 'تعذر تحديد موقعك الحالي');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // ================= STORE STEP VALIDATORS =================
  const storeNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setStoreFormError(null);
    const errs: Record<string, string | null> = {};

    if (storeStep === 1) {
      errs.first_name = validatePersonName(
        storeForm.first_name,
        locale === 'en' ? 'First name' : 'الاسم الأول',
        true,
        locale
      );
      errs.last_name = validatePersonName(
        storeForm.last_name,
        locale === 'en' ? 'Last name' : 'اسم العائلة',
        false,
        locale
      );
      errs.phone_number = validateEgyptianPhone(storeForm.phone_number, locale);
      if (!storeSameWhatsapp) {
        errs.whatsapp_number = validateEgyptianPhone(storeForm.whatsapp_number, locale);
      }
      errs.email = validateOptionalEmail(storeForm.email, locale);

      if (!linkCurrentAccount) {
        errs.username =
          validateUsername(storeForm.username, locale) ||
          (storeUsernameCheck.status === 'taken'
            ? locale === 'en'
              ? 'Username already taken'
              : 'اسم المستخدم مستخدم بالفعل'
            : null);
        errs.password =
          storeForm.password.length < 6
            ? locale === 'en'
              ? 'Min 6 characters'
              : 'كلمة المرور 6 أحرف على الأقل'
            : null;
        errs.confirm_password = validateConfirmPassword(
          storeForm.password,
          storeForm.confirm_password,
          locale
        );
      }
    } else if (storeStep === 2) {
      errs.owner_national_id = validateNationalId(storeForm.owner_national_id, storeDocType, locale);
      if (!storeFiles.owner_personal_photo) {
        errs.owner_personal_photo =
          locale === 'en' ? 'Personal photo is required' : 'الصورة الشخصية للمالك مطلوبة';
      }
      if (!storeFiles.owner_id_document_front) {
        errs.owner_id_document_front =
          locale === 'en' ? 'Front of ID is required' : 'صورة وجه إثبات الهوية مطلوبة';
      }
      if (storeDocType === 'NATIONAL_ID' && !storeFiles.owner_id_document_back) {
        errs.owner_id_document_back =
          locale === 'en' ? 'Back of ID is required' : 'صورة ظهر البطاقة الشخصية مطلوبة';
      }
    } else if (storeStep === 3) {
      if (storeForm.store_name.trim().length < 2) {
        errs.store_name =
          locale === 'en' ? 'Enter a valid store name' : 'أدخل اسم المتجر أو المشروع (حرفين على الأقل)';
      }
      if (storeForm.address_text.trim().length < 4) {
        errs.address_text =
          locale === 'en' ? 'Enter the full street address' : 'أدخل عنوان المتجر بالتفصيل';
      }
      if (!inCoverage) {
        errs.map =
          locale === 'en'
            ? 'Selected pin is outside covered zones'
            : 'الموقع المحدد خارج مناطق التغطية الحالية';
      }
      if (storeBusinessKind === 'COMMERCIAL_STORE' && !storeFiles.storefront_photo) {
        errs.storefront_photo =
          locale === 'en'
            ? 'Storefront photo is required for commercial stores'
            : 'صورة واجهة المحل مطلوبة للمتاجر التجارية';
      }
      if (storeBusinessKind === 'HOME_BASED' && !storeFiles.product_sample_photo_1) {
        errs.product_sample_photo_1 =
          locale === 'en'
            ? 'At least one product sample photo is required'
            : 'صورة واحدة على الأقل لعينة من منتجاتك مطلوبة';
      }
    }

    setStoreErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setShakeKey((k) => k + 1);
      return;
    }
    setStoreStep((s) => (s < 5 ? ((s + 1) as 1 | 2 | 3 | 4 | 5) : 5));
  };

  const submitStoreApplication = async () => {
    setStoreFormError(null);
    const fd = new FormData();
    const phoneE164 = normalizeEgyptianPhone(storeForm.phone_number) || storeForm.phone_number.trim();
    const waSource = storeSameWhatsapp ? storeForm.phone_number : storeForm.whatsapp_number;
    const waE164 = normalizeEgyptianPhone(waSource) || phoneE164;

    if (linkCurrentAccount && isAuthenticated) {
      fd.append('link_current_account', 'true');
    } else {
      fd.append('username', storeForm.username.trim());
      fd.append('password', storeForm.password);
    }
    fd.append('first_name', storeForm.first_name.trim());
    if (storeForm.last_name.trim()) fd.append('last_name', storeForm.last_name.trim());
    fd.append('phone_number', phoneE164);
    fd.append('whatsapp_number', waE164);
    if (storeForm.email.trim()) fd.append('email', storeForm.email.trim());

    fd.append('owner_id_document_type', storeDocType);
    fd.append(
      'owner_national_id',
      normalizeDigits(storeForm.owner_national_id).replace(/\s+/g, '').trim()
    );

    fd.append('business_kind', storeBusinessKind);
    fd.append('store_name', storeForm.store_name.trim());
    fd.append('store_type', storeForm.store_type);
    if (storeForm.description.trim()) fd.append('description', storeForm.description.trim());
    fd.append('address_text', storeForm.address_text.trim());
    fd.append('latitude', coords.lat.toFixed(6));
    fd.append('longitude', coords.lng.toFixed(6));
    if (zoneId) fd.append('delivery_zone_id', zoneId);
    fd.append('delivery_mode', storeDeliveryMode);
    if (storeForm.commercial_register.trim()) {
      fd.append('commercial_register', storeForm.commercial_register.trim());
    }
    if (storeForm.tax_number.trim()) fd.append('tax_number', storeForm.tax_number.trim());
    if (storeForm.payout_bank_details.trim()) {
      fd.append('payout_bank_details', storeForm.payout_bank_details.trim());
    }

    // Exact PartnerRegisterSerializer file field keys
    Object.entries(storeFiles).forEach(([key, file]) => {
      if (file) fd.append(key, file);
    });

    setStoreSubmitting(true);
    const res = await catalogService.registerPartner(fd);
    setStoreSubmitting(false);

    if (res.status >= 200 && res.status < 300) {
      setStoreSubmittedInfo({
        storeName: res.data?.store_name || storeForm.store_name.trim(),
        zoneName: res.data?.detected_zone?.name || zoneName,
      });
      toast.success(
        locale === 'en' ? 'Partner application submitted!' : 'تم إرسال طلب انضمام متجرك للمراجعة بنجاح!'
      );
    } else {
      setStoreFormError(
        res.error || (locale === 'en' ? 'Could not submit application' : 'تعذر إرسال الطلب، راجع البيانات')
      );
    }
  };

  // ================= CAPTAIN STEP VALIDATORS =================
  const captainNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    setCaptainFormError(null);
    const errs: Record<string, string | null> = {};

    if (captainStep === 1) {
      errs.first_name = validatePersonName(
        captainForm.first_name,
        locale === 'en' ? 'First name' : 'الاسم الأول',
        true,
        locale
      );
      errs.last_name = validatePersonName(
        captainForm.last_name,
        locale === 'en' ? 'Last name' : 'اسم العائلة',
        true,
        locale
      );
      errs.phone_number = validateEgyptianPhone(captainForm.phone_number, locale);
      if (!captainSameWhatsapp) {
        errs.whatsapp_number = validateEgyptianPhone(captainForm.whatsapp_number, locale);
      }
      errs.username =
        validateUsername(captainForm.username, locale) ||
        (captainUsernameCheck.status === 'taken'
          ? locale === 'en'
            ? 'Username already taken'
            : 'اسم المستخدم مستخدم بالفعل'
          : null);
      errs.password =
        captainForm.password.length < 6
          ? locale === 'en'
            ? 'Min 6 characters'
            : 'كلمة المرور 6 أحرف على الأقل'
          : null;
      errs.confirm_password = validateConfirmPassword(
        captainForm.password,
        captainForm.confirm_password,
        locale
      );
    } else if (captainStep === 2) {
      errs.national_id = validateNationalId(captainForm.national_id, captainDocType, locale);
      if (!captainFiles.personal_photo) {
        errs.personal_photo =
          locale === 'en' ? 'Personal photo is required' : 'الصورة الشخصية للكابتن مطلوبة';
      }
      if (!captainFiles.id_document_front) {
        errs.id_document_front =
          locale === 'en' ? 'Front of ID is required' : 'صورة وجه البطاقة مطلوبة';
      }
      if (captainDocType === 'NATIONAL_ID' && !captainFiles.id_document_back) {
        errs.id_document_back =
          locale === 'en' ? 'Back of ID is required' : 'صورة ظهر البطاقة مطلوبة';
      }
    } else if (captainStep === 3) {
      if (captainVehicle !== 'BICYCLE') {
        if (captainForm.license_plate.trim().length < 2) {
          errs.license_plate =
            locale === 'en' ? 'License plate is required' : 'رقم اللوحة المرورية مطلوب';
        }
        if (!captainFiles.vehicle_photo) {
          errs.vehicle_photo = locale === 'en' ? 'Vehicle photo is required' : 'صورة المركبة مطلوبة';
        }
        if (!captainFiles.plate_photo) {
          errs.plate_photo = locale === 'en' ? 'Plate photo is required' : 'صورة اللوحة مطلوبة';
        }
        if (!captainFiles.selfie_with_vehicle_photo) {
          errs.selfie_with_vehicle_photo =
            locale === 'en'
              ? 'Selfie with vehicle & plate is required'
              : 'صورة الكابتن مع المركبة واللوحة مطلوبة';
        }
      }
    }

    setCaptainErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setShakeKey((k) => k + 1);
      return;
    }
    setCaptainStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : 4));
  };

  const submitCaptainApplication = async () => {
    setCaptainFormError(null);
    const fd = new FormData();
    const phoneE164 =
      normalizeEgyptianPhone(captainForm.phone_number) || captainForm.phone_number.trim();
    const waSource = captainSameWhatsapp ? captainForm.phone_number : captainForm.whatsapp_number;
    const waE164 = normalizeEgyptianPhone(waSource) || phoneE164;

    fd.append('username', captainForm.username.trim());
    fd.append('password', captainForm.password);
    fd.append('first_name', captainForm.first_name.trim());
    fd.append('last_name', captainForm.last_name.trim());
    fd.append('phone_number', phoneE164);
    fd.append('whatsapp_number', waE164);
    if (captainForm.email.trim()) fd.append('email', captainForm.email.trim());

    fd.append('id_document_type', captainDocType);
    fd.append(
      'national_id',
      normalizeDigits(captainForm.national_id).replace(/\s+/g, '').trim()
    );
    fd.append('vehicle_type', captainVehicle);
    if (captainForm.license_plate.trim()) {
      fd.append('license_plate', captainForm.license_plate.trim());
    }

    // Exact DriverRegisterSerializer file field keys
    Object.entries(captainFiles).forEach(([key, file]) => {
      if (file) fd.append(key, file);
    });

    setCaptainSubmitting(true);
    const res = await catalogService.registerDriver(fd);
    setCaptainSubmitting(false);

    if (res.status >= 200 && res.status < 300) {
      setCaptainSubmitted(true);
      toast.success(
        locale === 'en' ? 'Captain application submitted!' : 'تم إرسال طلب انضمامك ككابتن بنجاح!'
      );
    } else {
      setCaptainFormError(
        res.error || (locale === 'en' ? 'Submission failed' : 'تعذر إرسال الطلب، راجع البيانات')
      );
    }
  };

  const storePwStrength = getPasswordStrength(storeForm.password, locale);
  const captainPwStrength = getPasswordStrength(captainForm.password, locale);

  const strengthColor = (level: string) =>
    level === 'strong'
      ? 'bg-emerald-500'
      : level === 'medium'
      ? 'bg-amber-500'
      : level === 'weak'
      ? 'bg-red-500'
      : 'bg-surface-2';

  const storeStepMeta: Record<1 | 2 | 3 | 4 | 5, { title: string; subtitle: string }> = {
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
          ? 'Choose Nawlny fleet or your own delivery fleet (10% reduced commission).'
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

  const captainStepMeta: Record<1 | 2 | 3 | 4, { title: string; subtitle: string }> = {
    1: {
      title: locale === 'en' ? 'Captain account' : 'بيانات الكابتن والحساب',
      subtitle:
        locale === 'en'
          ? 'Create your Nawlny Captain login and contact number.'
          : 'أنشئ بيانات الدخول لتطبيق ناولني كابتن ورقم تواصلك.',
    },
    2: {
      title: locale === 'en' ? 'Identity verification' : 'توثيق الهوية الشخصية',
      subtitle:
        locale === 'en'
          ? 'Enter your National ID and upload clear verification photos.'
          : 'أدخل الرقم القومي وارفع صور البطاقة بوضوح.',
    },
    3: {
      title: locale === 'en' ? 'Vehicle & plate details' : 'بيانات المركبة واللوحة',
      subtitle:
        locale === 'en'
          ? 'Select your delivery vehicle and attach vehicle photos.'
          : 'حدد وسيلة التوصيل وارفع صور المركبة واللوحة.',
    },
    4: {
      title: locale === 'en' ? 'Review & submit' : 'مراجعة الطلب وإرساله',
      subtitle:
        locale === 'en'
          ? 'Confirm your captain application details.'
          : 'راجع بياناتك قبل إرسالها للمراجعة.',
    },
  };

  const activeProgressPct =
    tab === 'store'
      ? (storeStep / 5) * 100
      : tab === 'captain'
      ? (captainStep / 4) * 100
      : 100;

  const storeNidDigits = normalizeDigits(storeForm.owner_national_id).replace(/\s+/g, '');
  const captainNidDigits = normalizeDigits(captainForm.national_id).replace(/\s+/g, '');

  const storeTypeLabel = useMemo(() => {
    const found = STORE_TYPES.find((s) => s.code === storeForm.store_type);
    return found ? (locale === 'en' ? found.en : found.ar) : storeForm.store_type;
  }, [storeForm.store_type, locale]);

  return (
    <div className="min-h-[calc(100vh-72px)] bg-surface/60 dark:bg-app px-4 py-6 sm:py-10">
      <div className="max-w-[560px] mx-auto space-y-5">
        {/* Top segmented mode switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-card border border-subtle shadow-xs">
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`h-11 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              tab === 'store'
                ? 'bg-brand text-white shadow-sm'
                : 'text-sub hover:text-main hover:bg-surface'
            }`}
          >
            <Store className="w-4 h-4 shrink-0" />
            <span className="truncate">{locale === 'en' ? 'Partner Store' : 'سجّل متجرك'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('captain')}
            className={`h-11 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              tab === 'captain'
                ? 'bg-brand text-white shadow-sm'
                : 'text-sub hover:text-main hover:bg-surface'
            }`}
          >
            <Bike className="w-4 h-4 shrink-0" />
            <span className="truncate">{locale === 'en' ? 'Captain' : 'انضم ككابتن'}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('status')}
            className={`h-11 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              tab === 'status'
                ? 'bg-brand text-white shadow-sm'
                : 'text-sub hover:text-main hover:bg-surface'
            }`}
          >
            <Search className="w-4 h-4 shrink-0" />
            <span className="truncate">{locale === 'en' ? 'Track Status' : 'حالة طلبي'}</span>
          </button>
        </div>

        {/* Main Card */}
        <div className="bg-card rounded-3xl border border-subtle shadow-[0_12px_40px_rgba(0,0,0,0.06)] overflow-hidden">
          {tab !== 'status' && !storeSubmittedInfo && !captainSubmitted && (
            <div className="w-full h-[3px] bg-surface-2 overflow-hidden">
              <div
                className="h-full bg-brand transition-all duration-300 ease-out"
                style={{ width: `${activeProgressPct}%` }}
              />
            </div>
          )}

          <div className="p-5 sm:p-8 space-y-5">
            {/* ==================== TAB 1: STORE PARTNER (5 STEPS) ==================== */}
            {tab === 'store' &&
              (storeSubmittedInfo ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="text-2xl font-extrabold text-main">
                      {locale === 'en' ? 'Application received!' : 'تم استلام طلب متجرك بنجاح!'}
                    </h1>
                    <p className="text-sm text-sub leading-relaxed">
                      {locale === 'en'
                        ? `Your store "${storeSubmittedInfo.storeName}" is now under review by our operations team.`
                        : `متجرك «${storeSubmittedInfo.storeName}» قيد المراجعة الآن من قِبل فريق العمليات، وسيتم تفعيله فور الاعتماد.`}
                    </p>
                    {storeSubmittedInfo.zoneName && (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-bold mt-2">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{storeSubmittedInfo.zoneName}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('status');
                        setStatusKind('store');
                        setStatusQuery(storeForm.phone_number || storeForm.username);
                        void runStatusCheck('store', storeForm.phone_number || storeForm.username);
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
              ) : (
                <>
                  {/* Step nav bar */}
                  <div className="flex items-center justify-between gap-2 min-h-[36px]">
                    <div className="flex items-center gap-2.5">
                      {storeStep > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setStoreStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : 1));
                            setStoreFormError(null);
                          }}
                          aria-label={locale === 'en' ? 'Back' : 'رجوع'}
                          className="w-9 h-9 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center transition-colors"
                        >
                          <BackIcon className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <span className="text-xs font-bold text-sub">
                        {locale === 'en' ? `Step ${storeStep} of 5` : `خطوة ${storeStep} من 5`}
                      </span>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-brand-soft text-brand">
                      {locale === 'en' ? 'Partner Store' : 'شريك ناولني'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h1 className="text-2xl font-extrabold text-main">
                      {storeStepMeta[storeStep].title}
                    </h1>
                    <p className="text-sm text-sub">{storeStepMeta[storeStep].subtitle}</p>
                  </div>

                  {storeFormError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{storeFormError}</span>
                    </div>
                  )}

                  {/* STORE STEP 1 */}
                  {storeStep === 1 && (
                    <form onSubmit={storeNextStep} noValidate className="space-y-4 animate-nawlny-step">
                      {isAuthenticated && user && (
                        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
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
                                      ? 'No need to invent a new username or password.'
                                      : 'لا حاجة لإنشاء يوزر أو كلمة مرور جديدة.'
                                    : locale === 'en'
                                    ? 'Switch back to use your signed-in account.'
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
                          value={storeForm.first_name}
                          onChange={(v) => {
                            setStoreForm((p) => ({ ...p, first_name: v }));
                            setStoreErrors((p) => ({ ...p, first_name: null }));
                          }}
                          autoComplete="given-name"
                          required
                          clearable
                          error={storeErrors.first_name}
                          shakeKey={shakeKey}
                        />
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'Last name' : 'اسم العائلة'}
                          value={storeForm.last_name}
                          onChange={(v) => {
                            setStoreForm((p) => ({ ...p, last_name: v }));
                            setStoreErrors((p) => ({ ...p, last_name: null }));
                          }}
                          autoComplete="family-name"
                          clearable
                          error={storeErrors.last_name}
                          shakeKey={shakeKey}
                        />
                      </div>

                      <OutlinedFloatingInput
                        label={locale === 'en' ? 'Egyptian mobile number' : 'رقم الموبايل المصري'}
                        value={storeForm.phone_number}
                        onChange={(v) => {
                          setStoreForm((p) => ({ ...p, phone_number: formatEgyptianPhoneInput(v) }));
                          setStoreErrors((p) => ({ ...p, phone_number: null }));
                        }}
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        dir="ltr"
                        required
                        clearable
                        placeholder="010 1234 5678"
                        status={normalizeEgyptianPhone(storeForm.phone_number) ? 'valid' : 'idle'}
                        error={storeErrors.phone_number}
                        shakeKey={shakeKey}
                      />

                      <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-surface border border-subtle cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={storeSameWhatsapp}
                          onChange={(e) => setStoreSameWhatsapp(e.target.checked)}
                          className="w-4 h-4 accent-[#D70F64] rounded"
                        />
                        <span className="text-xs font-bold text-main">
                          {locale === 'en'
                            ? 'WhatsApp number is the same as mobile number'
                            : 'رقم الواتساب هو نفس رقم الموبايل'}
                        </span>
                      </label>

                      {!storeSameWhatsapp && (
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'WhatsApp number' : 'رقم الواتساب'}
                          value={storeForm.whatsapp_number}
                          onChange={(v) => {
                            setStoreForm((p) => ({ ...p, whatsapp_number: formatEgyptianPhoneInput(v) }));
                            setStoreErrors((p) => ({ ...p, whatsapp_number: null }));
                          }}
                          type="tel"
                          inputMode="tel"
                          dir="ltr"
                          required
                          clearable
                          placeholder="010 1234 5678"
                          status={normalizeEgyptianPhone(storeForm.whatsapp_number) ? 'valid' : 'idle'}
                          error={storeErrors.whatsapp_number}
                          shakeKey={shakeKey}
                        />
                      )}

                      <OutlinedFloatingInput
                        label={locale === 'en' ? 'Email (optional)' : 'البريد الإلكتروني (اختياري)'}
                        value={storeForm.email}
                        onChange={(v) => {
                          setStoreForm((p) => ({ ...p, email: v }));
                          setStoreErrors((p) => ({ ...p, email: null }));
                        }}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        spellCheck={false}
                        autoCapitalize="none"
                        dir="ltr"
                        clearable
                        error={storeErrors.email}
                        shakeKey={shakeKey}
                      />

                      {!linkCurrentAccount && (
                        <div className="pt-2 border-t border-subtle space-y-4">
                          <div className="text-xs font-extrabold text-sub">
                            {locale === 'en'
                              ? 'Merchant Portal login credentials'
                              : 'بيانات الدخول لبوابة التاجر'}
                          </div>
                          <OutlinedFloatingInput
                            label={locale === 'en' ? 'Username (English)' : 'اسم المستخدم (إنجليزي)'}
                            value={storeForm.username}
                            onChange={(v) => {
                              setStoreForm((p) => ({ ...p, username: v.replace(/\s+/g, '') }));
                              setStoreErrors((p) => ({ ...p, username: null }));
                            }}
                            autoComplete="username"
                            autoCapitalize="none"
                            spellCheck={false}
                            dir="ltr"
                            required
                            clearable
                            status={
                              storeUsernameCheck.status === 'checking'
                                ? 'checking'
                                : storeUsernameCheck.status === 'available'
                                ? 'valid'
                                : storeUsernameCheck.status === 'taken'
                                ? 'invalid'
                                : 'idle'
                            }
                            statusMessage={storeUsernameCheck.message}
                            error={storeErrors.username}
                            rules={getUsernameRules(storeForm.username, locale)}
                            showRules={
                              Boolean(storeForm.username) &&
                              Boolean(validateUsername(storeForm.username, locale))
                            }
                            shakeKey={shakeKey}
                          />

                          <div className="space-y-2">
                            <OutlinedFloatingInput
                              label={locale === 'en' ? 'Password' : 'كلمة المرور'}
                              value={storeForm.password}
                              onChange={(v) => {
                                setStoreForm((p) => ({ ...p, password: v }));
                                setStoreErrors((p) => ({ ...p, password: null }));
                              }}
                              isPassword
                              autoComplete="new-password"
                              required
                              error={storeErrors.password}
                              rules={getPasswordRules(storeForm.password, locale)}
                              showRules={Boolean(storeForm.password)}
                              shakeKey={shakeKey}
                            />
                            {storeForm.password && (
                              <div className="px-1 space-y-1">
                                <div className="grid grid-cols-4 gap-1.5 h-1.5">
                                  {[1, 2, 3, 4].map((i) => (
                                    <div
                                      key={i}
                                      className={`rounded-full ${
                                        i <= storePwStrength.score
                                          ? strengthColor(storePwStrength.level)
                                          : 'bg-surface-2'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[11px] font-bold text-sub">
                                  {storePwStrength.label}
                                </span>
                              </div>
                            )}
                          </div>

                          <OutlinedFloatingInput
                            label={locale === 'en' ? 'Confirm password' : 'تأكيد كلمة المرور'}
                            value={storeForm.confirm_password}
                            onChange={(v) => {
                              setStoreForm((p) => ({ ...p, confirm_password: v }));
                              setStoreErrors((p) => ({ ...p, confirm_password: null }));
                            }}
                            isPassword
                            autoComplete="new-password"
                            required
                            status={
                              storeForm.password.length >= 6 &&
                              storeForm.confirm_password === storeForm.password
                                ? 'valid'
                                : storeForm.confirm_password &&
                                  storeForm.confirm_password !== storeForm.password
                                ? 'invalid'
                                : 'idle'
                            }
                            error={storeErrors.confirm_password}
                            shakeKey={shakeKey}
                          />
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={!linkCurrentAccount && storeUsernameCheck.status === 'checking'}
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all"
                      >
                        {locale === 'en' ? 'Continue to verification' : 'التالي: توثيق الهوية'}
                      </button>
                    </form>
                  )}

                  {/* STORE STEP 2: OWNER KYC */}
                  {storeStep === 2 && (
                    <form onSubmit={storeNextStep} noValidate className="space-y-4 animate-nawlny-step">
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
                            onClick={() => setStoreDocType(val)}
                            className={`h-10 rounded-xl text-xs font-extrabold border transition-colors ${
                              storeDocType === val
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
                          storeDocType === 'PASSPORT'
                            ? locale === 'en'
                              ? 'Passport number'
                              : 'رقم جواز السفر'
                            : locale === 'en'
                            ? 'Egyptian National ID (14 digits)'
                            : 'الرقم القومي المصري (14 رقماً)'
                        }
                        value={storeForm.owner_national_id}
                        onChange={(v) => {
                          const next =
                            storeDocType === 'PASSPORT'
                              ? v.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
                              : normalizeDigits(v).replace(/\D/g, '').slice(0, 14);
                          setStoreForm((p) => ({ ...p, owner_national_id: next }));
                          setStoreErrors((p) => ({ ...p, owner_national_id: null }));
                        }}
                        inputMode={storeDocType === 'PASSPORT' ? 'text' : 'numeric'}
                        dir="ltr"
                        required
                        clearable
                        counter={
                          storeDocType === 'NATIONAL_ID'
                            ? { current: storeNidDigits.length, max: 14 }
                            : undefined
                        }
                        status={
                          !validateNationalId(storeForm.owner_national_id, storeDocType, locale)
                            ? 'valid'
                            : 'idle'
                        }
                        error={storeErrors.owner_national_id}
                        shakeKey={shakeKey}
                      />

                      <div className="space-y-2.5">
                        <ImageUploadCard
                          label={locale === 'en' ? 'Owner personal photo' : 'صورة شخصية واضحة للمالك'}
                          hint={locale === 'en' ? 'Clear portrait photo' : 'صورة حديثة واضحة للوجه'}
                          required
                          file={storeFiles.owner_personal_photo}
                          onChange={(f) => {
                            setStoreFiles((p) => ({ ...p, owner_personal_photo: f }));
                            setStoreErrors((p) => ({ ...p, owner_personal_photo: null }));
                          }}
                          error={storeErrors.owner_personal_photo}
                        />
                        <ImageUploadCard
                          label={
                            locale === 'en' ? 'ID document (Front)' : 'صورة إثبات الهوية (الأمام)'
                          }
                          hint={locale === 'en' ? 'All 4 corners visible' : 'تأكد من وضوح الرقم والبيانات'}
                          required
                          file={storeFiles.owner_id_document_front}
                          onChange={(f) => {
                            setStoreFiles((p) => ({ ...p, owner_id_document_front: f }));
                            setStoreErrors((p) => ({ ...p, owner_id_document_front: null }));
                          }}
                          error={storeErrors.owner_id_document_front}
                        />
                        {storeDocType === 'NATIONAL_ID' && (
                          <ImageUploadCard
                            label={locale === 'en' ? 'National ID (Back)' : 'صورة ظهر البطاقة الشخصية'}
                            hint={locale === 'en' ? 'Required for National ID' : 'مطلوبة لبطاقة الرقم القومي'}
                            required
                            file={storeFiles.owner_id_document_back}
                            onChange={(f) => {
                              setStoreFiles((p) => ({ ...p, owner_id_document_back: f }));
                              setStoreErrors((p) => ({ ...p, owner_id_document_back: null }));
                            }}
                            error={storeErrors.owner_id_document_back}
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

                  {/* STORE STEP 3: BUSINESS & MAP */}
                  {storeStep === 3 && (
                    <form onSubmit={storeNextStep} noValidate className="space-y-4 animate-nawlny-step">
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setStoreBusinessKind('COMMERCIAL_STORE')}
                          className={`p-3.5 rounded-2xl border text-start transition-all ${
                            storeBusinessKind === 'COMMERCIAL_STORE'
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
                          onClick={() => setStoreBusinessKind('HOME_BASED')}
                          className={`p-3.5 rounded-2xl border text-start transition-all ${
                            storeBusinessKind === 'HOME_BASED'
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
                        value={storeForm.store_name}
                        onChange={(v) => {
                          setStoreForm((p) => ({ ...p, store_name: v }));
                          setStoreErrors((p) => ({ ...p, store_name: null }));
                        }}
                        required
                        clearable
                        error={storeErrors.store_name}
                        shakeKey={shakeKey}
                      />

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-sub px-1 block">
                          {locale === 'en' ? 'Business category' : 'تصنيف النشاط'}
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {STORE_TYPES.map((st) => {
                            const active = storeForm.store_type === st.code;
                            return (
                              <button
                                key={st.code}
                                type="button"
                                onClick={() => setStoreForm((p) => ({ ...p, store_type: st.code }))}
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

                      {/* Zone quick-jump pills */}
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
                                  setMapZoom(14);
                                  void inspectStoreCoords(c.lat, c.lng);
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

                      <div className="relative">
                        <DynamicMap
                          center={coords}
                          zoom={mapZoom}
                          pickable
                          onPick={(c) => {
                            setCoords(c);
                            void inspectStoreCoords(c.lat, c.lng);
                          }}
                          markers={[{ lat: coords.lat, lng: coords.lng, kind: 'pin', color: '#D70F64' }]}
                          className="w-full h-56 rounded-2xl overflow-hidden border border-subtle"
                        />
                        <button
                          type="button"
                          disabled={locating}
                          onClick={handleStoreUseCurrentLocation}
                          className="absolute top-3 end-3 z-[500] px-3 py-1.5 rounded-xl bg-card/95 border border-subtle text-xs font-extrabold text-main shadow flex items-center gap-1.5"
                        >
                          {locating ? (
                            <Loader2 className="w-3.5 h-3.5 text-brand animate-spin" />
                          ) : (
                            <Crosshair className="w-3.5 h-3.5 text-brand" />
                          )}
                          <span>{locale === 'en' ? 'My location' : 'موقعي الحالي'}</span>
                        </button>
                      </div>

                      {checkingPoint ? (
                        <div className="text-xs font-bold text-sub flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-brand" />
                          <span>{locale === 'en' ? 'Checking zone...' : 'جاري التحقق من التغطية...'}</span>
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
                        value={storeForm.address_text}
                        onChange={(v) => {
                          setStoreForm((p) => ({ ...p, address_text: v }));
                          setStoreErrors((p) => ({ ...p, address_text: null }));
                        }}
                        autoComplete="street-address"
                        required
                        clearable
                        error={storeErrors.address_text}
                        shakeKey={shakeKey}
                      />

                      <OutlinedFloatingTextarea
                        label={locale === 'en' ? 'Short description (optional)' : 'نبذة قصيرة عن نشاطك (اختياري)'}
                        value={storeForm.description}
                        onChange={(v) => setStoreForm((p) => ({ ...p, description: v }))}
                        rows={2}
                      />

                      {/* Conditional KYC business photos */}
                      <div className="space-y-2.5 pt-1">
                        {storeBusinessKind === 'COMMERCIAL_STORE' ? (
                          <>
                            <ImageUploadCard
                              label={locale === 'en' ? 'Storefront & sign photo' : 'صورة واجهة المحل واللافتة'}
                              hint={locale === 'en' ? 'Required for commercial stores' : 'مطلوبة للمتاجر التجارية'}
                              required
                              file={storeFiles.storefront_photo}
                              onChange={(f) => {
                                setStoreFiles((p) => ({ ...p, storefront_photo: f }));
                                setStoreErrors((p) => ({ ...p, storefront_photo: null }));
                              }}
                              error={storeErrors.storefront_photo}
                            />
                            <ImageUploadCard
                              label={locale === 'en' ? 'Interior photo (optional)' : 'صورة المكان من الداخل (اختياري)'}
                              file={storeFiles.interior_photo}
                              onChange={(f) => setStoreFiles((p) => ({ ...p, interior_photo: f }))}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <OutlinedFloatingInput
                                label={locale === 'en' ? 'Commercial register (opt)' : 'رقم السجل التجاري (اختياري)'}
                                value={storeForm.commercial_register}
                                onChange={(v) => setStoreForm((p) => ({ ...p, commercial_register: v }))}
                              />
                              <OutlinedFloatingInput
                                label={locale === 'en' ? 'Tax ID (opt)' : 'الرقم الضريبي (اختياري)'}
                                value={storeForm.tax_number}
                                onChange={(v) => setStoreForm((p) => ({ ...p, tax_number: v }))}
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <ImageUploadCard
                              label={locale === 'en' ? 'Product sample photo 1' : 'صورة عينة من منتجاتك (1)'}
                              hint={locale === 'en' ? 'Required for home businesses' : 'مطلوبة للمشاريع المنزلية'}
                              required
                              file={storeFiles.product_sample_photo_1}
                              onChange={(f) => {
                                setStoreFiles((p) => ({ ...p, product_sample_photo_1: f }));
                                setStoreErrors((p) => ({ ...p, product_sample_photo_1: null }));
                              }}
                              error={storeErrors.product_sample_photo_1}
                            />
                            <ImageUploadCard
                              label={locale === 'en' ? 'Product sample photo 2 (optional)' : 'صورة عينة إضافية (اختياري)'}
                              file={storeFiles.product_sample_photo_2}
                              onChange={(f) => setStoreFiles((p) => ({ ...p, product_sample_photo_2: f }))}
                            />
                          </>
                        )}
                        <ImageUploadCard
                          label={locale === 'en' ? 'Store logo (optional)' : 'شعار المتجر / اللوجو (اختياري)'}
                          file={storeFiles.logo}
                          onChange={(f) => setStoreFiles((p) => ({ ...p, logo: f }))}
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

                  {/* STORE STEP 4: DELIVERY MODE & PAYOUT */}
                  {storeStep === 4 && (
                    <form onSubmit={storeNextStep} noValidate className="space-y-4 animate-nawlny-step">
                      <div className="space-y-3">
                        <button
                          type="button"
                          onClick={() => setStoreDeliveryMode('PLATFORM_MANAGED')}
                          className={`w-full p-4 rounded-2xl border text-start transition-all space-y-1.5 ${
                            storeDeliveryMode === 'PLATFORM_MANAGED'
                              ? 'border-[#D70F64] bg-brand-soft/65'
                              : 'border-subtle bg-surface hover:bg-surface-2'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 font-extrabold text-sm text-main">
                              <Truck className="w-4 h-4 text-brand" />
                              <span>
                                {locale === 'en' ? 'Delivered by Nawlny Fleet' : 'التوصيل عبر كباتن ناولني'}
                              </span>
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
                          onClick={() => setStoreDeliveryMode('STORE_OWN_FLEET')}
                          className={`w-full p-4 rounded-2xl border text-start transition-all space-y-1.5 ${
                            storeDeliveryMode === 'STORE_OWN_FLEET'
                              ? 'border-[#D70F64] bg-brand-soft/65'
                              : 'border-subtle bg-surface hover:bg-surface-2'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 font-extrabold text-sm text-main">
                              <Bike className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              <span>
                                {locale === 'en' ? 'Store Own Delivery Fleet' : 'التوصيل بأسطول المتجر الخاص'}
                              </span>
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
                        value={storeForm.payout_bank_details}
                        onChange={(v) => setStoreForm((p) => ({ ...p, payout_bank_details: v }))}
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

                  {/* STORE STEP 5: REVIEW & SUBMIT */}
                  {storeStep === 5 && (
                    <div className="space-y-4 animate-nawlny-step">
                      <div className="rounded-2xl bg-surface border border-subtle divide-y divide-[var(--border-subtle)] text-xs">
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Owner' : 'المالك'}</span>
                          <span className="font-extrabold text-main">
                            {`${storeForm.first_name} ${storeForm.last_name}`.trim()}
                          </span>
                        </div>
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Account' : 'الحساب'}</span>
                          <span className="font-extrabold text-main">
                            {linkCurrentAccount && user
                              ? `@${user.username} (${locale === 'en' ? 'linked' : 'مرتبط بحسابك'})`
                              : `@${storeForm.username}`}
                          </span>
                        </div>
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Store' : 'المتجر'}</span>
                          <span className="font-extrabold text-main">
                            {storeForm.store_name} · {storeTypeLabel}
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
                            {storeDeliveryMode === 'STORE_OWN_FLEET'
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
                        disabled={storeSubmitting}
                        onClick={submitStoreApplication}
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
                      >
                        {storeSubmitting ? (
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
                </>
              ))}

            {/* ==================== TAB 2: CAPTAIN (4 STEPS) ==================== */}
            {tab === 'captain' &&
              (captainSubmitted ? (
                <div className="py-6 text-center space-y-4">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="text-2xl font-extrabold text-main">
                      {locale === 'en' ? 'Captain application received!' : 'تم استلام طلب انضمامك ككابتن!'}
                    </h1>
                    <p className="text-sm text-sub leading-relaxed">
                      {locale === 'en'
                        ? 'Our fleet team will verify your documents and activate your Captain account shortly.'
                        : 'سيقوم فريق العمليات بمراجعة مستنداتك وتفعيل حساب الكابتن الخاص بك قريباً.'}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('status');
                        setStatusKind('captain');
                        setStatusQuery(captainForm.username || captainForm.phone_number);
                        void runStatusCheck('captain', captainForm.username || captainForm.phone_number);
                      }}
                      className="flex-1 h-12 rounded-2xl bg-brand text-white text-sm font-extrabold"
                    >
                      {locale === 'en' ? 'Track status' : 'متابعة حالة الطلب'}
                    </button>
                    <a
                      href={DRIVER_APP_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="h-12 px-5 rounded-2xl bg-surface hover:bg-surface-2 text-main text-sm font-bold inline-flex items-center justify-center gap-1.5 border border-subtle"
                    >
                      <span>{locale === 'en' ? 'Captain App' : 'تطبيق الكابتن'}</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 min-h-[36px]">
                    <div className="flex items-center gap-2.5">
                      {captainStep > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCaptainStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1));
                            setCaptainFormError(null);
                          }}
                          aria-label={locale === 'en' ? 'Back' : 'رجوع'}
                          className="w-9 h-9 rounded-full bg-surface hover:bg-surface-2 text-main flex items-center justify-center transition-colors"
                        >
                          <BackIcon className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <span className="text-xs font-bold text-sub">
                        {locale === 'en' ? `Step ${captainStep} of 4` : `خطوة ${captainStep} من 4`}
                      </span>
                    </div>
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                      {locale === 'en' ? 'Nawlny Captain' : 'كابتن ناولني'}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h1 className="text-2xl font-extrabold text-main">
                      {captainStepMeta[captainStep].title}
                    </h1>
                    <p className="text-sm text-sub">{captainStepMeta[captainStep].subtitle}</p>
                  </div>

                  {captainFormError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{captainFormError}</span>
                    </div>
                  )}

                  {/* CAPTAIN STEP 1 */}
                  {captainStep === 1 && (
                    <form onSubmit={captainNextStep} noValidate className="space-y-4 animate-nawlny-step">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'First name' : 'الاسم الأول'}
                          value={captainForm.first_name}
                          onChange={(v) => {
                            setCaptainForm((p) => ({ ...p, first_name: v }));
                            setCaptainErrors((p) => ({ ...p, first_name: null }));
                          }}
                          autoComplete="given-name"
                          required
                          clearable
                          error={captainErrors.first_name}
                          shakeKey={shakeKey}
                        />
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'Last name' : 'اسم العائلة'}
                          value={captainForm.last_name}
                          onChange={(v) => {
                            setCaptainForm((p) => ({ ...p, last_name: v }));
                            setCaptainErrors((p) => ({ ...p, last_name: null }));
                          }}
                          autoComplete="family-name"
                          required
                          clearable
                          error={captainErrors.last_name}
                          shakeKey={shakeKey}
                        />
                      </div>

                      <OutlinedFloatingInput
                        label={locale === 'en' ? 'Egyptian mobile number' : 'رقم الموبايل المصري'}
                        value={captainForm.phone_number}
                        onChange={(v) => {
                          setCaptainForm((p) => ({ ...p, phone_number: formatEgyptianPhoneInput(v) }));
                          setCaptainErrors((p) => ({ ...p, phone_number: null }));
                        }}
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        required
                        clearable
                        placeholder="010 1234 5678"
                        status={normalizeEgyptianPhone(captainForm.phone_number) ? 'valid' : 'idle'}
                        error={captainErrors.phone_number}
                        shakeKey={shakeKey}
                      />

                      <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-surface border border-subtle cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={captainSameWhatsapp}
                          onChange={(e) => setCaptainSameWhatsapp(e.target.checked)}
                          className="w-4 h-4 accent-[#D70F64] rounded"
                        />
                        <span className="text-xs font-bold text-main">
                          {locale === 'en'
                            ? 'WhatsApp number is the same as mobile'
                            : 'رقم الواتساب هو نفس رقم الموبايل'}
                        </span>
                      </label>

                      {!captainSameWhatsapp && (
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'WhatsApp number' : 'رقم الواتساب'}
                          value={captainForm.whatsapp_number}
                          onChange={(v) => {
                            setCaptainForm((p) => ({
                              ...p,
                              whatsapp_number: formatEgyptianPhoneInput(v),
                            }));
                            setCaptainErrors((p) => ({ ...p, whatsapp_number: null }));
                          }}
                          type="tel"
                          inputMode="tel"
                          dir="ltr"
                          required
                          clearable
                          status={normalizeEgyptianPhone(captainForm.whatsapp_number) ? 'valid' : 'idle'}
                          error={captainErrors.whatsapp_number}
                          shakeKey={shakeKey}
                        />
                      )}

                      <OutlinedFloatingInput
                        label={locale === 'en' ? 'Username (English)' : 'اسم المستخدم (إنجليزي)'}
                        value={captainForm.username}
                        onChange={(v) => {
                          setCaptainForm((p) => ({ ...p, username: v.replace(/\s+/g, '') }));
                          setCaptainErrors((p) => ({ ...p, username: null }));
                        }}
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        dir="ltr"
                        required
                        clearable
                        status={
                          captainUsernameCheck.status === 'checking'
                            ? 'checking'
                            : captainUsernameCheck.status === 'available'
                            ? 'valid'
                            : captainUsernameCheck.status === 'taken'
                            ? 'invalid'
                            : 'idle'
                        }
                        statusMessage={captainUsernameCheck.message}
                        error={captainErrors.username}
                        rules={getUsernameRules(captainForm.username, locale)}
                        showRules={
                          Boolean(captainForm.username) &&
                          Boolean(validateUsername(captainForm.username, locale))
                        }
                        shakeKey={shakeKey}
                      />

                      <div className="space-y-2">
                        <OutlinedFloatingInput
                          label={locale === 'en' ? 'Password' : 'كلمة المرور'}
                          value={captainForm.password}
                          onChange={(v) => {
                            setCaptainForm((p) => ({ ...p, password: v }));
                            setCaptainErrors((p) => ({ ...p, password: null }));
                          }}
                          isPassword
                          autoComplete="new-password"
                          required
                          error={captainErrors.password}
                          rules={getPasswordRules(captainForm.password, locale)}
                          showRules={Boolean(captainForm.password)}
                          shakeKey={shakeKey}
                        />
                        {captainForm.password && (
                          <div className="px-1 space-y-1">
                            <div className="grid grid-cols-4 gap-1.5 h-1.5">
                              {[1, 2, 3, 4].map((i) => (
                                <div
                                  key={i}
                                  className={`rounded-full ${
                                    i <= captainPwStrength.score
                                      ? strengthColor(captainPwStrength.level)
                                      : 'bg-surface-2'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="text-[11px] font-bold text-sub">
                              {captainPwStrength.label}
                            </span>
                          </div>
                        )}
                      </div>

                      <OutlinedFloatingInput
                        label={locale === 'en' ? 'Confirm password' : 'تأكيد كلمة المرور'}
                        value={captainForm.confirm_password}
                        onChange={(v) => {
                          setCaptainForm((p) => ({ ...p, confirm_password: v }));
                          setCaptainErrors((p) => ({ ...p, confirm_password: null }));
                        }}
                        isPassword
                        autoComplete="new-password"
                        required
                        status={
                          captainForm.password.length >= 6 &&
                          captainForm.confirm_password === captainForm.password
                            ? 'valid'
                            : captainForm.confirm_password &&
                              captainForm.confirm_password !== captainForm.password
                            ? 'invalid'
                            : 'idle'
                        }
                        error={captainErrors.confirm_password}
                        shakeKey={shakeKey}
                      />

                      <button
                        type="submit"
                        disabled={captainUsernameCheck.status === 'checking'}
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all"
                      >
                        {locale === 'en' ? 'Continue to ID verification' : 'التالي: توثيق الهوية'}
                      </button>
                    </form>
                  )}

                  {/* CAPTAIN STEP 2: ID KYC */}
                  {captainStep === 2 && (
                    <form onSubmit={captainNextStep} noValidate className="space-y-4 animate-nawlny-step">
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
                            onClick={() => setCaptainDocType(val)}
                            className={`h-10 rounded-xl text-xs font-extrabold border transition-colors ${
                              captainDocType === val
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
                          captainDocType === 'PASSPORT'
                            ? locale === 'en'
                              ? 'Passport number'
                              : 'رقم جواز السفر'
                            : locale === 'en'
                            ? 'Egyptian National ID (14 digits)'
                            : 'الرقم القومي المصري (14 رقماً)'
                        }
                        value={captainForm.national_id}
                        onChange={(v) => {
                          const next =
                            captainDocType === 'PASSPORT'
                              ? v.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
                              : normalizeDigits(v).replace(/\D/g, '').slice(0, 14);
                          setCaptainForm((p) => ({ ...p, national_id: next }));
                          setCaptainErrors((p) => ({ ...p, national_id: null }));
                        }}
                        inputMode={captainDocType === 'PASSPORT' ? 'text' : 'numeric'}
                        dir="ltr"
                        required
                        clearable
                        counter={
                          captainDocType === 'NATIONAL_ID'
                            ? { current: captainNidDigits.length, max: 14 }
                            : undefined
                        }
                        status={
                          !validateNationalId(captainForm.national_id, captainDocType, locale)
                            ? 'valid'
                            : 'idle'
                        }
                        error={captainErrors.national_id}
                        shakeKey={shakeKey}
                      />

                      <div className="space-y-2.5">
                        <ImageUploadCard
                          label={locale === 'en' ? 'Personal photo' : 'صورة شخصية واضحة للكابتن'}
                          required
                          file={captainFiles.personal_photo}
                          onChange={(f) => {
                            setCaptainFiles((p) => ({ ...p, personal_photo: f }));
                            setCaptainErrors((p) => ({ ...p, personal_photo: null }));
                          }}
                          error={captainErrors.personal_photo}
                        />
                        <ImageUploadCard
                          label={locale === 'en' ? 'ID document (Front)' : 'صورة وجه البطاقة الشخصية'}
                          required
                          file={captainFiles.id_document_front}
                          onChange={(f) => {
                            setCaptainFiles((p) => ({ ...p, id_document_front: f }));
                            setCaptainErrors((p) => ({ ...p, id_document_front: null }));
                          }}
                          error={captainErrors.id_document_front}
                        />
                        {captainDocType === 'NATIONAL_ID' && (
                          <ImageUploadCard
                            label={locale === 'en' ? 'ID document (Back)' : 'صورة ظهر البطاقة الشخصية'}
                            required
                            file={captainFiles.id_document_back}
                            onChange={(f) => {
                              setCaptainFiles((p) => ({ ...p, id_document_back: f }));
                              setCaptainErrors((p) => ({ ...p, id_document_back: null }));
                            }}
                            error={captainErrors.id_document_back}
                          />
                        )}
                      </div>

                      <button
                        type="submit"
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-all"
                      >
                        {locale === 'en' ? 'Continue to vehicle' : 'التالي: بيانات المركبة'}
                      </button>
                    </form>
                  )}

                  {/* CAPTAIN STEP 3: VEHICLE */}
                  {captainStep === 3 && (
                    <form onSubmit={captainNextStep} noValidate className="space-y-4 animate-nawlny-step">
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['MOTORCYCLE', 'موتوسيكل', 'Motorcycle', Bike],
                            ['CAR', 'سيارة', 'Car', Car],
                            ['BICYCLE', 'دراجة', 'Bicycle', Bike],
                          ] as const
                        ).map(([val, ar, en, Icon]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCaptainVehicle(val)}
                            className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 transition-all ${
                              captainVehicle === val
                                ? 'border-[#D70F64] bg-brand-soft text-brand'
                                : 'border-subtle bg-surface text-sub hover:text-main'
                            }`}
                          >
                            <Icon className="w-5 h-5" />
                            <span className="text-xs font-extrabold">{locale === 'en' ? en : ar}</span>
                          </button>
                        ))}
                      </div>

                      {captainVehicle !== 'BICYCLE' && (
                        <>
                          <OutlinedFloatingInput
                            label={locale === 'en' ? 'License plate number' : 'رقم اللوحة المرورية'}
                            value={captainForm.license_plate}
                            onChange={(v) => {
                              setCaptainForm((p) => ({ ...p, license_plate: v }));
                              setCaptainErrors((p) => ({ ...p, license_plate: null }));
                            }}
                            required
                            clearable
                            error={captainErrors.license_plate}
                            shakeKey={shakeKey}
                          />
                          <div className="space-y-2.5">
                            <ImageUploadCard
                              label={locale === 'en' ? 'Vehicle photo' : 'صورة واضحة للمركبة'}
                              required
                              file={captainFiles.vehicle_photo}
                              onChange={(f) => {
                                setCaptainFiles((p) => ({ ...p, vehicle_photo: f }));
                                setCaptainErrors((p) => ({ ...p, vehicle_photo: null }));
                              }}
                              error={captainErrors.vehicle_photo}
                            />
                            <ImageUploadCard
                              label={locale === 'en' ? 'License plate photo' : 'صورة اللوحة المرورية'}
                              required
                              file={captainFiles.plate_photo}
                              onChange={(f) => {
                                setCaptainFiles((p) => ({ ...p, plate_photo: f }));
                                setCaptainErrors((p) => ({ ...p, plate_photo: null }));
                              }}
                              error={captainErrors.plate_photo}
                            />
                            <ImageUploadCard
                              label={
                                locale === 'en'
                                  ? 'Selfie with vehicle & plate'
                                  : 'صورة الكابتن مع المركبة واللوحة'
                              }
                              required
                              file={captainFiles.selfie_with_vehicle_photo}
                              onChange={(f) => {
                                setCaptainFiles((p) => ({ ...p, selfie_with_vehicle_photo: f }));
                                setCaptainErrors((p) => ({ ...p, selfie_with_vehicle_photo: null }));
                              }}
                              error={captainErrors.selfie_with_vehicle_photo}
                            />
                          </div>
                        </>
                      )}

                      <button
                        type="submit"
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 text-white font-extrabold text-[15px] shadow-sm transition-all"
                      >
                        {locale === 'en' ? 'Review application' : 'التالي: المراجعة النهائية'}
                      </button>
                    </form>
                  )}

                  {/* CAPTAIN STEP 4: REVIEW */}
                  {captainStep === 4 && (
                    <div className="space-y-4 animate-nawlny-step">
                      <div className="rounded-2xl bg-surface border border-subtle divide-y divide-[var(--border-subtle)] text-xs">
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Name' : 'الاسم'}</span>
                          <span className="font-extrabold text-main">
                            {`${captainForm.first_name} ${captainForm.last_name}`.trim()}
                          </span>
                        </div>
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Username' : 'اسم المستخدم'}</span>
                          <span dir="ltr" className="font-extrabold text-main">
                            @{captainForm.username}
                          </span>
                        </div>
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Mobile' : 'الموبايل'}</span>
                          <span dir="ltr" className="font-extrabold text-main">
                            {captainForm.phone_number}
                          </span>
                        </div>
                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <span className="text-sub font-bold">{locale === 'en' ? 'Vehicle' : 'المركبة'}</span>
                          <span className="font-extrabold text-main">
                            {captainVehicle === 'MOTORCYCLE'
                              ? locale === 'en'
                                ? 'Motorcycle'
                                : 'موتوسيكل'
                              : captainVehicle === 'CAR'
                              ? locale === 'en'
                                ? 'Car'
                                : 'سيارة'
                              : locale === 'en'
                              ? 'Bicycle'
                              : 'دراجة'}
                            {captainForm.license_plate ? ` · ${captainForm.license_plate}` : ''}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={captainSubmitting}
                        onClick={submitCaptainApplication}
                        className="w-full h-[52px] rounded-2xl bg-brand hover:opacity-95 disabled:opacity-60 text-white font-extrabold text-[15px] shadow-sm transition-all flex items-center justify-center gap-2"
                      >
                        {captainSubmitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{t('loading')}</span>
                          </>
                        ) : (
                          <span>{locale === 'en' ? 'Submit captain application' : 'إرسال طلب الانضمام للمراجعة'}</span>
                        )}
                      </button>
                    </div>
                  )}
                </>
              ))}

            {/* ==================== TAB 3: LIVE STATUS TRACKER ==================== */}
            {tab === 'status' && (
              <div className="space-y-5 animate-nawlny-step">
                <div className="space-y-1">
                  <h1 className="text-2xl font-extrabold text-main">
                    {locale === 'en' ? 'Track application status' : 'متابعة حالة طلب الانضمام'}
                  </h1>
                  <p className="text-sm text-sub">
                    {locale === 'en'
                      ? 'Check live approval progress for your store or captain application.'
                      : 'تابع حالة اعتماد متجرك أو طلب انضمامك ككابتن لحظياً.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusKind('store');
                      setStatusResult(null);
                      setStatusError(null);
                    }}
                    className={`h-10 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 ${
                      statusKind === 'store'
                        ? 'border-[#D70F64] bg-brand-soft text-brand'
                        : 'border-subtle bg-surface text-sub'
                    }`}
                  >
                    <Store className="w-4 h-4" />
                    <span>{locale === 'en' ? 'Store Application' : 'طلب متجر'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusKind('captain');
                      setStatusResult(null);
                      setStatusError(null);
                    }}
                    className={`h-10 rounded-xl text-xs font-extrabold border flex items-center justify-center gap-1.5 ${
                      statusKind === 'captain'
                        ? 'border-[#D70F64] bg-brand-soft text-brand'
                        : 'border-subtle bg-surface text-sub'
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    <span>{locale === 'en' ? 'Captain Application' : 'طلب كابتن'}</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runStatusCheck(statusKind, statusQuery);
                  }}
                  className="space-y-3"
                >
                  <OutlinedFloatingInput
                    label={
                      locale === 'en'
                        ? 'Registered mobile number or username'
                        : 'رقم الموبايل أو اسم المستخدم المسجّل'
                    }
                    value={statusQuery}
                    onChange={(v) =>
                      setStatusQuery(looksLikePhoneInput(v) ? formatEgyptianPhoneInput(v) : v)
                    }
                    dir={looksLikePhoneInput(statusQuery) ? 'ltr' : 'auto'}
                    clearable
                    placeholder={locale === 'en' ? '010 1234 5678' : 'مثال: 010 1234 5678'}
                  />
                  <button
                    type="submit"
                    disabled={statusLoading || (!statusQuery.trim() && !(isAuthenticated && statusKind === 'store'))}
                    className="w-full h-12 rounded-2xl bg-brand hover:opacity-95 disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2"
                  >
                    {statusLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>{locale === 'en' ? 'Check status' : 'فحص حالة الطلب'}</span>
                  </button>
                </form>

                {statusError && (
                  <div className="p-4 rounded-2xl bg-surface border border-subtle text-xs font-bold text-sub flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-muted shrink-0" />
                    <span>{statusError}</span>
                  </div>
                )}

                {statusResult && (
                  <div
                    className={`p-5 rounded-2xl border space-y-3 ${
                      statusResult.status === 'ACTIVE'
                        ? 'bg-emerald-500/10 border-emerald-500/25'
                        : statusResult.status === 'PENDING'
                        ? 'bg-amber-500/10 border-amber-500/25'
                        : 'bg-red-500/10 border-red-500/25'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="shrink-0 mt-0.5">
                        {statusResult.status === 'ACTIVE' ? (
                          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                        ) : statusResult.status === 'PENDING' ? (
                          <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="font-extrabold text-sm text-main">{statusResult.title}</div>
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
                        href={statusResult.kind === 'store' ? TAGER_PORTAL_URL : DRIVER_APP_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>
                          {statusResult.kind === 'store'
                            ? locale === 'en'
                              ? 'Open Merchant Portal'
                              : 'فتح بوابة التاجر الآن'
                            : locale === 'en'
                            ? 'Open Captain App'
                            : 'فتح تطبيق الكابتن الآن'}
                        </span>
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
            )}
          </div>
        </div>
      </div>
    </div>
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
