import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import {
  AlertCircle,
  ArrowRight,
  Bike,
  Camera,
  Car,
  CheckCircle2,
  Upload,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { Fonts, Shadows } from '../../constants/theme';
import { pickImageCrossPlatform, type PickedMedia } from '../../utils/mediaPicker';
import { normalizeDigits } from '../../utils/authValidation';

type VehicleType = 'MOTORCYCLE' | 'CAR' | 'BICYCLE';
type IdDocType = 'NATIONAL_ID' | 'PASSPORT' | 'BIRTH_CERTIFICATE';

const VEHICLES: Array<{ id: VehicleType; label: string }> = [
  { id: 'MOTORCYCLE', label: 'دراجة نارية' },
  { id: 'CAR', label: 'سيارة' },
  { id: 'BICYCLE', label: 'دراجة هوائية' },
];

const ID_TYPES: Array<{ id: IdDocType; label: string }> = [
  { id: 'NATIONAL_ID', label: 'بطاقة رقم قومي' },
  { id: 'PASSPORT', label: 'جواز سفر' },
  { id: 'BIRTH_CERTIFICATE', label: 'شهادة ميلاد' },
];

export default function DriverResubmitDocumentsScreen() {
  const router = useRouter();
  const colors = useThemeStore((s) => s.colors);

  const driverProfile = useAuthStore((s) => s.driverProfile);
  const rejectionReason = useAuthStore((s) => s.rejectionReason);
  const resubmitDocuments = useAuthStore((s) => s.resubmitDocuments);
  const isLoading = useAuthStore((s) => s.isLoading);

  const existingDocs = driverProfile?.submitted_docs || {};

  const [vehicleType, setVehicleType] = useState<VehicleType>(
    ((driverProfile?.vehicle_type as VehicleType) || 'MOTORCYCLE')
  );
  const [licensePlate, setLicensePlate] = useState(driverProfile?.license_plate || '');
  const [idDocType, setIdDocType] = useState<IdDocType>(
    ((driverProfile?.id_document_type as IdDocType) || 'NATIONAL_ID')
  );
  const [nationalId, setNationalId] = useState('');

  const [personalPhoto, setPersonalPhoto] = useState<PickedMedia | null>(null);
  const [idFront, setIdFront] = useState<PickedMedia | null>(null);
  const [idBack, setIdBack] = useState<PickedMedia | null>(null);
  const [vehiclePhoto, setVehiclePhoto] = useState<PickedMedia | null>(null);
  const [platePhoto, setPlatePhoto] = useState<PickedMedia | null>(null);
  const [selfieVehicle, setSelfieVehicle] = useState<PickedMedia | null>(null);

  const [formError, setFormError] = useState<string | null>(null);

  const pickInto = async (setter: (m: PickedMedia | null) => void) => {
    setFormError(null);
    const picked = await pickImageCrossPlatform();
    if (picked) setter(picked);
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (vehicleType !== 'BICYCLE' && !licensePlate.trim()) {
      setFormError('يرجى إدخال رقم اللوحة المعدنية للمركبة.');
      return;
    }
    const cleanNid = normalizeDigits(nationalId).replace(/\s+/g, '').trim();
    if (cleanNid) {
      if ((idDocType === 'NATIONAL_ID' || idDocType === 'BIRTH_CERTIFICATE') && !/^[23]\d{13}$/.test(cleanNid)) {
        setFormError('الرقم القومي يجب أن يتكون من 14 رقماً صحيحاً ويبدأ بـ 2 أو 3.');
        return;
      }
      if (idDocType === 'PASSPORT' && !/^[a-zA-Z0-9]{6,20}$/.test(cleanNid)) {
        setFormError('رقم جواز السفر يجب أن يكون من 6 إلى 20 حرفاً أو رقماً.');
        return;
      }
    }

    const res = await resubmitDocuments({
      vehicle_type: vehicleType,
      license_plate: vehicleType === 'BICYCLE' ? '' : normalizeDigits(licensePlate).trim(),
      id_document_type: idDocType,
      ...(cleanNid ? { national_id: idDocType === 'PASSPORT' ? cleanNid.toUpperCase() : cleanNid } : {}),
      personal_photo: personalPhoto,
      id_document_front: idFront,
      id_document_back: idBack,
      vehicle_photo: vehiclePhoto,
      plate_photo: vehicleType === 'BICYCLE' ? null : platePhoto,
      selfie_with_vehicle_photo: selfieVehicle,
    });

    if (!res.success) {
      setFormError(res.error || 'تعذر إعادة إرسال المستندات.');
      return;
    }

    const okMsg = res.message || 'تم إعادة إرسال مستنداتك للمراجعة بنجاح.';
    if (Platform.OS === 'web') {
      router.replace('/(tabs)');
    } else {
      Alert.alert('تم إعادة الإرسال', okMsg, [
        { text: 'حسناً', onPress: () => router.replace('/(tabs)') },
      ]);
    }
  };

  const renderPhotoRow = (
    label: string,
    picked: PickedMedia | null,
    hasExisting: boolean | undefined,
    setter: (m: PickedMedia | null) => void
  ) => (
    <TouchableOpacity
      onPress={() => void pickInto(setter)}
      activeOpacity={0.8}
      style={[
        styles.photoRow,
        {
          backgroundColor: colors.surface,
          borderColor: picked ? colors.primary : colors.borderLight,
        },
      ]}
    >
      <View style={styles.photoRowLeft}>
        {picked ? (
          <ExpoImage source={{ uri: picked.uri }} style={styles.photoThumb} contentFit="cover" />
        ) : (
          <View style={[styles.photoIconBox, { backgroundColor: colors.card }]}>
            <Camera size={18} color={hasExisting ? colors.success : colors.primary} />
          </View>
        )}
        <View style={styles.photoTextCol}>
          <Text style={[styles.photoLabel, { color: colors.text }]}>{label}</Text>
          <Text
            style={[
              styles.photoSub,
              { color: picked ? colors.primary : hasExisting ? colors.success : colors.textSecondary },
            ]}
          >
            {picked
              ? 'تم اختيار صورة جديدة'
              : hasExisting
              ? 'مرفوعة سابقاً · اضغط لاستبدالها'
              : 'اضغط لاختيار صورة واضحة'}
          </Text>
        </View>
      </View>

      {picked || hasExisting ? (
        <CheckCircle2 size={18} color={picked ? colors.primary : colors.success} />
      ) : (
        <Upload size={17} color={colors.textMuted} />
      )}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.borderLight },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>
          تعديل وإعادة إرسال المستندات
        </Text>
        <View style={{ width: 38 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.container}>
          {rejectionReason ? (
            <View
              style={[
                styles.reasonBanner,
                { backgroundColor: `${colors.danger}10`, borderColor: `${colors.danger}30` },
              ]}
            >
              <AlertCircle size={18} color={colors.danger} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.reasonTitle, { color: colors.danger }]}>سبب الرفض السابق</Text>
                <Text style={[styles.reasonBody, { color: colors.text }]}>{rejectionReason}</Text>
              </View>
            </View>
          ) : null}

          {formError ? (
            <View
              style={[
                styles.reasonBanner,
                { backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` },
              ]}
            >
              <AlertCircle size={17} color={colors.danger} />
              <Text style={[styles.reasonBody, { color: colors.danger, flex: 1 }]}>{formError}</Text>
            </View>
          ) : null}

          {/* Vehicle Details */}
          <View
            style={[
              styles.card,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <Text style={[styles.cardTitle, { color: colors.text }]}>بيانات المركبة</Text>
            <View style={styles.chipRow}>
              {VEHICLES.map((v) => {
                const active = vehicleType === v.id;
                return (
                  <TouchableOpacity
                    key={v.id}
                    onPress={() => setVehicleType(v.id)}
                    style={[
                      styles.choiceChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.borderLight,
                      },
                    ]}
                  >
                    {v.id === 'CAR' ? (
                      <Car size={14} color={active ? '#FFF' : colors.text} />
                    ) : (
                      <Bike size={14} color={active ? '#FFF' : colors.text} />
                    )}
                    <Text
                      style={[
                        styles.choiceChipText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {v.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {vehicleType !== 'BICYCLE' && (
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                  رقم اللوحة المعدنية
                </Text>
                <TextInput
                  value={licensePlate}
                  onChangeText={setLicensePlate}
                  placeholder="مثال: أ ب ج 1234"
                  placeholderTextColor={colors.textMuted}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.borderLight,
                      color: colors.text,
                    },
                  ]}
                />
              </View>
            )}
          </View>

          {/* Identity Details */}
          <View
            style={[
              styles.card,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <Text style={[styles.cardTitle, { color: colors.text }]}>بيانات الهوية</Text>
            <View style={styles.chipRow}>
              {ID_TYPES.map((d) => {
                const active = idDocType === d.id;
                return (
                  <TouchableOpacity
                    key={d.id}
                    onPress={() => setIdDocType(d.id)}
                    style={[
                      styles.choiceChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.borderLight,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.choiceChipText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {d.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
                تحديث رقم الهوية (اختياري — اتركه فارغاً للإبقاء على الحالي{' '}
                {driverProfile?.national_id_masked || ''})
              </Text>
              <TextInput
                value={nationalId}
                onChangeText={setNationalId}
                placeholder="أدخل الرقم الجديد فقط في حال التعديل"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.borderLight,
                    color: colors.text,
                  },
                ]}
              />
            </View>
          </View>

          {/* KYC Photos */}
          <View
            style={[
              styles.card,
              Shadows.soft,
              { backgroundColor: colors.card, borderColor: colors.borderLight },
            ]}
          >
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              المستندات والصور (اضغط فقط على الصورة التي تريد استبدالها)
            </Text>
            <View style={{ gap: 10 }}>
              {renderPhotoRow(
                'الصورة الشخصية الواضحة',
                personalPhoto,
                existingDocs.personal_photo,
                setPersonalPhoto
              )}
              {renderPhotoRow(
                'صورة الهوية (الوجه الأمامي)',
                idFront,
                existingDocs.id_document_front,
                setIdFront
              )}
              {idDocType === 'NATIONAL_ID' &&
                renderPhotoRow(
                  'صورة الهوية (الوجه الخلفي)',
                  idBack,
                  existingDocs.id_document_back,
                  setIdBack
                )}
              {vehicleType !== 'BICYCLE' && (
                <>
                  {renderPhotoRow(
                    'صورة المركبة',
                    vehiclePhoto,
                    existingDocs.vehicle_photo,
                    setVehiclePhoto
                  )}
                  {renderPhotoRow(
                    'صورة اللوحة المعدنية',
                    platePhoto,
                    existingDocs.plate_photo,
                    setPlatePhoto
                  )}
                  {renderPhotoRow(
                    'صورة الكابتن مع المركبة واللوحة',
                    selfieVehicle,
                    existingDocs.selfie_with_vehicle_photo,
                    setSelfieVehicle
                  )}
                </>
              )}
            </View>
          </View>

          <TouchableOpacity
            onPress={() => void handleSubmit()}
            disabled={isLoading}
            activeOpacity={0.85}
            style={[styles.submitBtn, { backgroundColor: colors.primary, opacity: isLoading ? 0.7 : 1 }]}
          >
            {isLoading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Upload size={17} color="#FFFFFF" />
                <Text style={styles.submitBtnText}>إعادة إرسال الطلب للمراجعة</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 15.5,
    fontFamily: Fonts.bold,
  },
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  container: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    gap: 14,
  },
  reasonBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  reasonTitle: {
    fontSize: 12.5,
    fontFamily: Fonts.extraBold,
  },
  reasonBody: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    lineHeight: 20,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 14.5,
    fontFamily: Fonts.extraBold,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  choiceChipText: {
    fontSize: 12.5,
    fontFamily: Fonts.bold,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
    fontFamily: Fonts.medium,
    textAlign: 'right',
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  photoRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  photoIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoThumb: {
    width: 44,
    height: 44,
    borderRadius: 12,
  },
  photoTextCol: {
    flex: 1,
    gap: 2,
  },
  photoLabel: {
    fontSize: 13.5,
    fontFamily: Fonts.bold,
  },
  photoSub: {
    fontSize: 11.5,
    fontFamily: Fonts.regular,
  },
  submitBtn: {
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: Fonts.extraBold,
  },
});
