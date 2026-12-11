import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Alert, Platform } from 'react-native';
import { api } from '../../services/api';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import { useTripStore } from '../../store/tripStore';
import { useThemeStore } from '../../store/themeStore';
import { useSoundStore } from '../../store/soundStore';
import { Fonts, Radius, Shadows, Spacing } from '../../constants/theme';
import { User, Moon, Sun, Volume2, Radio, LogOut, ChevronLeft, Bike, Shield, Camera, Edit3, Headphones, ArrowRight, ClipboardList, Wallet, Store, Route, Map } from 'lucide-react-native';
import { ShiftSlider } from '../../components/ShiftSlider';
import { normalizeMediaUrl } from '../../utils/media';

export default function DriverSettingsScreen() {
  const router = useRouter();
  const { mode, toggleTheme, colors, mapEngine, setMapEngine } = useThemeStore();
  const { radarSoundEnabled, orderSoundEnabled, setRadarSoundEnabled, setOrderSoundEnabled } = useSoundStore();
  const { user, logout } = useAuthStore();
  const { analytics } = useTripStore();
  const [settlementSummary, setSettlementSummary] = useState<{ stops_count: number; cash_in_hand: number; is_settling_custody?: boolean } | null>(null);

  useEffect(() => {
    api.get<any>('/api/v1/driver/settlement/route/').then((res) => {
      if (res.data) {
        setSettlementSummary({
          stops_count: res.data.stops_count || 0,
          cash_in_hand: Number(res.data.cash_in_hand || 0),
          is_settling_custody: !!res.data.is_settling_custody,
        });
      }
    }).catch(() => {});
  }, []);

  const handleLogout = async () => {
    await logout();
    router.replace('/auth/login');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, Shadows.soft, { backgroundColor: colors.card }]}>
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
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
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
            <View style={[styles.avatarCameraBadge, { backgroundColor: colors.primary, borderColor: colors.card }]}>
              <Camera size={13} color="#FFFFFF" strokeWidth={2.5} />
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
                  {analytics?.vehicle_type || 'دراجة نارية'}
                </Text>
              </View>
              {analytics?.license_plate ? (
                <View style={[styles.badge, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.badgeText, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                    لوحة: {analytics.license_plate}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Section: Shift Status */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            حالة العمل واستقبال الطلبات
          </Text>
          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card, paddingVertical: Spacing.xs }]}>
            <ShiftSlider />
          </View>
        </View>

        {/* Section: Trips & Wallet */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            الرحلات والمحفظة
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/trips')}
              style={styles.settingItem}
            >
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

            <TouchableOpacity
              onPress={() => router.push('/(tabs)/wallet')}
              style={styles.settingItem}
            >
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
              <Switch
                value={mode === 'dark'}
                onValueChange={toggleTheme}
                trackColor={{ false: colors.surface, true: colors.primary }}
              />
              <View style={styles.settingItemRight}>
                <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                  الوضع الليلي (Dark Mode)
                </Text>
                <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                  {mode === 'dark' ? <Moon size={18} color={colors.primary} /> : <Sun size={18} color={colors.warning} />}
                </View>
              </View>
            </View>

            {Platform.OS !== 'web' && (
              <>
                <View style={[styles.divider, { backgroundColor: colors.surface }]} />
                <View style={styles.settingItem}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => setMapEngine('leaflet')}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: Radius.full,
                        backgroundColor: mapEngine === 'leaflet' ? colors.primary : colors.surface,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontFamily: Fonts.bold,
                          color: mapEngine === 'leaflet' ? '#FFFFFF' : colors.textSecondary,
                        }}
                      >
                        Leaflet
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setMapEngine('maplibre')}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: Radius.full,
                        backgroundColor: mapEngine === 'maplibre' ? colors.primary : colors.surface,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontFamily: Fonts.bold,
                          color: mapEngine === 'maplibre' ? '#FFFFFF' : colors.textSecondary,
                        }}
                      >
                        MapLibre
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.settingItemRight}>
                    <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.medium }]}>
                      محرك الخرائط
                    </Text>
                    <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
                      <Map size={18} color={colors.primary} />
                    </View>
                  </View>
                </View>
              </>
            )}

            <View style={[styles.divider, { backgroundColor: colors.surface }]} />

            {/* Order Sound Alerts */}
            <View style={styles.settingItem}>
              <Switch
                value={orderSoundEnabled}
                onValueChange={setOrderSoundEnabled}
                trackColor={{ false: colors.surface, true: colors.primary }}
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
              <Switch
                value={radarSoundEnabled}
                onValueChange={setRadarSoundEnabled}
                trackColor={{ false: colors.surface, true: colors.primary }}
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


        {/* Section: Settlement Trips */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, fontFamily: Fonts.medium }]}>
            رحلات تصفية العهد
          </Text>

          <View style={[styles.cardGroup, Shadows.soft, { backgroundColor: colors.card }]}>
            <TouchableOpacity
              onPress={async () => {
                if (settlementSummary && settlementSummary.stops_count > 0) {
                  await api.post('/api/v1/driver/settlement/route/', {});
                  router.replace('/(tabs)');
                } else {
                  Alert.alert('تصفية العهد', 'لا توجد عهد متاجر معلقة لديك حالياً ✅');
                }
              }}
              style={styles.settingItem}
            >
              <ChevronLeft size={18} color={colors.textSecondary} />
              <View style={styles.settingItemRight}>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.settingItemLabel, { color: colors.text, fontFamily: Fonts.bold }]}>
                    {settlementSummary?.is_settling_custody
                      ? 'متابعة رحلة تصفية العهد النشطة'
                      : 'بدء رحلة تصفية العهد للمتاجر'}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textSecondary, fontFamily: Fonts.regular }}>
                    {settlementSummary && settlementSummary.stops_count > 0
                      ? `${settlementSummary.stops_count} متاجر • ${settlementSummary.cash_in_hand.toFixed(0)} ج.م`
                      : 'لا توجد عهد معلقة'}
                  </Text>
                </View>
                <View style={[styles.iconCircle, { backgroundColor: '#FFF7ED' }]}>
                  <Route size={18} color="#EA580C" />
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
            {/* In-App Support Hub */}
            <TouchableOpacity
              onPress={() => router.push('/support' as any)}
              style={styles.settingItem}
            >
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
    gap: Spacing.md,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
  },
  scrollContent: {
    padding: Spacing.lg,
    gap: Spacing.lg,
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
    bottom: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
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
});
