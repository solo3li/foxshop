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
  KeyboardAvoidingView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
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
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import { BackButton } from '../../components/BackButton';
import { useAuthStore } from '../../store/authStore';
import { pickImageCrossPlatform, appendMediaToFormData, type PickedMedia } from '../../utils/mediaPicker';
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
  const [avatarFile, setAvatarFile] = useState<PickedMedia | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Password fields (collapsible)
  const [isPasswordExpanded, setIsPasswordExpanded] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);

  const handleAvatarPick = async () => {
    const picked = await pickImageCrossPlatform();
    if (picked) {
      setAvatarFile(picked);
      setAvatarPreview(picked.uri);
    }
  };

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
      await appendMediaToFormData(fd, 'avatar', avatarFile);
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
  const initialLetter = (user?.first_name?.[0] || user?.username?.[0] || '').toUpperCase();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.webContainer}>
        {/* Unified Header */}
        <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
          <BackButton
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/account'))}
            variant="ghost"
          />
          <Text style={[styles.headerTitle, { color: colors.text }]}>تعديل الملف الشخصي</Text>
          <View style={{ width: 40 }} />
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {/* Section 1: Avatar */}
            <View style={[styles.avatarSection, { backgroundColor: colors.background }]}>
              <TouchableOpacity onPress={handleAvatarPick} activeOpacity={0.85} style={styles.avatarWrap}>
                {currentAvatarUri ? (
                  <ExpoImage
                    source={{ uri: currentAvatarUri }}
                    style={styles.avatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={120}
                  />
                ) : (
                  <View style={[styles.avatarFallback, { backgroundColor: colors.text }]}>
                    {initialLetter ? (
                      <Text style={[styles.avatarLetter, { color: colors.background }]}>{initialLetter}</Text>
                    ) : (
                      <UserIcon size={32} color={colors.background} strokeWidth={1.8} />
                    )}
                  </View>
                )}
                <View style={[styles.cameraBadge, { backgroundColor: colors.text, borderColor: colors.background }]}>
                  <Camera size={14} color={colors.background} strokeWidth={2} />
                </View>
              </TouchableOpacity>
              <Text style={[styles.avatarHint, { color: colors.textSecondary }]}>
                اضغط لتغيير الصورة الشخصية
              </Text>
            </View>

            <View style={[styles.sectionBand, { backgroundColor: colors.surface }]} />

            {/* Section 2: Personal & Account Info */}
            <View style={[styles.formSection, { backgroundColor: colors.background }]}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>البيانات الأساسية</Text>

              {(profileError || error) && (
                <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                  <AlertCircle size={16} color={colors.error} strokeWidth={1.85} />
                  <Text style={[styles.alertText, { color: colors.error }]}>{profileError || error}</Text>
                </View>
              )}

              {profileSuccess && (
                <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                  <CheckCircle2 size={16} color={colors.success} strokeWidth={1.85} />
                  <Text style={[styles.alertText, { color: colors.success }]}>{profileSuccess}</Text>
                </View>
              )}

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>اسم المستخدم *</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <AtSign size={17} color={colors.textMuted} strokeWidth={1.8} />
                  <TextInput
                    style={[styles.input, { color: colors.text }]}
                    value={username}
                    onChangeText={setUsername}
                    placeholder="أدخل اسم المستخدم"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                  />
                </View>
              </View>

              <View style={styles.nameRow}>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>الاسم الأول *</Text>
                  <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <TextInput
                      style={[styles.input, { color: colors.text }]}
                      value={firstName}
                      onChangeText={setFirstName}
                      placeholder="الاسم الأول"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>

                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>اسم العائلة</Text>
                  <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                    <TextInput
                      style={[styles.input, { color: colors.text }]}
                      value={lastName}
                      onChangeText={setLastName}
                      placeholder="اسم العائلة"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>البريد الإلكتروني</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <Mail size={17} color={colors.textMuted} strokeWidth={1.8} />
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
                <Text style={[styles.label, { color: colors.textSecondary }]}>رقم الموبايل</Text>
                <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                  <Phone size={17} color={colors.textMuted} strokeWidth={1.8} />
                  <TextInput
                    style={[styles.input, { color: colors.text }]}
                    value={phoneNumber}
                    onChangeText={setPhoneNumber}
                    placeholder="01XXXXXXXXX"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="phone-pad"
                  />
                </View>
              </View>

              <TouchableOpacity
                onPress={handleSaveProfile}
                disabled={isLoading}
                activeOpacity={0.86}
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>حفظ التعديلات</Text>
                )}
              </TouchableOpacity>
            </View>

            <View style={[styles.sectionBand, { backgroundColor: colors.surface }]} />

            {/* Section 3: Collapsible Security & Change Password */}
            <View style={[styles.formSection, { backgroundColor: colors.background }]}>
              <TouchableOpacity
                style={styles.collapsibleHeader}
                onPress={() => setIsPasswordExpanded((v) => !v)}
                activeOpacity={0.75}
              >
                <View style={styles.collapsibleTitleRow}>
                  <Lock size={18} color={colors.textSecondary} strokeWidth={1.8} />
                  <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>
                    تغيير كلمة المرور
                  </Text>
                </View>
                {isPasswordExpanded ? (
                  <ChevronUp size={18} color={colors.textMuted} strokeWidth={1.8} />
                ) : (
                  <ChevronDown size={18} color={colors.textMuted} strokeWidth={1.8} />
                )}
              </TouchableOpacity>

              {isPasswordExpanded && (
                <View style={styles.passwordBody}>
                  {passError && (
                    <View style={[styles.alertBox, { backgroundColor: colors.errorLight }]}>
                      <AlertCircle size={16} color={colors.error} strokeWidth={1.85} />
                      <Text style={[styles.alertText, { color: colors.error }]}>{passError}</Text>
                    </View>
                  )}

                  {passSuccess && (
                    <View style={[styles.alertBox, { backgroundColor: colors.successLight }]}>
                      <CheckCircle2 size={16} color={colors.success} strokeWidth={1.85} />
                      <Text style={[styles.alertText, { color: colors.success }]}>{passSuccess}</Text>
                    </View>
                  )}

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الحالية</Text>
                    <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <Lock size={17} color={colors.textMuted} strokeWidth={1.8} />
                      <TextInput
                        style={[styles.input, { color: colors.text }]}
                        value={oldPassword}
                        onChangeText={setOldPassword}
                        placeholder="••••••••"
                        placeholderTextColor={colors.textMuted}
                        secureTextEntry={!showOldPass}
                      />
                      <TouchableOpacity onPress={() => setShowOldPass((v) => !v)}>
                        {showOldPass ? (
                          <EyeOff size={17} color={colors.textMuted} strokeWidth={1.8} />
                        ) : (
                          <Eye size={17} color={colors.textMuted} strokeWidth={1.8} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>كلمة المرور الجديدة</Text>
                    <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <Lock size={17} color={colors.textMuted} strokeWidth={1.8} />
                      <TextInput
                        style={[styles.input, { color: colors.text }]}
                        value={newPassword}
                        onChangeText={setNewPassword}
                        placeholder="6 أحرف على الأقل"
                        placeholderTextColor={colors.textMuted}
                        secureTextEntry={!showNewPass}
                      />
                      <TouchableOpacity onPress={() => setShowNewPass((v) => !v)}>
                        {showNewPass ? (
                          <EyeOff size={17} color={colors.textMuted} strokeWidth={1.8} />
                        ) : (
                          <Eye size={17} color={colors.textMuted} strokeWidth={1.8} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>تأكيد كلمة المرور الجديدة</Text>
                    <View style={[styles.inputBox, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
                      <Lock size={17} color={colors.textMuted} strokeWidth={1.8} />
                      <TextInput
                        style={[styles.input, { color: colors.text }]}
                        value={confirmPassword}
                        onChangeText={setConfirmPassword}
                        placeholder="أعد إدخال كلمة المرور"
                        placeholderTextColor={colors.textMuted}
                        secureTextEntry={!showConfirmPass}
                      />
                      <TouchableOpacity onPress={() => setShowConfirmPass((v) => !v)}>
                        {showConfirmPass ? (
                          <EyeOff size={17} color={colors.textMuted} strokeWidth={1.8} />
                        ) : (
                          <Eye size={17} color={colors.textMuted} strokeWidth={1.8} />
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>

                  <TouchableOpacity
                    onPress={handleUpdatePassword}
                    disabled={isChangingPass}
                    activeOpacity={0.85}
                    style={[styles.secondaryBtn, { backgroundColor: colors.text }]}
                  >
                    {isChangingPass ? (
                      <ActivityIndicator color={colors.background} />
                    ) : (
                      <Text style={[styles.secondaryBtnText, { color: colors.background }]}>
                        تحديث كلمة المرور
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  webContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
  },
  scrollContent: {
    paddingBottom: 40,
  },
  sectionBand: {
    height: 8,
    width: '100%',
  },
  avatarSection: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 10,
  },
  avatarWrap: {
    alignSelf: 'center',
    position: 'relative',
  },
  avatarImg: {
    width: 88,
    height: 88,
    borderRadius: 44,
  },
  avatarFallback: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 32,
    fontFamily: 'Tajawal_700Bold',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHint: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  formSection: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 14,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    marginBottom: 2,
  },
  nameRow: {
    flexDirection: 'row',
    gap: 10,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  collapsibleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  passwordBody: {
    gap: 12,
    marginTop: 6,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 10,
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
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 48,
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
    borderRadius: 12,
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
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
});
