import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  Alert,
  Platform,
  ScrollView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useThemeStore } from '../store/themeStore';
import { ColorPalette, Fonts, Radius, Shadows, Spacing } from '../constants/theme';
import {
  driverNotificationService,
  DriverNotification,
  DriverNotificationResponse,
} from '../services/notificationService';
import { NotificationsSkeleton } from '../components/Skeleton';
import { normalizeMediaUrl } from '../utils/media';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  Trash2,
  Package,
  Tag,
  Info,
  Clock,
  ChevronLeft,
  MessageSquare,
} from 'lucide-react-native';

const NOTIFICATIONS_QUERY_KEY = ['driver-notifications'] as const;

function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'الآن';
  if (diffMin < 60) return `منذ ${diffMin} د`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `منذ ${diffHours} س`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'أمس';
  if (diffDays < 7) return `منذ ${diffDays} أيام`;

  try {
    return date.toLocaleDateString('ar-EG', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString('ar-EG');
  }
}

function resolveDayBucket(isoStr?: string): 'اليوم' | 'الأمس' | 'سابقاً' {
  if (!isoStr) return 'سابقاً';
  try {
    const d = new Date(isoStr);
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startItem = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startToday - startItem) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return 'اليوم';
    if (diffDays === 1) return 'الأمس';
    return 'سابقاً';
  } catch {
    return 'سابقاً';
  }
}

function getNavigationTarget(item: DriverNotification): string | null {
  const ticketId = item.ticket_id || item.data?.ticket_id;
  if (ticketId) return `/support/${ticketId}`;

  const tripId = item.data?.trip_id || item.data?.trip;
  if (tripId) return `/trip/${tripId}`;

  const transactionId = item.data?.transaction_id;
  if (transactionId) return `/wallet/transaction/${transactionId}`;

  if (item.order || item.order_number || item.notification_type === 'order') {
    return '/(tabs)/trips';
  }

  const targetUrl = item.data?.url;
  if (targetUrl && targetUrl !== '/') return String(targetUrl);
  return null;
}

interface NotificationRowProps {
  item: DriverNotification;
  colors: ColorPalette;
  onPress: (item: DriverNotification) => void;
}

const NotificationRow = React.memo<NotificationRowProps>(({ item, colors, onPress }) => {
  const timeText = useMemo(() => formatRelativeTime(item.created_at), [item.created_at]);
  const [imgFailed, setImgFailed] = useState(false);
  const avatarUrl = useMemo(() => {
    const raw = item.image_url || item.data?.image_url || '';
    return raw ? normalizeMediaUrl(String(raw)) : '';
  }, [item.image_url, item.data]);
  const hasTarget = Boolean(getNavigationTarget(item));
  const ticketId = item.ticket_id || item.data?.ticket_id;

  const renderIcon = () => {
    switch (item.notification_type) {
      case 'order':
        return <Package size={20} color={colors.primary} />;
      case 'support':
        return <MessageSquare size={20} color="#0284C7" />;
      case 'promo':
        return <Tag size={20} color={colors.secondary} />;
      default:
        return <Info size={20} color={colors.info} />;
    }
  };

  return (
    <TouchableOpacity
      onPress={() => onPress(item)}
      activeOpacity={0.78}
      style={[
        styles.notificationItem,
        {
          backgroundColor: item.is_read ? colors.card : colors.primaryLight,
          borderColor: item.is_read ? colors.border : colors.primary + '40',
        },
      ]}
    >
      <View
        style={[
          styles.iconContainer,
          {
            backgroundColor: item.is_read ? colors.surface : colors.card,
            borderColor: colors.border,
          },
        ]}
      >
        {avatarUrl && !imgFailed ? (
          <ExpoImage
            source={{ uri: avatarUrl }}
            style={styles.avatarImg}
            contentFit="cover"
            cachePolicy="memory-disk"
            onError={() => setImgFailed(true)}
          />
        ) : (
          renderIcon()
        )}
      </View>

      <View style={styles.itemTextCol}>
        <View style={styles.itemTitleRow}>
          <View style={styles.titleWithDot}>
            {!item.is_read ? (
              <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
            ) : null}
            <Text
              numberOfLines={2}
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
        </View>

        <Text style={[styles.itemMessage, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
          {item.message}
        </Text>

        <View style={styles.itemFooterRow}>
          <View style={styles.timeRow}>
            <Clock size={12} color={colors.textMuted} />
            <Text style={[styles.timeText, { color: colors.textMuted, fontFamily: Fonts.regular }]}>
              {timeText || '-'}
            </Text>
          </View>

          {ticketId ? (
            <View style={styles.orderRefRow}>
              <Text style={[styles.orderRef, { color: '#0284C7', fontFamily: Fonts.bold }]}>
                فتح تذكرة الدعم
              </Text>
              <ChevronLeft size={14} color="#0284C7" />
            </View>
          ) : item.order_number ? (
            <View style={styles.orderRefRow}>
              <Text style={[styles.orderRef, { color: colors.primary, fontFamily: Fonts.bold }]}>
                طلب #{item.order_number}
              </Text>
              {hasTarget ? <ChevronLeft size={14} color={colors.primary} /> : null}
            </View>
          ) : hasTarget ? (
            <ChevronLeft size={15} color={colors.textMuted} />
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
});

const RowSeparator = () => <View style={styles.separator} />;

type DriverFilter = 'all' | 'order' | 'support' | 'system';

type DriverListRow =
  | { kind: 'header'; id: string; label: string }
  | { kind: 'item'; id: string; item: DriverNotification };

export default function DriverNotificationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const colors = useThemeStore((s) => s.colors);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<DriverFilter>('all');

  const { data, isLoading, refetch } = useQuery<DriverNotificationResponse>({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: async () => {
      const res = await driverNotificationService.getNotifications();
      if (res.data) {
        return {
          notifications: res.data.notifications || [],
          unread_count: res.data.unread_count || 0,
        };
      }
      return { notifications: [], unread_count: 0 };
    },
  });

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unread_count ?? 0;

  const filteredNotifications = useMemo(() => {
    if (filter === 'all') return notifications;
    if (filter === 'system') {
      return notifications.filter(
        (n) => n.notification_type === 'system' || n.notification_type === 'promo'
      );
    }
    return notifications.filter((n) => n.notification_type === filter);
  }, [notifications, filter]);

  const groupedRows = useMemo<DriverListRow[]>(() => {
    const rows: DriverListRow[] = [];
    let currentBucket: string | null = null;
    for (const item of filteredNotifications) {
      const bucket = resolveDayBucket(item.created_at);
      if (bucket !== currentBucket) {
        currentBucket = bucket;
        rows.push({ kind: 'header', id: `hdr:${bucket}`, label: bucket });
      }
      rows.push({ kind: 'item', id: String(item.id), item });
    }
    return rows;
  }, [filteredNotifications]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const handleMarkAsRead = useCallback(
    async (id: string) => {
      const previous = queryClient.getQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY);
      queryClient.setQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY, (old) => {
        if (!old) return old;
        const target = old.notifications.find((n) => n.id === id);
        if (!target || target.is_read) return old;
        return {
          notifications: old.notifications.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
          unread_count: Math.max(0, old.unread_count - 1),
        };
      });

      const res = await driverNotificationService.markAsRead(id);
      if (res.error && previous) {
        queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, previous);
      }
    },
    [queryClient]
  );

  const handlePressNotification = useCallback(
    (item: DriverNotification) => {
      if (!item.is_read) {
        void handleMarkAsRead(item.id);
      }
      const target = getNavigationTarget(item);
      if (target) {
        router.push(target as any);
      }
    },
    [handleMarkAsRead, router]
  );

  const handleMarkAllAsRead = useCallback(async () => {
    const previous = queryClient.getQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY);
    queryClient.setQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY, (old) => {
      if (!old) return old;
      return {
        notifications: old.notifications.map((n) => ({ ...n, is_read: true })),
        unread_count: 0,
      };
    });

    const res = await driverNotificationService.markAllAsRead();
    if (res.error && previous) {
      queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, previous);
    }
  }, [queryClient]);

  const executeClearAll = useCallback(async () => {
    const previous = queryClient.getQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY);
    queryClient.setQueryData<DriverNotificationResponse>(NOTIFICATIONS_QUERY_KEY, {
      notifications: [],
      unread_count: 0,
    });

    const res = await driverNotificationService.clearAll();
    if (res.error && previous) {
      queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, previous);
    }
  }, [queryClient]);

  const handleClearAll = useCallback(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm('هل أنت متأكد من مسح جميع الإشعارات؟ لا يمكن التراجع عن هذا الإجراء.')) {
        void executeClearAll();
      }
      return;
    }

    Alert.alert(
      'مسح جميع الإشعارات',
      'هل أنت متأكد من مسح جميع الإشعارات؟ لا يمكن التراجع عن هذا الإجراء.',
      [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'مسح الكل', style: 'destructive', onPress: () => void executeClearAll() },
      ]
    );
  }, [executeClearAll]);

  const renderRow = useCallback(
    ({ item: row }: { item: DriverListRow }) => {
      if (row.kind === 'header') {
        return (
          <Text style={[styles.sectionHeaderText, { color: colors.textMuted, fontFamily: Fonts.bold }]}>
            {row.label}
          </Text>
        );
      }
      return <NotificationRow item={row.item} colors={colors} onPress={handlePressNotification} />;
    },
    [colors, handlePressNotification]
  );

  const keyExtractor = useCallback((row: DriverListRow) => row.id, []);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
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
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
          activeOpacity={0.75}
          accessibilityLabel="رجوع"
        >
          <ArrowRight size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleRow}>
          <Text style={[styles.title, { color: colors.text, fontFamily: Fonts.bold }]}>
            الإشعارات والتنبيهات
          </Text>
          {unreadCount > 0 ? (
            <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
              <Text style={[styles.unreadBadgeText, { color: colors.white, fontFamily: Fonts.bold }]}>
                {unreadCount}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.headerSpacer} />
      </View>

      {/* Quick Action Bar */}
      {notifications.length > 0 ? (
        <View style={[styles.actionBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          {unreadCount > 0 ? (
            <TouchableOpacity
              onPress={handleMarkAllAsRead}
              activeOpacity={0.8}
              style={[styles.actionBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <CheckCheck size={14} color={colors.primary} />
              <Text style={[styles.actionBtnText, { color: colors.primary, fontFamily: Fonts.medium }]}>
                تحديد الكل كمقروء
              </Text>
            </TouchableOpacity>
          ) : (
            <View />
          )}

          <TouchableOpacity
            onPress={handleClearAll}
            activeOpacity={0.8}
            style={[styles.actionBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Trash2 size={14} color={colors.danger} />
            <Text style={[styles.actionBtnText, { color: colors.danger, fontFamily: Fonts.medium }]}>
              مسح الكل
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Filter Pills */}
      {notifications.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterBar}
          style={{ flexGrow: 0, backgroundColor: colors.card, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }}
        >
          {[
            { id: 'all' as const, label: `الكل (${notifications.length})` },
            { id: 'order' as const, label: `الرحلات (${notifications.filter((n) => n.notification_type === 'order').length})` },
            { id: 'support' as const, label: `الدعم (${notifications.filter((n) => n.notification_type === 'support').length})` },
            { id: 'system' as const, label: `التنبيهات (${notifications.filter((n) => n.notification_type === 'system' || n.notification_type === 'promo').length})` },
          ].map((tab) => {
            const active = filter === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setFilter(tab.id)}
                activeOpacity={0.8}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ fontSize: 12, fontFamily: Fonts.bold, color: active ? colors.white : colors.textSecondary }}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Body */}
      {isLoading && !data ? (
        <NotificationsSkeleton />
      ) : (
        <FlashList
          data={groupedRows}
          keyExtractor={keyExtractor}
          getItemType={(row: DriverListRow) => row.kind}
          renderItem={renderRow}
          ItemSeparatorComponent={RowSeparator}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressBackgroundColor={colors.card}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerState}>
              <View style={[styles.emptyIconCircle, { backgroundColor: colors.surface }]}>
                <Bell size={38} color={colors.textMuted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: Fonts.bold }]}>
                لا توجد إشعارات حالياً
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: Fonts.regular }]}>
                ستظهر هنا تنبيهات الطلبات الجديدة، العروض والمستجدات التشغيلية.
              </Text>
            </View>
          }
        />
      )}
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
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 40,
    height: 40,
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
    fontSize: 11,
  },
  actionBar: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionBtnText: {
    fontSize: 12,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    paddingHorizontal: Spacing.xl,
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
    paddingBottom: Spacing.xxl,
  },
  separator: {
    height: Spacing.sm,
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
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  filterBar: {
    flexDirection: 'row-reverse',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionHeaderText: {
    fontSize: 12,
    textAlign: 'right',
    paddingTop: 4,
  },
  itemTextCol: {
    flex: 1,
    gap: 4,
  },
  itemTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  titleWithDot: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 7,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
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
  itemFooterRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    gap: 8,
  },
  timeRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    fontSize: 11,
  },
  orderRefRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 2,
  },
  orderRef: {
    fontSize: 12,
  },
});
