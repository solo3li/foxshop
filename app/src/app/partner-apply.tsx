import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Store,
  Home,
  MapPin,
  CheckCircle2,
  Bike,
  Truck,
  MessageCircle,
  CreditCard,
  FileBadge,
  BookOpen,
  AlertCircle,
  Camera,
  Trash2,
  ExternalLink,
  UserCheck,
  Edit3,
  ChevronLeft,
} from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { useAuthStore } from '../store/authStore';
import { useUsernameAvailability } from '../hooks/useUsernameAvailability';
import { api } from '../services/api';
import {
  restaurantService,
  type BackendStoreSector,
  type BackendDeliveryZone,
} from '../services/restaurantService';
import {
  pickImageCrossPlatform,
  appendMediaToFormData,
  type PickedMedia,
} from '../utils/mediaPicker';
import { AuthStepShell } from '../components/auth/AuthStepShell';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../components/auth/AnimatedAuthFields';
import { LocationPickerModal } from '../components/LocationPickerModal';
import {
  formatEgyptianPhoneInput,
  getPasswordRules,
  getUsernameRules,
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateNewPassword,
  validatePersonName,
  validateUsername,
} from '../utils/authValidation';

const FALLBACK_SECTORS: BackendStoreSector[] = [
  { id: 'RESTAURANT', code: 'RESTAURANT', name: 'مطاعم ومأكولات', short_title: 'مطاعم', sort_order: 1, is_active: true },
  { id: 'SUPERMARKET', code: 'SUPERMARKET', name: 'سوبرماركت وبقالة', short_title: 'سوبرماركت', sort_order: 2, is_active: true },
  { id: 'PHARMACY', code: 'PHARMACY', name: 'صيدليات وعناية', short_title: 'صيدليات', sort_order: 3, is_active: true },
  { id: 'BUTCHERY_VEG', code: 'BUTCHERY_VEG', name: 'لحوم وخضار طازجة', short_title: 'لحوم وخضار', sort_order: 4, is_active: true },
  { id: 'FLOWERS_GIFTS', code: 'FLOWERS_GIFTS', name: 'زهور وهدايا', short_title: 'زهور وهدايا', sort_order: 5, is_active: true },
  { id: 'GENERAL_RETAIL', code: 'GENERAL_RETAIL', name: 'متاجر وتجزئة عامة', short_title: 'تجزئة عامة', sort_order: 6, is_active: true },
];

type StepNum = 1 | 2 | 3 | 4 | 5;
type IdDocType = 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';

const DOC_OPTIONS: Array<{ key: IdDocType; label: string; icon: React.ElementType }> = [
  { key: 'NATIONAL_ID', label: 'بطاقة قومية', icon: CreditCard },
  { key: 'PASSPORT', label: 'جواز سفر', icon: BookOpen },
  { key: 'BIRTH_CERTIFICATE', label: 'شهادة ميلاد', icon: FileBadge },
];

function validatePartnerNationalId(raw: string, docType: IdDocType): string | null {
  const clean = normalizeDigits(raw).replace(/\s+/g, '').trim();
  if (!clean) {
    return docType === 'PASSPORT' ? 'رقم جواز السفر مطلوب' : 'الرقم القومي مطلوب (14 رقماً)';
  }
  if (docType === 'PASSPORT') {
    return /^[a-zA-Z0-9]{6,20}$/.test(clean) ? null : 'رقم جواز السفر يجب أن يكون بين 6 و 20 حرفاً أو رقماً';
  }
  if (docType === 'BIRTH_CERTIFICATE') {
    return /^[23]\d{13}$/.test(clean) || clean.length >= 6
      ? null
      : 'أدخل الرقم القومي في شهادة الميلاد (14 رقماً) أو رقم القيد';
  }
  return /^[23]\d{13}$/.test(clean) ? null : 'الرقم القومي يجب أن يتكون من 14 رقماً يبدأ بـ 2 أو 3';
}

interface PhotoCardProps {
  label: string;
  required?: boolean;
  hint?: string;
  media: PickedMedia | null;
  error?: string | null;
  onChange: (media: PickedMedia | null) => void;
}

const PhotoUploadCard: React.FC<PhotoCardProps> = ({ label, required, hint, media, error, onChange }) => {
  const theme = useTheme();
  const handlePick = async () => {
    const picked = await pickImageCrossPlatform();
    if (picked) onChange(picked);
  };

  return (
    <View style={styles.photoField}>
      <View style={styles.photoHeader}>
        <Text style={[styles.photoLabel, { color: error ? theme.error : theme.text }]}>
          {label}
          {required ? <Text style={{ color: theme.primary }}> *</Text> : null}
        </Text>
        {!required ? <Text style={[styles.optionalTag, { color: theme.textMuted }]}>اختياري</Text> : null}
      </View>

      {media ? (
        <View style={[styles.photoPreview, { borderColor: theme.success }]}>
          <Image source={{ uri: media.uri }} style={styles.photoPreviewImg} resizeMode="cover" />
          <View style={styles.photoPreviewBar}>
            <TouchableOpacity onPress={handlePick} style={styles.photoBarBtn}>
              <Camera size={13} color="#FFFFFF" />
              <Text style={styles.photoBarBtnText}>تغيير</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => onChange(null)} style={[styles.photoBarBtn, { backgroundColor: theme.error }]}>
              <Trash2 size={13} color="#FFFFFF" />
              <Text style={styles.photoBarBtnText}>حذف</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity
          onPress={handlePick}
          activeOpacity={0.8}
          style={[
            styles.photoDrop,
            {
              backgroundColor: error ? theme.errorLight : theme.surface,
              borderColor: error ? theme.error : '#D8DDE6',
            },
          ]}
        >
          <View style={[styles.photoDropIcon, { backgroundColor: theme.primaryLight }]}>
            <Camera size={18} color={theme.primary} />
          </View>
          <View style={styles.photoDropTexts}>
            <Text style={[styles.photoDropTitle, { color: theme.text }]}>اضغط لرفع الصورة</Text>
            {hint ? <Text style={[styles.photoDropHint, { color: theme.textMuted }]}>{hint}</Text> : null}
          </View>
        </TouchableOpacity>
      )}
      {error ? <Text style={[styles.photoError, { color: theme.error }]}>{error}</Text> : null}
    </View>
  );
};

export default function PartnerApplyScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { user, isAuthenticated } = useAuthStore();

  const [step, setStep] = useState<StepNum>(1);
  const [stepDir, setStepDir] = useState<'forward' | 'back'>('forward');
  const [shakeKey, setShakeKey] = useState(0);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [stepSubmitted, setStepSubmitted] = useState<Record<number, boolean>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Dynamic metadata
  const [sectors, setSectors] = useState<BackendStoreSector[]>(FALLBACK_SECTORS);
  const [zones, setZones] = useState<BackendDeliveryZone[]>([]);

  // Step 1: Partnership Kind & Store Basics
  const [businessKind, setBusinessKind] = useState<'COMMERCIAL_STORE' | 'HOME_BASED'>('COMMERCIAL_STORE');
  const [selectedSectorCode, setSelectedSectorCode] = useState('RESTAURANT');
  const [selectedSectorId, setSelectedSectorId] = useState<string | undefined>(undefined);
  const [storeName, setStoreName] = useState('');
  const [description, setDescription] = useState('');
  const [logoMedia, setLogoMedia] = useState<PickedMedia | null>(null);

  // Step 2: Owner & Account (smart link when authenticated)
  const [linkCurrentAccount, setLinkCurrentAccount] = useState(Boolean(isAuthenticated));
  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [phoneNumber, setPhoneNumber] = useState(
    user?.phone_number ? formatEgyptianPhoneInput(user.phone_number) : ''
  );
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Step 3: Owner KYC
  const [idDocType, setIdDocType] = useState<IdDocType>('NATIONAL_ID');
  const [ownerNationalId, setOwnerNationalId] = useState('');
  const [ownerPersonalPhoto, setOwnerPersonalPhoto] = useState<PickedMedia | null>(null);
  const [ownerIdFront, setOwnerIdFront] = useState<PickedMedia | null>(null);
  const [ownerIdBack, setOwnerIdBack] = useState<PickedMedia | null>(null);

  // Step 4: Location, Delivery Mode, Payout & Conditional Media
  const [addressText, setAddressText] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [detectedZone, setDetectedZone] = useState<BackendDeliveryZone | null>(null);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [mapInitialCoords, setMapInitialCoords] = useState<{ latitude: number; longitude: number } | undefined>(undefined);
  const [deliveryMode, setDeliveryMode] = useState<'PLATFORM_MANAGED' | 'STORE_OWN_FLEET'>('PLATFORM_MANAGED');
  const [payoutBankDetails, setPayoutBankDetails] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [storefrontPhoto, setStorefrontPhoto] = useState<PickedMedia | null>(null);
  const [interiorPhoto, setInteriorPhoto] = useState<PickedMedia | null>(null);
  const [commercialRegisterPhoto, setCommercialRegisterPhoto] = useState<PickedMedia | null>(null);
  const [taxCardPhoto, setTaxCardPhoto] = useState<PickedMedia | null>(null);
  const [productSample1, setProductSample1] = useState<PickedMedia | null>(null);
  const [productSample2, setProductSample2] = useState<PickedMedia | null>(null);

  // Success confirmation
  const [successData, setSuccessData] = useState<{
    storeName: string;
    businessKind: 'COMMERCIAL_STORE' | 'HOME_BASED';
    zoneName: string | null;
    linkedToAccount: boolean;
  } | null>(null);

  const lastNameRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const usernameRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  useEffect(() => {
    setLinkCurrentAccount(Boolean(isAuthenticated));
    if (user) {
      if (!firstName && user.first_name) setFirstName(user.first_name);
      if (!lastName && user.last_name) setLastName(user.last_name);
      if (!phoneNumber && user.phone_number) setPhoneNumber(formatEgyptianPhoneInput(user.phone_number));
      if (!email && user.email) setEmail(user.email);
    }
  }, [isAuthenticated, user?.id]);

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

    api
      .get<{ zones?: BackendDeliveryZone[] }>('/api/v1/customer/zones/')
      .then((res) => {
        setZones((res.data?.zones || []).filter((z) => z.is_active !== false));
      })
      .catch(() => {});
  }, []);

  const markTouched = (k: string) => setTouched((p) => ({ ...p, [k]: true }));
  const effectiveLinked = Boolean(isAuthenticated && linkCurrentAccount);
  const effectiveWhatsapp = sameWhatsapp ? phoneNumber : whatsappNumber;

  // Step 1 validation
  const s1Sub = Boolean(stepSubmitted[1]);
  const storeNameErr = (touched.storeName || s1Sub) && storeName.trim().length < 2 ? 'يرجى إدخال اسم المتجر أو المشروع (حرفان على الأقل)' : null;
  const isStep1Ready = storeName.trim().length >= 2;

  // Step 2 validation
  const s2Sub = Boolean(stepSubmitted[2]);
  const firstNameErr = (touched.firstName || s2Sub) ? validatePersonName(firstName, 'الاسم الأول', true) : null;
  const lastNameErr = (touched.lastName || s2Sub) ? validatePersonName(lastName, 'الاسم الأخير', false) : null;
  const phoneErr = (touched.phoneNumber || s2Sub) ? validateEgyptianPhone(phoneNumber) : null;
  const waErr = !sameWhatsapp && (touched.whatsappNumber || s2Sub) ? validateEgyptianPhone(whatsappNumber) : null;

  const isUsernameLocallyValid = !validateUsername(username);
  const usernameAvailability = useUsernameAvailability(username, !effectiveLinked && isUsernameLocallyValid);
  const usernameErr = !effectiveLinked && (touched.username || s2Sub) ? validateUsername(username) : null;
  const passwordErr = !effectiveLinked && (touched.password || s2Sub) ? validateNewPassword(password) : null;
  const isConfirmMatch = Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword);
  const confirmErr = !effectiveLinked
    ? ((touched.confirmPassword || s2Sub) ? validateConfirmPassword(password, confirmPassword) : null) ||
      (confirmPassword.length >= password.length && confirmPassword.length > 0 && password !== confirmPassword
        ? 'كلمتا المرور غير متطابقتين'
        : null)
    : null;

  const isStep2Ready =
    !validatePersonName(firstName, 'الاسم الأول', true) &&
    !validatePersonName(lastName, 'الاسم الأخير', false) &&
    !validateEgyptianPhone(phoneNumber) &&
    (sameWhatsapp || !validateEgyptianPhone(whatsappNumber)) &&
    (effectiveLinked ||
      (isUsernameLocallyValid &&
        usernameAvailability !== 'taken' &&
        !validateNewPassword(password) &&
        isConfirmMatch));

  // Step 3 validation
  const s3Sub = Boolean(stepSubmitted[3]);
  const nidErr = (touched.ownerNationalId || s3Sub) ? validatePartnerNationalId(ownerNationalId, idDocType) : null;
  const personalPhotoErr = s3Sub && !ownerPersonalPhoto ? 'الصورة الشخصية للمالك مطلوبة' : null;
  const idFrontErr = s3Sub && !ownerIdFront ? 'صورة وجه المستند مطلوبة' : null;
  const idBackErr = s3Sub && idDocType === 'NATIONAL_ID' && !ownerIdBack ? 'صورة ظهر البطاقة القومية مطلوبة' : null;
  const isStep3Ready =
    !validatePartnerNationalId(ownerNationalId, idDocType) &&
    Boolean(ownerPersonalPhoto) &&
    Boolean(ownerIdFront) &&
    (idDocType !== 'NATIONAL_ID' || Boolean(ownerIdBack));

  // Step 4 validation
  const s4Sub = Boolean(stepSubmitted[4]);
  const locationErr = s4Sub && !coords ? 'يرجى تحديد موقع المتجر على الخريطة داخل منطقة التوصيل' : null;
  const addressErr = (touched.addressText || s4Sub) && addressText.trim().length < 4 ? 'يرجى كتابة العنوان التفصيلي للمتجر' : null;
  const storefrontErr = s4Sub && businessKind === 'COMMERCIAL_STORE' && !storefrontPhoto ? 'صورة واجهة المتجر مطلوبة' : null;
  const sample1Err = s4Sub && businessKind === 'HOME_BASED' && !productSample1 ? 'يرجى رفع صورة واحدة على الأقل لعينة منتجاتك' : null;
  const isStep4Ready =
    Boolean(coords) &&
    addressText.trim().length >= 4 &&
    (businessKind === 'COMMERCIAL_STORE' ? Boolean(storefrontPhoto) : Boolean(productSample1));

  const goTo = (next: StepNum, dir: 'forward' | 'back') => {
    setServerError(null);
    setStepDir(dir);
    setStep(next);
  };

  const handleNext = () => {
    setServerError(null);
    setStepSubmitted((p) => ({ ...p, [step]: true }));
    if (step === 1) {
      if (!isStep1Ready) return setShakeKey((k) => k + 1);
      return goTo(2, 'forward');
    }
    if (step === 2) {
      if (!isStep2Ready) return setShakeKey((k) => k + 1);
      return goTo(3, 'forward');
    }
    if (step === 3) {
      if (!isStep3Ready) return setShakeKey((k) => k + 1);
      return goTo(4, 'forward');
    }
    if (step === 4) {
      if (!isStep4Ready) return setShakeKey((k) => k + 1);
      return goTo(5, 'forward');
    }
  };

  const handleBack = () => {
    setServerError(null);
    if (step > 1) return goTo((step - 1) as StepNum, 'back');
    if (router.canGoBack()) router.back();
    else router.replace('/stores' as any);
  };

  const handleMapPicked = async (savedAddress: any) => {
    setShowMapPicker(false);
    const lat = Number(savedAddress?.latitude);
    const lng = Number(savedAddress?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setCoords({ latitude: lat, longitude: lng });
    if (savedAddress?.street && !addressText.trim()) {
      setAddressText(savedAddress.street);
    }
    try {
      const det = await restaurantService.detectZone(lat, lng);
      if (det.data?.matched_zone) setDetectedZone(det.data.matched_zone);
    } catch {}
  };

  const handleSubmit = async () => {
    if (submitting || !coords) return;
    setSubmitting(true);
    setServerError(null);

    try {
      const fd = new FormData();
      fd.append('link_current_account', effectiveLinked ? 'true' : 'false');
      if (!effectiveLinked) {
        fd.append('username', normalizeDigits(username).trim());
        fd.append('password', password);
      }
      fd.append('first_name', firstName.trim());
      fd.append('last_name', lastName.trim());
      fd.append('phone_number', normalizeEgyptianPhone(phoneNumber) || normalizeDigits(phoneNumber).replace(/\s+/g, ''));
      fd.append('whatsapp_number', normalizeEgyptianPhone(effectiveWhatsapp) || normalizeDigits(effectiveWhatsapp).replace(/\s+/g, ''));
      if (email.trim()) fd.append('email', email.trim());

      const cleanNid = normalizeDigits(ownerNationalId).replace(/\s+/g, '').trim();
      fd.append('owner_national_id', idDocType === 'PASSPORT' ? cleanNid.toUpperCase() : cleanNid);
      fd.append('owner_id_document_type', idDocType);
      if (ownerPersonalPhoto) await appendMediaToFormData(fd, 'owner_personal_photo', ownerPersonalPhoto);
      if (ownerIdFront) await appendMediaToFormData(fd, 'owner_id_document_front', ownerIdFront);
      if (idDocType === 'NATIONAL_ID' && ownerIdBack) {
        await appendMediaToFormData(fd, 'owner_id_document_back', ownerIdBack);
      }

      fd.append('business_kind', businessKind);
      fd.append('store_name', storeName.trim());
      fd.append('store_type', selectedSectorCode);
      if (selectedSectorId && !FALLBACK_SECTORS.some((f) => f.id === selectedSectorId)) {
        fd.append('sector_id', selectedSectorId);
      }
      if (description.trim()) fd.append('description', description.trim());
      if (logoMedia) await appendMediaToFormData(fd, 'logo', logoMedia);
      fd.append('address_text', addressText.trim());
      fd.append('latitude', coords.latitude.toFixed(6));
      fd.append('longitude', coords.longitude.toFixed(6));
      if (detectedZone?.id) fd.append('delivery_zone_id', detectedZone.id);
      fd.append('delivery_mode', deliveryMode);
      if (payoutBankDetails.trim()) fd.append('payout_bank_details', payoutBankDetails.trim());

      if (businessKind === 'COMMERCIAL_STORE') {
        if (commercialRegister.trim()) fd.append('commercial_register', commercialRegister.trim());
        if (taxNumber.trim()) fd.append('tax_number', taxNumber.trim());
        if (storefrontPhoto) await appendMediaToFormData(fd, 'storefront_photo', storefrontPhoto);
        if (interiorPhoto) await appendMediaToFormData(fd, 'interior_photo', interiorPhoto);
        if (commercialRegisterPhoto) await appendMediaToFormData(fd, 'commercial_register_photo', commercialRegisterPhoto);
        if (taxCardPhoto) await appendMediaToFormData(fd, 'tax_card_photo', taxCardPhoto);
      } else {
        if (productSample1) await appendMediaToFormData(fd, 'product_sample_photo_1', productSample1);
        if (productSample2) await appendMediaToFormData(fd, 'product_sample_photo_2', productSample2);
      }

      const res = await api.post<any>('/api/v1/auth/partner-register/', fd);
      if (res.data) {
        setSuccessData({
          storeName: res.data.store_name || storeName.trim(),
          businessKind,
          zoneName: res.data.zone_name || detectedZone?.name || null,
          linkedToAccount: effectiveLinked,
        });
      } else {
        setServerError(res.error || 'تعذر إرسال الطلب، يرجى مراجعة البيانات والمحاولة مجدداً.');
      }
    } catch {
      setServerError('حدث خطأ أثناء الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  // Celebratory Confirmation View
  if (successData) {
    return (
      <AuthStepShell
        step={5}
        totalSteps={5}
        title="تم استلام طلب الشراكة بنجاح!"
        subtitle="فريق مراجعة الشركاء في ناولني يراجع مستنداتك الآن وسيصلك إشعار فور التفعيل."
        onBack={() => router.replace('/stores' as any)}
        footer={
          <>
            <AnimatedSubmitButton
              title={successData.linkedToAccount ? 'متابعة حالة المتجر في متاجري' : 'العودة إلى الرئيسية'}
              onPress={() => router.replace((successData.linkedToAccount ? '/stores' : '/(tabs)') as any)}
            />
            <TouchableOpacity
              onPress={() => void Linking.openURL('https://tager-nawlny.169.58.32.179.nip.io/')}
              style={[styles.secondaryAction, { borderColor: theme.borderSubtle, backgroundColor: theme.surface }]}
            >
              <Text style={[styles.secondaryActionText, { color: theme.text }]}>فتح بوابة التاجر</Text>
              <ExternalLink size={15} color={theme.primary} />
            </TouchableOpacity>
          </>
        }
      >
        <View style={[styles.successCard, { backgroundColor: theme.successLight, borderColor: `${theme.success}40` }]}>
          <CheckCircle2 size={34} color={theme.success} />
          <Text style={[styles.successStoreName, { color: theme.text }]}>{successData.storeName}</Text>
          <Text style={[styles.successMeta, { color: theme.textSecondary }]}>
            {successData.businessKind === 'HOME_BASED' ? 'مشروع منزلي' : 'متجر تجاري'}
            {successData.zoneName ? ` · نطاق ${successData.zoneName}` : ''}
          </Text>
          <View style={[styles.pendingPill, { backgroundColor: theme.card }]}>
            <Text style={[styles.pendingPillText, { color: theme.warning }]}>الحالة: قيد المراجعة والتدقيق</Text>
          </View>
        </View>
      </AuthStepShell>
    );
  }

  const STEP_HEADERS: Record<StepNum, { title: string; subtitle: string; cta: string }> = {
    1: {
      title: 'اختر نوع نشاطك التجاري',
      subtitle: 'حدّد هل تنضم كمتجر تجاري أم مشروع منزلي وأدخل اسم النشاط.',
      cta: 'التالي: بيانات المالك',
    },
    2: {
      title: effectiveLinked ? 'تأكيد بيانات المالك' : 'بيانات المالك وحساب التاجر',
      subtitle: effectiveLinked
        ? 'سنربط المتجر بحسابك الحالي مباشرة — أكّد بيانات التواصل فقط.'
        : 'أدخل بياناتك وأنشئ اسم مستخدم وكلمة مرور للدخول إلى بوابة التاجر.',
      cta: 'التالي: توثيق الهوية',
    },
    3: {
      title: 'توثيق هوية صاحب النشاط',
      subtitle: 'لأمان العملاء والشركاء نحتاج صورة شخصية واضحة ومستند إثبات الهوية.',
      cta: 'التالي: الموقع والتوصيل',
    },
    4: {
      title: 'الموقع، التوصيل والتحصيل',
      subtitle: 'حدد موقع متجرك على الخريطة واختر نظام التوصيل المناسب لك.',
      cta: 'مراجعة الطلب قبل الإرسال',
    },
    5: {
      title: 'مراجعة نهائية قبل الإرسال',
      subtitle: 'تأكد من صحة بياناتك — يمكنك تعديل أي قسم بضغطة واحدة.',
      cta: 'إرسال طلب الانضمام',
    },
  };

  const currentReady =
    step === 1 ? isStep1Ready : step === 2 ? isStep2Ready : step === 3 ? isStep3Ready : step === 4 ? isStep4Ready : true;

  const selectedSectorLabel = sectors.find((s) => s.code === selectedSectorCode)?.name || selectedSectorCode;

  return (
    <>
      <AuthStepShell
        step={step}
        totalSteps={5}
        stepDirection={stepDir}
        showBrand={step === 1}
        title={STEP_HEADERS[step].title}
        subtitle={STEP_HEADERS[step].subtitle}
        onBack={handleBack}
        footer={
          step < 5 ? (
            <AnimatedSubmitButton
              title={STEP_HEADERS[step].cta}
              dimmed={!currentReady}
              onPress={handleNext}
            />
          ) : (
            <AnimatedSubmitButton
              title={STEP_HEADERS[5].cta}
              loading={submitting}
              onPress={() => void handleSubmit()}
            />
          )
        }
      >
        {serverError ? (
          <View style={[styles.errorBanner, { backgroundColor: theme.errorLight }]}>
            <AlertCircle size={17} color={theme.error} />
            <Text style={[styles.errorText, { color: theme.error }]}>{serverError}</Text>
          </View>
        ) : null}

        {/* STEP 1: Partnership Kind, Sector & Store Basics */}
        {step === 1 ? (
          <>
            <View style={styles.kindRow}>
              {([
                {
                  key: 'COMMERCIAL_STORE' as const,
                  title: 'متجر / مطعم تجاري',
                  sub: 'محل بمقر وواجهة تجارية',
                  icon: Store,
                },
                {
                  key: 'HOME_BASED' as const,
                  title: 'مشروع منزلي',
                  sub: 'أكل بيتي أو منتجات من المنزل',
                  icon: Home,
                },
              ]).map((item) => {
                const active = businessKind === item.key;
                const IconComp = item.icon;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => setBusinessKind(item.key)}
                    activeOpacity={0.85}
                    style={[
                      styles.kindCard,
                      {
                        backgroundColor: active ? theme.primaryLight : theme.card,
                        borderColor: active ? theme.primary : '#D8DDE6',
                        borderWidth: active ? 1.5 : 1,
                      },
                    ]}
                  >
                    <IconComp size={22} color={active ? theme.primary : theme.textSecondary} />
                    <Text style={[styles.kindTitle, { color: active ? theme.primary : theme.text }]}>
                      {item.title}
                    </Text>
                    <Text style={[styles.kindSub, { color: theme.textSecondary }]}>{item.sub}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.groupBlock}>
              <Text style={[styles.groupLabel, { color: theme.textSecondary }]}>القطاع / القسم *</Text>
              <View style={styles.chipsWrap}>
                {sectors.map((sec) => {
                  const sel = selectedSectorCode === sec.code;
                  return (
                    <TouchableOpacity
                      key={sec.id}
                      onPress={() => {
                        setSelectedSectorCode(sec.code);
                        setSelectedSectorId(sec.id);
                      }}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: sel ? theme.primaryLight : theme.surface,
                          borderColor: sel ? theme.primary : theme.borderSubtle,
                        },
                      ]}
                    >
                      <Text style={[styles.chipText, { color: sel ? theme.primary : theme.text }]}>
                        {sec.short_title || sec.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <AnimatedAuthInput
              label={businessKind === 'HOME_BASED' ? 'اسم المشروع المنزلي' : 'اسم المتجر أو المطعم'}
              required
              placeholder={businessKind === 'HOME_BASED' ? 'مطبخ أم عمر' : 'مطعم الشام'}
              value={storeName}
              onChangeText={setStoreName}
              onBlur={() => markTouched('storeName')}
              error={storeNameErr}
              isValid={storeName.trim().length >= 2}
              shakeKey={shakeKey}
            />

            <AnimatedAuthInput
              label="وصف مختصر للنشاط (اختياري)"
              placeholder="مأكولات شرقية ومشويات طازجة يومياً"
              value={description}
              onChangeText={setDescription}
            />

            <PhotoUploadCard
              label="شعار المتجر (Logo)"
              hint="صورة مربعة واضحة تظهر لعملاء ناولني"
              media={logoMedia}
              onChange={setLogoMedia}
            />
          </>
        ) : null}

        {/* STEP 2: Owner Details & Account Linking */}
        {step === 2 ? (
          <>
            {isAuthenticated && user ? (
              <TouchableOpacity
                onPress={() => setLinkCurrentAccount((v) => !v)}
                activeOpacity={0.85}
                style={[
                  styles.linkBanner,
                  {
                    backgroundColor: effectiveLinked ? theme.successLight : theme.surface,
                    borderColor: effectiveLinked ? theme.success : theme.borderSubtle,
                  },
                ]}
              >
                <UserCheck size={20} color={effectiveLinked ? theme.success : theme.textSecondary} />
                <View style={styles.flex}>
                  <Text style={[styles.linkTitle, { color: effectiveLinked ? theme.success : theme.text }]}>
                    {effectiveLinked
                      ? `ربط المتجر بحسابك الحالي (@${user.username})`
                      : 'إنشاء حساب تاجر جديد مستقل'}
                  </Text>
                  <Text style={[styles.linkSub, { color: theme.textSecondary }]}>
                    {effectiveLinked
                      ? 'لا حاجة لإنشاء يوزر أو كلمة مرور جديدة — اضغط هنا للتغيير'
                      : 'اضغط هنا لربط المتجر بحسابك الحالي بدون كلمة مرور إضافية'}
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}

            <View style={styles.twoCol}>
              <View style={styles.flex}>
                <AnimatedAuthInput
                  label="الاسم الأول"
                  required
                  placeholder="أحمد"
                  value={firstName}
                  onChangeText={setFirstName}
                  onBlur={() => markTouched('firstName')}
                  error={firstNameErr}
                  isValid={!validatePersonName(firstName, 'الاسم الأول', true)}
                  shakeKey={shakeKey}
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameRef.current?.focus()}
                />
              </View>
              <View style={styles.flex}>
                <AnimatedAuthInput
                  ref={lastNameRef}
                  label="الاسم الأخير"
                  placeholder="محمود"
                  value={lastName}
                  onChangeText={setLastName}
                  onBlur={() => markTouched('lastName')}
                  error={lastNameErr}
                  isValid={Boolean(lastName.trim()) && !validatePersonName(lastName, 'الاسم الأخير', false)}
                  shakeKey={shakeKey}
                  returnKeyType="next"
                  onSubmitEditing={() => phoneRef.current?.focus()}
                />
              </View>
            </View>

            <AnimatedAuthInput
              ref={phoneRef}
              label="رقم الموبايل"
              required
              hint="010 / 011 / 012 / 015"
              placeholder="010 1234 5678"
              value={phoneNumber}
              onChangeText={(v) => {
                const formatted = formatEgyptianPhoneInput(v);
                setPhoneNumber(formatted);
                if (sameWhatsapp) setWhatsappNumber(formatted);
              }}
              onBlur={() => markTouched('phoneNumber')}
              error={phoneErr}
              isValid={!validateEgyptianPhone(phoneNumber)}
              shakeKey={shakeKey}
              keyboardType="phone-pad"
            />

            <TouchableOpacity
              onPress={() => {
                const next = !sameWhatsapp;
                setSameWhatsapp(next);
                if (next) setWhatsappNumber(phoneNumber);
              }}
              activeOpacity={0.8}
              style={[
                styles.waToggle,
                {
                  backgroundColor: sameWhatsapp ? theme.successLight : theme.surface,
                  borderColor: sameWhatsapp ? theme.success : theme.borderSubtle,
                },
              ]}
            >
              <MessageCircle size={16} color={sameWhatsapp ? theme.success : theme.textSecondary} />
              <Text style={[styles.waToggleText, { color: sameWhatsapp ? theme.success : theme.text }]}>
                رقم الواتساب هو نفس رقم الموبايل
              </Text>
            </TouchableOpacity>

            {!sameWhatsapp ? (
              <AnimatedAuthInput
                label="رقم الواتساب"
                required
                placeholder="010 1234 5678"
                value={whatsappNumber}
                onChangeText={(v) => setWhatsappNumber(formatEgyptianPhoneInput(v))}
                onBlur={() => markTouched('whatsappNumber')}
                error={waErr}
                isValid={!validateEgyptianPhone(whatsappNumber)}
                shakeKey={shakeKey}
                keyboardType="phone-pad"
              />
            ) : null}

            <AnimatedAuthInput
              label="البريد الإلكتروني (اختياري)"
              placeholder="owner@store.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            {!effectiveLinked ? (
              <>
                <AnimatedAuthInput
                  ref={usernameRef}
                  label="اسم المستخدم لبوابة التاجر"
                  required
                  placeholder="my_store"
                  value={username}
                  onChangeText={(v) => setUsername(normalizeDigits(v))}
                  onBlur={() => markTouched('username')}
                  error={usernameErr}
                  isValid={isUsernameLocallyValid && usernameAvailability !== 'taken'}
                  availability={usernameAvailability}
                  rules={getUsernameRules(username)}
                  shakeKey={shakeKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <AnimatedAuthInput
                  label="كلمة المرور"
                  required
                  isPassword
                  placeholder="6 أحرف على الأقل"
                  value={password}
                  onChangeText={setPassword}
                  onBlur={() => markTouched('password')}
                  error={passwordErr}
                  isValid={!validateNewPassword(password)}
                  rules={getPasswordRules(password)}
                  shakeKey={shakeKey}
                  returnKeyType="next"
                  onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                />

                {password.length > 0 ? <PasswordStrengthMeter password={password} /> : null}

                <AnimatedAuthInput
                  ref={confirmPasswordRef}
                  label="تأكيد كلمة المرور"
                  required
                  isPassword
                  placeholder="أعد كتابة كلمة المرور"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  onBlur={() => markTouched('confirmPassword')}
                  error={confirmErr}
                  isValid={isConfirmMatch}
                  rules={
                    confirmPassword.length > 0
                      ? [{ text: 'متطابقة مع كلمة المرور', ok: isConfirmMatch }]
                      : undefined
                  }
                  shakeKey={shakeKey}
                />
              </>
            ) : null}
          </>
        ) : null}

        {/* STEP 3: Owner KYC */}
        {step === 3 ? (
          <>
            <View style={styles.groupBlock}>
              <Text style={[styles.groupLabel, { color: theme.textSecondary }]}>نوع مستند إثبات الهوية *</Text>
              <View style={styles.docRow}>
                {DOC_OPTIONS.map((opt) => {
                  const sel = idDocType === opt.key;
                  const IconComp = opt.icon;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => {
                        setIdDocType(opt.key);
                        if (opt.key !== 'NATIONAL_ID') setOwnerIdBack(null);
                      }}
                      style={[
                        styles.docCard,
                        {
                          backgroundColor: sel ? theme.primaryLight : theme.surface,
                          borderColor: sel ? theme.primary : theme.borderSubtle,
                        },
                      ]}
                    >
                      <IconComp size={18} color={sel ? theme.primary : theme.textSecondary} />
                      <Text style={[styles.docLabel, { color: sel ? theme.primary : theme.text }]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <AnimatedAuthInput
              label={idDocType === 'PASSPORT' ? 'رقم جواز السفر' : 'الرقم القومي (14 رقماً)'}
              required
              hint={idDocType === 'PASSPORT' ? 'حروف وأرقام الجواز' : 'يبدأ بـ 2 أو 3'}
              placeholder={idDocType === 'PASSPORT' ? 'A12345678' : '29901010123456'}
              value={ownerNationalId}
              onChangeText={(v) => setOwnerNationalId(normalizeDigits(v))}
              onBlur={() => markTouched('ownerNationalId')}
              error={nidErr}
              isValid={!validatePartnerNationalId(ownerNationalId, idDocType)}
              counter={
                idDocType === 'PASSPORT'
                  ? undefined
                  : { current: ownerNationalId.replace(/\s+/g, '').length, max: 14 }
              }
              maxLength={idDocType === 'PASSPORT' ? 20 : 14}
              keyboardType={idDocType === 'PASSPORT' ? 'default' : 'number-pad'}
              shakeKey={shakeKey}
            />

            <PhotoUploadCard
              label="الصورة الشخصية للمالك"
              required
              hint="صورة واضحة للوجه بدون نظارة شمسية أو فلتر"
              media={ownerPersonalPhoto}
              error={personalPhotoErr}
              onChange={setOwnerPersonalPhoto}
            />

            <PhotoUploadCard
              label={
                idDocType === 'NATIONAL_ID'
                  ? 'صورة وجه البطاقة القومية'
                  : idDocType === 'PASSPORT'
                  ? 'صورة أصل جواز السفر'
                  : 'صورة أصل شهادة الميلاد'
              }
              required
              hint="تأكد من وضوح الأرقام والبيانات كاملة"
              media={ownerIdFront}
              error={idFrontErr}
              onChange={setOwnerIdFront}
            />

            {idDocType === 'NATIONAL_ID' ? (
              <PhotoUploadCard
                label="صورة ظهر البطاقة القومية"
                required
                hint="إلزامية عند اختيار البطاقة القومية"
                media={ownerIdBack}
                error={idBackErr}
                onChange={setOwnerIdBack}
              />
            ) : null}
          </>
        ) : null}

        {/* STEP 4: Location, Delivery Mode, Payout & Conditional Media */}
        {step === 4 ? (
          <>
            {/* Interactive Location Trigger */}
            <TouchableOpacity
              onPress={() => {
                setMapInitialCoords(coords || zones[0]?.center || undefined);
                setShowMapPicker(true);
              }}
              activeOpacity={0.8}
              style={[
                styles.locationRow,
                {
                  backgroundColor: coords ? theme.successLight : locationErr ? theme.errorLight : theme.surface,
                  borderColor: coords ? theme.success : locationErr ? theme.error : '#D8DDE6',
                },
              ]}
            >
              <View style={[styles.locationIcon, { backgroundColor: theme.card }]}>
                <MapPin size={19} color={coords ? theme.success : theme.primary} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.locationTitle, { color: theme.text }]}>
                  {coords ? 'تم تحديد موقع المتجر على الخريطة' : 'حدد موقع المتجر على الخريطة *'}
                </Text>
                <Text style={[styles.locationSub, { color: coords ? theme.success : theme.textSecondary }]}>
                  {detectedZone
                    ? `نطاق التغطية: ${detectedZone.name}`
                    : coords
                    ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`
                    : 'اضغط لفتح الخريطة ووضع الدبوس على مقر النشاط'}
                </Text>
              </View>
              <ChevronLeft size={18} color={theme.textMuted} />
            </TouchableOpacity>
            {locationErr ? <Text style={[styles.photoError, { color: theme.error }]}>{locationErr}</Text> : null}

            {zones.length > 0 ? (
              <View style={styles.zonesQuickRow}>
                {zones.map((z) => (
                  <TouchableOpacity
                    key={z.id}
                    onPress={() => {
                      setMapInitialCoords(z.center || undefined);
                      setShowMapPicker(true);
                    }}
                    style={[styles.zoneQuickChip, { backgroundColor: theme.surface, borderColor: theme.borderSubtle }]}
                  >
                    <Text style={[styles.zoneQuickText, { color: theme.textSecondary }]}>
                      فتح على {z.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}

            <AnimatedAuthInput
              label="العنوان التفصيلي للمتجر"
              required
              placeholder="عمارة 12، شارع الحرية، مدينة الشروق"
              value={addressText}
              onChangeText={setAddressText}
              onBlur={() => markTouched('addressText')}
              error={addressErr}
              isValid={addressText.trim().length >= 4}
              shakeKey={shakeKey}
            />

            {/* Transparent Delivery Mode Comparison */}
            <View style={styles.groupBlock}>
              <Text style={[styles.groupLabel, { color: theme.textSecondary }]}>نظام التوصيل المفضّل *</Text>
              <View style={styles.kindRow}>
                {([
                  {
                    key: 'PLATFORM_MANAGED' as const,
                    title: 'أسطول ناولني',
                    sub: 'كباتن ناولني + تتبع حي آلي',
                    badge: 'موصى به',
                    icon: Bike,
                  },
                  {
                    key: 'STORE_OWN_FLEET' as const,
                    title: 'أسطولك الخاص',
                    sub: 'عمولة 10% + طلب كابتن وقت الضغط',
                    badge: 'عمولة أقل',
                    icon: Truck,
                  },
                ]).map((opt) => {
                  const sel = deliveryMode === opt.key;
                  const IconComp = opt.icon;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => setDeliveryMode(opt.key)}
                      style={[
                        styles.kindCard,
                        {
                          backgroundColor: sel ? theme.primaryLight : theme.card,
                          borderColor: sel ? theme.primary : '#D8DDE6',
                          borderWidth: sel ? 1.5 : 1,
                        },
                      ]}
                    >
                      <IconComp size={20} color={sel ? theme.primary : theme.textSecondary} />
                      <Text style={[styles.kindTitle, { color: sel ? theme.primary : theme.text }]}>
                        {opt.title}
                      </Text>
                      <Text style={[styles.kindSub, { color: theme.textSecondary }]}>{opt.sub}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <AnimatedAuthInput
              label="بيانات التحصيل (InstaPay أو رقم الحساب البنكي)"
              placeholder="username@instapay أو رقم المحفظة/البنك"
              value={payoutBankDetails}
              onChangeText={setPayoutBankDetails}
            />

            {businessKind === 'COMMERCIAL_STORE' ? (
              <>
                <PhotoUploadCard
                  label="صورة واجهة المحل واللافتة"
                  required
                  hint="صورة واضحة للواجهة الخارجية مع ظهور الاسم"
                  media={storefrontPhoto}
                  error={storefrontErr}
                  onChange={setStorefrontPhoto}
                />
                <PhotoUploadCard
                  label="صورة المكان من الداخل"
                  hint="تُسرّع عملية المراجعة والقبول"
                  media={interiorPhoto}
                  onChange={setInteriorPhoto}
                />
                <View style={styles.twoCol}>
                  <View style={styles.flex}>
                    <AnimatedAuthInput
                      label="السجل التجاري (اختياري)"
                      value={commercialRegister}
                      onChangeText={(v) => setCommercialRegister(normalizeDigits(v))}
                    />
                  </View>
                  <View style={styles.flex}>
                    <AnimatedAuthInput
                      label="الرقم الضريبي (اختياري)"
                      value={taxNumber}
                      onChangeText={(v) => setTaxNumber(normalizeDigits(v))}
                    />
                  </View>
                </View>
                <PhotoUploadCard
                  label="صورة السجل التجاري"
                  media={commercialRegisterPhoto}
                  onChange={setCommercialRegisterPhoto}
                />
                <PhotoUploadCard
                  label="صورة البطاقة الضريبية"
                  media={taxCardPhoto}
                  onChange={setTaxCardPhoto}
                />
              </>
            ) : (
              <>
                <PhotoUploadCard
                  label="صورة عينة منتجاتك (1)"
                  required
                  hint="صورة حقيقية واضحة لمنتجاتك أو أطباقك المنزلية"
                  media={productSample1}
                  error={sample1Err}
                  onChange={setProductSample1}
                />
                <PhotoUploadCard
                  label="صورة عينة منتجاتك (2)"
                  hint="صورة إضافية لتعزيز ثقة العملاء وفريق المراجعة"
                  media={productSample2}
                  onChange={setProductSample2}
                />
              </>
            )}
          </>
        ) : null}

        {/* STEP 5: Final Structured Review */}
        {step === 5 ? (
          <View style={[styles.reviewBox, { borderColor: theme.borderSubtle, backgroundColor: theme.card }]}>
            {([
              {
                label: 'النشاط التجاري',
                value: `${storeName} · ${selectedSectorLabel} (${businessKind === 'HOME_BASED' ? 'مشروع منزلي' : 'متجر تجاري'})`,
                targetStep: 1 as StepNum,
              },
              {
                label: 'المالك والحساب',
                value: `${firstName} ${lastName}`.trim() + ` · ${phoneNumber}` + (effectiveLinked ? ` (مربوط بحساب @${user?.username})` : ` (@${username})`),
                targetStep: 2 as StepNum,
              },
              {
                label: 'الهوية والمستندات',
                value: `${DOC_OPTIONS.find((d) => d.key === idDocType)?.label} · ${ownerNationalId}`,
                targetStep: 3 as StepNum,
              },
              {
                label: 'الموقع ونظام التوصيل',
                value: `${detectedZone ? detectedZone.name + ' — ' : ''}${addressText} · ${deliveryMode === 'STORE_OWN_FLEET' ? 'أسطول المتجر (10%)' : 'أسطول ناولني'}`,
                targetStep: 4 as StepNum,
              },
            ]).map((row, idx, arr) => (
              <View
                key={row.label}
                style={[
                  styles.reviewRow,
                  idx < arr.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.borderSubtle,
                  },
                ]}
              >
                <View style={styles.flex}>
                  <Text style={[styles.reviewLabel, { color: theme.textMuted }]}>{row.label}</Text>
                  <Text style={[styles.reviewValue, { color: theme.text }]}>{row.value}</Text>
                </View>
                <TouchableOpacity onPress={() => goTo(row.targetStep, 'back')} style={styles.reviewEditBtn}>
                  <Edit3 size={14} color={theme.primary} />
                  <Text style={[styles.reviewEditText, { color: theme.primary }]}>تعديل</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}
      </AuthStepShell>

      <LocationPickerModal
        visible={showMapPicker}
        initialCoords={mapInitialCoords}
        onClose={() => setShowMapPicker(false)}
        onLocationSaved={handleMapPicked}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  twoCol: { flexDirection: 'row', gap: 10 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  kindRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  kindCard: {
    flex: 1,
    padding: 14,
    borderRadius: 16,
    alignItems: 'flex-start',
    gap: 5,
  },
  kindTitle: { fontSize: 14, fontFamily: 'Tajawal_800ExtraBold', textAlign: 'right', writingDirection: 'rtl' },
  kindSub: { fontSize: 11.5, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', lineHeight: 17 },
  groupBlock: { marginBottom: 14 },
  groupLabel: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl', marginBottom: 8 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  linkBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  linkTitle: { fontSize: 13.5, fontFamily: 'Tajawal_800ExtraBold', textAlign: 'right', writingDirection: 'rtl' },
  linkSub: { fontSize: 12, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 2 },
  waToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  waToggleText: { fontSize: 13, fontFamily: 'Tajawal_700Bold' },
  docRow: { flexDirection: 'row', gap: 8 },
  docCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1,
    gap: 5,
  },
  docLabel: { fontSize: 12, fontFamily: 'Tajawal_700Bold', textAlign: 'center' },
  photoField: { marginBottom: 14 },
  photoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 },
  photoLabel: { fontSize: 13, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  optionalTag: { fontSize: 11.5, fontFamily: 'Tajawal_500Medium' },
  photoDrop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  photoDropIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  photoDropTexts: { flex: 1 },
  photoDropTitle: { fontSize: 13.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  photoDropHint: { fontSize: 11.5, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 2 },
  photoPreview: { borderRadius: 14, borderWidth: 1.5, overflow: 'hidden', height: 150, position: 'relative' },
  photoPreviewImg: { width: '100%', height: '100%' },
  photoPreviewBar: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    gap: 6,
  },
  photoBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.78)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  photoBarBtnText: { color: '#FFFFFF', fontSize: 11.5, fontFamily: 'Tajawal_700Bold' },
  photoError: { fontSize: 12, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 5 },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  locationIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  locationTitle: { fontSize: 14, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl' },
  locationSub: { fontSize: 12, fontFamily: 'Tajawal_500Medium', textAlign: 'right', writingDirection: 'rtl', marginTop: 2 },
  zonesQuickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 },
  zoneQuickChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  zoneQuickText: { fontSize: 11.5, fontFamily: 'Tajawal_700Bold' },
  reviewBox: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', marginBottom: 8 },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  reviewLabel: { fontSize: 11.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl', marginBottom: 2 },
  reviewValue: { fontSize: 13.5, fontFamily: 'Tajawal_700Bold', textAlign: 'right', writingDirection: 'rtl', lineHeight: 20 },
  reviewEditBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4 },
  reviewEditText: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold' },
  successCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    gap: 8,
  },
  successStoreName: { fontSize: 19, fontFamily: 'Tajawal_800ExtraBold', marginTop: 4 },
  successMeta: { fontSize: 13.5, fontFamily: 'Tajawal_500Medium' },
  pendingPill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, marginTop: 4 },
  pendingPillText: { fontSize: 12.5, fontFamily: 'Tajawal_700Bold' },
  secondaryAction: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryActionText: { fontSize: 14, fontFamily: 'Tajawal_700Bold' },
});
