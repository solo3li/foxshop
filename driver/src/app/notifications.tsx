import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '../store/themeStore';
import { Fonts, Radius, Spacing } from '../constants/theme';
import {
  driverNotificationService,
  DriverNotification,
} from '../services/notificationService';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  Trash2,
  Package,
  Tag,
  Info,
  Circle,
} from 'lucide-react-native';

export default function DriverNotificationsScreen() {
  const router = useRouter();
  const { colors } = useThemeStore();
  const [notifications, setNotifications] = useState<DriverNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await driverNotificationService.getNotifications();
      if (res.data) {
        setNotifications(res.data.notifications || []);
        setUnreadCount(res.data.unread_count || 0);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchNotifications();
    setRefreshing(false);
  };

  const handleMarkAsRead = async (id: string) => {
    try {
      await driverNotificationService.markAsRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {}
  };

  const handleMarkAllAsRead = async () => {
    try {
      await driverNotificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {}
  };

  const handleClearAll = async () => {
    try {
      await driverNotificationService.clearAll();
      setNotifications([]);
      setUnreadCount(0);
    } catch {}
  };

  const renderIcon = (type: string) => {
    switch (type) {
      case 'order':
        return <Package size={20} color={colors.primary} />;
      case 'promo':
        return <Tag size={20} color={colors.secondary} />;
      default:
        return <Info size={20} color={colors.warning} />;
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.75}
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleRow}>
          <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.bold }]}>
            الإشعارات والتنبيهات
          </Text>
          {unreadCount > 0 && (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadBadgeText, { fontFamily: Fonts.bold }]}>
                {unreadCount}
              </Text>
            </View>
          )}
        </View>

        <View style={{ width: 38 }} />
      </View>

      {/* Quick Action Bar */}
      {notifications.length > 0 && (
        <View style={[styles.actionBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <TouchableOpacity
            onPress={handleClearAll}
            style={[styles.actionBtn, { borderColor: colors.border }]}
          >
            <Trash2 size={14} color={colors.danger} />
            <Text style={[styles.actionBtnText, { color: colors.danger, fontFamily: Fonts.medium }]}>
              مسح الكل
            </Text>
          </TouchableOpacity>

          {unreadCount > 0 && (
            <TouchableOpacity
              onPress={handleMarkAllAsRead}
              style={[styles.actionBtn, { borderColor: colors.border }]}
            >
              <CheckCheck size={14} color={colors.primary} />
              <Text style={[styles.actionBtnText, { color: colors.primary, fontFamily: Fonts.medium }]}>
                تحديد الكل كمقروء
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Body */}
      {loading && !refreshing ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : notifications.length === 0 ? (
        <View style={styles.centerState}>
          <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
            <Bell size={40} color={colors.textMuted} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
            لا توجد إشعارات حالياً
          </Text>
          <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
            ستظهر هنا تنبيهات الطلبات الجديدة، العروض والمستجدات التشغيلية.
          </Text>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {notifications.map((item) => (
            <TouchableOpacity
              key={item.id}
              onPress={() => !item.is_read && handleMarkAsRead(item.id)}
              activeOpacity={0.75}
              style={[
                styles.notificationItem,
                {
                  backgroundColor: item.is_read ? colors.surface : colors.card,
                  borderColor: item.is_read ? colors.border : colors.primary,
                },
              ]}
            >
              <View style={[styles.iconContainer, { backgroundColor: colors.surface }]}>
                {renderIcon(item.notification_type)}
              </View>

              <View style={styles.itemTextCol}>
                <View style={styles.itemTitleRow}>
                  {!item.is_read && (
                    <Circle size={8} fill={colors.primary} color={colors.primary} />
                  )}
                  <Text
                    style={[
                      styles.itemTitle,
                      {
                        color: colors.text,
                        fontFamily: item.is_read ? Fonts.medium : Fonts.bold,
                      },
                    ]}
                  >
                    {item.title}
                  </Text>
                </View>

                <Text style={[styles.itemMessage, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                  {item.message}
                </Text>

                {item.order_number ? (
                  <Text style={[styles.orderRef, { color: colors.primary, fontFamily: Fonts.bold }]}>
                    رقم الطلب: #{item.order_number}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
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
  headerTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 17,
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
  },
  actionBar: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  actionBtnText: {
    fontSize: 12,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  emptyTitle: {
    fontSize: 17,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },
  listContent: {
    padding: Spacing.lg,
    gap: Spacing.sm,
    paddingBottom: Spacing.xxl,
  },
  notificationItem: {
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.md,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemTextCol: {
    flex: 1,
    gap: 4,
  },
  itemTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  itemTitle: {
    fontSize: 14,
    textAlign: 'right',
    flex: 1,
  },
  itemMessage: {
    fontSize: 13,
    textAlign: 'right',
    lineHeight: 20,
  },
  orderRef: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 2,
  },
});
