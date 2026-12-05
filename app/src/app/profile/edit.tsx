import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Platform,
  Image,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Camera,
  User as UserIcon,
  AtSign,
  Mail,
  Phone,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react-native';
import { useAuthStore } from '../../store/authStore';
import { useTheme } from '../../hooks/use-theme';
import { normalizeMediaUrl } from '../../utils/media';

export default function EditProfileScreen() {
  const router = useRouter();
  const colors = useTheme();
  const { user, updateProfile, changePassword, isLoading, error, clearError } = useAuthStore();

  // Profile fields
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [avatarFile, setAvatarFile] = useState<any>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Password fields
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (user) {
      setUsername(user.username || '');
      setFirstName(user.first_name || '');
      setLastName(user.last_name || '');
      setEmail(user.email || '');
      setPhoneNumber(user.phone_number || '');
    }
    clearError();
  }, [user]);

  useEffect(() => {
    return () => {
      if (avatarPreview && typeof URL !== 'undefined' && URL.revokeObjectURL) {
        try {
          URL.revokeObjectURL(avatarPreview);
        } catch {}
      }
    };
  }, [avatarPreview]);

  const handleAvatarPick = () => {
    if (Platform.OS === 'web') {
      fileInputRef.current?.click();
    }
  };

  const handleFileChange = (e: any) => {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarFile(file);
      const url = URL.createObjectURL(file);
      setAvatarPreview(url);
      setProfileSuccess(null);
      setProfileError(null);
    }
  };

  const handleSaveProfile = async () => {
    setProfileSuccess(null);
    setProfileError(null);

    if (!username.trim()) {
      setProfileError('يرجى إدخال اسم المستخدم');
      return;
    }
    if (!firstName.trim()) {
      setProfileError('يرجى إدخال الاسم الأول');
      return;
    }

    let ok = false;
    if (avatarFile) {
      const fd = new FormData();
      fd.append('username', username.trim());
      fd.append('first_name', firstName.trim());
      fd.append('last_name', lastName.trim());
      fd.append('email', email.trim());
      fd.append('phone_number', phoneNumber.trim());
      fd.append('avatar', avatarFile);
      ok = await updateProfile(fd);
    } else {
      ok = await updateProfile({
        username: username.trim(),
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
        phone_number: phoneNumber.trim(),
      });
    }

    if (ok) {
      setAvatarFile(null);
      setProfileSuccess('تم حفظ تعديلات الملف الشخصي بنجاح');
    }
  };

  const handleUpdatePassword = async () => {
    setPassSuccess(null);
    setPassError(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      setPassError('يرجى ملء جميع حقول كلمة المرور');
      return;
    }
    if (newPassword.length < 6) {
      setPassError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('كلمة المرور الجديدة وتأكيدها غير متطابقتين');
      return;
    }

    setIsChangingPass(true);
    const res = await changePassword({
      old_password: oldPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    setIsChangingPass(false);

    if (res.ok) {
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassSuccess('تم تغيير كلمة المرور بنجاح');
    } else {
      setPassError(res.error || 'تعذر تغيير كلمة المرور');
    }
  };

  const currentAvatarUri = avatarPreview || (user?.avatar ? normalizeMediaUrl(user.avatar) : '');
  const initialLetter = (user?.first_name?.[0] || user?.username?.[0] || 'F').toUpperCase();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.borderSubtle }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/account'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.7}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>تعديل الملف الشخصي</Text>
        <View style={{ width: 38 }} />
      </View>

      {Platform.OS === 'web' && (
        <input
          ref={fileInputRef as any}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Section 1: Avatar */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
            <TouchableOpacity onPress={handleAvatarPick} activeOpacity={0.85} style={styles.avatarWrap}>
              {currentAvatarUri ? (
                <Image source={{ uri: currentAvatarUri }} style={styles.avatarImg} />
              ) : (
                <View style={[styles.avatarFallback, { backgroundColor: colors.primaryLight }]}>
                  <Text style={[styles.avatarLetter, { color: colors.primary }]}>{initialLetter}</Text>
                </View>
              )}
              <View style={[styles.cameraBadge, { backgroundColor: colors.primary, borderColor: colors.card }]}>
                <Camera size={15} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
            <Text style={[styles.avatarHint, { color: colors.textSecondary }]}>
              اضغط لتغيير الصورة الشخصية
            </Text>
          </View>

          {/* Section 2: Personal & Account Info */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
            <View style={styles.sectionHeader}>
              <UserIcon size={18} color={colors.primary} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>البيانات الأساسية والحساب</Text>
            </View>

            {(profileError || error) && (
              <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                <AlertCircle size={16} color={colors.error} />
                <Text style={[styles.alertText, { color: colors.error }]}>{profileError || error}</Text>
              </View>
            )}

            {profileSuccess && (
              <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                <CheckCircle2 size={16} color={colors.success} />
                <Text style={[styles.alertText, { color: colors.success }]}>{profileSuccess}</Text>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>اسم المستخدم (Username) *</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <AtSign size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={username}
                  onChangeText={setUsername}
                  placeholder="username"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>الاسم الأول *</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <UserIcon size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={firstName}
                  onChangeText={setFirstName}
                  placeholder="الاسم الأول"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>اسم العائلة</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <UserIcon size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={lastName}
                  onChangeText={setLastName}
                  placeholder="اسم العائلة"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>البريد الإلكتروني</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Mail size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="name@example.com"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>رقم الجوال</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Phone size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={phoneNumber}
                  onChangeText={setPhoneNumber}
                  placeholder="+2010..."
                  placeholderTextColor={colors.textMuted}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={handleSaveProfile}
              disabled={isLoading}
              activeOpacity={0.85}
              style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>حفظ التعديلات</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Section 3: Security & Change Password */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.borderSubtle }]}>
            <View style={styles.sectionHeader}>
              <ShieldCheck size={18} color={colors.primary} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>الأمان وتغيير كلمة المرور</Text>
            </View>

            {passError && (
              <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                <AlertCircle size={16} color={colors.error} />
                <Text style={[styles.alertText, { color: colors.error }]}>{passError}</Text>
              </View>
            )}

            {passSuccess && (
              <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                <CheckCircle2 size={16} color={colors.success} />
                <Text style={[styles.alertText, { color: colors.success }]}>{passSuccess}</Text>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الحالية</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Lock size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={oldPassword}
                  onChangeText={setOldPassword}
                  placeholder="••••••••"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showOldPass}
                />
                <TouchableOpacity onPress={() => setShowOldPass((v) => !v)}>
                  {showOldPass ? <EyeOff size={17} color={colors.textMuted} /> : <Eye size={17} color={colors.textMuted} />}
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الجديدة</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Lock size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="6 أحرف على الأقل"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showNewPass}
                />
                <TouchableOpacity onPress={() => setShowNewPass((v) => !v)}>
                  {showNewPass ? <EyeOff size={17} color={colors.textMuted} /> : <Eye size={17} color={colors.textMuted} />}
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>تأكيد كلمة المرور الجديدة</Text>
              <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                <Lock size={17} color={colors.textMuted} />
                <TextInput
                  style={[styles.input, { color: colors.text }]}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="أعد إدخال كلمة المرور"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showConfirmPass}
                />
                <TouchableOpacity onPress={() => setShowConfirmPass((v) => !v)}>
                  {showConfirmPass ? <EyeOff size={17} color={colors.textMuted} /> : <Eye size={17} color={colors.textMuted} />}
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleUpdatePassword}
              disabled={isChangingPass}
              activeOpacity={0.85}
              style={[styles.secondaryBtn, { backgroundColor: colors.primaryLight }]}
            >
              {isChangingPass ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>تحديث كلمة المرور</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    gap: 12,
  },
  avatarWrap: {
    alignSelf: 'center',
    position: 'relative',
  },
  avatarImg: {
    width: 92,
    height: 92,
    borderRadius: 46,
  },
  avatarFallback: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 34,
    fontFamily: 'Tajawal_700Bold',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHint: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  sectionHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  alertBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  inputBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    gap: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
    textAlign: 'right',
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
  },
  secondaryBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
});
