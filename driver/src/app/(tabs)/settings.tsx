import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  Modal,
  TextInput,
} from 'react-native';
import { api } from '../../services/api';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useThemeStore, PreferredNavApp } from '../../store/themeStore';
import { useSoundStore } from '../../store/soundStore';
import { useLiveMapConfig } from '../../utils/leafletLoader';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import {
  User,
  Moon,
  Sun,
  Volume2,
  Radio,
  LogOut,
  ChevronLeft,
  Bike,
  Camera,
  Edit3,
  Headphones,
  ArrowRight,
  ClipboardList,
  Wallet,
  Route,
  Map,
  ShieldCheck,
  Trash2,
  X,
  Lock,
  Upload,
  Clock,
} from 'lucide-react-native';
import { ShiftSlider } from '../../components/ShiftSlider';
import { ToggleSwitch } from '../../components/ToggleSwitch';
import { normalizeMediaUrl } from '../../utils/media';
import { formatEGP } from '../../utils/currency';

const VEHICLE_LABELS: Record<string, string> = {
  MOTORCYCLE: 'دراجة نارية',
  CAR: 'سيارة',
  BICYCLE: 'دراجة هوائية',
};

export default function DriverSettingsScreen() {
  const isPendingApproval = useAuthStore((s) => s.isPendingApproval);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (isPendingApproval && !isAuthenticated) {
    return <PendingDriverSettingsScreen />;
  }
  return <ActiveDriverSettingsScreen />;
}

function PendingDriverSettingsScreen() {
  const router = useRouter();
  const mode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const colors = useThemeStore((s) => s.colors);

  const user = useAuthStore((s) => s.user);
  const driverProfile = useAuthStore((s) => s.driverProfile);
  const approvalStatus = useAuthStore((s) => s.approvalStatus);
  const isSuspended = useAuthStore((s) => s.isSuspended);
  const suspensionType = useAuthStore((s) => s.suspensionType);
  const logout = useAuthStore((s) => s.logout);

  const isRejected = !isSuspended && approvalStatus === 'REJECTED';
  const statusColor = isSuspended
    ? suspensionType === 'TEMPORARY'
      ? colors.warning
      : colors.danger
    : isRejected
      ? colors.danger
      : colors.primary;
  const statusLabel = isSuspended
    ? suspensionType === 'PERMANENT'
      ? 'معطّل نهائياً'
      : suspensionType === 'TEMPORARY'
        ? 'موقوف مؤقتاً'
        : 'موقوف عن العمل'
    : isRejected
      ? 'مرفوض'
      : 'قيد المراجعة';
  const rawVehicle = driverProfile?.vehicle_type;
  const vehicleLabel = (rawVehicle && VEHICLE_LABELS[rawVehicle]) || rawVehicle || 'دراجة نارية';
  const licensePlate = driverProfile?.license_plate || '';
  const photoRaw = driverProfile?.personal_photo || user?.avatar || '';
  const photoUri = photoRaw ? normalizeMediaUrl(photoRaw) : '';

  const handleLogout = async () => {
    await logout({ skipRemote: true });
    router.replace('/auth/login');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          activeOpacity={0.8}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          accessibilityLabel="العودة للرئيسية"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          حسابي والإعدادات
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Pending Account Identity Card */}
        <View style={[styles.profileCard, Shadows.soft, { backgroundColor: colors.card }]}>
          <View style={styles.avatarWrapper}>
            {photoUri ? (
              <Image
                source={{ uri: photoUri }}
                style={styles.avatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={150}
              />
            ) : (
              <View style={[styles.avatarBox, { backgroundColor: colors.primaryLight }]}>
                <User size={36} color={colors.primary} />
              </View>
            )}
          </View>

          <View style={styles.profileText}>
            <View style={styles.nameEditRow}>
              <View
                style={[
                  styles.badge,
                  { backgroundColor: `${statusColor}16` },
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    { color: statusColor, fontFamily: Fonts.bold },
                  ]}
                >
                  {statusLabel}
                </Text>
              </View>
              <Text style={[styles.driverFullName, { color: colors.text, fontFamily: Fonts.bold }]}>
                {user?.first_name} {user?.last_name}
              </Text>
            </View>

            <Text style={[styles.driverPhone, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {user?.username ? `@${user.username} · ` : ''}
              {user?.phone_number || 'رقم الهاتف غير مسجل'}
            </Text>

            <View style={styles.vehicleBadgeRow}>
              <View style={[styles.badge, { backgroundColor: colors.surface }]}>
                <Bike size={14} color={colors.primary} />
                <Text style={[styles.badgeText, { color: colors.text, fontFamily: Fonts.medium }]}>
                  {vehicleLabel}
                </Text>
              </View>
              {licensePlate ? (
                <View style={[styles.badge, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.badgeText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    لوحة: {licensePlate}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Application Status & Resubmit */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            حالة التفعيل والعمل
          </Text>
          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={() => router.replace('/(tabs)')} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  {isSuspended ? 'حالة الإيقاف والمدة المتبقية' : 'متابعة حالة طلب الانضمام'}
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                  <Clock size={18} color={colors.primary} />
                </View>
              </View>
            </TouchableOpacity>

            {isRejected && (
              <>
                <View style={[styles.divider, { backgroundColor: colors.surface }]} />
                <TouchableOpacity
                  onPress={() => router.push('/auth/resubmit' as any)}
                  style={styles.settingItem}
                >
                  <ChevronLeft size={18} color={colors.primary} />
                  <View style={styles.settingItemRight}>
                    <Text style={[styles.settingItemLabel, { color: colors.primary, fontFamily: Fonts.bold }]}>
                      تعديل وإعادة إرسال المستندات
                    </Text>
                    <View style={[styles.iconCircle, { backgroundColor: `${colors.danger}16` }]}>
                      <Upload size={18} color={colors.danger} />
                    </View>
                  </View>
                </TouchableOpacity>
              </>
            )}

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            <TouchableOpacity onPress={() => router.push('/(tabs)/trips')} style={styles.settingItem}>
              <Lock size={15} color={colors.textMuted} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.textMuted, fontFamily: Fonts.medium }]}>
                  مشاويري وسجل الرحلات (بعد التفعيل)
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  <ClipboardList size={18} color={colors.textMuted} />
                </View>
              </View>
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            <TouchableOpacity onPress={() => router.push('/(tabs)/wallet')} style={styles.settingItem}>
              <Lock size={15} color={colors.textMuted} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.textMuted, fontFamily: Fonts.medium }]}>
                  المحفظة والأرباح (بعد التفعيل)
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  <Wallet size={18} color={colors.textMuted} />
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Support & Appearance */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            الدعم والمظهر
          </Text>
          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={() => router.push('/support' as any)} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  مركز الدعم الفني
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                  <Headphones size={18} color={colors.primary} />
                </View>
              </View>
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            <View style={styles.settingItem}>
              <ToggleSwitch
                value={mode === 'dark'}
                onValueChange={toggleTheme}
                activeColor="#D70F64"
                inactiveColor={mode === 'dark' ? '#39393D' : '#E9E9EA'}
              />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                  الوضع الليلي
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  {mode === 'dark' ? (
                    <Moon size={18} color={colors.primary} />
                  ) : (
                    <Sun size={18} color={colors.warning} />
                  )}
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Sign Out */}
        <TouchableOpacity
          onPress={() => void handleLogout()}
          activeOpacity={0.8}
          style={[
            styles.cardGroup,
            Shadows.soft,
            { backgroundColor: colors.card, marginTop: 6 },
          ]}
        >
          <View style={styles.settingItem}>
            <ChevronLeft size={18} color={colors.danger} />
            <View style={styles.settingItemRight}>
              <Text style={[styles.settingItemLabel, { color: colors.danger, fontFamily: Fonts.bold }]}>
                تسجيل الخروج / تبديل الحساب
              </Text>
              <View style={[styles.iconCircle, { backgroundColor: `${colors.danger}14` }]}>
                <LogOut size={18} color={colors.danger} />
              </View>
            </View>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

function ActiveDriverSettingsScreen() {
  const router = useRouter();
  const mode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const colors = useThemeStore((s) => s.colors);
  const mapEngine = useThemeStore((s) => s.mapEngine);
  const setMapEngine = useThemeStore((s) => s.setMapEngine);
  const preferredNavApp = useThemeStore((s) => s.preferredNavApp);
  const setPreferredNavApp = useThemeStore((s) => s.setPreferredNavApp);
  const autoOpenExternalNavOnAccept = useThemeStore((s) => s.autoOpenExternalNavOnAccept);
  const setAutoOpenExternalNavOnAccept = useThemeStore((s) => s.setAutoOpenExternalNavOnAccept);
  const mapConfig = useLiveMapConfig();

  const radarSoundEnabled = useSoundStore((s) => s.radarSoundEnabled);
  const orderSoundEnabled = useSoundStore((s) => s.orderSoundEnabled);
  const setRadarSoundEnabled = useSoundStore((s) => s.setRadarSoundEnabled);
  const setOrderSoundEnabled = useSoundStore((s) => s.setOrderSoundEnabled);

  const user = useAuthStore((s) => s.user);
  const driverProfile = useAuthStore((s) => s.driverProfile);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const logout = useAuthStore((s) => s.logout);
  const requestAccountDeletion = useAuthStore((s) => s.requestAccountDeletion);

  const analytics = useTripStore((s) => s.analytics);
  const activeTrip = useTripStore((s) => s.activeTrip);
  const fetchAnalytics = useTripStore((s) => s.fetchAnalytics);

  const [settlementSummary, setSettlementSummary] = useState<{
    stops_count: number;
    cash_in_hand: number;
    is_settling_custody?: boolean;
  } | null>(null);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [submittingDelete, setSubmittingDelete] = useState(false);

  useEffect(() => {
    void fetchProfile();
    void fetchAnalytics();
    api
      .get<any>('/api/v1/driver/settlement/route/?include_polyline=false')
      .then((res) => {
        if (res.data) {
          setSettlementSummary({
            stops_count: res.data.stops_count || 0,
            cash_in_hand: Number(res.data.cash_in_hand || 0),
            is_settling_custody: !!res.data.is_settling_custody,
          });
        }
      })
      .catch(() => {});
  }, [fetchProfile, fetchAnalytics]);

  const performLogout = useCallback(async () => {
    await logout();
    router.replace('/auth/login');
  }, [logout, router]);

  const handleRequestDeletion = useCallback(async () => {
    if (submittingDelete) return;
    setSubmittingDelete(true);
    const res = await requestAccountDeletion(deleteReason.trim());
    setSubmittingDelete(false);

    if (!res.ok) {
      const errMsg = res.error || 'تعذر إرسال طلب حذف الحساب.';
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.alert(errMsg);
      } else {
        Alert.alert('تعذر إرسال الطلب', errMsg);
      }
      return;
    }

    setShowDeleteModal(false);
    setDeleteReason('');
    const okMsg =
      res.message ||
      'تم إرسال طلب حذف حسابك إلى المشرف بنجاح وسيتم التنفيذ بعد مراجعة وتصفية العهد.';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.alert(okMsg);
    } else {
      Alert.alert('تم استلام الطلب', okMsg);
    }
  }, [submittingDelete, requestAccountDeletion, deleteReason]);

  const handleLogout = useCallback(() => {
    const confirmMsg = activeTrip
      ? `لديك طلب نشط حالياً (#${activeTrip.order_number}). هل أنت متأكد من تسجيل الخروج الآن؟ قد يؤثر ذلك على متابعة الطلب.`
      : 'هل أنت متأكد من تسجيل الخروج من حسابك؟';

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(confirmMsg)) {
        void performLogout();
      }
      return;
    }

    Alert.alert('تسجيل الخروج', confirmMsg, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'تسجيل الخروج',
        style: 'destructive',
        onPress: () => {
          void performLogout();
        },
      },
    ]);
  }, [activeTrip, performLogout]);

  const handleSettlementPress = useCallback(async () => {
    if (settlementSummary && settlementSummary.stops_count > 0) {
      await api.post('/api/v1/driver/settlement/route/', {});
      router.replace('/(tabs)');
    } else {
      const msg = 'لا توجد عهد متاجر معلقة لديك حالياً.';
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.alert(msg);
      } else {
        Alert.alert('تصفية العهد', msg);
      }
    }
  }, [settlementSummary, router]);

  const rawVehicle = analytics?.vehicle_type || driverProfile?.vehicle_type;
  const vehicleLabel = (rawVehicle && VEHICLE_LABELS[rawVehicle]) || rawVehicle || 'دراجة نارية';
  const licensePlate = analytics?.license_plate || driverProfile?.license_plate || '';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          Shadows.soft,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          activeOpacity={0.8}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          accessibilityLabel="العودة للرادار"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
          الإعدادات والملف الشخصي
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Profile Card */}
        <View style={[styles.profileCard, Shadows.soft, { backgroundColor: colors.card }]}>
          <TouchableOpacity
            onPress={() => router.push('/edit-profile' as any)}
            activeOpacity={0.8}
            style={styles.avatarWrapper}
          >
            {user?.avatar ? (
              <Image
                source={{ uri: normalizeMediaUrl(user.avatar) }}
                style={styles.avatarImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={150}
              />
            ) : (
              <View style={[styles.avatarBox, { backgroundColor: colors.primaryLight }]}>
                <User size={36} color={colors.primary} />
              </View>
            )}
            <View
              style={[
                styles.avatarCameraBadge,
                { backgroundColor: colors.primary, borderColor: colors.card },
              ]}
            >
              <Camera size={13} color={colors.white} strokeWidth={2.5} />
            </View>
          </TouchableOpacity>

          <View style={styles.profileText}>
            <View style={styles.nameEditRow}>
              <TouchableOpacity
                onPress={() => router.push('/edit-profile' as any)}
                style={[styles.editProfileBtn, { backgroundColor: colors.surface }]}
              >
                <Edit3 size={13} color={colors.primary} />
                <Text style={[styles.editProfileBtnText, { color: colors.primary, fontFamily: Fonts.bold }]}>
                  تعديل
                </Text>
              </TouchableOpacity>
              <Text style={[styles.driverFullName, { color: colors.text, fontFamily: Fonts.bold }]}>
                {user?.first_name} {user?.last_name}
              </Text>
            </View>

            <Text style={[styles.driverPhone, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              {user?.phone_number || 'رقم الهاتف غير مسجل'}
            </Text>
            <View style={styles.vehicleBadgeRow}>
              <View style={[styles.badge, { backgroundColor: colors.surface }]}>
                <Bike size={14} color={colors.primary} />
                <Text style={[styles.badgeText, { color: colors.text, fontFamily: Fonts.medium }]}>
                  {vehicleLabel}
                </Text>
              </View>
              {licensePlate ? (
                <View style={[styles.badge, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.badgeText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    لوحة: {licensePlate}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Section: Shift Status (rendered directly without double card wrapper) */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            حالة العمل واستقبال الطلبات
          </Text>
          <View style={styles.shiftSliderFlush}>
            <ShiftSlider />
          </View>
        </View>

        {/* Section: Trips & Wallet */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            الرحلات والمحفظة
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={() => router.push('/(tabs)/trips')} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  مشاويري وسجل الرحلات
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                  <ClipboardList size={18} color={colors.primary} />
                </View>
              </View>
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            <TouchableOpacity onPress={() => router.push('/(tabs)/wallet')} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  المحفظة والأرباح
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.successLight }]}>
                  <Wallet size={18} color={colors.success} />
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Section: Preferences */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            التفضيلات والمظهر
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            {/* Dark Mode Toggle */}
            <View style={styles.settingItem}>
              <ToggleSwitch
                value={mode === 'dark'}
                onValueChange={toggleTheme}
                activeColor="#D70F64"
                inactiveColor={mode === 'dark' ? '#39393D' : '#E9E9EA'}
              />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                  الوضع الليلي
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  {mode === 'dark' ? (
                    <Moon size={18} color={colors.primary} />
                  ) : (
                    <Sun size={18} color={colors.warning} />
                  )}
                </View>
              </View>
            </View>

            {Platform.OS !== 'web' ? (
              <>
                <View style={[styles.divider, { backgroundColor: colors.surface }]} />
                <View style={styles.mapEngineSection}>
                  <View style={styles.mapEngineHeader}>
                    <View style={styles.settingItemRight}>
                      <View style={styles.mapEngineTextWrap}>
                        <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                          نوع الخرائط المستخدمة
                        </Text>
                        <Text
                          style={[
                            styles.mapEngineSubtitle,
                            { color: colors.textSecondary, fontFamily: Fonts.regular },
                          ]}
                        >
                          اختر نمط العرض الأنسب لسرعة جهازك
                        </Text>
                      </View>
                      <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                        <Map size={18} color={colors.primary} />
                      </View>
                    </View>
                  </View>

                  <View style={styles.mapEngineOptions}>
                    <TouchableOpacity
                      onPress={() => setMapEngine('leaflet')}
                      activeOpacity={0.8}
                      style={[
                        styles.mapEngineOptionBtn,
                        {
                          backgroundColor: mapEngine === 'leaflet' ? colors.primaryLight : colors.surface,
                          borderColor: mapEngine === 'leaflet' ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.mapEngineOptionText,
                          {
                            color: mapEngine === 'leaflet' ? colors.primary : colors.textSecondary,
                            fontFamily: mapEngine === 'leaflet' ? Fonts.bold : Fonts.medium,
                          },
                        ]}
                      >
                        خرائط الويب الخفيفة (سريعة)
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setMapEngine('maplibre')}
                      activeOpacity={0.8}
                      style={[
                        styles.mapEngineOptionBtn,
                        {
                          backgroundColor: mapEngine === 'maplibre' ? colors.primaryLight : colors.surface,
                          borderColor: mapEngine === 'maplibre' ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.mapEngineOptionText,
                          {
                            color: mapEngine === 'maplibre' ? colors.primary : colors.textSecondary,
                            fontFamily: mapEngine === 'maplibre' ? Fonts.bold : Fonts.medium,
                          },
                        ]}
                      >
                        خرائط المتجهات المتقدمة (سلسة)
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </>
            ) : null}

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            {/* Order Sound Alerts */}
            <View style={styles.settingItem}>
              <ToggleSwitch
                value={orderSoundEnabled}
                onValueChange={setOrderSoundEnabled}
                activeColor="#D70F64"
                inactiveColor={mode === 'dark' ? '#39393D' : '#E9E9EA'}
              />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                  تنبيهات الطلبات الصوتية
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  <Volume2 size={18} color={colors.primary} />
                </View>
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            {/* Radar Pulse Sound */}
            <View style={styles.settingItem}>
              <ToggleSwitch
                value={radarSoundEnabled}
                onValueChange={setRadarSoundEnabled}
                activeColor="#D70F64"
                inactiveColor={mode === 'dark' ? '#39393D' : '#E9E9EA'}
              />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                  صوت نبض الرادار أثناء البحث
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  <Radio size={18} color={colors.primary} />
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Section: Maps & External Navigation */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            الخريطة والملاحة
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <View style={styles.mapEngineSection}>
              <View style={styles.mapEngineHeader}>
                <View style={styles.settingItemRight}>
                  <View style={styles.mapEngineTextWrap}>
                    <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                      تطبيق الملاحة الخارجي المفضّل
                    </Text>
                    <Text
                      style={[
                        styles.mapEngineSubtitle,
                        { color: colors.textSecondary, fontFamily: Fonts.regular },
                      ]}
                    >
                      افتراضي المنصة حالياً:{' '}
                      {mapConfig.driver_default_nav_app === 'waze'
                        ? 'Waze'
                        : mapConfig.driver_default_nav_app === 'apple'
                        ? 'Apple Maps'
                        : 'Google Maps'}
                    </Text>
                  </View>
                  <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                    <Map size={18} color={colors.primary} />
                  </View>
                </View>
              </View>

              <View style={styles.mapEngineOptions}>
                {(
                  [
                    { id: 'default', label: 'افتراضي المنصة (حسب إعداد المشرف)' },
                    { id: 'google', label: 'خرائط Google (Google Maps)' },
                    { id: 'waze', label: 'ويز (Waze)' },
                    ...(Platform.OS === 'ios' ? [{ id: 'apple', label: 'خرائط Apple (Apple Maps)' }] : []),
                  ] as Array<{ id: PreferredNavApp; label: string }>
                ).map((opt) => (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => void setPreferredNavApp(opt.id)}
                    activeOpacity={0.8}
                    style={[
                      styles.mapEngineOptionBtn,
                      {
                        backgroundColor: preferredNavApp === opt.id ? colors.primaryLight : colors.surface,
                        borderColor: preferredNavApp === opt.id ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.mapEngineOptionText,
                        {
                          color: preferredNavApp === opt.id ? colors.primary : colors.textSecondary,
                          fontFamily: preferredNavApp === opt.id ? Fonts.bold : Fonts.medium,
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            <View style={styles.settingItem}>
              <ToggleSwitch
                value={autoOpenExternalNavOnAccept}
                onValueChange={(v) => void setAutoOpenExternalNavOnAccept(v)}
                activeColor="#D70F64"
                inactiveColor={mode === 'dark' ? '#39393D' : '#E9E9EA'}
              />
              <View style={[styles.settingItemRight, { flex: 1, justifyContent: 'flex-end' }]}>
                <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
                  <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium, textAlign: 'right' }]}>
                    فتح خرائط الملاحة تلقائياً عند قبول الطلب
                  </Text>
                  <Text style={[styles.mapEngineSubtitle, { color: colors.textSecondary, fontFamily: Fonts.regular, textAlign: 'right' }]}>
                    يفتح التطبيق المفضّل مباشرة إلى موقع المتجر فور القبول
                  </Text>
                </View>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  <Route size={18} color={colors.primary} />
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Section: Settlement Trips */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            رحلات تصفية العهد
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={handleSettlementPress} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <View style={styles.settlementTextWrap}>
                  <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                    {settlementSummary?.is_settling_custody
                      ? 'متابعة رحلة تصفية العهد النشطة'
                      : 'بدء رحلة تصفية العهد للمتاجر'}
                  </Text>
                  <Text
                    style={[
                      styles.settlementSubtitle,
                      { color: colors.textSecondary, fontFamily: Fonts.regular },
                    ]}
                  >
                    {settlementSummary && settlementSummary.stops_count > 0
                      ? `${settlementSummary.stops_count} متاجر • ${formatEGP(settlementSummary.cash_in_hand)}`
                      : 'لا توجد عهد معلقة'}
                  </Text>
                </View>
                <View style={[styles.iconCircle, { backgroundColor: colors.custodyLight }]}>
                  <Route size={18} color={colors.custody} />
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Section: Support */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            المساعدة والدعم
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={() => router.push('/support' as any)} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  مركز الدعم الفني والتذاكر
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                  <Headphones size={18} color={colors.primary} />
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Section: Legal & Account Deletion */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            الخصوصية وإدارة الحساب
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity onPress={() => setShowPrivacyModal(true)} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                  سياسة الخصوصية والشروط
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                  <ShieldCheck size={18} color={colors.primary} />
                </View>
              </View>
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <TouchableOpacity onPress={() => setShowDeleteModal(true)} style={styles.settingItem}>
              <ChevronLeft size={18} color={colors.danger} />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.danger, fontFamily: Fonts.bold }]}>
                  طلب حذف الحساب نهائياً
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.dangerLight }]}>
                  <Trash2 size={18} color={colors.danger} />
                </View>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Logout Button */}
        <TouchableOpacity
          onPress={handleLogout}
          activeOpacity={0.8}
          style={[styles.logoutBtn, { backgroundColor: colors.dangerLight }]}
        >
          <LogOut size={18} color={colors.danger} />
          <Text style={[styles.logoutBtnText, { color: colors.danger, fontFamily: Fonts.bold }]}>
            تسجيل الخروج من الحساب
          </Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Privacy Policy Modal */}
      <Modal
        visible={showPrivacyModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPrivacyModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeaderRow}>
              <TouchableOpacity onPress={() => setShowPrivacyModal(false)} style={styles.modalCloseBtn}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                سياسة الخصوصية والشروط
              </Text>
            </View>
            <Text style={[styles.modalBodyText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              يستخدم تطبيق ناولني كابتن بيانات الموقع الجغرافي (بما في ذلك الموقع في الخلفية أثناء تشغيل الوردية) لتوجيه الطلبات القريبة ومتابعة مسار التوصيل.
              {'\n\n'}
              لا تتم مشاركة بياناتك مع أي أطراف خارجية خارج نطاق تشغيل التوصيل والمدفوعات. يمكنك تقديم طلب حذف حسابك في أي وقت من هذه الشاشة، وبعد مراجعة وتصفية العهد وموافقة مشرف العمليات يتم تعطيل الحساب وجدولة الحذف النهائي بعد 30 يوماً.
            </Text>
            <TouchableOpacity
              onPress={() => setShowPrivacyModal(false)}
              style={[styles.modalPrimaryBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.modalPrimaryBtnText, { fontFamily: Fonts.bold }]}>إغلاق</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Driver Account Deletion Request Modal */}
      <Modal
        visible={showDeleteModal}
        transparent
        animationType="fade"
        onRequestClose={() => !submittingDelete && setShowDeleteModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeaderRow}>
              <TouchableOpacity
                onPress={() => !submittingDelete && setShowDeleteModal(false)}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.danger, fontFamily: Fonts.bold }]}>
                طلب حذف حساب الكابتن
              </Text>
            </View>
            <Text style={[styles.modalBodyText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
              سيتم إرسال طلب حذف حسابك إلى مشرف العمليات لمراجعة العهد والرحلات. عند موافقة المشرف، يُعطّل الحساب وتبدأ مهلة 30 يوماً قبل المسح النهائي للبيانات.
            </Text>
            <TextInput
              value={deleteReason}
              onChangeText={setDeleteReason}
              placeholder="سبب الطلب (اختياري)..."
              placeholderTextColor={colors.textSecondary}
              multiline
              style={[
                styles.reasonInput,
                {
                  color: colors.text,
                  borderColor: colors.border,
                  fontFamily: Fonts.regular,
                },
              ]}
            />
            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                onPress={() => setShowDeleteModal(false)}
                disabled={submittingDelete}
                style={[styles.modalSecondaryBtn, { borderColor: colors.border }]}
              >
                <Text style={[styles.modalSecondaryBtnText, { color: colors.text, fontFamily: Fonts.bold }]}>
                  إلغاء
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => void handleRequestDeletion()}
                disabled={submittingDelete}
                style={[styles.modalDangerBtn, { backgroundColor: colors.danger, opacity: submittingDelete ? 0.6 : 1 }]}
              >
                <Text style={[styles.modalPrimaryBtnText, { fontFamily: Fonts.bold }]}>
                  {submittingDelete ? 'جاري الإرسال...' : 'إرسال طلب الحذف'}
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
  },
  header: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 36,
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    textAlign: 'center',
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  profileCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    padding: Spacing.lg,
    borderRadius: Radius.xl,
    gap: Spacing.md,
  },
  avatarWrapper: {
    position: 'relative',
    width: 64,
    height: 64,
  },
  avatarImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  avatarBox: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCameraBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileText: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 4,
  },
  nameEditRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  editProfileBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    gap: 4,
  },
  editProfileBtnText: {
    fontSize: 11,
  },
  driverFullName: {
    fontSize: 18,
  },
  driverPhone: {
    fontSize: 13,
  },
  vehicleBadgeRow: {
    flexDirection: 'row-reverse',
    gap: 6,
    marginTop: 4,
  },
  badge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    gap: 4,
  },
  badgeText: {
    fontSize: 11,
  },
  section: {
    gap: Spacing.xs,
  },
  sectionTitle: {
    fontSize: 13,
    textAlign: 'right',
    paddingHorizontal: 4,
  },
  shiftSliderFlush: {
    marginHorizontal: -Spacing.lg,
  },
  cardGroup: {
    borderRadius: Radius.xl,
    overflow: 'hidden',
  },
  settingItem: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  settingItemRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  settingItemLabel: {
    fontSize: 14,
  },
  mapEngineSection: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  mapEngineHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  mapEngineTextWrap: {
    alignItems: 'flex-end',
  },
  mapEngineSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  mapEngineOptions: {
    gap: Spacing.xs,
  },
  mapEngineOptionBtn: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'flex-end',
  },
  mapEngineOptionText: {
    fontSize: 12,
    textAlign: 'right',
  },
  settlementTextWrap: {
    alignItems: 'flex-end',
  },
  settlementSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
  },
  logoutBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: Radius.xl,
    gap: 8,
    marginTop: Spacing.sm,
  },
  logoutBtnText: {
    fontSize: 15,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalTitle: {
    fontSize: 16,
    textAlign: 'right',
    flex: 1,
  },
  modalBodyText: {
    fontSize: 13,
    lineHeight: 22,
    textAlign: 'right',
  },
  reasonInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    minHeight: 72,
    textAlign: 'right',
    textAlignVertical: 'top',
    fontSize: 13,
  },
  modalActionsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.sm,
  },
  modalPrimaryBtn: {
    paddingVertical: 12,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  modalDangerBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    alignItems: 'center',
  },
  modalSecondaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  modalSecondaryBtnText: {
    fontSize: 14,
  },
});
