import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Image,
  ActivityIndicator,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '../store/themeStore';
import { useAuthStore } from '../store/authStore';
import { api } from '../services/api';
import { Fonts, Radius, Spacing } from '../constants/theme';
import {
  ArrowRight,
  Camera,
  User,
  Check,
  AlertCircle,
  Lock,
  Mail,
  Bike,
  Car,
} from 'lucide-react-native';
import { normalizeMediaUrl } from '../utils/media';

type VehicleType = 'MOTORCYCLE' | 'CAR' | 'BICYCLE';

const VEHICLE_OPTIONS: Array<{ key: VehicleType; label: string; icon: any }> = [
  { key: 'MOTORCYCLE', label: 'دراجة نارية', icon: Bike },
  { key: 'CAR', label: 'سيارة', icon: Car },
  { key: 'BICYCLE', label: 'دراجة هوائية', icon: Bike },
];

export default function EditProfileScreen() {
  const router = useRouter();
  const { colors } = useThemeStore();
  const { user, updateProfile, isLoading } = useAuthStore();

  const [firstName, setFirstName] = useState(user?.first_name || '');
  const [lastName, setLastName] = useState(user?.last_name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState((user as any)?.email || '');
  const [phone, setPhone] = useState(user?.phone_number || '');
  const [vehicleType, setVehicleType] = useState<VehicleType>('MOTORCYCLE');
  const [licensePlate, setLicensePlate] = useState('');

  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<any>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Password change state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    api.get('/api/v1/driver/analytics/').then((res) => {
      if (res.data) {
        if (res.data.vehicle_type_code && ['MOTORCYCLE', 'CAR', 'BICYCLE'].includes(res.data.vehicle_type_code)) {
          setVehicleType(res.data.vehicle_type_code);
        } else if (res.data.vehicle_type) {
          if (String(res.data.vehicle_type).includes('سيارة')) setVehicleType('CAR');
          else if (String(res.data.vehicle_type).includes('هوائية')) setVehicleType('BICYCLE');
          else setVehicleType('MOTORCYCLE');
        }
        if (res.data.license_plate) {
          setLicensePlate(res.data.license_plate);
        }
      }
    }).catch(() => {});
  }, []);

  const handlePickImage = () => {
    if (Platform.OS === 'web') {
      fileInputRef.current?.click();
    }
  };

  const handleFileChange = (e: any) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      const url = URL.createObjectURL(file);
      setPreviewUri(url);
    }
  };

  const handleSaveProfile = async () => {
    if (!firstName.trim()) {
      setProfileError('الرجاء إدخال الاسم الأول');
      return;
    }
    if (!username.trim()) {
      setProfileError('الرجاء إدخال اسم المستخدم');
      return;
    }

    setProfileError(null);
    setProfileSuccess(null);

    const formData = new FormData();
    formData.append('first_name', firstName.trim());
    formData.append('last_name', lastName.trim());
    formData.append('username', username.trim());
    formData.append('email', email.trim());
    formData.append('phone_number', phone.trim());
    formData.append('vehicle_type', vehicleType);
    formData.append('license_plate', licensePlate.trim());

    if (selectedFile) {
      formData.append('avatar', selectedFile);
    }

    const res = await updateProfile(formData);
    if (res.success) {
      setProfileSuccess('تم حفظ تعديلات الملف الشخصي بنجاح');
    } else {
      setProfileError(res.error || 'فشل حفظ التعديلات');
    }
  };

  const handleChangePassword = async () => {
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      setPasswordError('يرجى تعبئة جميع حقول كلمة المرور');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('كلمتا المرور الجديدتان غير متطابقتين');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await api.post('/api/v1/auth/change-password/', {
        old_password: oldPassword,
        new_password: newPassword,
      });
      if (res.data) {
        setPasswordSuccess(res.data.message || 'تم تغيير كلمة المرور بنجاح');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPasswordError(res.error || 'تعذر تغيير كلمة المرور');
      }
    } catch (err: any) {
      setPasswordError(err?.message || 'تعذر تغيير كلمة المرور');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const currentAvatarUrl = previewUri || (user?.avatar ? normalizeMediaUrl(user.avatar) : null);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.75}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.bold }]}>
          تعديل الملف الشخصي
        </Text>
        <View style={{ width: 38 }} />
      </View>

      {Platform.OS === 'web' && (
        <input
          ref={fileInputRef as any}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/jpg"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile & Vehicle Card */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Avatar */}
          <View style={styles.avatarSection}>
            <View style={styles.avatarWrapper}>
              {currentAvatarUrl ? (
                <Image source={{ uri: currentAvatarUrl }} style={styles.avatarImage} />
              ) : (
                <View style={[styles.avatarPlaceholder, { backgroundColor: colors.primaryLight }]}>
                  <User size={44} color={colors.primary} />
                </View>
              )}
              <TouchableOpacity
                onPress={handlePickImage}
                activeOpacity={0.8}
                style={[styles.cameraBadge, { backgroundColor: colors.primary, borderColor: colors.card }]}
              >
                <Camera size={16} color="#FFFFFF" strokeWidth={2.5} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity onPress={handlePickImage} style={styles.changePhotoBtn}>
              <Text style={[styles.changePhotoText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                {currentAvatarUrl ? 'تغيير صورة البروفايل' : 'إضافة صورة شخصية'}
              </Text>
            </TouchableOpacity>
          </View>

          {profileError && (
            <View style={[styles.alertBox, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}>
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.alertText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {profileError}
              </Text>
            </View>
          )}

          {profileSuccess && (
            <View style={[styles.alertBox, { backgroundColor: colors.successLight, borderColor: colors.success }]}>
              <Check size={18} color={colors.success} />
              <Text style={[styles.alertText, { color: colors.success, fontFamily: Fonts.medium }]}>
                {profileSuccess}
              </Text>
            </View>
          )}

          <View style={styles.rowFields}>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                الاسم الأول
              </Text>
              <TextInput
                value={firstName}
                onChangeText={setFirstName}
                placeholder="الاسم الأول"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
              />
            </View>
            <View style={styles.halfField}>
              <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
                اسم العائلة
              </Text>
              <TextInput
                value={lastName}
                onChangeText={setLastName}
                placeholder="اسم العائلة"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            اسم المستخدم (Username)
          </Text>
          <TextInput
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            placeholder="اسم المستخدم"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            البريد الإلكتروني للدخول (Email)
          </Text>
          <View style={styles.iconInputWrap}>
            <Mail size={16} color={colors.textMuted} style={styles.inputLeftIcon} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="example@domain.com"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
            />
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            رقم الهاتف
          </Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="رقم الهاتف"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            نوع المركبة
          </Text>
          <View style={styles.vehicleRow}>
            {VEHICLE_OPTIONS.map((v) => {
              const active = vehicleType === v.key;
              const IconComp = v.icon;
              return (
                <TouchableOpacity
                  key={v.key}
                  onPress={() => setVehicleType(v.key)}
                  activeOpacity={0.8}
                  style={[
                    styles.vehicleBtn,
                    {
                      backgroundColor: active ? colors.primaryLight : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <IconComp size={16} color={active ? colors.primary : colors.textSecondary} />
                  <Text
                    style={[
                      styles.vehicleBtnText,
                      { color: active ? colors.primary : colors.text, fontFamily: active ? Fonts.bold : Fonts.medium },
                    ]}
                  >
                    {v.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            رقم لوحة المركبة
          </Text>
          <TextInput
            value={licensePlate}
            onChangeText={setLicensePlate}
            placeholder="مثال: أ ب ج 1234"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <TouchableOpacity
            onPress={handleSaveProfile}
            disabled={isLoading}
            activeOpacity={0.85}
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          >
            {isLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Check size={18} color="#FFFFFF" />
                <Text style={[styles.primaryBtnText, { fontFamily: Fonts.bold }]}>
                  حفظ تعديلات الحساب
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Password Change Card */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <Lock size={18} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
              تغيير كلمة المرور
            </Text>
          </View>

          {passwordError && (
            <View style={[styles.alertBox, { backgroundColor: colors.dangerLight, borderColor: colors.danger }]}>
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.alertText, { color: colors.danger, fontFamily: Fonts.medium }]}>
                {passwordError}
              </Text>
            </View>
          )}

          {passwordSuccess && (
            <View style={[styles.alertBox, { backgroundColor: colors.successLight, borderColor: colors.success }]}>
              <Check size={18} color={colors.success} />
              <Text style={[styles.alertText, { color: colors.success, fontFamily: Fonts.medium }]}>
                {passwordSuccess}
              </Text>
            </View>
          )}

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            كلمة المرور الحالية
          </Text>
          <TextInput
            value={oldPassword}
            onChangeText={setOldPassword}
            secureTextEntry
            placeholder="••••••••"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            كلمة المرور الجديدة
          </Text>
          <TextInput
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="6 أحرف على الأقل"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <Text style={[styles.label, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            تأكيد كلمة المرور الجديدة
          </Text>
          <TextInput
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            placeholder="أعد إدخال كلمة المرور الجديدة"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text, fontFamily: Fonts.medium }]}
          />

          <TouchableOpacity
            onPress={handleChangePassword}
            disabled={isChangingPassword}
            activeOpacity={0.85}
            style={[styles.secondaryBtn, { backgroundColor: colors.surface, borderColor: colors.primary }]}
          >
            {isChangingPassword ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <Lock size={16} color={colors.primary} />
                <Text style={[styles.secondaryBtnText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                  تحديث كلمة المرور
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
  },
  header: {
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
  title: {
    fontSize: 17,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatarImage: {
    width: 92,
    height: 92,
    borderRadius: 46,
  },
  avatarPlaceholder: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePhotoBtn: {
    marginTop: 8,
  },
  changePhotoText: {
    fontSize: 13,
  },
  alertBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  alertText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
  },
  rowFields: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  halfField: {
    flex: 1,
  },
  label: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 4,
  },
  input: {
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
    textAlign: 'right',
  },
  iconInputWrap: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    position: 'relative',
  },
  inputLeftIcon: {
    position: 'absolute',
    left: 12,
    zIndex: 1,
  },
  vehicleRow: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  vehicleBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  vehicleBtnText: {
    fontSize: 12,
  },
  primaryBtn: {
    marginTop: 12,
    height: 48,
    borderRadius: Radius.lg,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
  },
  sectionHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 16,
  },
  secondaryBtn: {
    marginTop: 12,
    height: 46,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 14,
  },
});
