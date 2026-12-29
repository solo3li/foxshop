import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Home,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  ShieldCheck,
  Store,
  Trash2,
  Truck,
  Upload,
  User,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, API_BASE_URL } from '../api/client';
import { centrifugo } from '../api/centrifugo';
import { useAuthStore } from '../store/authStore';
import { AgencyRegisterForm } from './AgencyRegisterForm';

interface RegisterStorePageProps {
  onBackToLogin: () => void;
}

interface SectorOption {
  id: string;
  code: string;
  name: string;
}

interface ZoneOption {
  id: string;
  name: string;
  city: string;
  polygon_coordinates?: number[][];
  center?: { latitude: number; longitude: number } | null;
}

const EG_PHONE_RE = /^01[0125]\d{8}$/;
const EG_NID_RE = /^[23]\d{13}$/;
const PASSPORT_RE = /^[a-zA-Z0-9]{6,20}$/;
const USERNAME_RE = /^[a-zA-Z0-9_.]{3,30}$/;

function normalizeDigits(val: string): string {
  const map: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  };
  return val.replace(/[٠-٩۰-۹]/g, (d) => map[d] ?? d);
}

function normalizeLocalPhone(val: string): string {
  let s = normalizeDigits(val).replace(/[\s\-()]+/g, '');
  if (s.startsWith('+20')) s = '0' + s.slice(3);
  else if (s.startsWith('0020')) s = '0' + s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = '0' + s.slice(2);
  return s;
}

let leafletPromise: Promise<any> | null = null;
function loadLeaflet(): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const cssId = 'nawlny-leaflet-css';
    if (!document.getElementById(cssId)) {
      const link = document.createElement('link');
      link.id = cssId;
      link.rel = 'stylesheet';
      link.href = `${API_BASE_URL}/api/v1/auth/map-vendor/leaflet.css`;
      document.head.appendChild(link);
    }
    const existingScript = document.querySelector('script[data-nawlny-leaflet="1"]') as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve((window as any).L), { once: true });
      existingScript.addEventListener('error', () => reject(new Error('Leaflet failed')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = `${API_BASE_URL}/api/v1/auth/map-vendor/leaflet.js`;
    script.async = true;
    script.dataset.nawlnyLeaflet = '1';
    script.onload = () => {
      if ((window as any).L) resolve((window as any).L);
      else reject(new Error('Leaflet global missing'));
    };
    script.onerror = () => {
      leafletPromise = null;
      reject(new Error('Leaflet script failed to load'));
    };
    document.head.appendChild(script);
  });
  return leafletPromise;
}

interface ImageDropzoneProps {
  label: string;
  hint?: string;
  required?: boolean;
  file: File | null;
  onChange: (file: File | null) => void;
  error?: string;
}

const ImageDropzone: React.FC<ImageDropzoneProps> = ({
  label,
  hint,
  required,
  file,
  onChange,
  error,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-bold text-slate-700">
        <span>
          {label} {required && <span className="text-rose-500">*</span>}
        </span>
        {!required && <span className="text-[10px] font-medium text-slate-400">اختياري</span>}
      </div>
      <div
        className={`relative rounded-2xl border-2 border-dashed transition overflow-hidden ${
          error
            ? 'border-rose-400 bg-rose-50/40'
            : preview
            ? 'border-emerald-400 bg-emerald-50/20'
            : 'border-slate-200 bg-slate-50 hover:border-primary/60 hover:bg-primary/5'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            if (f && f.size > 10 * 1024 * 1024) {
              toast.error('حجم الصورة يجب ألا يتجاوز 10 ميجابايت');
              return;
            }
            onChange(f);
            e.target.value = '';
          }}
        />
        {preview ? (
          <div className="relative h-32 w-full group">
            <img src={preview} alt={label} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg bg-white text-slate-800 text-[11px] font-bold flex items-center gap-1"
              >
                <Camera size={13} /> تغيير
              </button>
              <button
                type="button"
                onClick={() => onChange(null)}
                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1"
              >
                <Trash2 size={13} /> حذف
              </button>
            </div>
            <div className="absolute top-1.5 right-1.5 bg-emerald-600 text-white rounded-full p-0.5 shadow">
              <CheckCircle2 size={13} />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full h-28 flex flex-col items-center justify-center gap-1.5 px-3 text-center"
          >
            <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-primary shadow-sm">
              <Upload size={16} />
            </div>
            <span className="text-[11px] font-bold text-slate-700">اضغط لاختيار صورة</span>
            {hint && <span className="text-[10px] text-slate-400">{hint}</span>}
          </button>
        )}
      </div>
      {error && (
        <p className="text-[10px] font-bold text-rose-600 flex items-center gap-1">
          <AlertCircle size={11} /> {error}
        </p>
      )}
    </div>
  );
};

export const RegisterStorePage: React.FC<RegisterStorePageProps> = ({ onBackToLogin }) => {
  const { setPendingApplication } = useAuthStore();
  const [partnerMode, setPartnerMode] = useState<'STORE' | 'AGENCY'>('STORE');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Step 1: Owner & Account
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Step 2: Owner KYC
  const [idDocType, setIdDocType] = useState<'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE'>('NATIONAL_ID');
  const [nationalId, setNationalId] = useState('');
  const [ownerPersonalPhoto, setOwnerPersonalPhoto] = useState<File | null>(null);
  const [ownerIdFront, setOwnerIdFront] = useState<File | null>(null);
  const [ownerIdBack, setOwnerIdBack] = useState<File | null>(null);

  // Step 3: Store / Home Business & Location & Conditional KYC
  const [businessKind, setBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [storeName, setStoreName] = useState('');
  const [sectors, setSectors] = useState<SectorOption[]>([]);
  const [sectorId, setSectorId] = useState('');
  const [description, setDescription] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'>('PLATFORM_MANAGED');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);

  const [storefrontPhoto, setStorefrontPhoto] = useState<File | null>(null);
  const [interiorPhoto, setInteriorPhoto] = useState<File | null>(null);
  const [commercialRegisterPhoto, setCommercialRegisterPhoto] = useState<File | null>(null);
  const [taxCardPhoto, setTaxCardPhoto] = useState<File | null>(null);
  const [productSample1, setProductSample1] = useState<File | null>(null);
  const [productSample2, setProductSample2] = useState<File | null>(null);

  // Location & Map
  const [zones, setZones] = useState<ZoneOption[]>([]);
  const [matchedZone, setMatchedZone] = useState<ZoneOption | null>(null);
  const [zoneChecked, setZoneChecked] = useState(false);
  const [addressText, setAddressText] = useState('');
  const [latitude, setLatitude] = useState<number>(30.119);
  const [longitude, setLongitude] = useState<number>(31.608);
  const [locatingGps, setLocatingGps] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const tileLayerRef = useRef<any>(null);
  const leafletRef = useRef<any>(null);
  const [mapConfig, setMapConfig] = useState<{ provider: 'OSM' | 'GOOGLE'; version: number }>({
    provider: 'OSM',
    version: 1,
  });

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/v1/auth/config/`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) {
          setMapConfig({
            provider: d.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM',
            version: Number(d.map_config_version || 1),
          });
        }
      })
      .catch(() => {});

    const unsub = centrifugo.subscribe('platform:config', (data) => {
      if (active && data && (data.event === 'map_config_updated' || data.effective_map_tiles_provider)) {
        setMapConfig({
          provider: data.effective_map_tiles_provider === 'GOOGLE' ? 'GOOGLE' : 'OSM',
          version: Number(data.map_config_version || 1),
        });
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Swap tile layer live whenever provider/version updates
  useEffect(() => {
    const map = mapInstanceRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(
      `${API_BASE_URL}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=${mapConfig.provider}&v=${mapConfig.version}`,
      {
        maxZoom: 19,
        attribution: mapConfig.provider === 'GOOGLE' ? '© Google' : '© OpenStreetMap',
      }
    ).addTo(map);
    tileLayerRef.current.bringToBack?.();
  }, [mapConfig.provider, mapConfig.version]);

  useEffect(() => {
    api.getSectors().then((res) => {
      if (res.data?.sectors?.length) {
        setSectors(res.data.sectors);
        setSectorId((prev) => prev || res.data!.sectors[0].id);
      }
    });
    api.getDeliveryZones().then((res) => {
      if (res.data?.zones?.length) {
        setZones(res.data.zones);
        const firstCenter = res.data.zones.find((z) => z.center?.latitude && z.center?.longitude)?.center;
        if (firstCenter) {
          setLatitude(firstCenter.latitude);
          setLongitude(firstCenter.longitude);
        }
      }
    });
  }, []);

  const checkLocation = async (lat: number, lng: number, shouldGeocode = true) => {
    setLatitude(Number(lat.toFixed(6)));
    setLongitude(Number(lng.toFixed(6)));
    const zRes = await api.detectZone(lat, lng);
    setZoneChecked(true);
    setMatchedZone(zRes.data?.matched_zone || null);
    if (shouldGeocode) {
      const gRes = await api.reverseGeocode(lat, lng);
      if (gRes.data?.display_name) {
        setAddressText((prev) => (prev.trim() ? prev : gRes.data!.display_name!));
      }
    }
  };

  useEffect(() => {
    if (step !== 3 || !mapContainerRef.current) return;
    let cancelled = false;
    loadLeaflet()
      .then((L) => {
        if (cancelled || !mapContainerRef.current || mapInstanceRef.current) return;
        const map = L.map(mapContainerRef.current).setView([latitude, longitude], 13);
        leafletRef.current = L;
        tileLayerRef.current = L.tileLayer(
          `${API_BASE_URL}/api/v1/auth/tiles/{z}/{x}/{y}.png?provider=${mapConfig.provider}&v=${mapConfig.version}`,
          {
            maxZoom: 19,
            attribution: mapConfig.provider === 'GOOGLE' ? '© Google' : '© OpenStreetMap',
          }
        ).addTo(map);

        zones.forEach((z) => {
          if (z.polygon_coordinates && z.polygon_coordinates.length >= 3) {
            L.polygon(z.polygon_coordinates, {
              color: '#e11d48',
              fillColor: '#e11d48',
              fillOpacity: 0.08,
              weight: 2,
            })
              .bindTooltip(z.name, { direction: 'center' })
              .addTo(map);
          }
        });

        const marker = L.marker([latitude, longitude], { draggable: true }).addTo(map);
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          void checkLocation(pos.lat, pos.lng, true);
        });
        map.on('click', (e: any) => {
          marker.setLatLng(e.latlng);
          void checkLocation(e.latlng.lat, e.latlng.lng, true);
        });

        mapInstanceRef.current = map;
        markerRef.current = marker;
        window.setTimeout(() => map.invalidateSize(), 250);
        void checkLocation(latitude, longitude, false);
      })
      .catch(() => {
        if (!cancelled) setMapError('تعذر تحميل الخريطة التفاعلية؛ يمكنك اختيار المنطقة وتحديد الإحداثيات أو استخدام GPS.');
      });

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
      }
    };
  }, [step, zones.length]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      toast.error('المتصفح لا يدعم تحديد الموقع الجغرافي');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (markerRef.current && mapInstanceRef.current) {
          markerRef.current.setLatLng([lat, lng]);
          mapInstanceRef.current.setView([lat, lng], 16);
        }
        void checkLocation(lat, lng, true).finally(() => setLocatingGps(false));
      },
      () => {
        setLocatingGps(false);
        toast.error('تعذر تحديد موقعك، يرجى تحريك الدبوس يدوياً على الخريطة');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const validateStep1 = (): boolean => {
    const e: Record<string, string> = {};
    if (firstName.trim().length < 2) e.firstName = 'الاسم الأول مطلوب (حرفان على الأقل)';
    if (lastName.trim().length < 2) e.lastName = 'الاسم الأخير مطلوب (حرفان على الأقل)';
    const cleanUser = normalizeDigits(username).trim();
    if (!USERNAME_RE.test(cleanUser)) e.username = 'اسم المستخدم: 3-30 حرفاً إنجليزياً أو أرقام أو _ أو .';
    const cleanPhone = normalizeLocalPhone(phone);
    if (!EG_PHONE_RE.test(cleanPhone)) e.phone = 'أدخل رقم موبايل مصري صحيح (010/011/012/015)';
    const cleanWa = sameWhatsapp ? cleanPhone : normalizeLocalPhone(whatsapp);
    if (!EG_PHONE_RE.test(cleanWa)) e.whatsapp = 'أدخل رقم واتساب مصري صحيح';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      e.email = 'البريد الإلكتروني غير صالح';
    }
    if (password.length < 6) e.password = 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
    if (confirmPassword !== password) e.confirmPassword = 'كلمتا المرور غير متطابقتين';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const validateStep2 = (): boolean => {
    const e: Record<string, string> = {};
    const cleanNid = normalizeDigits(nationalId).replace(/\s+/g, '');
    if (idDocType === 'NATIONAL_ID' && !EG_NID_RE.test(cleanNid)) {
      e.nationalId = 'الرقم القومي يجب أن يتكون من 14 رقماً يبدأ بـ 2 أو 3';
    } else if (idDocType === 'PASSPORT' && !PASSPORT_RE.test(cleanNid)) {
      e.nationalId = 'رقم جواز السفر يجب أن يكون 6 إلى 20 حرفاً أو رقماً';
    } else if (idDocType === 'BIRTH_CERTIFICATE' && cleanNid.length < 6) {
      e.nationalId = 'أدخل الرقم القومي في شهادة الميلاد أو رقم القيد الصحيح';
    }
    if (!ownerPersonalPhoto) e.ownerPersonalPhoto = 'الصورة الشخصية مطلوبة';
    if (!ownerIdFront) e.ownerIdFront = 'صورة إثبات الهوية (الأمام) مطلوبة';
    if (idDocType === 'NATIONAL_ID' && !ownerIdBack) e.ownerIdBack = 'صورة ظهر البطاقة مطلوبة';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const validateStep3 = (): boolean => {
    const e: Record<string, string> = {};
    if (storeName.trim().length < 2) e.storeName = 'اسم المتجر / المشروع مطلوب';
    if (addressText.trim().length < 5) e.addressText = 'يرجى كتابة العنوان بالتفصيل';
    if (zones.length > 0 && zoneChecked && !matchedZone) {
      e.location = 'الموقع المختار يقع خارج نطاق التغطية الحالي، يرجى وضع الدبوس داخل إحدى المناطق المرسومة.';
    }
    if (businessKind === 'COMMERCIAL_STORE' && !storefrontPhoto) {
      e.storefrontPhoto = 'صورة واجهة المحل مطلوبة للمتاجر التجارية';
    }
    if (businessKind === 'HOME_BASED' && !productSample1) {
      e.productSample1 = 'يرجى إرفاق صورة واحدة على الأقل لعينة من منتجاتك';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleNext = () => {
    setServerError(null);
    if (step === 1 && validateStep1()) setStep(2);
    else if (step === 2 && validateStep2()) setStep(3);
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setServerError(null);
    if (!validateStep3()) return;

    setSubmitting(true);
    try {
      const fd = new FormData();
      const cleanPhone = normalizeLocalPhone(phone);
      const cleanWa = sameWhatsapp ? cleanPhone : normalizeLocalPhone(whatsapp);
      fd.append('first_name', firstName.trim());
      fd.append('last_name', lastName.trim());
      fd.append('username', normalizeDigits(username).trim());
      fd.append('phone_number', cleanPhone);
      fd.append('whatsapp_number', cleanWa);
      if (email.trim()) fd.append('email', email.trim());
      fd.append('password', password);

      fd.append('owner_id_document_type', idDocType);
      fd.append('owner_national_id', normalizeDigits(nationalId).replace(/\s+/g, ''));
      if (ownerPersonalPhoto) fd.append('owner_personal_photo', ownerPersonalPhoto);
      if (ownerIdFront) fd.append('owner_id_document_front', ownerIdFront);
      if (idDocType === 'NATIONAL_ID' && ownerIdBack) fd.append('owner_id_document_back', ownerIdBack);

      fd.append('business_kind', businessKind);
      fd.append('store_name', storeName.trim());
      if (sectorId) fd.append('sector_id', sectorId);
      const chosenSector = sectors.find((s) => s.id === sectorId);
      if (chosenSector?.code) fd.append('store_type', chosenSector.code);
      if (description.trim()) fd.append('description', description.trim());
      fd.append('delivery_mode', deliveryMode);
      fd.append('address_text', addressText.trim());
      fd.append('latitude', String(latitude));
      fd.append('longitude', String(longitude));
      if (matchedZone?.id) fd.append('delivery_zone_id', matchedZone.id);
      if (payoutDetails.trim()) fd.append('payout_bank_details', payoutDetails.trim());
      if (logoFile) fd.append('logo', logoFile);

      if (businessKind === 'COMMERCIAL_STORE') {
        if (storefrontPhoto) fd.append('storefront_photo', storefrontPhoto);
        if (interiorPhoto) fd.append('interior_photo', interiorPhoto);
        if (commercialRegister.trim()) fd.append('commercial_register', commercialRegister.trim());
        if (commercialRegisterPhoto) fd.append('commercial_register_photo', commercialRegisterPhoto);
        if (taxNumber.trim()) fd.append('tax_number', taxNumber.trim());
        if (taxCardPhoto) fd.append('tax_card_photo', taxCardPhoto);
      } else {
        if (productSample1) fd.append('product_sample_photo_1', productSample1);
        if (productSample2) fd.append('product_sample_photo_2', productSample2);
        if (interiorPhoto) fd.append('interior_photo', interiorPhoto);
      }

      const res = await api.registerPartner(fd);
      if (res.data?.pending_token) {
        toast.success('تم إرسال طلبك بنجاح! جاري تحويلك لشاشة المتابعة');
        setPendingApplication({
          pendingToken: res.data.pending_token,
          userId: res.data.user_id,
          storeName: res.data.store_name,
          businessKind: res.data.business_kind,
          approvalStatus: 'PENDING',
          rejectionReason: '',
        });
      } else {
        setServerError(res.error || 'تعذر إرسال الطلب، يرجى مراجعة البيانات والمحاولة مجدداً.');
        toast.error(res.error || 'تعذر إرسال الطلب');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4 flex flex-col items-center justify-center" dir="rtl">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-xl shadow-slate-200/60 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-l from-primary/5 via-white to-violet-50/60 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/nawlny-logo.png" alt="ناولني" className="w-11 h-11 rounded-2xl object-cover shadow-sm" />
            <div>
              <h1 className="text-lg font-black text-slate-900">
                {partnerMode === 'AGENCY' ? 'سجّل مكتب التوصيل الخارجي (3PL)' : 'سجّل متجرك أو مشروعك المنزلي'}
              </h1>
              <p className="text-[11px] text-slate-500 font-medium">
                {partnerMode === 'AGENCY'
                  ? 'انضم كشريك توصيل معتمد وأدر كباتنك وحساباتك مباشرة من بوابة الشركاء'
                  : 'انضم لشركاء ناولني بخطوات بسيطة وتوثيق آمن — سواء كنت محل تجاري أو تعمل من البيت'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBackToLogin}
            className="text-xs font-bold text-slate-500 hover:text-slate-900 flex items-center gap-1 shrink-0"
          >
            <span>الدخول</span>
            <ArrowLeft size={14} />
          </button>
        </div>

        {/* Partner Type Switcher: Store/Home Business vs External 3PL Fleet Agency */}
        <div className="px-6 py-3 bg-white border-b border-slate-100 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setPartnerMode('STORE')}
            className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition cursor-pointer ${
              partnerMode === 'STORE'
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Store size={15} />
            <span>متجر / مشروع منزلي</span>
          </button>
          <button
            type="button"
            onClick={() => setPartnerMode('AGENCY')}
            className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition cursor-pointer ${
              partnerMode === 'AGENCY'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Building2 size={15} />
            <span>مكتب توصيل خارجي (3PL)</span>
          </button>
        </div>

        {partnerMode === 'AGENCY' ? (
          <AgencyRegisterForm onBackToLogin={onBackToLogin} />
        ) : (
        <>
        {/* Stepper */}
        <div className="px-6 py-3.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] font-bold">
          {[
            { num: 1, label: 'بيانات المالك' },
            { num: 2, label: 'توثيق الهوية' },
            { num: 3, label: 'النشاط والموقع' },
          ].map((s, idx) => (
            <React.Fragment key={s.num}>
              <div className={`flex items-center gap-1.5 ${step === s.num ? 'text-primary' : step > s.num ? 'text-emerald-600' : 'text-slate-400'}`}>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black ${
                    step === s.num
                      ? 'bg-primary text-white shadow-sm'
                      : step > s.num
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {step > s.num ? '✓' : s.num}
                </span>
                <span className="hidden sm:inline">{s.label}</span>
              </div>
              {idx < 2 && <div className={`flex-1 h-0.5 rounded-full ${step > s.num ? 'bg-emerald-500' : 'bg-slate-200'}`} />}
            </React.Fragment>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {serverError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{serverError}</span>
            </div>
          )}

          {/* STEP 1 */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الاسم الأول *</label>
                  <div className="relative">
                    <User size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="مثال: أحمد"
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                    />
                  </div>
                  {errors.firstName && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.firstName}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">الاسم الأخير *</label>
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="مثال: محمود"
                    className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                  />
                  {errors.lastName && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.lastName}</p>}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم المستخدم للدخول *</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  dir="ltr"
                  placeholder="my_store_name"
                  className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
                />
                {errors.username && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.username}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم الموبايل *</label>
                  <div className="relative">
                    <Phone size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      dir="ltr"
                      placeholder="01012345678"
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
                    />
                  </div>
                  {errors.phone && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.phone}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">البريد الإلكتروني (اختياري)</label>
                  <div className="relative">
                    <Mail size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      dir="ltr"
                      placeholder="owner@store.com"
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
                    />
                  </div>
                  {errors.email && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.email}</p>}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameWhatsapp}
                    onChange={(e) => setSameWhatsapp(e.target.checked)}
                    className="rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <MessageCircle size={14} className="text-emerald-600" />
                  <span>رقم الواتساب هو نفس رقم الموبايل</span>
                </label>
                {!sameWhatsapp && (
                  <input
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    dir="ltr"
                    placeholder="01012345678"
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-emerald-300 bg-white outline-none text-left"
                  />
                )}
                {errors.whatsapp && <p className="text-[10px] font-bold text-rose-600">{errors.whatsapp}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور *</label>
                  <div className="relative">
                    <Lock size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="6 أحرف على الأقل"
                      className="w-full pr-9 pl-9 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {errors.password && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.password}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">تأكيد كلمة المرور *</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="أعد كتابة كلمة المرور"
                    className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                  />
                  {errors.confirmPassword && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.confirmPassword}</p>}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-[11px] text-blue-900 font-semibold flex items-start gap-2">
                <ShieldCheck size={16} className="text-blue-600 shrink-0 mt-0.5" />
                <span>تُحفظ بيانات وصور الهوية بسرية تامة لدى إدارة ناولني فقط للتحقق من صاحب النشاط وحماية العملاء.</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">نوع إثبات الهوية *</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'NATIONAL_ID' as const, label: 'بطاقة قومي' },
                    { id: 'PASSPORT' as const, label: 'جواز سفر' },
                    { id: 'BIRTH_CERTIFICATE' as const, label: 'شهادة ميلاد' },
                  ].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setIdDocType(d.id)}
                      className={`py-2.5 px-2 rounded-xl border text-xs font-bold transition ${
                        idDocType === d.id
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {idDocType === 'PASSPORT' ? 'رقم جواز السفر *' : 'الرقم القومي (14 رقماً) *'}
                </label>
                <div className="relative">
                  <CreditCard size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={nationalId}
                    onChange={(e) => setNationalId(e.target.value)}
                    dir="ltr"
                    placeholder={idDocType === 'PASSPORT' ? 'A12345678' : '29901011234567'}
                    className="w-full pr-9 pl-3 py-2.5 text-xs font-mono font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none text-left"
                  />
                </div>
                {errors.nationalId && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.nationalId}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <ImageDropzone
                  label="صورة شخصية واضحة للمالك"
                  hint="وجه واضح وإضاءة جيدة"
                  required
                  file={ownerPersonalPhoto}
                  onChange={setOwnerPersonalPhoto}
                  error={errors.ownerPersonalPhoto}
                />
                <ImageDropzone
                  label={
                    idDocType === 'PASSPORT'
                      ? 'صورة جواز السفر'
                      : idDocType === 'BIRTH_CERTIFICATE'
                      ? 'صورة شهادة الميلاد'
                      : 'صورة البطاقة (الأمام)'
                  }
                  required
                  file={ownerIdFront}
                  onChange={setOwnerIdFront}
                  error={errors.ownerIdFront}
                />
                {idDocType === 'NATIONAL_ID' && (
                  <div className="sm:col-span-2">
                    <ImageDropzone
                      label="صورة البطاقة (الخلف)"
                      required
                      file={ownerIdBack}
                      onChange={setOwnerIdBack}
                      error={errors.ownerIdBack}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <div className="space-y-5">
              {/* Business Kind Toggle */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">نوع النشاط *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setBusinessKind('COMMERCIAL_STORE')}
                    className={`p-3.5 rounded-2xl border-2 text-right transition flex items-start gap-3 ${
                      businessKind === 'COMMERCIAL_STORE'
                        ? 'border-primary bg-primary/5 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${businessKind === 'COMMERCIAL_STORE' ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500'}`}>
                      <Building2 size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-black text-slate-900">محل / متجر تجاري</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">يتطلب صورة واجهة المحل (والسجل/الضريبية اختياري)</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBusinessKind('HOME_BASED')}
                    className={`p-3.5 rounded-2xl border-2 text-right transition flex items-start gap-3 ${
                      businessKind === 'HOME_BASED'
                        ? 'border-violet-600 bg-violet-50 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${businessKind === 'HOME_BASED' ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                      <Home size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-black text-slate-900">مشروع منزلي (من البيت)</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">بدون سجل تجاري — يكفي صورة عينة من منتجاتك</div>
                    </div>
                  </button>
                </div>

                {businessKind === 'HOME_BASED' && (
                  <div className="p-3 rounded-xl bg-violet-50 border border-violet-200 text-[11px] font-semibold text-violet-900 flex items-start gap-2">
                    <ShieldCheck size={15} className="text-violet-600 shrink-0 mt-0.5" />
                    <span>خصوصيتك مضمونة: يظهر للعملاء اسم المنطقة وشارة «مشروع منزلي» فقط، ولا يظهر عنوان منزلك الدقيق إلا للكابتن والإدارة وقت التوصيل.</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم المتجر / المشروع *</label>
                  <div className="relative">
                    <Store size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder={businessKind === 'HOME_BASED' ? 'مثال: مطبخ أم يوسف للبيتي' : 'مثال: سوبرماركت النور'}
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                    />
                  </div>
                  {errors.storeName && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.storeName}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">القسم / القطاع *</label>
                  <select
                    value={sectorId}
                    onChange={(e) => setSectorId(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                  >
                    {sectors.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">نظام التوصيل</label>
                  <div className="relative">
                    <Truck size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <select
                      value={deliveryMode}
                      onChange={(e) => setDeliveryMode(e.target.value as any)}
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                    >
                      <option value="PLATFORM_MANAGED">أسطول ناولني (كباتن المنصة)</option>
                      <option value="STORE_OWN_FLEET">طيارين المتجر الخاصين</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">حساب InstaPay / المحفظة (اختياري)</label>
                  <input
                    value={payoutDetails}
                    onChange={(e) => setPayoutDetails(e.target.value)}
                    placeholder="name@instapay أو رقم المحفظة"
                    className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">نبذة قصيرة عن المنتجات (اختياري)</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="مثال: أكلات بيتي طازجة / حلويات / مشروبات / مستلزمات منزلية..."
                  className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none resize-none"
                />
              </div>

              {/* Map Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                    <MapPin size={14} className="text-primary" />
                    تحديد الموقع على الخريطة *
                  </label>
                  <button
                    type="button"
                    onClick={handleUseGps}
                    disabled={locatingGps}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline disabled:opacity-60"
                  >
                    {locatingGps ? <Loader2 size={12} className="animate-spin" /> : <Navigation size={12} />}
                    موقعي الحالي (GPS)
                  </button>
                </div>

                {mapError ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">{mapError}</div>
                ) : (
                  <div ref={mapContainerRef} className="w-full h-56 rounded-2xl border border-slate-200 overflow-hidden z-0" />
                )}

                {zoneChecked && (
                  <div
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold flex items-center gap-2 ${
                      matchedZone
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {matchedZone ? (
                      <>
                        <CheckCircle2 size={14} />
                        <span>المنطقة مغطاة: {matchedZone.name} ({matchedZone.city})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle size={14} />
                        <span>الموقع المختار خارج حدود المناطق المغطاة حالياً، يرجى تحريك الدبوس داخل المنطقة المحددة.</span>
                      </>
                    )}
                  </div>
                )}
                {errors.location && <p className="text-[10px] font-bold text-rose-600">{errors.location}</p>}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">العنوان النصي التفصيلي *</label>
                  <input
                    value={addressText}
                    onChange={(e) => setAddressText(e.target.value)}
                    placeholder="الحي / الشارع / رقم العقار / علامة مميزة"
                    className="w-full px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-primary outline-none"
                  />
                  {errors.addressText && <p className="text-[10px] font-bold text-rose-600 mt-1">{errors.addressText}</p>}
                </div>
              </div>

              {/* Conditional Photos */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="text-xs font-extrabold text-slate-800">
                  {businessKind === 'COMMERCIAL_STORE' ? 'صور المحل والمستندات التجارية' : 'صور عينات المنتجات ومكان العمل'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {businessKind === 'COMMERCIAL_STORE' ? (
                    <>
                      <ImageDropzone
                        label="صورة واجهة المحل واللافتة"
                        required
                        file={storefrontPhoto}
                        onChange={setStorefrontPhoto}
                        error={errors.storefrontPhoto}
                      />
                      <ImageDropzone
                        label="صورة المحل من الداخل"
                        file={interiorPhoto}
                        onChange={setInteriorPhoto}
                      />
                      <ImageDropzone
                        label="صورة السجل التجاري"
                        file={commercialRegisterPhoto}
                        onChange={setCommercialRegisterPhoto}
                      />
                      <ImageDropzone
                        label="صورة البطاقة الضريبية"
                        file={taxCardPhoto}
                        onChange={setTaxCardPhoto}
                      />
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">رقم السجل التجاري (اختياري)</label>
                        <input
                          value={commercialRegister}
                          onChange={(e) => setCommercialRegister(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">الرقم الضريبي (اختياري)</label>
                        <input
                          value={taxNumber}
                          onChange={(e) => setTaxNumber(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 outline-none"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <ImageDropzone
                        label="صورة عينة منتجات (1)"
                        hint="أوضح صورة لمنتج من عملك"
                        required
                        file={productSample1}
                        onChange={setProductSample1}
                        error={errors.productSample1}
                      />
                      <ImageDropzone
                        label="صورة عينة منتجات (2)"
                        file={productSample2}
                        onChange={setProductSample2}
                      />
                      <div className="sm:col-span-2">
                        <ImageDropzone
                          label="صورة مكان التحضير / المطبخ / الورشة"
                          file={interiorPhoto}
                          onChange={setInteriorPhoto}
                        />
                      </div>
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <ImageDropzone
                      label="شعار / لوجو المتجر أو المشروع"
                      file={logoFile}
                      onChange={setLogoFile}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setErrors({});
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold flex items-center gap-1.5"
              >
                <ArrowRight size={15} />
                السابق
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackToLogin}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold"
              >
                لديك حساب بالفعل؟
              </button>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-primary/20"
              >
                التالي
                <ArrowLeft size={15} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 shadow-md shadow-emerald-600/20 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>جاري إرسال الطلب والمرفقات...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    <span>إرسال طلب الانضمام</span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>
        </>
        )}
      </div>
    </div>
  );
};
