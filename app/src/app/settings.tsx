import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  Modal,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ChevronLeft,
  Bell,
  Tag,
  Smartphone,
  FileText,
  Lock,
  Info,
  LogOut,
  Trash2,
  LogIn,
  X,
  AlertTriangle,
  User as UserIcon,
} from 'lucide-react-native';
import { useTheme } from '../hooks/use-theme';
import { useAuthStore } from '../store/authStore';
import { normalizeMediaUrl } from '../utils/media';
import { BackButton } from '../components/BackButton';
import { ToggleSwitch } from '../components/ToggleSwitch';

export default function SettingsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { user, isAuthenticated, logout, deleteAccount } = useAuthStore();

  // Notification Toggles
  const [orderNotifs, setOrderNotifs] = useState(true);
  const [promoNotifs, setPromoNotifs] = useState(true);
  const [smsNotifs, setSmsNotifs] = useState(false);

  // Policy Modals
  const [modalContent, setModalContent] = useState<{ title: string; body: string } | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleLogout = () => {
    if (Platform.OS === 'web') {
      const confirmed = window.confirm('هل أنت متأكد من رغبتك في تسجيل الخروج؟');
      if (confirmed) {
        logout().then(() => router.replace('/account'));
      }
      return;
    }

    Alert.alert(
      'تسجيل الخروج',
      'هل أنت متأكد من رغبتك في تسجيل الخروج؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'خروج',
          style: 'destructive',
          onPress: async () => {
            await logout();
            router.replace('/account');
          },
        },
      ]
    );
  };

  const handleDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeletingAccount(true);
    const res = await deleteAccount();
    setDeletingAccount(false);

    if (!res.ok) {
      const errMsg = res.error || 'تعذر حذف الحساب. يرجى التأكد من عدم وجود طلبات جارية.';
      if (Platform.OS === 'web') {
        window.alert(errMsg);
      } else {
        Alert.alert('تعذر حذف الحساب', errMsg);
      }
      return;
    }

    setShowDeleteModal(false);
    const okMsg =
      res.message ||
      'تم تعطيل حسابك مؤقتاً وجدولة الحذف النهائي بعد 30 يوماً. يمكنك استعادة حسابك بتسجيل الدخول قبل انتهاء المهلة.';
    if (Platform.OS === 'web') {
      window.alert(okMsg);
    } else {
      Alert.alert('تم جدولة حذف الحساب', okMsg);
    }
    router.replace('/account');
  };

  const displayName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username
    : 'زائر';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Unified Header */}
      <View style={[styles.header, { backgroundColor: theme.background, borderBottomColor: theme.borderSubtle }]}>
        <BackButton
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          variant="ghost"
        />
        <Text style={[styles.headerTitle, { color: theme.text }]}>الإعدادات</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* User Row */}
        {isAuthenticated ? (
          <TouchableOpacity
            style={[styles.profileCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}
            activeOpacity={0.8}
            onPress={() => router.push('/profile/edit' as any)}
          >
            <View style={[styles.avatarCircle, { backgroundColor: theme.text, overflow: 'hidden' }]}>
              {user?.avatar ? (
                <ExpoImage
                  source={{ uri: normalizeMediaUrl(user.avatar) }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={120}
                />
              ) : (
                <Text style={[styles.avatarText, { color: theme.background }]}>
                  {displayName.charAt(0).toUpperCase()}
                </Text>
              )}
            </View>
            <View style={styles.profileInfo}>
              <Text style={[styles.profileName, { color: theme.text }]} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={[styles.profilePhone, { color: theme.textSecondary }]} numberOfLines={1}>
                {user?.phone_number || `@${user?.username}`}
              </Text>
            </View>
            <Text style={[styles.editBtnText, { color: theme.primary }]}>تعديل</Text>
          </TouchableOpacity>
        ) : (
          <View style={[styles.guestCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={[styles.guestIconCircle, { backgroundColor: theme.surfaceSecondary }]}>
              <UserIcon size={22} color={theme.textSecondary} strokeWidth={1.8} />
            </View>
            <View style={styles.guestTextContainer}>
              <Text style={[styles.guestTitle, { color: theme.text }]}>أنت تتصفح كزائر</Text>
              <Text style={[styles.guestSubtitle, { color: theme.textSecondary }]}>
                سجل الدخول لحفظ تفضيلاتك وتتبع طلباتك
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.guestLoginBtn, { backgroundColor: theme.primary }]}
              onPress={() => router.push('/auth/login')}
              activeOpacity={0.85}
            >
              <LogIn size={15} color="#FFFFFF" strokeWidth={1.9} />
              <Text style={styles.guestLoginBtnText}>دخول</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* SECTION 1: الإشعارات */}
        <View style={styles.section}>
          <Text style={[styles.sectionHeading, { color: theme.textSecondary }]}>تفضيلات الإشعارات</Text>
          <View style={[styles.cardGroup, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={styles.settingRow}>
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <Bell size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>إشعارات الطلبات المباشرة</Text>
                <Text style={[styles.settingSubtitle, { color: theme.textSecondary }]}>
                  تنبيهات فورية عند تحضير وتوصيل الطلب
                </Text>
              </View>
              <ToggleSwitch
                value={orderNotifs}
                onValueChange={setOrderNotifs}
                activeColor={theme.primary}
                inactiveColor={theme.isDark ? '#39393D' : '#E9E9EA'}
                accessibilityLabel="إشعارات الطلبات المباشرة"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

            <View style={styles.settingRow}>
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <Tag size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>العروض والخصومات</Text>
                <Text style={[styles.settingSubtitle, { color: theme.textSecondary }]}>
                  تنبيهات بالكوبونات وقسائم التوفير المتاحة
                </Text>
              </View>
              <ToggleSwitch
                value={promoNotifs}
                onValueChange={setPromoNotifs}
                activeColor={theme.primary}
                inactiveColor={theme.isDark ? '#39393D' : '#E9E9EA'}
                accessibilityLabel="العروض والخصومات"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

            <View style={styles.settingRow}>
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <Smartphone size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>تنبيهات الرسائل القصيرة (SMS)</Text>
                <Text style={[styles.settingSubtitle, { color: theme.textSecondary }]}>
                  إرسال رسائل نصية بحالة الطلب والتوصيل
                </Text>
              </View>
              <ToggleSwitch
                value={smsNotifs}
                onValueChange={setSmsNotifs}
                activeColor={theme.primary}
                inactiveColor={theme.isDark ? '#39393D' : '#E9E9EA'}
                accessibilityLabel="تنبيهات الرسائل القصيرة"
              />
            </View>
          </View>
        </View>

        {/* SECTION 2: الشروط والخصوصية */}
        <View style={styles.section}>
          <Text style={[styles.sectionHeading, { color: theme.textSecondary }]}>القانونية وحول التطبيق</Text>
          <View style={[styles.cardGroup, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <TouchableOpacity
              style={styles.settingRowClickable}
              onPress={() =>
                setModalContent({
                  title: 'شروط وأحكام الخدمة',
                  body:
                    'أهلاً بك في تطبيق ناولني. باستخدامك للتطبيق فإنك توافق على الالتزام بجميع الشروط والسياسات الخاصة بالطلبات والتوصيل والدفع. يتم تجهيز جميع الطلبات بواسطة المتاجر الشريكة وتوصيلها بواسطة شبكة الكباتن المعتمدة.',
                })
              }
              activeOpacity={0.7}
            >
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <FileText size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>شروط الاستخدام والأحكام</Text>
              </View>
              <ChevronLeft size={17} color={theme.textMuted} strokeWidth={1.8} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

            <TouchableOpacity
              style={styles.settingRowClickable}
              onPress={() =>
                setModalContent({
                  title: 'سياسة الخصوصية وأمان البيانات',
                  body:
                    'نحن نولي خصوصية بياناتك اهتماماً بالغاً. لا يتم استخدام بيانات موقعك الجغرافي أو رقم هاتفك إلا لغرض إتمام وتوصيل الطلبات وتوفير أفضل تجربة مستخدم ممكنة.',
                })
              }
              activeOpacity={0.7}
            >
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <Lock size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>سياسة الخصوصية وحماية البيانات</Text>
              </View>
              <ChevronLeft size={17} color={theme.textMuted} strokeWidth={1.8} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

            <View style={styles.settingRow}>
              <View style={[styles.settingIconContainer, { backgroundColor: theme.surfaceSecondary }]}>
                <Info size={18} color={theme.textSecondary} strokeWidth={1.8} />
              </View>
              <View style={styles.settingTextContainer}>
                <Text style={[styles.settingTitle, { color: theme.text }]}>إصدار التطبيق</Text>
                <Text style={[styles.settingSubtitle, { color: theme.textSecondary }]}>
                  ناولني · الإصدار 1.0.0
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* SECTION 3: إجراءات الحساب */}
        {isAuthenticated && (
          <View style={styles.section}>
            <Text style={[styles.sectionHeading, { color: theme.textSecondary }]}>إجراءات الحساب</Text>
            <View style={[styles.cardGroup, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
              <TouchableOpacity
                style={styles.actionRow}
                onPress={handleLogout}
                activeOpacity={0.7}
              >
                <LogOut size={18} color={theme.error} strokeWidth={1.85} />
                <Text style={[styles.actionLogoutText, { color: theme.error }]}>تسجيل الخروج</Text>
              </TouchableOpacity>

              <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />

              <TouchableOpacity
                style={styles.actionRow}
                onPress={() => setShowDeleteModal(true)}
                activeOpacity={0.7}
              >
                <Trash2 size={18} color={theme.error} strokeWidth={1.85} />
                <Text style={[styles.actionDeleteText, { color: theme.error }]}>حذف الحساب نهائياً</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Info Modal (Terms / Privacy) */}
      <Modal
        visible={modalContent !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setModalContent(null)}
      >
        <SafeAreaView style={[styles.modalContainer, { backgroundColor: theme.background }]}>
          <View style={[styles.modalHeader, { backgroundColor: theme.background, borderBottomColor: theme.borderSubtle }]}>
            <TouchableOpacity
              style={[styles.modalCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => setModalContent(null)}
            >
              <X size={20} color={theme.text} strokeWidth={1.9} />
            </TouchableOpacity>
            <Text style={[styles.modalHeaderTitle, { color: theme.text }]}>{modalContent?.title}</Text>
            <View style={{ width: 36 }} />
          </View>
          <ScrollView style={styles.modalBody}>
            <Text style={[styles.modalBodyText, { color: theme.textSecondary }]}>{modalContent?.body}</Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Delete Account Warning Modal */}
      <Modal
        visible={showDeleteModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDeleteModal(false)}
      >
        <View style={styles.dialogOverlay}>
          <View style={[styles.dialogCard, { backgroundColor: theme.card, borderColor: theme.borderSubtle }]}>
            <View style={[styles.warningCircle, { backgroundColor: theme.errorLight }]}>
              <AlertTriangle size={28} color={theme.error} strokeWidth={1.85} />
            </View>
            <Text style={[styles.dialogTitle, { color: theme.text }]}>تأكيد حذف الحساب</Text>
            <Text style={[styles.dialogDesc, { color: theme.textSecondary }]}>
              هل أنت متأكد من رغبتك في حذف حسابك؟ سيتم تعطيل حسابك فوراً وجدولة المسح النهائي لبياناتك بعد 30 يوماً. يمكنك استعادة حسابك وإلغاء الحذف في أي وقت خلال هذه المهلة عبر تسجيل الدخول مرة أخرى.
            </Text>
            <View style={styles.dialogButtonsRow}>
              <TouchableOpacity
                style={[styles.dialogCancelBtn, { backgroundColor: theme.surfaceSecondary }]}
                onPress={() => !deletingAccount && setShowDeleteModal(false)}
                disabled={deletingAccount}
              >
                <Text style={[styles.dialogCancelText, { color: theme.text }]}>إلغاء</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dialogConfirmDeleteBtn, { backgroundColor: theme.error, opacity: deletingAccount ? 0.6 : 1 }]}
                onPress={() => void handleDeleteAccount()}
                disabled={deletingAccount}
              >
                <Text style={styles.dialogConfirmDeleteText}>
                  {deletingAccount ? 'جاري الحذف...' : 'نعم، احذف الحساب'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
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
    padding: 16,
    paddingBottom: 40,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#D70F64',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 14,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontFamily: 'Tajawal_700Bold',
  },
  profileInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editBtnBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1F5',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 0,
  },
  editBtnText: {
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
    color: '#D70F64',
  },
  profileName: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 3,
  },
  verifiedText: {
    fontSize: 10,
    fontFamily: 'Tajawal_700Bold',
    color: '#059669',
  },
  profilePhone: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    marginTop: 2,
  },
  guestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 0,
  },
  guestIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FCE7F3',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  guestTextContainer: {
    flex: 1,
  },
  guestTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#1F2937',
  },
  guestSubtitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    marginTop: 2,
  },
  guestLoginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D70F64',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  guestLoginBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Tajawal_700Bold',
  },
  section: {
    marginBottom: 20,
  },
  sectionHeading: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#4B5563',
    marginBottom: 8,
    textAlign: 'left',
  },
  cardGroup: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  settingRowClickable: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  settingIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FCE7F3',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  settingTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  settingTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
    textAlign: 'left',
  },
  settingSubtitle: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
    color: '#6B7280',
    marginTop: 2,
    textAlign: 'left',
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginHorizontal: 14,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 10,
  },
  actionLogoutText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#DC2626',
  },
  actionDeleteText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#991B1B',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 0,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalHeaderTitle: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
  },
  modalBody: {
    padding: 20,
  },
  modalBodyText: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    color: '#374151',
    lineHeight: 24,
    textAlign: 'left',
  },
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  warningCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEE2E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  dialogTitle: {
    fontSize: 18,
    fontFamily: 'Tajawal_700Bold',
    color: '#111827',
    marginBottom: 8,
  },
  dialogDesc: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  dialogButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  dialogCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
  },
  dialogCancelText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#4B5563',
  },
  dialogConfirmDeleteBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#DC2626',
    alignItems: 'center',
  },
  dialogConfirmDeleteText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
    color: '#FFFFFF',
  },
});
