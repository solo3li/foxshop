import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import {
  Bike,
  Motorbike,
  Car,
  AlertCircle,
  MessageCircle,
  CreditCard,
  FileBadge,
  BookOpen,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { useUsernameAvailability } from '../../hooks/useUsernameAvailability';
import { Fonts, Radius } from '../../constants/theme';
import {
  AnimatedAuthInput,
  AnimatedSubmitButton,
  PasswordStrengthMeter,
} from '../../components/auth/AnimatedAuthFields';
import { DriverAuthStepShell } from '../../components/auth/DriverAuthStepShell';
import { KycPhotoPicker } from '../../components/auth/KycPhotoPicker';
import type { PickedMedia } from '../../utils/mediaPicker';
import {
  formatEgyptianPhoneInput,
  getPasswordRules,
  getUsernameRules,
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

type StepNum = 1 | 2 | 3 | 4;

const STEP_META: Record<StepNum, { title: string; subtitle: string; nextLabel: string }> = {
  1: {
    title: 'البيانات الشخصية والتواصل',
    subtitle: 'أدخل اسمك ورقم موبايلك وواتسابك لإنشاء حساب الكابتن.',
    nextLabel: 'التالي: كلمة المرور',
  },
  2: {
    title: 'أنشئ كلمة مرور قوية',
    subtitle: 'اختر كلمة مرور آمنة مكوّنة من 6 خانات على الأقل لحماية حسابك وأرباحك.',
    nextLabel: 'التالي: الهوية والمستندات',
  },
  3: {
    title: 'الهوية والمستندات الرسمية',
    subtitle: 'أرفق صورتك الشخصية وصورة واضحة لأصل مستند إثبات الشخصية للمراجعة والاعتماد.',
    nextLabel: 'التالي: المركبة والصور',
  },
  4: {
    title: 'بيانات وصور المركبة',
    subtitle: 'اختر وسيلة التوصيل وأرفق صور المركبة واللوحة للتحقق النهائي.',
    nextLabel: 'إرسال طلب الانضمام',
  },
};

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
  const confirmPasswordRef = useRef<TextInput>(null);

  const [step, setStep] = useState<StepNum>(1);
  const [stepDir, setStepDir] = useState<'forward' | 'back'>('forward');

  // Step 1 fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [whatsappSameAsPhone, setWhatsappSameAsPhone] = useState(true);
  const [whatsappNumber, setWhatsappNumber] = useState('');

  // Step 2 fields
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Step 3 KYC identity fields
  const [personalPhoto, setPersonalPhoto] = useState<PickedMedia | null>(null);
  const [idDocumentType, setIdDocumentType] = useState<IdDocType>('NATIONAL_ID');
  const [nationalId, setNationalId] = useState('');
  const [idDocFront, setIdDocFront] = useState<PickedMedia | null>(null);
  const [idDocBack, setIdDocBack] = useState<PickedMedia | null>(null);

  // Step 4 vehicle fields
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

  const isUsernameLocallyValid = !validateUsername(username);
  const usernameAvailability = useUsernameAvailability(username, isUsernameLocallyValid);

  const isStep1Valid =
    !validatePersonName(firstName, 'الاسم الأول', true) &&
    !validatePersonName(lastName, 'الاسم الأخير', true) &&
    isUsernameLocallyValid &&
    usernameAvailability !== 'taken' &&
    !validateEgyptianPhone(phoneNumber) &&
    !validateEgyptianWhatsapp(effectiveWhatsapp);

  // Step 2 validations
  const s2Sub = Boolean(stepSubmitted[2]);
  const passwordErr = (touched.password || s2Sub) ? validateNewPassword(password) : null;
  const confirmErr = (touched.confirmPassword || s2Sub) ? validateConfirmPassword(password, confirmPassword) : null;
  const isConfirmMatch = Boolean(confirmPassword) && !validateConfirmPassword(password, confirmPassword);
  const liveConfirmErr =
    confirmErr ||
    (confirmPassword.length >= password.length && confirmPassword.length > 0 && password !== confirmPassword
      ? 'كلمتا المرور غير متطابقتين'
      : null);
  const isStep2Valid =
    !validateNewPassword(password) && !validateConfirmPassword(password, confirmPassword);

  // Step 3 validations
  const s3Sub = Boolean(stepSubmitted[3]);
  const personalPhotoErr = s3Sub && !personalPhoto ? 'الصورة الشخصية للكابتن مطلوبة' : null;
  const nationalIdErr = (touched.nationalId || s3Sub) ? validateNationalId(nationalId, idDocumentType) : null;
  const idDocFrontErr =
    s3Sub && !idDocFront
      ? idDocumentType === 'NATIONAL_ID'
        ? 'صورة وجه البطاقة الشخصية مطلوبة'
        : idDocumentType === 'PASSPORT'
        ? 'صورة أصل جواز السفر مطلوبة'
        : 'صورة أصل شهادة الميلاد مطلوبة'
      : null;
  const idDocBackErr =
    s3Sub && idDocumentType === 'NATIONAL_ID' && !idDocBack
      ? 'صورة ظهر البطاقة الشخصية مطلوبة'
      : null;

  const isStep3Valid =
    Boolean(personalPhoto) &&
    !validateNationalId(nationalId, idDocumentType) &&
    Boolean(idDocFront) &&
    (idDocumentType !== 'NATIONAL_ID' || Boolean(idDocBack));

  // Step 4 validations
  const s4Sub = Boolean(stepSubmitted[4]);
  const requiresMotorVehicleMedia = vehicleType !== 'BICYCLE';
  const plateErr = (touched.licensePlate || s4Sub) ? validateLicensePlate(licensePlate, vehicleType) : null;
  const vehiclePhotoErr = s4Sub && requiresMotorVehicleMedia && !vehiclePhoto ? 'صورة المركبة مطلوبة' : null;
  const platePhotoErr = s4Sub && requiresMotorVehicleMedia && !platePhoto ? 'صورة اللوحة مطلوبة' : null;
  const selfieErr =
    s4Sub && requiresMotorVehicleMedia && !selfieWithVehiclePhoto
      ? 'صورتك مع المركبة واللوحة مطلوبة للتحقق'
      : null;

  const isStep4Valid =
    !validateLicensePlate(licensePlate, vehicleType) &&
    (!requiresMotorVehicleMedia ||
      (Boolean(vehiclePhoto) && Boolean(platePhoto) && Boolean(selfieWithVehiclePhoto)));

  const triggerErrorFeedback = () => {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
    setShakeKey((k) => k + 1);
  };

  const goToStep = (next: StepNum, dir: 'forward' | 'back') => {
    setStepDir(dir);
    setStep(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const goNextStep = () => {
    clearServerError();
    if (step === 1) {
      setStepSubmitted((p) => ({ ...p, 1: true }));
      if (!isStep1Valid) return triggerErrorFeedback();
      goToStep(2, 'forward');
    } else if (step === 2) {
      setStepSubmitted((p) => ({ ...p, 2: true }));
      if (!isStep2Valid) return triggerErrorFeedback();
      goToStep(3, 'forward');
    } else if (step === 3) {
      setStepSubmitted((p) => ({ ...p, 3: true }));
      if (!isStep3Valid) return triggerErrorFeedback();
      goToStep(4, 'forward');
    }
  };

  const handleBack = () => {
    clearServerError();
    if (step > 1) {
      goToStep((step - 1) as StepNum, 'back');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/auth/login');
    }
  };

  const handleRegister = async () => {
    clearServerError();
    setStepSubmitted({ 1: true, 2: true, 3: true, 4: true });

    if (!isStep1Valid) {
      goToStep(1, 'back');
      return triggerErrorFeedback();
    }
    if (!isStep2Valid) {
      goToStep(2, 'back');
      return triggerErrorFeedback();
    }
    if (!isStep3Valid || !personalPhoto || !idDocFront) {
      goToStep(3, 'back');
      return triggerErrorFeedback();
    }
    if (!isStep4Valid) {
      return triggerErrorFeedback();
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

  const currentStepReady =
    step === 1 ? isStep1Valid : step === 2 ? isStep2Valid : step === 3 ? isStep3Valid : isStep4Valid;

  return (
    <DriverAuthStepShell
      step={step}
      totalSteps={4}
      stepDirection={stepDir}
      showBrand={step === 1}
      title={STEP_META[step].title}
      subtitle={STEP_META[step].subtitle}
      onBack={handleBack}
      scrollRef={scrollRef}
      rightAction={
        <TouchableOpacity
          onPress={() => router.replace('/auth/login')}
          activeOpacity={0.75}
          style={[styles.loginChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Text style={[styles.loginChipText, { color: colors.primary, fontFamily: Fonts.bold }]}>
            لدي حساب
          </Text>
        </TouchableOpacity>
      }
      footer={
        step < 4 ? (
          <AnimatedSubmitButton
            title={STEP_META[step].nextLabel}
            dimmed={!currentStepReady}
            onPress={goNextStep}
          />
        ) : (
          <AnimatedSubmitButton
            title={STEP_META[4].nextLabel}
            loading={isLoading}
            dimmed={!isStep4Valid}
            onPress={() => void handleRegister()}
          />
        )
      }
    >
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

      {step === 1 ? (
        <>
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
                autoFocus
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
            placeholder="ahmed_driver"
            value={username}
            onChangeText={(val) => {
              setUsername(normalizeDigits(val));
              clearServerError();
            }}
            onBlur={() => markTouched('username')}
            error={usernameErr}
            isValid={isUsernameLocallyValid && usernameAvailability !== 'taken'}
            availability={usernameAvailability}
            rules={getUsernameRules(username)}
            shakeKey={shakeKey}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            returnKeyType="next"
            onSubmitEditing={() => phoneRef.current?.focus()}
          />

          <AnimatedAuthInput
            ref={phoneRef}
            label="رقم الموبايل"
            required
            hint="010 / 011 / 012 / 015"
            placeholder="010 1234 5678"
            value={phoneNumber}
            onChangeText={(val) => {
              const formatted = formatEgyptianPhoneInput(val);
              setPhoneNumber(formatted);
              if (whatsappSameAsPhone) setWhatsappNumber(formatted);
              clearServerError();
            }}
            onBlur={() => markTouched('phoneNumber')}
            error={phoneErr}
            isValid={!validateEgyptianPhone(phoneNumber)}
            shakeKey={shakeKey}
            keyboardType="phone-pad"
            autoComplete="tel"
            returnKeyType="next"
            onSubmitEditing={() => (whatsappSameAsPhone ? goNextStep() : whatsappRef.current?.focus())}
          />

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

          {!whatsappSameAsPhone ? (
            <AnimatedAuthInput
              ref={whatsappRef}
              label="رقم الواتساب"
              required
              hint="010 / 011 / 012 / 015"
              placeholder="010 1234 5678"
              value={whatsappNumber}
              onChangeText={(val) => {
                setWhatsappNumber(formatEgyptianPhoneInput(val));
                clearServerError();
              }}
              onBlur={() => markTouched('whatsappNumber')}
              error={whatsappErr}
              isValid={!validateEgyptianWhatsapp(whatsappNumber)}
              shakeKey={shakeKey}
              keyboardType="phone-pad"
              returnKeyType="next"
              onSubmitEditing={goNextStep}
            />
          ) : null}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <AnimatedAuthInput
            label="كلمة المرور"
            required
            isPassword
            placeholder="أدخل كلمة مرور قوية"
            value={password}
            onChangeText={(val) => {
              setPassword(val);
              clearServerError();
            }}
            onBlur={() => markTouched('password')}
            error={passwordErr}
            isValid={!validateNewPassword(password)}
            rules={getPasswordRules(password)}
            shakeKey={shakeKey}
            autoFocus
            textContentType="newPassword"
            autoComplete="password-new"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
          />

          {password.length > 0 ? <PasswordStrengthMeter password={password} /> : null}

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
            error={liveConfirmErr}
            isValid={isConfirmMatch}
            rules={
              confirmPassword.length > 0
                ? [{ text: 'متطابقة مع كلمة المرور', ok: isConfirmMatch }]
                : undefined
            }
            shakeKey={shakeKey}
            textContentType="newPassword"
            returnKeyType="next"
            onSubmitEditing={goNextStep}
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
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
            hint={idDocumentType === 'PASSPORT' ? 'حروف وأرقام الجواز' : 'يبدأ بـ 2 أو 3'}
            placeholder={idDocumentType === 'PASSPORT' ? 'A12345678' : '29901010123456'}
            value={nationalId}
            onChangeText={(val) => {
              setNationalId(normalizeDigits(val));
              clearServerError();
            }}
            onBlur={() => markTouched('nationalId')}
            error={nationalIdErr}
            isValid={!validateNationalId(nationalId, idDocumentType)}
            counter={
              idDocumentType === 'PASSPORT'
                ? undefined
                : { current: nationalId.replace(/\s+/g, '').length, max: 14 }
            }
            shakeKey={shakeKey}
            keyboardType={idDocumentType === 'PASSPORT' ? 'default' : 'number-pad'}
            maxLength={idDocumentType === 'PASSPORT' ? 20 : 14}
            autoCapitalize="characters"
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

          {idDocumentType === 'NATIONAL_ID' ? (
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
          ) : null}
        </>
      ) : null}

      {step === 4 ? (
        <>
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
                لا تتطلب الدراجة الهوائية رقم لوحة أو صور لوحة؛ يمكنك إرفاق صورة الدراجة اختيارياً أو إرسال الطلب مباشرة.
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
            />
          )}

          <KycPhotoPicker
            label={
              vehicleType === 'CAR'
                ? 'صورة السيارة'
                : vehicleType === 'BICYCLE'
                ? 'صورة الدراجة الهوائية'
                : 'صورة المكنة / الموتوسيكل'
            }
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

          {requiresMotorVehicleMedia ? (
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
          ) : null}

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
        </>
      ) : null}
    </DriverAuthStepShell>
  );
}

const styles = StyleSheet.create({
  loginChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  loginChipText: {
    fontSize: 12.5,
  },
  errorBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
    lineHeight: 19,
  },
  row: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  flexOne: {
    flex: 1,
  },
  waToggle: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  waToggleText: {
    fontSize: 13,
  },
  inputGroup: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    textAlign: 'right',
  },
  vehicleOptionsRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  vehicleCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    gap: 6,
  },
  vehicleLabel: {
    fontSize: 12,
    textAlign: 'center',
  },
  bicycleNote: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  bicycleNoteText: {
    flex: 1,
    fontSize: 12.5,
    textAlign: 'right',
    lineHeight: 19,
  },
});
