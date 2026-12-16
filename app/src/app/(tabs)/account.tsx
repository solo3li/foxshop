import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  Modal,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  User as UserIcon,
  Heart,
  Settings,
  HelpCircle,
  MapPin,
  Ticket,
  ShoppingBag,
  ChevronLeft,
  LogIn,
  LogOut,
  X,
  ShieldCheck,
  Bell,
  Wallet,
  Store,
} from 'lucide-react-native';
import { useTheme } from '../../hooks/use-theme';
import { CURRENCY, formatCurrency } from '../../constants/config';
import { useAuthStore } from '../../store/authStore';
import { normalizeMediaUrl } from '../../utils/media';
import { EditProfileSvg } from '../../components/DiscoveryIcons';
import { orderService, isOrderActive } from '../../services/orderService';

interface MenuItem {
  id: string;
  title: string;
  icon: React.ComponentType<any>;
  badge?: string | null;
  requiresAuth?: boolean;
}

interface MenuGroup {
  id: string;
  title: string;
  items: MenuItem[];
}

export default function AccountScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { user, isAuthenticated, isHydrated, logout, loadStoredAuth } = useAuthStore();

  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState<number>(0);
  const [activeOrdersCount, setActiveOrdersCount] = useState<number>(0);
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);

  const fetchActiveOrders = useCallback(async () => {
    if (!isAuthenticated) {
      setActiveOrdersCount(0);
      setWalletBalance(0);
      return;
    }
    try {
      const [ordersRes, walletRes] = await Promise.all([
        orderService.getMyOrders(),
        orderService.getWallet().catch(() => null),
      ]);
      if (ordersRes && ordersRes.data) {
        const activeCount = ordersRes.data.filter((o) => isOrderActive(o.status)).length;
        setActiveOrdersCount(activeCount);
      }
      if (walletRes && walletRes.data) {
        setWalletBalance(Number(walletRes.data.balance || 0));
      }
    } catch {
      // Non-fatal silent fallback
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchActiveOrders();
  }, [fetchActiveOrders]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (isAuthenticated) {
        await Promise.all([
          fetchActiveOrders(),
          loadStoredAuth().catch(() => {}),
        ]);
      }
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, fetchActiveOrders, loadStoredAuth]);

  const handleItemPress = (itemId: string, requiresAuth?: boolean) => {
    if (requiresAuth && !isAuthenticated) {
      router.push('/auth/login');
      return;
    }

    switch (itemId) {
      case 'orders':
        router.push('/(tabs)/orders' as any);
        break;
      case 'vouchers':
        router.push('/vouchers');
        break;
      case 'addresses':
        router.push('/addresses' as any);
        break;
      case 'favorites':
        router.push('/favorites');
        break;
      case 'notifications':
        router.push('/notifications' as any);
        break;
      case 'settings':
        router.push('/settings');
        break;
      case 'help':
        router.push('/help');
        break;
      case 'terms':
        setShowPolicyModal(true);
        break;
      case 'partner':
        router.push('/partner-apply' as any);
        break;
      case 'stores':
        router.push('/stores' as any);
        break;
    }
  };

  const handleLogout = async () => {
    const doLogout = async () => {
      await logout();
      router.replace('/auth/login');
    };

    if (Platform.OS === 'web') {
      const confirmed = window.confirm('هل أنت متأكد من رغبتك في تسجيل الخروج؟');
      if (confirmed) {
        await doLogout();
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
          onPress: doLogout,
        },
      ]
    );
  };

  const displayName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'مستخدم فوكس'
    : 'زائر';

  const userInitial = (displayName.trim().charAt(0) || 'ف').toUpperCase();

  const menuGroups: MenuGroup[] = [
    {
      id: 'orders_and_ops',
      title: 'طلباتي وعملياتي',
      items: [
        { id: 'orders', title: 'الطلبات', icon: ShoppingBag, badge: null, requiresAuth: true },
        { id: 'vouchers', title: 'القسائم والعروض', icon: Ticket, badge: null, requiresAuth: false },
        { id: 'addresses', title: 'العناوين المحفوظة', icon: MapPin, badge: null, requiresAuth: true },
      ],
    },
    {
      id: 'preferences',
      title: 'تفضيلاتي',
      items: [
        { id: 'favorites', title: 'المفضلة', icon: Heart, badge: null, requiresAuth: false },
        {
          id: 'notifications',
          title: 'الإشعارات',
          icon: Bell,
          badge: unreadNotifsCount > 0 ? (unreadNotifsCount > 9 ? '+9' : `${unreadNotifsCount}`) : null,
          requiresAuth: false,
        },
        { id: 'settings', title: 'الإعدادات', icon: Settings, badge: null, requiresAuth: false },
      ],
    },
    {
      id: 'support_and_info',
      title: 'الدعم والمعلومات',
      items: [
        { id: 'stores', title: 'متاجري وإدارة المتجر', icon: Store, badge: null, requiresAuth: true },
        { id: 'partner', title: 'انضم كشريك (سجّل متجرك)', icon: Store, badge: null, requiresAuth: false },
        { id: 'help', title: 'مركز المساعدة', icon: HelpCircle, badge: null, requiresAuth: false },
        { id: 'terms', title: 'الشروط وسياسة الخصوصية', icon: ShieldCheck, badge: null, requiresAuth: false },
      ],
    },
  ];

  // Strictly prevent unauthenticated guests from rendering or viewing account contents
  if (!isHydrated) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          {
            backgroundColor: theme.background,
            justifyContent: 'center',
            alignItems: 'center',
          },
        ]}
      >
        <ActivityIndicator size="large" color={theme.primary} />
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          {
            backgroundColor: theme.background,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 28,
          },
        ]}
      >
        <View style={[styles.avatarCircle, { backgroundColor: theme.surfaceSecondary, marginBottom: 16 }]}>
          <UserIcon size={32} color={theme.textSecondary} strokeWidth={1.8} />
        </View>
        <Text style={[styles.userName, { color: theme.text, textAlign: 'center', marginBottom: 8 }]}>
          يجب تسجيل الدخول أولاً
        </Text>
        <Text
          style={[
            styles.userSubtitle,
            { color: theme.textSecondary, textAlign: 'center', marginBottom: 24, lineHeight: 22 },
          ]}
        >
          سجّل دخولك لعرض ملفك الشخصي، متابعة طلباتك، وإدارة عناوينك بسهولة
        </Text>
        <TouchableOpacity
          style={[styles.guestLoginPill, { backgroundColor: theme.primary }]}
          onPress={() => router.push('/auth/login')}
          activeOpacity={0.85}
        >
          <LogIn size={18} color="#FFFFFF" />
          <Text style={styles.guestLoginPillText}>تسجيل الدخول / إنشاء حساب</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }
      >
        {/* Clean Hero Header (No ambient radial glow) */}
        <View style={styles.heroSection}>
          {/* 72px Avatar */}
          <View style={styles.avatarHalo}>
            <View
              style={[
                styles.avatarCircle,
                {
                  backgroundColor: isAuthenticated
                    ? theme.text
                    : theme.surfaceSecondary,
                  borderColor: theme.borderSubtle,
                  overflow: 'hidden',
                },
              ]}
            >
              {isAuthenticated && user?.avatar ? (
                <Image
                  source={{ uri: normalizeMediaUrl(user.avatar) }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={150}
                />
              ) : isAuthenticated ? (
                <Text style={styles.avatarText}>{userInitial}</Text>
              ) : (
                <UserIcon size={34} color={theme.primary} strokeWidth={2} />
              )}
            </View>
          </View>

          {/* User Name & Details */}
          <Text style={[styles.userName, { color: theme.text }]}>
            {isAuthenticated ? displayName : 'مرحباً بك في هاتلي'}
          </Text>
          <Text style={[styles.userSubtitle, { color: theme.textSecondary }]}>
            {isAuthenticated
              ? user?.phone_number || (user?.email ? user.email : `@${user?.username}`)
              : 'سجّل الدخول لتجربة متكاملة ومتابعة طلباتك'}
          </Text>

          {/* Integrated Action Button */}
          {isAuthenticated ? (
            <TouchableOpacity
              style={styles.editProfilePill}
              activeOpacity={0.75}
              onPress={() => router.push('/profile/edit' as any)}
            >
              <EditProfileSvg size={14} color={theme.primary} />
              <Text style={[styles.editProfilePillText, { color: theme.primary }]}>
                تعديل الملف الشخصي
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.guestLoginPill, { backgroundColor: theme.primary }]}
              onPress={() => router.push('/auth/login')}
              activeOpacity={0.85}
            >
              <LogIn size={18} color="#FFFFFF" />
              <Text style={styles.guestLoginPillText}>تسجيل الدخول / إنشاء حساب</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Quick Glance 3-Column Stats Bar */}
        <View style={styles.statsContainer}>
          {/* 1. Wallet */}
          <TouchableOpacity
            style={[
              styles.statPill,
              {
                backgroundColor: theme.isDark
                  ? 'rgba(255, 255, 255, 0.04)'
                  : 'rgba(0, 0, 0, 0.025)',
              },
            ]}
            activeOpacity={0.7}
            onPress={() => {
              const msg =
                walletBalance > 0
                  ? `رصيدك الحالي: ${formatCurrency(walletBalance)}\nهذا الرصيد ناتج عن استرداد المرتجعات والتعويضات ويمكنك اختيار الدفع به في شاشة إتمام الطلب.`
                  : 'رصيدك الحالي: 0.00 ج.م\nالدفع متاح حالياً نقداً عند الاستلام، وفي حال وجود أي استرداد من مرتجع أو تعويض يُضاف رصيده هنا تلقائياً لاستخدامه في طلباتك القادمة.';
              if (Platform.OS === 'web') {
                window.alert(msg);
              } else {
                Alert.alert('محفظة هاتلي (رصيد المرتجعات)', msg);
              }
            }}
          >
            <View style={[styles.statIconWrap, { backgroundColor: theme.surfaceSecondary }]}>
              <Wallet size={16} color={theme.text} strokeWidth={1.85} />
            </View>
            <Text style={[styles.statValue, { color: theme.text }]} numberOfLines={1}>
              {formatCurrency(walletBalance)}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>المحفظة</Text>
          </TouchableOpacity>

          {/* 2. Active Orders */}
          <TouchableOpacity
            style={[
              styles.statPill,
              {
                backgroundColor: theme.isDark
                  ? 'rgba(255, 255, 255, 0.04)'
                  : theme.surface,
              },
            ]}
            activeOpacity={0.7}
            onPress={() => {
              if (!isAuthenticated) {
                router.push('/auth/login');
              } else {
                router.push('/(tabs)/orders' as any);
              }
            }}
          >
            <View style={[styles.statIconWrap, { backgroundColor: theme.surfaceSecondary }]}>
              <ShoppingBag size={16} color={theme.text} strokeWidth={1.85} />
            </View>
            <Text style={[styles.statValue, { color: theme.text }]} numberOfLines={1}>
              {isAuthenticated
                ? activeOrdersCount > 0
                  ? `${activeOrdersCount} نشط`
                  : 'لا توجد'
                : '0 نشط'}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>طلباتي النشطة</Text>
          </TouchableOpacity>
        </View>

        {/* Categorized Menu Groups: Zero-Border Fluid Surface */}
        <View style={styles.menuGroupsWrapper}>
          {menuGroups.map((group) => (
            <View
              key={group.id}
              style={styles.groupContainer}
            >
              <Text style={[styles.groupTitle, { color: theme.textMuted }]}>{group.title}</Text>

              <View style={styles.groupList}>
                {group.items.map((item, itemIdx) => {
                  const Icon = item.icon;
                  const isLast = itemIdx === group.items.length - 1;

                  return (
                    <React.Fragment key={item.id}>
                      <TouchableOpacity
                        style={styles.menuRow}
                        activeOpacity={0.65}
                        onPress={() => handleItemPress(item.id, item.requiresAuth)}
                      >
                        <View style={styles.menuRowRight}>
                          <View
                            style={[
                              styles.menuIconContainer,
                              { backgroundColor: theme.surfaceSecondary },
                            ]}
                          >
                            <Icon size={18} color={theme.textSecondary} strokeWidth={1.8} />
                          </View>
                          <Text style={[styles.menuRowTitle, { color: theme.text }]}>
                            {item.title}
                          </Text>
                        </View>

                        <View style={styles.menuRowLeft}>
                          {item.badge && (
                            <View style={[styles.badge, { backgroundColor: theme.primary }]}>
                              <Text style={styles.badgeText}>{item.badge}</Text>
                            </View>
                          )}
                          <ChevronLeft size={18} color={theme.textMuted} />
                        </View>
                      </TouchableOpacity>

                      {!isLast && (
                        <View
                          style={[
                            styles.hairlineDivider,
                            {
                              backgroundColor: theme.isDark
                                ? 'rgba(255, 255, 255, 0.06)'
                                : 'rgba(0, 0, 0, 0.05)',
                            },
                          ]}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </View>
            </View>
          ))}
        </View>

        {/* Minimalist Sleek Logout Button */}
        {isAuthenticated && (
          <View style={styles.logoutWrapper}>
            <TouchableOpacity
              style={styles.logoutPill}
              onPress={handleLogout}
              activeOpacity={0.75}
            >
              <LogOut size={18} color={theme.error} strokeWidth={2} />
              <Text style={[styles.logoutText, { color: theme.error }]}>تسجيل الخروج</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Brand Footer */}
        <View style={styles.footerContainer}>
          <Text style={[styles.footerText, { color: theme.textMuted }]}>
            هاتلي • الإصدار 1.0.0
          </Text>
        </View>
      </ScrollView>

      {/* Privacy Policy & Terms Modal */}
      <Modal
        visible={showPolicyModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowPolicyModal(false)}
      >
        <SafeAreaView style={[styles.policyModalContainer, { backgroundColor: theme.background }]}>
          <View style={[styles.policyModalHeader, { backgroundColor: theme.card }]}>
            <TouchableOpacity
              style={[styles.policyCloseBtn, { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => setShowPolicyModal(false)}
            >
              <X size={20} color={theme.text} />
            </TouchableOpacity>
            <Text style={[styles.policyModalTitle, { color: theme.text }]}>
              الشروط وسياسة الخصوصية
            </Text>
            <View style={{ width: 36 }} />
          </View>

          <ScrollView
            contentContainerStyle={styles.policyModalContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.policySection}>
              <View style={styles.policyHeadingRow}>
                <ShieldCheck size={20} color={theme.primary} strokeWidth={2} />
                <Text style={[styles.policyHeading, { color: theme.text }]}>
                  سياسة الخصوصية وحماية البيانات
                </Text>
              </View>
              <Text style={[styles.policyText, { color: theme.textSecondary }]}>
                نحن في هاتلي نولي خصوصية بياناتك اهتماماً بالغاً. لا يتم استخدام بيانات موقعك
                الجغرافي أو رقم هاتفك إلا لغرض إتمام وتوصيل الطلبات وتوفير أفضل تجربة مستخدم
                ممكنة. يتم تشفير جميع المعاملات والبيانات الحساسة وفقاً لأعلى معايير الأمان
                العالمية.
              </Text>
            </View>

            <View
              style={[
                styles.policyDivider,
                {
                  backgroundColor: theme.isDark
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(0, 0, 0, 0.06)',
                },
              ]}
            />

            <View style={styles.policySection}>
              <View style={styles.policyHeadingRow}>
                <HelpCircle size={20} color={theme.primary} strokeWidth={2} />
                <Text style={[styles.policyHeading, { color: theme.text }]}>
                  شروط الخدمة والاستخدام
                </Text>
              </View>
              <Text style={[styles.policyText, { color: theme.textSecondary }]}>
                باستخدامك لتطبيق هاتلي، فإنك توافق على الالتزام بشروط الخدمة وسياسات التوصيل
                المعتمدة. نحرص دائماً على تقديم وجبات طازجة وسريعة بأعلى معايير الجودة ورضا
                العملاء. في حال وجود أي استفسار أو شكوى يمكنك التواصل مباشرة مع مركز المساعدة.
              </Text>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
    paddingBottom: 110,
  },
  heroSection: {
    position: 'relative',
    alignItems: 'center',
    paddingTop: 28,
    paddingBottom: 16,
    paddingHorizontal: 20,
    overflow: 'hidden',
  },
  ambientGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 240,
  },
  avatarHalo: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: 'rgba(215, 15, 100, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  avatarCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2.5,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontFamily: 'Tajawal_700Bold',
  },
  userName: {
    fontSize: 20,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 4,
    textAlign: 'center',
  },
  userSubtitle: {
    fontSize: 13,
    fontFamily: 'Tajawal_400Regular',
    marginBottom: 14,
    textAlign: 'center',
  },
  editProfilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(215, 15, 100, 0.08)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    gap: 6,
  },
  editProfilePillText: {
    fontSize: 12,
    fontFamily: 'Tajawal_500Medium',
  },
  guestLoginPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 24,
    marginTop: 4,
    gap: 8,
  },
  guestLoginPillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  statsContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginVertical: 14,
  },
  statPill: {
    flex: 1,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
  },
  statIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  statValue: {
    fontSize: 13,
    fontFamily: 'Tajawal_700Bold',
    marginBottom: 2,
    textAlign: 'center',
  },
  statLabel: {
    fontSize: 11,
    fontFamily: 'Tajawal_400Regular',
    textAlign: 'center',
  },
  menuGroupsWrapper: {
    paddingHorizontal: 16,
    gap: 18,
    marginTop: 4,
  },
  groupContainer: {
    width: '100%',
  },
  groupTitle: {
    fontSize: 13,
    fontFamily: 'Tajawal_500Medium',
    marginBottom: 6,
    paddingHorizontal: 8,
    textAlign: 'right',
  },
  groupList: {
    borderRadius: 20,
    borderWidth: 0,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  menuRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuRowTitle: {
    fontSize: 14,
    fontFamily: 'Tajawal_500Medium',
  },
  menuRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'Tajawal_700Bold',
  },
  hairlineDivider: {
    height: 0.5,
    marginStart: 62,
    marginEnd: 14,
  },
  logoutWrapper: {
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  logoutPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    borderWidth: 0,
    gap: 8,
  },
  logoutText: {
    fontSize: 14,
    fontFamily: 'Tajawal_700Bold',
  },
  footerContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  footerText: {
    fontSize: 12,
    fontFamily: 'Tajawal_400Regular',
  },
  policyModalContainer: {
    flex: 1,
  },
  policyModalHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 0,
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
  },
  policyCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  policyModalTitle: {
    fontSize: 17,
    fontFamily: 'Tajawal_700Bold',
  },
  policyModalContent: {
    padding: 20,
    gap: 20,
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
  },
  policySection: {
    gap: 8,
  },
  policyHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  policyHeading: {
    fontSize: 16,
    fontFamily: 'Tajawal_700Bold',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  policyText: {
    fontSize: 14,
    fontFamily: 'Tajawal_400Regular',
    lineHeight: 22,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  policyDivider: {
    height: 1,
    marginVertical: 4,
  },
});
