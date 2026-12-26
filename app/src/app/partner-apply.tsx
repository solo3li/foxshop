import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  ArrowLeft,
  Store,
  Home,
  Building2,
  MapPin,
  CheckCircle2,
  Crosshair,
  Bike,
  Truck,
  User as UserIcon,
  Phone,
  MessageCircle,
  Lock,
  Mail,
  CreditCard,
  ShieldCheck,
  AlertCircle,
  Camera,
  Trash2,
  ExternalLink,
} from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import {
  restaurantService,
  BackendStoreSector,
  BackendDeliveryZone,
} from '../services/restaurantService';
import { loadLeaflet, attachOsmTileLayer } from '../utils/leafletLoader';
import { DEFAULT_COORDINATES } from '../constants/config';
import { CreativeLocationPin } from '../components/CreativeLocationPin';
import {
  pickImageCrossPlatform,
  appendMediaToFormData,
  PickedMedia,
} from '../utils/mediaPicker';

const FALLBACK_SECTORS: BackendStoreSector[] = [
  { id: 'RESTAURANT', code: 'RESTAURANT', name: 'مطاعم ومأكولات', short_title: 'مطاعم', sort_order: 1, is_active: true },
  { id: 'SUPERMARKET', code: 'SUPERMARKET', name: 'سوبرماركت وبقالة', short_title: 'سوبرماركت', sort_order: 2, is_active: true },
  { id: 'PHARMACY', code: 'PHARMACY', name: 'صيدليات وعناية', short_title: 'صيدليات', sort_order: 3, is_active: true },
  { id: 'BUTCHERY_VEG', code: 'BUTCHERY_VEG', name: 'لحوم وخضار طازجة', short_title: 'لحوم وخضار', sort_order: 4, is_active: true },
  { id: 'FLOWERS_GIFTS', code: 'FLOWERS_GIFTS', name: 'زهور وهدايا', short_title: 'زهور وهدايا', sort_order: 5, is_active: true },
  { id: 'GENERAL_RETAIL', code: 'GENERAL_RETAIL', name: 'متاجر وتجزئة عامة', short_title: 'تجزئة عامة', sort_order: 6, is_active: true },
];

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

interface PhotoPickerCardProps {
  label: string;
  required?: boolean;
  hint?: string;
  media: PickedMedia | null;
  onChange: (media: PickedMedia | null) => void;
  theme: ReturnType<typeof useTheme>;
}

const PhotoPickerCard: React.FC<PhotoPickerCardProps> = ({
  label,
  required,
  hint,
  media,
  onChange,
  theme,
}) => {
  const handlePick = async () => {
    const picked = await pickImageCrossPlatform();
    if (picked) onChange(picked);
  };

  return (
    <View style={styles.photoField}>
      <View style={styles.photoLabelRow}>
        <Text style={[styles.inputLabel, { color: theme.text }]}>
          {label} {required ? <Text style={{ color: '#DC2626' }}>*</Text> : null}
        </Text>
        {!required ? <Text style={[styles.optionalTag, { color: theme.textMuted }]}>اختياري</Text> : null}
      </View>

      {media ? (
        <View style={[styles.photoPreviewBox, { borderColor: '#10B981' }]}>
          <Image source={{ uri: media.uri }} style={styles.photoPreviewImg} resizeMode="cover" />
          <View style={styles.photoPreviewActions}>
            <TouchableOpacity style={styles.photoActionBtn} onPress={handlePick} activeOpacity={0.85}>
              <Camera size={14} color="#FFFFFF" />
              <Text style={styles.photoActionText}>تغيير</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.photoActionBtn, { backgroundColor: '#DC2626' }]}
              onPress={() => onChange(null)}
              activeOpacity={0.85}
            >
              <Trash2 size={14} color="#FFFFFF" />
              <Text style={styles.photoActionText}>حذف</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity
          style={[
            styles.photoPlaceholderBox,
            { backgroundColor: theme.surfaceSecondary, borderColor: theme.borderSubtle },
          ]}
          onPress={handlePick}
          activeOpacity={0.8}
        >
          <View style={[styles.photoIconCircle, { backgroundColor: theme.primaryLight }]}>
            <Camera size={18} color={theme.primary} />
          </View>
          <Text style={[styles.photoPlaceholderTitle, { color: theme.text }]}>اضغط لاختيار صورة</Text>
          {hint ? <Text style={[styles.photoPlaceholderHint, { color: theme.textMuted }]}>{hint}</Text> : null}
        </TouchableOpacity>
      )}
    </View>
  );
};

export default function PartnerApplyScreen() {
  const router = useRouter();
  const theme = useTheme();

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Dynamic metadata
  const [sectors, setSectors] = useState<BackendStoreSector[]>(FALLBACK_SECTORS);
  const [zones, setZones] = useState<BackendDeliveryZone[]>([]);
  const [selectedSectorCode, setSelectedSectorCode] = useState<string>('RESTAURANT');
  const [selectedSectorId, setSelectedSectorId] = useState<string | undefined>(undefined);

  // Step 1: Owner & Account
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Step 2: Owner KYC
  const [idDocType, setIdDocType] = useState<'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE'>('NATIONAL_ID');
  const [ownerNationalId, setOwnerNationalId] = useState('');
  const [ownerPersonalPhoto, setOwnerPersonalPhoto] = useState<PickedMedia | null>(null);
  const [ownerIdFront, setOwnerIdFront] = useState<PickedMedia | null>(null);
  const [ownerIdBack, setOwnerIdBack] = useState<PickedMedia | null>(null);

  // Step 3: Business Kind & Store & Location & Conditional KYC
  const [businessKind, setBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [storeName, setStoreName] = useState('');
  const [addressText, setAddressText] = useState('');
  const [description, setDescription] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'>('PLATFORM_MANAGED');
  const [payoutBankDetails, setPayoutBankDetails] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [logoMedia, setLogoMedia] = useState<PickedMedia | null>(null);
  const [storefrontPhoto, setStorefrontPhoto] = useState<PickedMedia | null>(null);
  const [interiorPhoto, setInteriorPhoto] = useState<PickedMedia | null>(null);
  const [commercialRegisterPhoto, setCommercialRegisterPhoto] = useState<PickedMedia | null>(null);
  const [taxCardPhoto, setTaxCardPhoto] = useState<PickedMedia | null>(null);
  const [productSample1, setProductSample1] = useState<PickedMedia | null>(null);
  const [productSample2, setProductSample2] = useState<PickedMedia | null>(null);

  // Location & zone detection
  const [coords, setCoords] = useState<{ latitude: number; longitude: number }>({
    latitude: DEFAULT_COORDINATES.latitude,
    longitude: DEFAULT_COORDINATES.longitude,
  });
  const [detectedZone, setDetectedZone] = useState<BackendDeliveryZone | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [detectingZone, setDetectingZone] = useState(false);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{
    message: string;
    storeName: string;
    businessKind: 'COMMERCIAL_STORE' | 'HOME_BASED';
    zoneName: string | null;
  } | null>(null);

  // Web Map refs
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const mapPolygonsRef = useRef<any[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const detectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detectReqIdRef = useRef(0);

  useEffect(() => {
    restaurantService
      .getSectors()
      .then((res) => {
        if (res.data?.sectors && res.data.sectors.length > 0) {
          setSectors(res.data.sectors);
          setSelectedSectorCode(res.data.sectors[0].code);
          setSelectedSectorId(res.data.sectors[0].id);
        }
      })
      .catch(() => {});

    restaurantService
      .detectZone(DEFAULT_COORDINATES.latitude, DEFAULT_COORDINATES.longitude)
      .then((res) => {
        if (res.data) {
          setZones(res.data.zones || []);
          if (res.data.matched_zone) {
            setDetectedZone(res.data.matched_zone);
            setSelectedZoneId(res.data.matched_zone.id);
          }
        }
      })
      .catch(() => {});
  }, []);

  const runZoneDetection = useCallback((lat: number, lng: number) => {
    if (detectTimerRef.current) clearTimeout(detectTimerRef.current);
    detectTimerRef.current = setTimeout(async () => {
      const reqId = ++detectReqIdRef.current;
      setDetectingZone(true);
      try {
        const res = await restaurantService.detectZone(lat, lng);
        if (reqId !== detectReqIdRef.current) return;
        if (res.data) {
          if (res.data.zones) setZones(res.data.zones);
          setDetectedZone(res.data.matched_zone || null);
          if (res.data.matched_zone) {
            setSelectedZoneId(res.data.matched_zone.id);
          }
        }
      } catch {
        // Ignore transient pan network errors
      } finally {
        if (reqId === detectReqIdRef.current) {
          setDetectingZone(false);
        }
      }
    }, 350);
  }, []);

  // Init Leaflet map only when Step 3 is visible
  useEffect(() => {
    if (Platform.OS !== 'web' || successData || step !== 3) return;
    let isCancelled = false;

    const initMap = async () => {
      try {
        const L = await loadLeaflet();
        if (isCancelled || !mapContainerRef.current || mapRef.current) return;

        const map = L.map(mapContainerRef.current, {
          center: [coords.latitude, coords.longitude],
          zoom: 12,
          zoomControl: true,
        });

        attachOsmTileLayer(L, map);

        map.on('moveend', () => {
          const center = map.getCenter();
          const lat = Number(center.lat.toFixed(6));
          const lng = Number(center.lng.toFixed(6));
          setCoords({ latitude: lat, longitude: lng });
          runZoneDetection(lat, lng);
        });

        map.on('click', (e: any) => {
          map.panTo(e.latlng);
        });

        mapRef.current = map;
        setMapReady(true);
        setTimeout(() => map.invalidateSize(), 250);
      } catch {
        // Graceful fallback to zone chips
      }
    };

    initMap();

    return () => {
      isCancelled = true;
      setMapReady(false);
      mapPolygonsRef.current.forEach((p) => {
        try {
          if (p?.remove) p.remove();
        } catch {}
      });
      mapPolygonsRef.current = [];
      if (mapRef.current?.remove) {
        mapRef.current.remove();
      }
      mapRef.current = null;
    };
  }, [step, successData]);

  // Draw zone polygons
  useEffect(() => {
    if (Platform.OS !== 'web' || !mapReady || !mapRef.current || zones.length === 0) return;
    let isCancelled = false;
    mapPolygonsRef.current.forEach((p) => {
      try {
        if (p?.remove) p.remove();
      } catch {}
    });
    mapPolygonsRef.current = [];

    loadLeaflet()
      .then((L) => {
        if (isCancelled || !mapRef.current) return;
        zones.forEach((zone) => {
          if (zone.polygon_coordinates && zone.polygon_coordinates.length >= 3) {
            const isMatched = (selectedZoneId || detectedZone?.id) === zone.id;
            const poly = L.polygon(zone.polygon_coordinates, {
              color: isMatched ? '#D70F64' : '#64748B',
              weight: isMatched ? 2.5 : 1.2,
              fillColor: isMatched ? '#D70F64' : '#94A3B8',
              fillOpacity: isMatched ? 0.16 : 0.06,
            }).addTo(mapRef.current);
            poly.bindTooltip(zone.name, { sticky: true });
            mapPolygonsRef.current.push(poly);
          }
        });
      })
      .catch(() => {});

    return () => {
      isCancelled = true;
    };
  }, [mapReady, zones, selectedZoneId, detectedZone?.id]);

  const handleSelectZoneFromList = (zone: BackendDeliveryZone) => {
    setSelectedZoneId(zone.id);
    setDetectedZone(zone);
    const targetLat = zone.center?.latitude ?? zone.polygon_coordinates?.[0]?.[0];
    const targetLng = zone.center?.longitude ?? zone.polygon_coordinates?.[0]?.[1];
    if (targetLat !== undefined && targetLng !== undefined) {
      setCoords({ latitude: targetLat, longitude: targetLng });
      if (Platform.OS === 'web' && mapRef.current?.setView) {
        mapRef.current.setView([targetLat, targetLng], 13, { animate: true });
      }
    }
  };

  const handleUseMyLocation = () => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          setCoords({ latitude: lat, longitude: lng });
          if (mapRef.current?.setView) {
            mapRef.current.setView([lat, lng], 14, { animate: true });
          }
          runZoneDetection(lat, lng);
        },
        () => {
          setErrorMsg('تعذر تحديد موقعك الحالي عبر المتصفح، يرجى تحريك الخريطة يدوياً.');
        }
      );
    }
  };

  const validateStep1 = () => {
    setErrorMsg(null);
    if (firstName.trim().length < 2) return setErrorMsg('يرجى إدخال الاسم الأول (حرفان على الأقل).'), false;
    if (lastName.trim().length < 2) return setErrorMsg('يرجى إدخال الاسم الأخير (حرفان على الأقل).'), false;
    if (!USERNAME_RE.test(normalizeDigits(username).trim())) {
      return setErrorMsg('اسم المستخدم يجب أن يكون 3-30 حرفاً إنجليزياً أو أرقام أو _ أو . فقط.'), false;
    }
    const cleanPhone = normalizeLocalPhone(phoneNumber);
    if (!EG_PHONE_RE.test(cleanPhone)) {
      return setErrorMsg('أدخل رقم موبايل مصري صحيح يبدأ بـ 010 أو 011 أو 012 أو 015.'), false;
    }
    const cleanWa = sameWhatsapp ? cleanPhone : normalizeLocalPhone(whatsappNumber);
    if (!EG_PHONE_RE.test(cleanWa)) {
      return setErrorMsg('أدخل رقم واتساب مصري صحيح.'), false;
    }
    if (password.length < 6) return setErrorMsg('كلمة المرور يجب أن تكون 6 أحرف على الأقل.'), false;
    if (confirmPassword !== password) return setErrorMsg('كلمتا المرور غير متطابقتين.'), false;
    return true;
  };

  const validateStep2 = () => {
    setErrorMsg(null);
    const cleanNid = normalizeDigits(ownerNationalId).replace(/\s+/g, '');
    if (idDocType === 'NATIONAL_ID' && !EG_NID_RE.test(cleanNid)) {
      return setErrorMsg('الرقم القومي يجب أن يتكون من 14 رقماً مصرياً يبدأ بـ 2 أو 3.'), false;
    }
    if (idDocType === 'PASSPORT' && !PASSPORT_RE.test(cleanNid)) {
      return setErrorMsg('رقم جواز السفر يجب أن يكون 6 إلى 20 حرفاً أو رقماً.'), false;
    }
    if (idDocType === 'BIRTH_CERTIFICATE' && cleanNid.length < 6) {
      return setErrorMsg('أدخل الرقم القومي المدوّن في شهادة الميلاد أو رقم القيد الصحيح.'), false;
    }
    if (!ownerPersonalPhoto) return setErrorMsg('يرجى رفع صورة شخصية واضحة لصاحب النشاط.'), false;
    if (!ownerIdFront) return setErrorMsg('يرجى رفع صورة إثبات الهوية (الوجه الأمامي).'), false;
    if (idDocType === 'NATIONAL_ID' && !ownerIdBack) {
      return setErrorMsg('يرجى رفع صورة ظهر البطاقة الشخصية.'), false;
    }
    return true;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) setStep(2);
    else if (step === 2 && validateStep2()) setStep(3);
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (!detectedZone) {
      return setErrorMsg('التوصيل غير متوفر في هذه المنطقة في الوقت الحالي، يرجى تحديد الموقع داخل إحدى المناطق المغطاة.');
    }
    if (storeName.trim().length < 2) return setErrorMsg('يرجى إدخال اسم المتجر أو المشروع المنزلي.');
    if (addressText.trim().length < 5) return setErrorMsg('يرجى إدخال العنوان النصي التفصيلي.');
    if (businessKind === 'COMMERCIAL_STORE' && !storefrontPhoto) {
      return setErrorMsg('صورة واجهة المحل واللافتة مطلوبة للمتاجر التجارية.');
    }
    if (businessKind === 'HOME_BASED' && !productSample1) {
      return setErrorMsg('يرجى رفع صورة واحدة على الأقل لعينة من منتجاتك المنزلية.');
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      const cleanPhone = normalizeLocalPhone(phoneNumber);
      const cleanWa = sameWhatsapp ? cleanPhone : normalizeLocalPhone(whatsappNumber);

      fd.append('first_name', firstName.trim());
      fd.append('last_name', lastName.trim());
      fd.append('username', normalizeDigits(username).trim());
      fd.append('phone_number', cleanPhone);
      fd.append('whatsapp_number', cleanWa);
      if (email.trim()) fd.append('email', email.trim());
      fd.append('password', password);

      fd.append('owner_id_document_type', idDocType);
      fd.append('owner_national_id', normalizeDigits(ownerNationalId).replace(/\s+/g, ''));
      if (ownerPersonalPhoto) await appendMediaToFormData(fd, 'owner_personal_photo', ownerPersonalPhoto);
      if (ownerIdFront) await appendMediaToFormData(fd, 'owner_id_document_front', ownerIdFront);
      if (idDocType === 'NATIONAL_ID' && ownerIdBack) {
        await appendMediaToFormData(fd, 'owner_id_document_back', ownerIdBack);
      }

      fd.append('business_kind', businessKind);
      fd.append('store_name', storeName.trim());
      fd.append('store_type', selectedSectorCode);
      if (selectedSectorId && selectedSectorId !== selectedSectorCode) {
        fd.append('sector_id', selectedSectorId);
      }
      if (description.trim()) fd.append('description', description.trim());
      fd.append('address_text', addressText.trim());
      fd.append('latitude', String(coords.latitude));
      fd.append('longitude', String(coords.longitude));
      if (selectedZoneId || detectedZone?.id) {
        fd.append('delivery_zone_id', String(selectedZoneId || detectedZone?.id));
      }
      fd.append('delivery_mode', deliveryMode);
      if (payoutBankDetails.trim()) fd.append('payout_bank_details', payoutBankDetails.trim());
      if (logoMedia) await appendMediaToFormData(fd, 'logo', logoMedia);

      if (businessKind === 'COMMERCIAL_STORE') {
        if (storefrontPhoto) await appendMediaToFormData(fd, 'storefront_photo', storefrontPhoto);
        if (interiorPhoto) await appendMediaToFormData(fd, 'interior_photo', interiorPhoto);
        if (commercialRegister.trim()) fd.append('commercial_register', commercialRegister.trim());
        if (commercialRegisterPhoto) {
          await appendMediaToFormData(fd, 'commercial_register_photo', commercialRegisterPhoto);
        }
        if (taxNumber.trim()) fd.append('tax_number', taxNumber.trim());
        if (taxCardPhoto) await appendMediaToFormData(fd, 'tax_card_photo', taxCardPhoto);
      } else {
        if (productSample1) await appendMediaToFormData(fd, 'product_sample_photo_1', productSample1);
        if (productSample2) await appendMediaToFormData(fd, 'product_sample_photo_2', productSample2);
        if (interiorPhoto) await appendMediaToFormData(fd, 'interior_photo', interiorPhoto);
      }

      const res = await restaurantService.registerPartner(fd);
      if (res.data) {
        setSuccessData({
          message: res.data.message,
          storeName: res.data.store_name,
          businessKind,
          zoneName: res.data.detected_zone?.name || detectedZone?.name || null,
        });
      } else {
        setErrorMsg(res.error || 'تعذر إرسال الطلب، يرجى مراجعة البيانات المدخلة.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء إرسال الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  if (successData) {
    const isHome = successData.businessKind === 'HOME_BASED';
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? '#F3F4F6' : theme.background }}>
        <View style={[styles.container, styles.successContainer, { backgroundColor: theme.background }]}>
          <View style={[styles.successIconWrap, { backgroundColor: 'rgba(16, 185, 129, 0.12)' }]}>
            <CheckCircle2 size={46} color="#10B981" strokeWidth={1.8} />
          </View>
          <View style={[styles.kindSuccessPill, { backgroundColor: isHome ? '#F5F3FF' : '#EFF6FF' }]}>
            {isHome ? <Home size={13} color="#6D28D9" /> : <Building2 size={13} color="#1D4ED8" />}
            <Text style={{ fontSize: 12, fontFamily: 'Tajawal_700Bold', color: isHome ? '#6D28D9' : '#1D4ED8' }}>
              {isHome ? 'مشروع منزلي' : 'محل / متجر تجاري'}
            </Text>
          </View>
          <Text style={[styles.successTitle, { color: theme.text }]}>
            تم استلام طلب انضمام «{successData.storeName}»
          </Text>
          <Text style={[styles.successSub, { color: theme.textSecondary }]}>{successData.message}</Text>
          {successData.zoneName ? (
            <View style={[styles.zoneSuccessPill, { backgroundColor: theme.primaryLight }]}>
              <MapPin size={15} color={theme.primary} />
              <Text style={[styles.zoneSuccessText, { color: theme.primary }]}>
                المنطقة المرتبطة: {successData.zoneName}
              </Text>
            </View>
          ) : null}
          <Text style={[styles.successNote, { color: theme.textMuted }]}>
            يمكنك متابعة حالة مراجعة طلبك ودخول لوحة التاجر فور الاعتماد عبر بوابة التاجر على الويب.
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: theme.primary, marginTop: 18, width: '100%' }]}
            onPress={() => Linking.openURL('https://tager-foxshop.169.58.32.179.nip.io').catch(() => {})}
          >
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
              <ExternalLink size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>متابعة الطلب في بوابة التاجر</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.secondaryBtn, { borderColor: theme.borderSubtle, marginTop: 10, width: '100%' }]}
            onPress={() => router.replace('/(tabs)' as any)}
          >
            <Text style={[styles.secondaryBtnText, { color: theme.text }]}>العودة للرئيسية</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const isOutOfZone = zones.length > 0 && !detectingZone && !detectedZone;

  return (
    <SafeAreaView
      edges={['top']}
      style={{ flex: 1, backgroundColor: Platform.OS === 'web' ? '#F3F4F6' : theme.background }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.container, { backgroundColor: theme.background }]}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
          <TouchableOpacity
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/account' as any))}
            style={[styles.backBtn, { backgroundColor: theme.surfaceSecondary }]}
          >
            <ArrowRight size={20} color={theme.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: theme.text }]}>سجّل متجرك أو مشروعك المنزلي</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Stepper */}
        <View style={[styles.stepperBar, { backgroundColor: theme.surfaceSecondary }]}>
          {[
            { num: 1, label: 'بيانات المالك' },
            { num: 2, label: 'توثيق الهوية' },
            { num: 3, label: 'النشاط والموقع' },
          ].map((s, idx) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <React.Fragment key={s.num}>
                <View style={styles.stepItem}>
                  <View
                    style={[
                      styles.stepDot,
                      {
                        backgroundColor: active ? theme.primary : done ? '#10B981' : '#CBD5E1',
                      },
                    ]}
                  >
                    <Text style={styles.stepDotText}>{done ? '✓' : s.num}</Text>
                  </View>
                  <Text
                    style={[
                      styles.stepLabel,
                      { color: active ? theme.primary : done ? '#059669' : theme.textMuted },
                    ]}
                  >
                    {s.label}
                  </Text>
                </View>
                {idx < 2 ? (
                  <View style={[styles.stepLine, { backgroundColor: done ? '#10B981' : '#E2E8F0' }]} />
                ) : null}
              </React.Fragment>
            );
          })}
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {errorMsg ? (
            <View style={styles.errorBanner}>
              <AlertCircle size={18} color="#DC2626" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* STEP 1 */}
          {step === 1 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>بيانات صاحب النشاط وحساب الدخول</Text>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>الاسم الأول *</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                    placeholder="أحمد"
                    placeholderTextColor={theme.textMuted}
                    value={firstName}
                    onChangeText={setFirstName}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>الاسم الأخير *</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                    placeholder="محمود"
                    placeholderTextColor={theme.textMuted}
                    value={lastName}
                    onChangeText={setLastName}
                  />
                </View>
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>اسم المستخدم للدخول لبوابة التاجر *</Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <UserIcon size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text, textAlign: 'left' }]}
                  placeholder="my_store_name"
                  placeholderTextColor={theme.textMuted}
                  autoCapitalize="none"
                  value={username}
                  onChangeText={setUsername}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>رقم الموبايل *</Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <Phone size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text, textAlign: 'left' }]}
                  placeholder="01012345678"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="phone-pad"
                  value={phoneNumber}
                  onChangeText={setPhoneNumber}
                />
              </View>

              <TouchableOpacity
                style={[styles.waToggleRow, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}
                onPress={() => setSameWhatsapp((v) => !v)}
                activeOpacity={0.8}
              >
                <View style={[styles.checkboxBox, sameWhatsapp && { backgroundColor: '#10B981', borderColor: '#10B981' }]}>
                  {sameWhatsapp ? <Text style={{ color: '#FFF', fontSize: 11, fontWeight: '700' }}>✓</Text> : null}
                </View>
                <MessageCircle size={16} color="#059669" />
                <Text style={styles.waToggleText}>رقم الواتساب هو نفس رقم الموبايل</Text>
              </TouchableOpacity>

              {!sameWhatsapp && (
                <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                  <MessageCircle size={17} color="#059669" />
                  <TextInput
                    style={[styles.innerInput, { color: theme.text, textAlign: 'left' }]}
                    placeholder="رقم الواتساب: 01012345678"
                    placeholderTextColor={theme.textMuted}
                    keyboardType="phone-pad"
                    value={whatsappNumber}
                    onChangeText={setWhatsappNumber}
                  />
                </View>
              )}

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>البريد الإلكتروني (اختياري)</Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <Mail size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text, textAlign: 'left' }]}
                  placeholder="owner@store.com"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={email}
                  onChangeText={setEmail}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>كلمة المرور *</Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <Lock size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text }]}
                  placeholder="6 أحرف على الأقل"
                  placeholderTextColor={theme.textMuted}
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>تأكيد كلمة المرور *</Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <Lock size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text }]}
                  placeholder="أعد كتابة كلمة المرور"
                  placeholderTextColor={theme.textMuted}
                  secureTextEntry
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                />
              </View>
            </View>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <View style={styles.section}>
              <View style={styles.privacyInfoBox}>
                <ShieldCheck size={18} color="#2563EB" />
                <Text style={styles.privacyInfoText}>
                  تُحفظ صور وبيانات الهوية بسرية تامة لدى إدارة ناولني فقط للتحقق وحماية العملاء.
                </Text>
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>نوع إثبات الهوية *</Text>
              <View style={styles.modeRow}>
                {[
                  { id: 'NATIONAL_ID' as const, label: 'بطاقة قومي' },
                  { id: 'PASSPORT' as const, label: 'جواز سفر' },
                  { id: 'BIRTH_CERTIFICATE' as const, label: 'شهادة ميلاد' },
                ].map((d) => {
                  const active = idDocType === d.id;
                  return (
                    <TouchableOpacity
                      key={d.id}
                      style={[
                        styles.docTypeBtn,
                        {
                          backgroundColor: active ? theme.primary : theme.surfaceSecondary,
                          borderColor: active ? theme.primary : theme.borderSubtle,
                        },
                      ]}
                      onPress={() => setIdDocType(d.id)}
                    >
                      <Text style={[styles.docTypeText, { color: active ? '#FFFFFF' : theme.text }]}>{d.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                {idDocType === 'PASSPORT' ? 'رقم جواز السفر *' : 'الرقم القومي (14 رقماً) *'}
              </Text>
              <View style={[styles.iconInput, { backgroundColor: theme.surfaceSecondary }]}>
                <CreditCard size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.innerInput, { color: theme.text, textAlign: 'left' }]}
                  placeholder={idDocType === 'PASSPORT' ? 'A12345678' : '29901011234567'}
                  placeholderTextColor={theme.textMuted}
                  value={ownerNationalId}
                  onChangeText={setOwnerNationalId}
                />
              </View>

              <PhotoPickerCard
                label="صورة شخصية واضحة للمالك"
                hint="وجه واضح وإضاءة جيدة"
                required
                media={ownerPersonalPhoto}
                onChange={setOwnerPersonalPhoto}
                theme={theme}
              />

              <PhotoPickerCard
                label={
                  idDocType === 'PASSPORT'
                    ? 'صورة جواز السفر'
                    : idDocType === 'BIRTH_CERTIFICATE'
                    ? 'صورة شهادة الميلاد'
                    : 'صورة البطاقة (الأمام)'
                }
                required
                media={ownerIdFront}
                onChange={setOwnerIdFront}
                theme={theme}
              />

              {idDocType === 'NATIONAL_ID' && (
                <PhotoPickerCard
                  label="صورة البطاقة (الخلف)"
                  required
                  media={ownerIdBack}
                  onChange={setOwnerIdBack}
                  theme={theme}
                />
              )}
            </View>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>نوع النشاط</Text>
              <View style={styles.twoColRow}>
                <TouchableOpacity
                  style={[
                    styles.kindCard,
                    {
                      borderColor: businessKind === 'COMMERCIAL_STORE' ? theme.primary : theme.borderSubtle,
                      backgroundColor: businessKind === 'COMMERCIAL_STORE' ? theme.primaryLight : theme.card,
                    },
                  ]}
                  onPress={() => setBusinessKind('COMMERCIAL_STORE')}
                  activeOpacity={0.85}
                >
                  <Building2 size={20} color={businessKind === 'COMMERCIAL_STORE' ? theme.primary : theme.textMuted} />
                  <Text style={[styles.kindTitle, { color: theme.text }]}>محل تجاري</Text>
                  <Text style={[styles.kindSub, { color: theme.textSecondary }]}>صورة واجهة المحل</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.kindCard,
                    {
                      borderColor: businessKind === 'HOME_BASED' ? '#7C3AED' : theme.borderSubtle,
                      backgroundColor: businessKind === 'HOME_BASED' ? '#F5F3FF' : theme.card,
                    },
                  ]}
                  onPress={() => setBusinessKind('HOME_BASED')}
                  activeOpacity={0.85}
                >
                  <Home size={20} color={businessKind === 'HOME_BASED' ? '#6D28D9' : theme.textMuted} />
                  <Text style={[styles.kindTitle, { color: theme.text }]}>مشروع منزلي</Text>
                  <Text style={[styles.kindSub, { color: theme.textSecondary }]}>بدون سجل تجاري</Text>
                </TouchableOpacity>
              </View>

              {businessKind === 'HOME_BASED' && (
                <View style={styles.homePrivacyBanner}>
                  <ShieldCheck size={16} color="#6D28D9" />
                  <Text style={styles.homePrivacyText}>
                    خصوصيتك مضمونة: يظهر للعملاء اسم المنطقة وشارة «مشروع منزلي» فقط، ولا يظهر عنوان منزلك الدقيق إلا للكابتن والإدارة.
                  </Text>
                </View>
              )}

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>اسم المتجر / المشروع *</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                placeholder={businessKind === 'HOME_BASED' ? 'مطبخ أم يوسف للبيتي' : 'سوبرماركت النور'}
                placeholderTextColor={theme.textMuted}
                value={storeName}
                onChangeText={setStoreName}
              />

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>القسم / القطاع *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                {sectors.map((sec) => {
                  const active = selectedSectorCode === sec.code;
                  return (
                    <TouchableOpacity
                      key={sec.id}
                      style={[
                        styles.pillChip,
                        { backgroundColor: active ? theme.primary : theme.surfaceSecondary },
                      ]}
                      onPress={() => {
                        setSelectedSectorCode(sec.code);
                        setSelectedSectorId(sec.id);
                      }}
                    >
                      <Text style={[styles.pillChipText, { color: active ? '#FFF' : theme.text }]}>{sec.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>نظام التوصيل</Text>
              <View style={styles.modeRow}>
                <TouchableOpacity
                  style={[
                    styles.modeCard,
                    {
                      backgroundColor: deliveryMode === 'PLATFORM_MANAGED' ? theme.primaryLight : theme.surfaceSecondary,
                      borderColor: deliveryMode === 'PLATFORM_MANAGED' ? theme.primary : 'transparent',
                      borderWidth: 1.5,
                    },
                  ]}
                  onPress={() => setDeliveryMode('PLATFORM_MANAGED')}
                >
                  <Bike size={16} color={deliveryMode === 'PLATFORM_MANAGED' ? theme.primary : theme.textMuted} />
                  <Text style={[styles.modeText, { color: deliveryMode === 'PLATFORM_MANAGED' ? theme.primary : theme.text }]}>
                    أسطول ناولني
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modeCard,
                    {
                      backgroundColor: deliveryMode === 'STORE_OWN_FLEET' ? theme.primaryLight : theme.surfaceSecondary,
                      borderColor: deliveryMode === 'STORE_OWN_FLEET' ? theme.primary : 'transparent',
                      borderWidth: 1.5,
                    },
                  ]}
                  onPress={() => setDeliveryMode('STORE_OWN_FLEET')}
                >
                  <Truck size={16} color={deliveryMode === 'STORE_OWN_FLEET' ? theme.primary : theme.textMuted} />
                  <Text style={[styles.modeText, { color: deliveryMode === 'STORE_OWN_FLEET' ? theme.primary : theme.text }]}>
                    طيارين المتجر
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Map & Zone */}
              <View style={styles.sectionHeadRow}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>موقع النشاط على الخريطة *</Text>
                {Platform.OS === 'web' && (
                  <TouchableOpacity style={styles.gpsBtn} onPress={handleUseMyLocation}>
                    <Crosshair size={14} color={theme.primary} />
                    <Text style={[styles.gpsBtnText, { color: theme.primary }]}>موقعي الحالي</Text>
                  </TouchableOpacity>
                )}
              </View>

              {Platform.OS === 'web' ? (
                <View style={styles.mapFrame}>
                  <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
                  <View style={styles.centerPinOverlay} pointerEvents="none">
                    <CreativeLocationPin />
                  </View>
                </View>
              ) : (
                <View style={[styles.mobileCoordsBox, { backgroundColor: theme.surfaceSecondary }]}>
                  <MapPin size={18} color={theme.primary} />
                  <Text style={[styles.mobileCoordsText, { color: theme.text }]}>
                    الإحداثيات: {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
                  </Text>
                </View>
              )}

              {zones.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                  {zones.map((z) => {
                    const active = (selectedZoneId || detectedZone?.id) === z.id;
                    return (
                      <TouchableOpacity
                        key={z.id}
                        style={[
                          styles.pillChip,
                          { backgroundColor: active ? '#10B981' : theme.surfaceSecondary },
                        ]}
                        onPress={() => handleSelectZoneFromList(z)}
                      >
                        <MapPin size={12} color={active ? '#FFF' : theme.textMuted} />
                        <Text style={[styles.pillChipText, { color: active ? '#FFF' : theme.text }]}>{z.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <View
                style={[
                  styles.detectedZoneBox,
                  { backgroundColor: detectedZone ? '#ECFDF5' : '#FEF2F2' },
                ]}
              >
                <View style={styles.detectedZoneRow}>
                  {detectingZone ? (
                    <ActivityIndicator size="small" color={theme.primary} />
                  ) : detectedZone ? (
                    <CheckCircle2 size={16} color="#10B981" />
                  ) : (
                    <AlertCircle size={16} color="#DC2626" />
                  )}
                  <Text style={[styles.detectedZoneText, { color: detectedZone ? '#065F46' : '#991B1B' }]}>
                    {detectingZone
                      ? 'جاري التحقق من التغطية...'
                      : detectedZone
                      ? `المنطقة مغطاة: ${detectedZone.name} (${detectedZone.city})`
                      : 'الموقع خارج نطاق التغطية الحالي — حرّك الدبوس داخل منطقة مرسومة'}
                  </Text>
                </View>
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>العنوان النصي التفصيلي *</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                placeholder="الحي / الشارع / العقار / علامة مميزة"
                placeholderTextColor={theme.textMuted}
                value={addressText}
                onChangeText={setAddressText}
              />

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>حساب InstaPay أو المحفظة (اختياري)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                placeholder="name@instapay أو رقم المحفظة"
                placeholderTextColor={theme.textMuted}
                value={payoutBankDetails}
                onChangeText={setPayoutBankDetails}
              />

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>نبذة قصيرة عن منتجاتك (اختياري)</Text>
              <TextInput
                style={[styles.input, { height: 74, paddingTop: 10, backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                placeholder="أكلات بيتي / مشويات / حلويات / بقالة..."
                placeholderTextColor={theme.textMuted}
                multiline
                value={description}
                onChangeText={setDescription}
              />

              {/* Conditional KYC Photos */}
              <Text style={[styles.sectionTitle, { color: theme.text, marginTop: 8 }]}>
                {businessKind === 'COMMERCIAL_STORE' ? 'صور المحل والمستندات التجارية' : 'صور عينات المنتجات ومكان العمل'}
              </Text>

              {businessKind === 'COMMERCIAL_STORE' ? (
                <>
                  <PhotoPickerCard
                    label="صورة واجهة المحل واللافتة"
                    required
                    media={storefrontPhoto}
                    onChange={setStorefrontPhoto}
                    theme={theme}
                  />
                  <PhotoPickerCard
                    label="صورة المحل من الداخل"
                    media={interiorPhoto}
                    onChange={setInteriorPhoto}
                    theme={theme}
                  />
                  <PhotoPickerCard
                    label="صورة السجل التجاري"
                    media={commercialRegisterPhoto}
                    onChange={setCommercialRegisterPhoto}
                    theme={theme}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                    placeholder="رقم السجل التجاري (اختياري)"
                    placeholderTextColor={theme.textMuted}
                    value={commercialRegister}
                    onChangeText={setCommercialRegister}
                  />
                  <PhotoPickerCard
                    label="صورة البطاقة الضريبية"
                    media={taxCardPhoto}
                    onChange={setTaxCardPhoto}
                    theme={theme}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.surfaceSecondary, color: theme.text }]}
                    placeholder="الرقم الضريبي (اختياري)"
                    placeholderTextColor={theme.textMuted}
                    value={taxNumber}
                    onChangeText={setTaxNumber}
                  />
                </>
              ) : (
                <>
                  <PhotoPickerCard
                    label="صورة عينة منتجات (1)"
                    hint="أوضح صورة لمنتج من عملك المنزلي"
                    required
                    media={productSample1}
                    onChange={setProductSample1}
                    theme={theme}
                  />
                  <PhotoPickerCard
                    label="صورة عينة منتجات (2)"
                    media={productSample2}
                    onChange={setProductSample2}
                    theme={theme}
                  />
                  <PhotoPickerCard
                    label="صورة مكان التحضير / المطبخ / الورشة"
                    media={interiorPhoto}
                    onChange={setInteriorPhoto}
                    theme={theme}
                  />
                </>
              )}

              <PhotoPickerCard
                label="شعار / لوجو المتجر أو المشروع"
                media={logoMedia}
                onChange={setLogoMedia}
                theme={theme}
              />
            </View>
          )}

          {/* Nav Buttons */}
          <View style={styles.navRow}>
            {step > 1 ? (
              <TouchableOpacity
                style={[styles.secondaryBtn, { borderColor: theme.borderSubtle, flex: 0.42 }]}
                onPress={() => {
                  setErrorMsg(null);
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
              >
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                  <ArrowRight size={16} color={theme.text} />
                  <Text style={[styles.secondaryBtnText, { color: theme.text }]}>السابق</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            {step < 3 ? (
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.primary, flex: 1, marginTop: 0 }]}
                onPress={handleNext}
              >
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.primaryBtnText}>التالي</Text>
                  <ArrowLeft size={16} color="#FFFFFF" />
                </View>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor: isOutOfZone ? '#9CA3AF' : '#059669',
                    flex: 1,
                    marginTop: 0,
                    opacity: submitting ? 0.7 : 1,
                  },
                ]}
                onPress={handleSubmit}
                disabled={submitting || isOutOfZone}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {isOutOfZone ? 'اختر موقعاً داخل التغطية' : 'إرسال طلب الانضمام'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', maxWidth: 800, alignSelf: 'center' },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 15, fontFamily: 'Tajawal_700Bold' },
  stepperBar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 8,
  },
  stepItem: { flexDirection: 'row-reverse', alignItems: 'center', gap: 6 },
  stepDot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepDotText: { color: '#FFFFFF', fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  stepLabel: { fontSize: 11, fontFamily: 'Tajawal_700Bold' },
  stepLine: { flex: 1, height: 2, borderRadius: 1 },
  scrollContent: { padding: 16, paddingBottom: 48, gap: 16 },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { flex: 1, fontSize: 12, fontFamily: 'Tajawal_700Bold', color: '#B91C1C', textAlign: 'right' },
  section: { gap: 10 },
  sectionHeadRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  sectionTitle: { fontSize: 15, fontFamily: 'Tajawal_700Bold', textAlign: 'right' },
  inputLabel: { fontSize: 12, fontFamily: 'Tajawal_700Bold', textAlign: 'right' },
  optionalTag: { fontSize: 10, fontFamily: 'Tajawal_500Medium' },
  input: { height: 46, borderRadius: 14, paddingHorizontal: 14, fontSize: 13, fontFamily: 'Tajawal_500Medium', textAlign: 'right' },
  iconInput: { height: 46, borderRadius: 14, paddingHorizontal: 14, flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  innerInput: { flex: 1, fontSize: 13, fontFamily: 'Tajawal_500Medium', textAlign: 'right' },
  twoColRow: { flexDirection: 'row-reverse', gap: 10 },
  waToggleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waToggleText: { fontSize: 12, fontFamily: 'Tajawal_700Bold', color: '#065F46' },
  privacyInfoBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 12,
    borderRadius: 14,
  },
  privacyInfoText: { flex: 1, fontSize: 11, fontFamily: 'Tajawal_700Bold', color: '#1E3A8A', textAlign: 'right', lineHeight: 17 },
  docTypeBtn: { flex: 1, paddingVertical: 11, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  docTypeText: { fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  photoField: { gap: 6 },
  photoLabelRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' },
  photoPlaceholderBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoIconCircle: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  photoPlaceholderTitle: { fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  photoPlaceholderHint: { fontSize: 10, fontFamily: 'Tajawal_400Regular' },
  photoPreviewBox: { borderWidth: 2, borderRadius: 16, overflow: 'hidden', height: 148, position: 'relative' },
  photoPreviewImg: { width: '100%', height: '100%' },
  photoPreviewActions: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    gap: 8,
  },
  photoActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.8)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  photoActionText: { color: '#FFFFFF', fontSize: 11, fontFamily: 'Tajawal_700Bold' },
  kindCard: {
    flex: 1,
    borderWidth: 2,
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  kindTitle: { fontSize: 13, fontFamily: 'Tajawal_700Bold', marginTop: 2 },
  kindSub: { fontSize: 10, fontFamily: 'Tajawal_500Medium' },
  homePrivacyBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    padding: 11,
    borderRadius: 14,
  },
  homePrivacyText: { flex: 1, fontSize: 11, fontFamily: 'Tajawal_700Bold', color: '#5B21B6', textAlign: 'right', lineHeight: 16 },
  chipsRow: { flexDirection: 'row-reverse', gap: 8, paddingVertical: 2 },
  pillChip: { flexDirection: 'row-reverse', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 20 },
  pillChipText: { fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  modeRow: { flexDirection: 'row-reverse', gap: 8 },
  modeCard: { flex: 1, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14 },
  modeText: { fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  gpsBtn: { flexDirection: 'row-reverse', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8 },
  gpsBtnText: { fontSize: 12, fontFamily: 'Tajawal_700Bold' },
  mapFrame: { height: 220, width: '100%', borderRadius: 18, overflow: 'hidden', position: 'relative', backgroundColor: '#E5E7EB' },
  centerPinOverlay: { position: 'absolute', top: '50%', left: '50%', marginLeft: -22, marginTop: -44, zIndex: 400 },
  mobileCoordsBox: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8, padding: 14, borderRadius: 14 },
  mobileCoordsText: { fontSize: 13, fontFamily: 'Tajawal_500Medium' },
  detectedZoneBox: { borderRadius: 14, padding: 11 },
  detectedZoneRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8 },
  detectedZoneText: { flex: 1, fontSize: 12, fontFamily: 'Tajawal_700Bold', textAlign: 'right' },
  navRow: { flexDirection: 'row-reverse', gap: 10, marginTop: 8 },
  primaryBtn: { height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontFamily: 'Tajawal_700Bold' },
  secondaryBtn: { height: 48, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  successContainer: { justifyContent: 'center', alignItems: 'center', padding: 28 },
  successIconWrap: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  kindSuccessPill: { flexDirection: 'row-reverse', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, marginBottom: 10 },
  successTitle: { fontSize: 18, fontFamily: 'Tajawal_700Bold', textAlign: 'center', marginBottom: 8 },
  successSub: { fontSize: 13, fontFamily: 'Tajawal_400Regular', textAlign: 'center', lineHeight: 21 },
  zoneSuccessPill: { flexDirection: 'row-reverse', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, marginTop: 14 },
  zoneSuccessText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  successNote: { fontSize: 12, fontFamily: 'Tajawal_400Regular', textAlign: 'center', marginTop: 14, lineHeight: 19 },
});
