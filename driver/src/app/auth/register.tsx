import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import {
  Bike,
  Motorbike,
  Car,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  User,
  Phone,
  Lock,
  ShieldCheck,
  Hash,
  MessageCircle,
  CreditCard,
  CheckCircle2,
  FileBadge,
  BookOpen,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Radius, Spacing } from '../../constants/theme';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../../components/auth/AnimatedAuthFields';
import { KycPhotoPicker } from '../../components/auth/KycPhotoPicker';
import type { PickedMedia } from '../../utils/mediaPicker';
import {
  normalizeDigits,
  normalizeEgyptianPhone,
  validateConfirmPassword,
  validateEgyptianPhone,
  validateEgyptianWhatsapp,
  validateLicensePlate,
  validateNationalId,
  validateNewPassword,
  validatePersonName,
  validateUsername,
  type IdDocType,
} from '../../utils/authValidation';

const VEHICLE_OPTIONS = [
  { key: 'MOTORCYCLE', label: 'دراجة نارية', icon: Motorbike },
  { key: 'CAR', label: 'سيارة', icon: Car },
  { key: 'BICYCLE', label: 'دراجة هوائية', icon: Bike },
] as const;

const DOC_OPTIONS: Array<{ key: IdDocType; label: string; icon: React.ElementType }> = [
  { key: 'NATIONAL_ID', label: 'بطاقة قومية', icon: CreditCard },
  { key: 'PASSPORT', label: 'جواز سفر', icon: BookOpen },
  { key: 'BIRTH_CERTIFICATE', label: 'شهادة ميلاد', icon: FileBadge },
];

const STEPS = [
  { num: 1, title: 'البيانات والتواصل' },
  { num: 2, title: 'الهوية والمستندات' },
  { num: 3, title: 'المركبة والصور' },
] as const;

export default function DriverRegisterScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);

  const scrollRef = useRef<ScrollView>(null);
  const lastNameRef = useRef<TextInput>(null);
  const usernameRef = useRef<TextInput>(null);
  const phoneRef = useRef<TextInput>(null);
  const whatsappRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1 fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [whatsappSameAsPhone, setWhatsappSameAsPhone] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Step 2 KYC identity fields
  const [personalPhoto, setPersonalPhoto] = useState<PickedMedia | null>(null);
  const [idDocumentType, setIdDocumentType] = useState<IdDocType>('NATIONAL_ID');
  const [nationalId, setNationalId] = useState('');
  const [idDocFront, setIdDocFront] = useState<PickedMedia | null>(null);
  const [idDocBack, setIdDocBack] = useState<PickedMedia | null>(null);

  // Step 3 vehicle fields
  const [vehicleType, setVehicleType] = useState<'MOTORCYCLE' | 'CAR' | 'BICYCLE'>('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');
  const [vehiclePhoto, setVehiclePhoto] = useState<PickedMedia | null>(null);
  const [platePhoto, setPlatePhoto] = useState<PickedMedia | null>(null);
  const [selfieWithVehiclePhoto, setSelfieWithVehiclePhoto] = useState<PickedMedia | null>(null);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [stepSubmitted, setStepSubmitted] = useState<Record<number, boolean>>({});
  const [shakeKey, setShakeKey] = useState(0);

  const markTouched = (key: string) => setTouched((prev) => ({ ...prev, [key]: true }));
  const clearServerError = () => {
    if (error) clearError();
  };

  const effectiveWhatsapp = whatsappSameAsPhone ? phoneNumber : whatsappNumber;

  // Step 1 validations
  const s1Sub = Boolean(stepSubmitted[1]);
  const firstNameErr = (touched.firstName || s1Sub) ? validatePersonName(firstName, 'الاسم الأول', true) : null;
  const lastNameErr = (touched.lastName || s1Sub) ? validatePersonName(lastName, 'الاسم الأخير', true) : null;
  const usernameErr = (touched.username || s1Sub) ? validateUsername(username) : null;
  const phoneErr = (touched.phoneNumber || s1Sub) ? validateEgyptianPhone(phoneNumber) : null;
  const whatsappErr =
    !whatsappSameAsPhone && (touched.whatsappNumber || s1Sub)
      ? validateEgyptianWhatsapp(effectiveWhatsapp)
      : whatsappSameAsPhone && s1Sub
      ? validateEgyptianWhatsapp(effectiveWhatsapp)
      : null;
  const passwordErr = (touched.password || s1Sub) ? validateNewPassword(password) : null;
  const confirmErr = (touched.confirmPassword || s1Sub) ? validateConfirmPassword(password, confirmPassword) : null;

  const isStep1Valid =
    !validatePersonName(firstName, 'الاسم الأول', true) &&
    !validatePersonName(lastName, 'الاسم الأخير', true) &&
    !validateUsername(username) &&
    !validateEgyptianPhone(phoneNumber) &&
    !validateEgyptianWhatsapp(effectiveWhatsapp) &&
    !validateNewPassword(password) &&
    !validateConfirmPassword(password, confirmPassword);

  // Step 2 validations
  const s2Sub = Boolean(stepSubmitted[2]);
  const personalPhotoErr = s2Sub && !personalPhoto ? 'الصورة الشخصية للكابتن مطلوبة' : null;
  const nationalIdErr = (touched.nationalId || s2Sub) ? validateNationalId(nationalId, idDocumentType) : null;
  const idDocFrontErr =
    s2Sub && !idDocFront
      ? idDocumentType === 'NATIONAL_ID'
        ? 'صورة وجه البطاقة الشخصية مطلوبة'
        : idDocumentType === 'PASSPORT'
        ? 'صورة أصل جواز السفر مطلوبة'
        : 'صورة أصل شهادة الميلاد مطلوبة'
      : null;
  const idDocBackErr =
    s2Sub && idDocumentType === 'NATIONAL_ID' && !idDocBack
      ? 'صورة ظهر البطاقة الشخصية مطلوبة'
      : null;

  const isStep2Valid =
    Boolean(personalPhoto) &&
    !validateNationalId(nationalId, idDocumentType) &&
    Boolean(idDocFront) &&
    (idDocumentType !== 'NATIONAL_ID' || Boolean(idDocBack));

  // Step 3 validations
  const s3Sub = Boolean(stepSubmitted[3]);
  const requiresMotorVehicleMedia = vehicleType !== 'BICYCLE';
  const plateErr = (touched.licensePlate || s3Sub) ? validateLicensePlate(licensePlate, vehicleType) : null;
  const vehiclePhotoErr = s3Sub && requiresMotorVehicleMedia && !vehiclePhoto ? 'صورة المركبة مطلوبة' : null;
  const platePhotoErr = s3Sub && requiresMotorVehicleMedia && !platePhoto ? 'صورة اللوحة مطلوبة' : null;
  const selfieErr =
    s3Sub && requiresMotorVehicleMedia && !selfieWithVehiclePhoto
      ? 'صورتك مع المركبة واللوحة مطلوبة للتحقق'
      : null;

  const isStep3Valid =
    !validateLicensePlate(licensePlate, vehicleType) &&
    (!requiresMotorVehicleMedia ||
      (Boolean(vehiclePhoto) && Boolean(platePhoto) && Boolean(selfieWithVehiclePhoto)));

  const triggerErrorFeedback = () => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
    setShakeKey((k) => k + 1);
  };

  const goNextStep = () => {
    clearServerError();
    if (step === 1) {
      setStepSubmitted((p) => ({ ...p, 1: true }));
      if (!isStep1Valid) {
        triggerErrorFeedback();
        return;
      }
      setStep(2);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    } else if (step === 2) {
      setStepSubmitted((p) => ({ ...p, 2: true }));
      if (!isStep2Valid) {
        triggerErrorFeedback();
        return;
      }
      setStep(3);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const handleRegister = async () => {
    clearServerError();
    setStepSubmitted({ 1: true, 2: true, 3: true });

    if (!isStep1Valid) {
      setStep(1);
      triggerErrorFeedback();
      return;
    }
    if (!isStep2Valid) {
      setStep(2);
      triggerErrorFeedback();
      return;
    }
    if (!isStep3Valid || !personalPhoto || !idDocFront) {
      triggerErrorFeedback();
      return;
    }

    const e164Phone = normalizeEgyptianPhone(phoneNumber) || normalizeDigits(phoneNumber).trim();
    const e164Whatsapp =
      normalizeEgyptianPhone(effectiveWhatsapp) || normalizeDigits(effectiveWhatsapp).trim();
    const cleanNid = normalizeDigits(nationalId).replace(/\s+/g, '').trim();

    const result = await register({
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      username: normalizeDigits(username).trim(),
      phone_number: e164Phone,
      whatsapp_number: e164Whatsapp,
      password,
      national_id: idDocumentType === 'PASSPORT' ? cleanNid.toUpperCase() : cleanNid,
      id_document_type: idDocumentType,
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : normalizeDigits(licensePlate).trim(),
      personal_photo: personalPhoto,
      id_document_front: idDocFront,
      id_document_back: idDocumentType === 'NATIONAL_ID' ? idDocBack : null,
      vehicle_photo: vehiclePhoto,
      plate_photo: vehicleType === 'BICYCLE' ? null : platePhoto,
      selfie_with_vehicle_photo: selfieWithVehiclePhoto,
    });

    if (result.success) {
      router.replace('/auth/pending');
    } else {
      triggerErrorFeedback();
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  };

  const frontDocLabel =
    idDocumentType === 'NATIONAL_ID'
      ? 'صورة وجه البطاقة الشخصية'
      : idDocumentType === 'PASSPORT'
      ? 'صورة أصل جواز السفر'
      : 'صورة أصل شهادة الميلاد';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Unified Header */}
      <View style={[styles.topHeader, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => {
            if (step > 1) {
              setStep((s) => (s === 3 ? 2 : 1));
            } else if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/auth/login');
            }
          }}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.75}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.topHeaderTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          طلب انضمام كابتن ({step} / 3)
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Step Progress Bar */}
          <Animated.View entering={FadeInDown.duration(300)} style={styles.stepperWrap}>
            <View style={styles.stepperRow}>
              {STEPS.map((st) => {
                const isDone = st.num < step;
                const isCurrent = st.num === step;
                return (
                  <TouchableOpacity
                    key={st.num}
                    activeOpacity={0.8}
                    disabled={st.num > step}
                    onPress={() => st.num < step && setStep(st.num)}
                    style={[
                      styles.stepChip,
                      {
                        backgroundColor: isCurrent
                          ? colors.primary
                          : isDone
                          ? colors.successLight
                          : colors.card,
                        borderColor: isCurrent
                          ? colors.primary
                          : isDone
                          ? colors.success
                          : colors.border,
                      },
                    ]}
                  >
                    {isDone ? (
                      <CheckCircle2 size={14} color={colors.success} />
                    ) : (
                      <Text
                        style={[
                          styles.stepNum,
                          {
                            color: isCurrent ? colors.white : colors.textSecondary,
                            fontFamily: Fonts.bold,
                          },
                        ]}
                      >
                        {st.num}
                      </Text>
                    )}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.stepLabel,
                        {
                          color: isCurrent
                            ? colors.white
                            : isDone
                            ? colors.success
                            : colors.textSecondary,
                          fontFamily: isCurrent || isDone ? Fonts.bold : Fonts.medium,
                        },
                      ]}
                    >
                      {st.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Animated.View>

          {/* Server Error Alert */}
          {error ? (
            <Animated.View
              entering={FadeInDown.duration(180)}
              exiting={FadeOutUp.duration(140)}
              style={[styles.errorBanner, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}
            >
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.errorText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {error}
              </Text>
            </Animated.View>
          ) : null}

          <Animated.View
            layout={LinearTransition.duration(220)}
            style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            {step === 1 && (
              <Animated.View entering={FadeInDown.duration(220)} style={styles.stepContent}>
                <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  البيانات الشخصية والتواصل
                </Text>
                <Text style={[styles.sectionDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  أدخل بياناتك الأساسية لإنشاء الحساب والتواصل معك عبر الهاتف والواتساب
                </Text>

                <View style={styles.row}>
                  <View style={styles.flexOne}>
                    <AnimatedAuthInput
                      label="الاسم الأول"
                      required
                      placeholder="أحمد"
                      value={firstName}
                      onChangeText={(val) => {
                        setFirstName(val);
                        clearServerError();
                      }}
                      onBlur={() => markTouched('firstName')}
                      error={firstNameErr}
                      isValid={!validatePersonName(firstName, 'الاسم الأول', true)}
                      shakeKey={shakeKey}
                      returnKeyType="next"
                      onSubmitEditing={() => lastNameRef.current?.focus()}
                    />
                  </View>
                  <View style={styles.flexOne}>
                    <AnimatedAuthInput
                      ref={lastNameRef}
                      label="الاسم الأخير"
                      required
                      placeholder="السيد"
                      value={lastName}
                      onChangeText={(val) => {
                        setLastName(val);
                        clearServerError();
                      }}
                      onBlur={() => markTouched('lastName')}
                      error={lastNameErr}
                      isValid={!validatePersonName(lastName, 'الاسم الأخير', true)}
                      shakeKey={shakeKey}
                      returnKeyType="next"
                      onSubmitEditing={() => usernameRef.current?.focus()}
                    />
                  </View>
                </View>

                <AnimatedAuthInput
                  ref={usernameRef}
                  label="اسم المستخدم للدخول"
                  required
                  hint="حروف إنجليزية بدون مسافات"
                  placeholder="ahmed_driver"
                  value={username}
                  onChangeText={(val) => {
                    setUsername(normalizeDigits(val));
                    clearServerError();
                  }}
                  onBlur={() => markTouched('username')}
                  error={usernameErr}
                  isValid={!validateUsername(username)}
                  shakeKey={shakeKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username-new"
                  returnKeyType="next"
                  onSubmitEditing={() => phoneRef.current?.focus()}
                  leadingIcon={<User size={18} color={usernameErr ? colors.danger : colors.textSecondary} />}
                />

                <AnimatedAuthInput
                  ref={phoneRef}
                  label="رقم الموبايل"
                  required
                  hint="010 / 011 / 012 / 015"
                  placeholder="010xxxxxxxx"
                  value={phoneNumber}
                  onChangeText={(val) => {
                    const clean = normalizeDigits(val);
                    setPhoneNumber(clean);
                    if (whatsappSameAsPhone) setWhatsappNumber(clean);
                    clearServerError();
                  }}
                  onBlur={() => markTouched('phoneNumber')}
                  error={phoneErr}
                  isValid={!validateEgyptianPhone(phoneNumber)}
                  shakeKey={shakeKey}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  returnKeyType="next"
                  onSubmitEditing={() =>
                    whatsappSameAsPhone ? passwordRef.current?.focus() : whatsappRef.current?.focus()
                  }
                  leadingIcon={<Phone size={18} color={phoneErr ? colors.danger : colors.textSecondary} />}
                />

                {/* WhatsApp toggle + field */}
                <TouchableOpacity
                  onPress={() => {
                    const next = !whatsappSameAsPhone;
                    setWhatsappSameAsPhone(next);
                    if (next) setWhatsappNumber(phoneNumber);
                  }}
                  activeOpacity={0.8}
                  style={[
                    styles.waToggle,
                    {
                      backgroundColor: whatsappSameAsPhone ? colors.successLight : colors.surface,
                      borderColor: whatsappSameAsPhone ? colors.success : colors.border,
                    },
                  ]}
                >
                  <MessageCircle
                    size={16}
                    color={whatsappSameAsPhone ? colors.success : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.waToggleText,
                      {
                        color: whatsappSameAsPhone ? colors.success : colors.text,
                        fontFamily: Fonts.bold,
                      },
                    ]}
                  >
                    رقم الواتساب هو نفس رقم الموبايل
                  </Text>
                </TouchableOpacity>

                {!whatsappSameAsPhone && (
                  <AnimatedAuthInput
                    ref={whatsappRef}
                    label="رقم الواتساب"
                    required
                    hint="010 / 011 / 012 / 015"
                    placeholder="010xxxxxxxx"
                    value={whatsappNumber}
                    onChangeText={(val) => {
                      setWhatsappNumber(normalizeDigits(val));
                      clearServerError();
                    }}
                    onBlur={() => markTouched('whatsappNumber')}
                    error={whatsappErr}
                    isValid={!validateEgyptianWhatsapp(whatsappNumber)}
                    shakeKey={shakeKey}
                    keyboardType="phone-pad"
                    returnKeyType="next"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    leadingIcon={
                      <MessageCircle size={18} color={whatsappErr ? colors.danger : colors.success} />
                    }
                  />
                )}

                <AnimatedAuthInput
                  ref={passwordRef}
                  label="كلمة المرور"
                  required
                  isPassword
                  hint="6 خانات فأكثر"
                  placeholder="أدخل كلمة مرور قوية"
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    clearServerError();
                  }}
                  onBlur={() => markTouched('password')}
                  error={passwordErr}
                  isValid={!validateNewPassword(password)}
                  shakeKey={shakeKey}
                  textContentType="newPassword"
                  autoComplete="password-new"
                  returnKeyType="next"
                  onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                  leadingIcon={<Lock size={18} color={passwordErr ? colors.danger : colors.textSecondary} />}
                />

                <PasswordStrengthMeter password={password} />

                <AnimatedAuthInput
                  ref={confirmPasswordRef}
                  label="تأكيد كلمة المرور"
                  required
                  isPassword
                  placeholder="أعد إدخال كلمة المرور"
                  value={confirmPassword}
                  onChangeText={(val) => {
                    setConfirmPassword(val);
                    clearServerError();
                  }}
                  onBlur={() => markTouched('confirmPassword')}
                  error={confirmErr}
                  isValid={Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword)}
                  shakeKey={shakeKey}
                  textContentType="newPassword"
                  returnKeyType="next"
                  onSubmitEditing={goNextStep}
                  leadingIcon={<ShieldCheck size={18} color={confirmErr ? colors.danger : colors.textSecondary} />}
                />

                <AnimatedSubmitButton
                  title="التالي: الهوية والمستندات"
                  dimmed={!isStep1Valid}
                  onPress={goNextStep}
                />
              </Animated.View>
            )}

            {step === 2 && (
              <Animated.View entering={FadeInDown.duration(220)} style={styles.stepContent}>
                <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  الهوية والمستندات الرسمية
                </Text>
                <Text style={[styles.sectionDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  أرفق صورتك الشخصية وصورة واضحة لأصل مستند إثبات الشخصية للمراجعة والاعتماد
                </Text>

                <KycPhotoPicker
                  label="الصورة الشخصية للكابتن"
                  helper="صورة واضحة للوجه بدون نظارة شمسية أو فلتر"
                  required
                  value={personalPhoto}
                  error={personalPhotoErr}
                  shakeKey={shakeKey}
                  onChange={(media) => {
                    setPersonalPhoto(media);
                    clearServerError();
                  }}
                />

                {/* ID Document Type Selector */}
                <View style={styles.inputGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.bold }]}>
                    نوع مستند إثبات الشخصية <Text style={{ color: colors.primary }}>*</Text>
                  </Text>
                  <View style={styles.vehicleOptionsRow}>
                    {DOC_OPTIONS.map((opt) => {
                      const isSelected = idDocumentType === opt.key;
                      const IconComp = opt.icon;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => {
                            setIdDocumentType(opt.key);
                            if (opt.key !== 'NATIONAL_ID') setIdDocBack(null);
                            clearServerError();
                          }}
                          activeOpacity={0.8}
                          style={[
                            styles.vehicleCard,
                            {
                              backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                              borderColor: isSelected ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <IconComp size={20} color={isSelected ? colors.primary : colors.textSecondary} />
                          <Text
                            style={[
                              styles.vehicleLabel,
                              {
                                color: isSelected ? colors.primary : colors.textSecondary,
                                fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <AnimatedAuthInput
                  label={idDocumentType === 'PASSPORT' ? 'رقم جواز السفر' : 'الرقم القومي (14 رقماً)'}
                  required
                  hint={idDocumentType === 'PASSPORT' ? 'حروف وأرقام الجواز' : '14 رقماً'}
                  placeholder={idDocumentType === 'PASSPORT' ? 'A12345678' : '29901010123456'}
                  value={nationalId}
                  onChangeText={(val) => {
                    setNationalId(normalizeDigits(val));
                    clearServerError();
                  }}
                  onBlur={() => markTouched('nationalId')}
                  error={nationalIdErr}
                  isValid={!validateNationalId(nationalId, idDocumentType)}
                  shakeKey={shakeKey}
                  keyboardType={idDocumentType === 'PASSPORT' ? 'default' : 'number-pad'}
                  maxLength={idDocumentType === 'PASSPORT' ? 20 : 14}
                  autoCapitalize="characters"
                  leadingIcon={<CreditCard size={18} color={nationalIdErr ? colors.danger : colors.textSecondary} />}
                />

                <KycPhotoPicker
                  label={frontDocLabel}
                  helper="تأكد من ظهور جميع البيانات والأرقام بوضوح وبدون قص"
                  required
                  value={idDocFront}
                  error={idDocFrontErr}
                  shakeKey={shakeKey}
                  onChange={(media) => {
                    setIdDocFront(media);
                    clearServerError();
                  }}
                />

                {idDocumentType === 'NATIONAL_ID' && (
                  <KycPhotoPicker
                    label="صورة ظهر البطاقة الشخصية"
                    helper="إلزامية عند اختيار بطاقة الرقم القومي"
                    required
                    value={idDocBack}
                    error={idDocBackErr}
                    shakeKey={shakeKey}
                    onChange={(media) => {
                      setIdDocBack(media);
                      clearServerError();
                    }}
                  />
                )}

                <View style={styles.navBtnsRow}>
                  <TouchableOpacity
                    onPress={() => setStep(1)}
                    style={[styles.prevBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <ArrowRight size={17} color={colors.text} />
                    <Text style={[styles.prevBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                      السابق
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.flexTwo}>
                    <AnimatedSubmitButton
                      title="التالي: المركبة والصور"
                      dimmed={!isStep2Valid}
                      onPress={goNextStep}
                    />
                  </View>
                </View>
              </Animated.View>
            )}

            {step === 3 && (
              <Animated.View entering={FadeInDown.duration(220)} style={styles.stepContent}>
                <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.extraBold }]}>
                  بيانات وصور المركبة
                </Text>
                <Text style={[styles.sectionDesc, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  اختر وسيلة التوصيل وأرفق صور المركبة واللوحة للتحقق النهائي
                </Text>

                {/* Vehicle Type Selection */}
                <View style={styles.inputGroup}>
                  <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.bold }]}>
                    نوع وسيلة التوصيل <Text style={{ color: colors.primary }}>*</Text>
                  </Text>
                  <View style={styles.vehicleOptionsRow}>
                    {VEHICLE_OPTIONS.map((opt) => {
                      const isSelected = vehicleType === opt.key;
                      const IconComp = opt.icon;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => {
                            setVehicleType(opt.key);
                            clearServerError();
                          }}
                          activeOpacity={0.8}
                          style={[
                            styles.vehicleCard,
                            {
                              backgroundColor: isSelected ? colors.primaryLight : colors.surface,
                              borderColor: isSelected ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <IconComp size={22} color={isSelected ? colors.primary : colors.textSecondary} />
                          <Text
                            style={[
                              styles.vehicleLabel,
                              {
                                color: isSelected ? colors.primary : colors.textSecondary,
                                fontFamily: isSelected ? Fonts.bold : Fonts.medium,
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {vehicleType === 'BICYCLE' ? (
                  <View style={[styles.bicycleNote, { backgroundColor: colors.infoLight, borderColor: colors.infoBorder }]}>
                    <Bike size={18} color={colors.info} />
                    <Text style={[styles.bicycleNoteText, { color: colors.info, fontFamily: Fonts.medium }]}>
                      لا تتطلب الدراجة الهوائية رقم لوحة أو صور لوحة؛ يمكنك إرفاق صورة الدراجة وصورتك معها اختيارياً أو إرسال الطلب مباشرة.
                    </Text>
                  </View>
                ) : (
                  <AnimatedAuthInput
                    label="رقم اللوحة المرورية"
                    required
                    placeholder="مثال: أ ب ج 1234"
                    value={licensePlate}
                    onChangeText={(val) => {
                      setLicensePlate(normalizeDigits(val));
                      clearServerError();
                    }}
                    onBlur={() => markTouched('licensePlate')}
                    error={plateErr}
                    isValid={!validateLicensePlate(licensePlate, vehicleType)}
                    shakeKey={shakeKey}
                    leadingIcon={<Hash size={17} color={plateErr ? colors.danger : colors.textSecondary} />}
                  />
                )}

                <KycPhotoPicker
                  label={vehicleType === 'CAR' ? 'صورة السيارة' : vehicleType === 'BICYCLE' ? 'صورة الدراجة الهوائية' : 'صورة المكنة / الموتوسيكل'}
                  helper="صورة كاملة واضحة للمركبة من الجانب أو الأمام"
                  required={requiresMotorVehicleMedia}
                  value={vehiclePhoto}
                  error={vehiclePhotoErr}
                  shakeKey={shakeKey}
                  onChange={(media) => {
                    setVehiclePhoto(media);
                    clearServerError();
                  }}
                />

                {requiresMotorVehicleMedia && (
                  <KycPhotoPicker
                    label="صورة اللوحة المرورية"
                    helper="صورة مقربة وواضحة لرقم وحروف اللوحة"
                    required
                    value={platePhoto}
                    error={platePhotoErr}
                    shakeKey={shakeKey}
                    onChange={(media) => {
                      setPlatePhoto(media);
                      clearServerError();
                    }}
                  />
                )}

                <KycPhotoPicker
                  label={
                    vehicleType === 'BICYCLE'
                      ? 'صورتك مع الدراجة الهوائية'
                      : 'صورتك مع المكنة واللوحة'
                  }
                  helper={
                    vehicleType === 'BICYCLE'
                      ? 'صورة توضح وقوفك بجانب الدراجة'
                      : 'صورة واضحة يظهر فيها وجهك بجانب المركبة مع ظهور رقم اللوحة'
                  }
                  required={requiresMotorVehicleMedia}
                  value={selfieWithVehiclePhoto}
                  error={selfieErr}
                  shakeKey={shakeKey}
                  onChange={(media) => {
                    setSelfieWithVehiclePhoto(media);
                    clearServerError();
                  }}
                />

                <View style={styles.navBtnsRow}>
                  <TouchableOpacity
                    onPress={() => setStep(2)}
                    disabled={isLoading}
                    style={[styles.prevBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <ArrowRight size={17} color={colors.text} />
                    <Text style={[styles.prevBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                      السابق
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.flexTwo}>
                    <AnimatedSubmitButton
                      title="إرسال طلب الانضمام"
                      loading={isLoading}
                      dimmed={!isStep3Valid}
                      onPress={() => void handleRegister()}
                    />
                  </View>
                </View>
              </Animated.View>
            )}

            {/* Login Link */}
            <TouchableOpacity
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
              style={styles.loginLink}
            >
              <Text style={[styles.loginLinkText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                لديك حساب بالفعل؟{' '}
                <Text style={{ color: colors.primary, fontFamily: Fonts.bold }}>
                  تسجيل الدخول
                </Text>
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  container: { flex: 1 },
  flexOne: { flex: 1 },
  flexTwo: { flex: 2 },
  topHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeaderTitle: { fontSize: 16.5 },
  headerSpacer: { width: 38 },
  scrollContent: {
    flexGrow: 1,
    padding: Spacing.lg,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
  },
  stepperWrap: {
    marginBottom: Spacing.md,
  },
  stepperRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  stepChip: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  stepNum: {
    fontSize: 12,
  },
  stepLabel: {
    fontSize: 11,
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 8,
    marginBottom: Spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  formCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  stepContent: {
    gap: Spacing.md,
  },
  sectionTitle: {
    fontSize: 19,
    textAlign: 'right',
  },
  sectionDesc: {
    fontSize: 12.5,
    textAlign: 'right',
    lineHeight: 19,
    marginTop: -6,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row-reverse',
    gap: Spacing.md,
  },
  inputGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    textAlign: 'right',
  },
  waToggle: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  waToggleText: {
    fontSize: 12.5,
    flex: 1,
    textAlign: 'right',
  },
  vehicleOptionsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  vehicleCard: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  vehicleLabel: {
    fontSize: 11,
    textAlign: 'center',
  },
  bicycleNote: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  bicycleNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'right',
  },
  navBtnsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  prevBtn: {
    flex: 1,
    height: 52,
    borderRadius: Radius.lg,
    borderWidth: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  prevBtnText: {
    fontSize: 14,
  },
  loginLink: {
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  loginLinkText: {
    fontSize: 13,
    textAlign: 'center',
  },
});
