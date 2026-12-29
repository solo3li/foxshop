import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Radio,
  Send,
  DollarSign,
  Users,
  UserPlus,
  Crown,
  FileText,
  CheckSquare,
  BarChart3,
  Headphones,
  Route,
  Package,
  Loader2,
  Receipt,
  Store,
  Ticket,
  Megaphone,
  Sliders,
  Map as MapIcon,
  MessageSquare,
  Building2,
} from 'lucide-react';
import { api } from './api/client';
import type {
  User,
  FleetStats,
  DriverRadarItem,
  LiveOrderItem,
  CashReconciliationData,
} from './types';
import { StatsOverview } from './components/StatsOverview';
import { LoginModal } from './components/LoginModal';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { centrifugo } from './api/centrifugo';
import { registerSupervisorWebPush, unregisterSupervisorWebPush } from './utils/webPush';

const RadarMap = lazy(() => import('./components/RadarMap').then((m) => ({ default: m.RadarMap })));
const DispatchBoard = lazy(() => import('./components/DispatchBoard').then((m) => ({ default: m.DispatchBoard })));
const OrdersManagement = lazy(() => import('./components/OrdersManagement').then((m) => ({ default: m.OrdersManagement })));
const DriversRoster = lazy(() => import('./components/DriversRoster').then((m) => ({ default: m.DriversRoster })));
const DriverApplications = lazy(() => import('./components/DriverApplications').then((m) => ({ default: m.DriverApplications })));
const StoreApplications = lazy(() => import('./components/StoreApplications').then((m) => ({ default: m.StoreApplications })));
const DriverProfilePage = lazy(() => import('./components/DriverProfilePage').then((m) => ({ default: m.DriverProfilePage })));
const CashManagement = lazy(() => import('./components/CashManagement').then((m) => ({ default: m.CashManagement })));
const SettlementRoutesPanel = lazy(() => import('./components/SettlementRoutesPanel').then((m) => ({ default: m.SettlementRoutesPanel })));
const VendorInvoicesPanel = lazy(() => import('./components/VendorInvoicesPanel').then((m) => ({ default: m.VendorInvoicesPanel })));
const StoresManagement = lazy(() => import('./components/StoresManagement').then((m) => ({ default: m.StoresManagement })));
const CouponsManagement = lazy(() => import('./components/CouponsManagement').then((m) => ({ default: m.CouponsManagement })));
const PushNotificationsPanel = lazy(() => import('./components/PushNotificationsPanel').then((m) => ({ default: m.PushNotificationsPanel })));
const SupportDesk = lazy(() => import('./components/SupportDesk').then((m) => ({ default: m.SupportDesk })));
const PendingApprovals = lazy(() => import('./components/PendingApprovals').then((m) => ({ default: m.PendingApprovals })));
const SupervisorsManagement = lazy(() => import('./components/SupervisorsManagement').then((m) => ({ default: m.SupervisorsManagement })));
const AuditLogViewer = lazy(() => import('./components/AuditLogViewer').then((m) => ({ default: m.AuditLogViewer })));
const OpsAnalytics = lazy(() => import('./components/OpsAnalytics').then((m) => ({ default: m.OpsAnalytics })));
const ZonePricingManager = lazy(() => import('./components/ZonePricingManager').then((m) => ({ default: m.ZonePricingManager })));
const MapSettingsPage = lazy(() => import('./components/MapSettingsPage').then((m) => ({ default: m.MapSettingsPage })));
const UsersDirectoryPage = lazy(() => import('./components/UsersDirectoryPage').then((m) => ({ default: m.UsersDirectoryPage })));
const ReviewsModerationPage = lazy(() => import('./components/ReviewsModerationPage').then((m) => ({ default: m.ReviewsModerationPage })));
const FleetAgenciesPage = lazy(() => import('./components/FleetAgenciesPage').then((m) => ({ default: m.FleetAgenciesPage })));

type TabId = 'radar' | 'orders' | 'dispatch' | 'cash' | 'settlements' | 'stores' | 'users' | 'reviews' | 'agencies' | 'pricing' | 'map_settings' | 'invoices' | 'coupons' | 'notifications' | 'driver_applications' | 'store_applications' | 'drivers' | 'support' | 'team' | 'audit' | 'approvals' | 'analytics';

const TAB_SUBTITLES: Record<TabId, string> = {
  radar: 'متابعة الأسطول والمسارات الحية على الخريطة',
  orders: 'البحث في جميع الطلبات وتفاصيلها وتعيين رحلات الإرجاع',
  dispatch: 'تعيين وتوزيع الطلبات على الكباتن يدوياً وآلياً',
  cash: 'مراقبة ومعالجة الكاش والتسويات المباشرة',
  settlements: 'تتبع رحلات تصفية العهد للمتاجر لحظياً',
  stores: 'دليل ومراقبة المتاجر وإحصائيات المبيعات والعمولات والجودة',
  users: 'دليل كافة مستخدمي المنصة (عملاء، كباتن، تجار، مشرفون) بأسلوب Django Admin مع حماية الصلاحيات',
  reviews: 'مراجعة والرد الرسمي وإخفاء/حذف تقييمات وتعليقات المتاجر والمنتجات والبلاغات',
  agencies: 'إدارة مكاتب التوصيل الخارجية (3PL)، التسعير المرن، والتسويات المالية المجمّعة',
  pricing: 'إدارة مناطق التوصيل والمضلعات الجغرافية والمشرفين وتسعير التوصيل والذروة',
  map_settings: 'التبديل اللحظي بين OpenStreetMap و Google Maps للبلاطات والتوجيه والبحث',
  invoices: 'توليد واعتماد الفواتير الدورية ومراجعة إيصالات السداد للمتاجر',
  coupons: 'إدارة كوبونات المنصة ومراقبة والتحكم في كوبونات المتاجر',
  notifications: 'إنشاء وإرسال إشعارات Push ومركز الإشعارات للعملاء والكباتن والتجار',
  driver_applications: 'مراجعة بيانات والوثائق وصور المركبات لطلبات التحاق الكباتن الجدد',
  store_applications: 'مراجعة مستندات الهوية وصور المتاجر والمشاريع المنزلية واعتمادها',
  drivers: 'سجل الكباتن المعتمدين ومتابعة حالاتهم وعهدهم',
  support: 'محادثات وتذاكر الدعم المباشرة مع العملاء والسائقين والتجار',
  approvals: 'اعتماد أو رفض طلبات تسوية الكاش الكبيرة التي تتجاوز سقف المشرف',
  team: 'إدارة حسابات وصلاحيات فريق المشرفين والزونات',
  audit: 'سجل الرقابة اللحظي والتدقيق لكافة الإجراءات',
  analytics: 'مؤشرات الأداء التشغيلي ولوحة شرف المشرفين',
};

const notify = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
  if (type === 'success') toast.success(msg);
  else if (type === 'error') toast.error(msg);
  else toast(msg);
};

const TabFallback = () => (
  <div className="flex items-center justify-center py-24 text-slate-400">
    <Loader2 className="w-6 h-6 animate-spin text-primary" />
  </div>
);

export function App() {
  const queryClient = useQueryClient();
  const [currentUser, setCurrentUser] = useState<User | null>(api.getCurrentUser());
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('tab');
      const allowed: TabId[] = ['radar', 'orders', 'dispatch', 'cash', 'settlements', 'stores', 'users', 'reviews', 'agencies', 'pricing', 'map_settings', 'invoices', 'coupons', 'notifications', 'driver_applications', 'store_applications', 'drivers', 'support', 'team', 'audit', 'approvals', 'analytics'];
      if (param === 'drivers') return 'driver_applications';
      if (param && allowed.includes(param as TabId)) return param as TabId;
    }
    return 'radar';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(centrifugo.isConnected());

  const [stats, setStats] = useState<FleetStats | null>(null);
  const [radarDrivers, setRadarDrivers] = useState<DriverRadarItem[]>([]);
  const [codCeiling, setCodCeiling] = useState<number>(500);
  const [liveOrders, setLiveOrders] = useState<LiveOrderItem[]>([]);
  const [cashData, setCashData] = useState<CashReconciliationData | null>(null);
  const [openSupportTicketsCount, setOpenSupportTicketsCount] = useState(0);
  const [focusRadarDriverId, setFocusRadarDriverId] = useState<string | null>(null);
  const [settlementRefreshTrigger, setSettlementRefreshTrigger] = useState(0);
  const [invoiceRestaurantFilter, setInvoiceRestaurantFilter] = useState<string | null>(null);
  const [ordersSearchShortcut, setOrdersSearchShortcut] = useState<string | null>(null);
  const [supportSearchShortcut, setSupportSearchShortcut] = useState<string | null>(null);
  const [supportRoleShortcut, setSupportRoleShortcut] = useState<'ALL' | 'CUSTOMER' | 'DRIVER' | 'MERCHANT' | undefined>(undefined);
  const [selectedDriverProfile, setSelectedDriverProfile] = useState<{ id: string; returnTab: TabId } | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const activeTabRef = useRef<TabId>(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const handleUnauthorized = useCallback(() => {
    api.logout();
    centrifugo.close();
    setCurrentUser(null);
  }, []);

  // Loads KPI stats plus only the data the given tab needs.
  const loadFleetData = useCallback(
    async (tab: TabId = activeTabRef.current) => {
      setIsLoading(true);
      setErrorNotice(null);
      try {
        const needsRadar = tab === 'radar' || tab === 'dispatch' || tab === 'orders';
        const needsOrders = tab === 'dispatch';
        const needsCash = tab === 'cash' || tab === 'approvals';
        const [statsRes, radarRes, ordersRes, cashRes] = await Promise.all([
          api.getStats(),
          needsRadar ? api.getRadar() : Promise.resolve(null),
          needsOrders ? api.getLiveOrders() : Promise.resolve(null),
          needsCash ? api.getCashReconciliation() : Promise.resolve(null),
        ]);

        if (statsRes.data) setStats(statsRes.data);
        if (radarRes?.data) {
          setRadarDrivers(radarRes.data.drivers || []);
          if (radarRes.data.cod_max_ceiling) setCodCeiling(radarRes.data.cod_max_ceiling);
        }
        if (ordersRes?.data) setLiveOrders(ordersRes.data.orders || []);
        if (cashRes?.data) setCashData(cashRes.data);
        if (tab === 'drivers') {
          queryClient.invalidateQueries({ queryKey: ['supervisor', 'drivers'] });
        }
        if (tab === 'driver_applications') {
          queryClient.invalidateQueries({ queryKey: ['supervisor', 'driver-applications'] });
        }
        if (tab === 'store_applications') {
          queryClient.invalidateQueries({ queryKey: ['supervisor', 'store-applications'] });
        }

        const results = [statsRes, radarRes, ordersRes, cashRes].filter(Boolean) as { error?: string; status?: number }[];
        const failed = results.find((r) => r.error);
        if (failed) {
          if (results.some((r) => r.status === 401)) handleUnauthorized();
          else setErrorNotice(failed.error || 'تعذر تحديث البيانات');
        }
      } catch (err: any) {
        setErrorNotice(err.message || 'خطأ أثناء تحديث بيانات الأسطول');
      } finally {
        setIsLoading(false);
      }
    },
    [queryClient, handleUnauthorized]
  );

  const refreshSupportCount = useCallback(() => {
    api.getSupportTickets().then((res) => {
      if (res.data) {
        setOpenSupportTicketsCount(res.data.filter((t: any) => t.status !== 'CLOSED' && t.status !== 'RESOLVED').length);
      }
    });
  }, []);

  useEffect(() => {
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [handleUnauthorized]);

  const userId = currentUser?.id;

  // Sync user role/is_superuser from backend so existing browser sessions stay up to date.
  useEffect(() => {
    if (!userId || !api.getToken()) return;
    api.refreshProfile().then((fresh) => {
      if (fresh) {
        setCurrentUser((prev) => {
          if (
            prev &&
            prev.role === fresh.role &&
            Boolean(prev.is_superuser) === Boolean(fresh.is_superuser) &&
            Boolean(prev.is_staff) === Boolean(fresh.is_staff)
          ) {
            return prev;
          }
          return fresh;
        });
      }
    });
  }, [userId]);

  // Websocket lifecycle: depends ONLY on the authenticated user.
  useEffect(() => {
    if (!userId || !api.getToken()) return;

    void registerSupervisorWebPush((payload) => {
      const notif = payload?.notification || payload?.data || {};
      toast(notif.title || 'إشعار غرفة العمليات', {
        description: notif.body || '',
      });
    });

    centrifugo.connect(String(userId));
    const offConn = centrifugo.onConnectionChange(setWsConnected);

    let opsTimer: ReturnType<typeof setTimeout> | null = null;
    const offOps = centrifugo.subscribe('supervisor:operations', (msg: any) => {
      const ev = msg?.event;
      const payload = msg?.payload || msg;
      if (ev === 'DRIVER_REGISTERED') {
        toast(`طلب التحاق كابتن جديد: ${payload?.driver_name || payload?.username || ''}`, {
          description: `${payload?.vehicle_type_display || 'كابتن توصيل'} — بانتظار المراجعة والاعتماد`,
          action: {
            label: 'مراجعة الطلب',
            onClick: () => setActiveTab('driver_applications'),
          },
        });
      } else if (ev === 'STORE_REGISTERED') {
        toast(`طلب انضمام ${payload?.business_kind_display || 'متجر'} جديد: ${payload?.store_name || ''}`, {
          description: `${payload?.owner_name || ''} — بانتظار مراجعة المستندات والاعتماد`,
          action: {
            label: 'مراجعة الطلب',
            onClick: () => setActiveTab('store_applications'),
          },
        });
      }
      // Debounce bursts of events into a single scoped refresh.
      if (opsTimer) clearTimeout(opsTimer);
      opsTimer = setTimeout(() => {
        loadFleetData();
        queryClient.invalidateQueries({ queryKey: ['supervisor', 'driver-applications'] });
        queryClient.invalidateQueries({ queryKey: ['supervisor', 'store-applications'] });
        setSettlementRefreshTrigger((n) => n + 1);
      }, 350);
    });

    const offRadar = centrifugo.subscribe('supervisor:radar', (msg: any) => {
      const payload = msg?.data || msg;
      if (!payload?.driver_id || payload.latitude == null || payload.longitude == null) return;
      setRadarDrivers((prev) =>
        prev.map((d) =>
          String(d.id) === String(payload.driver_id)
            ? {
                ...d,
                latitude: Number(payload.latitude),
                longitude: Number(payload.longitude),
                heading: payload.heading != null ? Number(payload.heading) : d.heading,
                speed: payload.speed != null ? Number(payload.speed) : d.speed,
              }
            : d
        )
      );
    });

    const offSupport = centrifugo.subscribe('support:inbox', (data) => {
      if (data?.event === 'ticket_created') {
        toast(`تذكرة دعم جديدة: ${data.subject || ''}`);
      } else if (data?.event === 'new_message' && data?.sender_id !== userId) {
        toast(`رسالة دعم جديدة من ${data.sender_name || 'مستخدم'}`);
      }
      refreshSupportCount();
    });

    refreshSupportCount();

    const radarRefreshInterval = setInterval(() => {
      if (activeTabRef.current !== 'radar') return;
      api.getRadar().then((res) => {
        if (res.data) {
          setRadarDrivers(res.data.drivers || []);
          if (res.data.cod_max_ceiling) setCodCeiling(res.data.cod_max_ceiling);
        }
      });
    }, 120000);

    return () => {
      if (opsTimer) clearTimeout(opsTimer);
      clearInterval(radarRefreshInterval);
      offConn();
      offOps();
      offRadar();
      offSupport();
      centrifugo.close();
    };
  }, [userId, loadFleetData, refreshSupportCount]);

  // Initial load and reload whenever the tab changes (scoped to the tab).
  useEffect(() => {
    if (!userId || !api.getToken()) return;
    loadFleetData(activeTab);
  }, [userId, activeTab, loadFleetData]);

  const handleAssignOrder = async (data: { order_id?: string; order_ids?: string[]; driver_id?: string; driver_ids?: string[]; mode: 'offer' | 'direct'; timeout_seconds?: number }) => {
    const res = await api.assignOrder(data);
    if (res.data) { await loadFleetData(); return { success: true, message: res.data.message || 'تم التعيين بنجاح' }; }
    return { success: false, message: res.error || 'فشل التعيين' };
  };

  const handleSettleCash = async (driver_id: string, amount?: number | string, notes?: string) => {
    const res = await api.recordSettlement(driver_id, amount, notes);
    if (res.data) { await loadFleetData(); return { success: true, message: res.data.message }; }
    return { success: false, message: res.error || 'فشل تسجيل التوريد' };
  };

  const handleDriverAction = async (
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => {
    const res = await api.driverAction(driver_id, action, reason);
    if (res.data) { await loadFleetData(); return { success: true, message: res.data.message }; }
    return { success: false, message: res.error || 'فشل الإجراء' };
  };

  const handleDecideSettlement = async (settlementId: string, action: 'approve' | 'reject', reason?: string) => {
    const res = await api.reviewPendingApproval(settlementId, action, reason);
    if (res.data) {
      await loadFleetData();
      toast.success(res.data.message);
      return { success: true, message: res.data.message };
    }
    return { success: false, message: res.error || 'فشل معالجة التوريد' };
  };

  const handleDecidePayout = async (payoutId: string, action: 'approve' | 'reject', reason?: string) => {
    const res = await api.decidePayout(payoutId, action, reason);
    if (res.data) {
      await loadFleetData();
      toast.success(res.data.message);
      return { success: true, message: res.data.message };
    }
    return { success: false, message: res.error || 'فشل معالجة طلب السحب' };
  };

  const handleLogout = () => {
    unregisterSupervisorWebPush();
    api.logout();
    centrifugo.close();
    setCurrentUser(null);
  };

  const isOpsManager = !!currentUser && (currentUser.role === 'OPS_MANAGER' || currentUser.role === 'ADMIN' || !!currentUser.is_superuser);
  const canApproveCash = !!currentUser && (['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'].includes(currentUser.role) || !!currentUser.is_superuser || !!currentUser.is_staff);
  const pendingApprovalsCount = stats?.fleet.pending_approval || 0;
  const pendingStoreApprovalsCount = stats?.stores?.pending_approval || 0;
  const unassignedOrdersCount = stats?.orders.unassigned_orders || 0;
  const overCeilingCount = stats?.cash.drivers_over_ceiling || 0;
  const pendingCashApprovalsCount = cashData?.pending_approvals_count || 0;
  const pendingPayoutsCount = cashData?.pending_payouts_count || 0;
  const totalCashActionsCount = overCeilingCount + pendingCashApprovalsCount + pendingPayoutsCount;

  const navItems: { id: TabId; label: string; icon: React.ElementType; badge?: number; badgeColor?: string; managerOnly?: boolean }[] = [
    { id: 'radar', label: 'رادار العمليات', icon: Radio, badge: radarDrivers.length || undefined },
    { id: 'orders', label: 'الطلبات والمرتجعات', icon: Package },
    {
      id: 'dispatch',
      label: 'توزيع الطلبات',
      icon: Send,
      badge: unassignedOrdersCount > 0 ? unassignedOrdersCount : undefined,
      badgeColor: unassignedOrdersCount > 0 ? 'bg-rose-500 text-white' : undefined,
    },
    {
      id: 'cash',
      label: 'إدارة الكاش',
      icon: DollarSign,
      badge: totalCashActionsCount > 0 ? totalCashActionsCount : undefined,
      badgeColor: totalCashActionsCount > 0 ? 'bg-rose-500 text-white' : undefined,
    },
    { id: 'settlements', label: 'تصفية العهد', icon: Route },
    { id: 'stores', label: 'المتاجر والإحصائيات', icon: Store },
    { id: 'users', label: 'مستخدمو المنصة', icon: Users },
    { id: 'reviews', label: 'التقييمات والتعليقات', icon: MessageSquare },
    { id: 'agencies', label: 'المكاتب والأساطيل الخاصة', icon: Building2 },
    { id: 'pricing', label: 'المناطق والتسعير', icon: Sliders },
    { id: 'map_settings', label: 'إعدادات الخرائط', icon: MapIcon },
    { id: 'coupons', label: 'الكوبونات والعروض', icon: Ticket },
    { id: 'notifications', label: 'إرسال الإشعارات', icon: Megaphone },
    ...(canApproveCash ? [{ id: 'invoices' as TabId, label: 'فواتير المتاجر', icon: Receipt }] : []),
    {
      id: 'driver_applications',
      label: 'طلبات الكباتن',
      icon: UserPlus,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
      badgeColor: pendingApprovalsCount > 0 ? 'bg-amber-500 text-white' : undefined,
    },
    {
      id: 'store_applications',
      label: 'طلبات المتاجر',
      icon: Store,
      badge: pendingStoreApprovalsCount > 0 ? pendingStoreApprovalsCount : undefined,
      badgeColor: pendingStoreApprovalsCount > 0 ? 'bg-violet-600 text-white' : undefined,
    },
    {
      id: 'drivers',
      label: 'سجل الكباتن',
      icon: Users,
    },
    {
      id: 'support',
      label: 'مركز الدعم والتذاكر',
      icon: Headphones,
      badge: openSupportTicketsCount > 0 ? openSupportTicketsCount : undefined,
      badgeColor: openSupportTicketsCount > 0 ? 'bg-primary text-white' : undefined,
    },
    ...(canApproveCash
      ? [{
          id: 'approvals' as TabId,
          label: 'صندوق الاعتمادات',
          icon: CheckSquare,
          badge: pendingCashApprovalsCount > 0 ? pendingCashApprovalsCount : undefined,
          badgeColor: 'bg-rose-500 text-white',
        }]
      : []),
    ...(isOpsManager
      ? [
          { id: 'team' as TabId, label: 'فريق المشرفين', icon: Crown, managerOnly: true },
          { id: 'audit' as TabId, label: 'سجل الرقابة', icon: FileText, managerOnly: true },
          { id: 'analytics' as TabId, label: 'مؤشرات العمليات', icon: BarChart3, managerOnly: true },
        ]
      : []),
  ];

  const handleTabChange = (id: string) => {
    setMobileSidebarOpen(false);
    setSelectedDriverProfile(null);
    setActiveTab(id as TabId);
  };

  if (!currentUser) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4" dir="rtl">
        <LoginModal
          isOpen={true}
          canClose={false}
          onClose={() => {}}
          onSuccess={(user) => setCurrentUser(user)}
        />
      </div>
    );
  }

  const activeNav = navItems.find((n) => n.id === activeTab);

  return (
    <div className="h-[100dvh] bg-slate-50 text-slate-900 flex font-sans overflow-hidden" dir="rtl">
      <Sidebar
        items={navItems}
        activeId={activeTab}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onSelect={handleTabChange}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
        <Navbar
          user={currentUser}
          tabTitle={activeNav?.label || ''}
          tabSubtitle={TAB_SUBTITLES[activeTab]}
          isManagerOnlyTab={!!activeNav?.managerOnly}
          wsConnected={wsConnected}
          onRefresh={() => loadFleetData()}
          isLoading={isLoading}
          onLogout={handleLogout}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          pendingApprovalsCount={pendingApprovalsCount}
          pendingStoreApprovalsCount={pendingStoreApprovalsCount}
          pendingCashApprovalsCount={pendingCashApprovalsCount}
          onNavigateToDrivers={() => setActiveTab('driver_applications')}
          onNavigateToStoreApplications={() => setActiveTab('store_applications')}
          onNavigateToApprovals={() => setActiveTab('approvals')}
          errorNotice={errorNotice}
          onDismissError={() => setErrorNotice(null)}
        />

        <main className="flex-1 min-h-0 p-3 sm:p-4 md:p-6 overflow-y-auto overflow-x-hidden">
          {!selectedDriverProfile && (activeTab === 'radar' || activeTab === 'dispatch' || activeTab === 'cash' || activeTab === 'drivers') && (
            <StatsOverview stats={stats} isLoading={isLoading && !stats} onNavigateTab={(tab) => setActiveTab(tab as TabId)} />
          )}

          <Suspense fallback={<TabFallback />}>
            {selectedDriverProfile ? (
              <DriverProfilePage
                driverId={selectedDriverProfile.id}
                backLabel={
                  selectedDriverProfile.returnTab === 'drivers'
                    ? 'العودة لسجل الكباتن'
                    : selectedDriverProfile.returnTab === 'cash'
                    ? 'العودة لإدارة الكاش'
                    : selectedDriverProfile.returnTab === 'orders'
                    ? 'العودة للطلبات والمرتجعات'
                    : 'العودة'
                }
                isOpsManager={isOpsManager}
                onBack={() => setSelectedDriverProfile(null)}
                onNotify={notify}
                onDriverAction={handleDriverAction}
                onSettleCash={handleSettleCash}
                onTrackOnRadar={(driverId) => {
                  setSelectedDriverProfile(null);
                  setFocusRadarDriverId(driverId);
                  setActiveTab('radar');
                }}
                onOpenDriverSupport={(driverQuery) => {
                  setSelectedDriverProfile(null);
                  setSupportSearchShortcut(driverQuery);
                  setSupportRoleShortcut('DRIVER');
                  setActiveTab('support');
                }}
              />
            ) : (
              <>
            {activeTab === 'radar' && (
              <RadarMap
                drivers={radarDrivers}
                codCeiling={codCeiling}
                focusDriverId={focusRadarDriverId}
                onSelectDriverForDispatch={() => setActiveTab('dispatch')}
                onOpenMapSettings={() => setActiveTab('map_settings')}
              />
            )}
            {activeTab === 'orders' && (
              <OrdersManagement
                radarDrivers={radarDrivers}
                initialSearch={ordersSearchShortcut}
                onSelectDriver={(driverId) => setSelectedDriverProfile({ id: driverId, returnTab: 'orders' })}
              />
            )}
            {activeTab === 'settlements' && (
              <SettlementRoutesPanel
                refreshTrigger={settlementRefreshTrigger}
                onTrackDriverOnRadar={(driverId) => {
                  setFocusRadarDriverId(driverId);
                  setActiveTab('radar');
                }}
              />
            )}
            {activeTab === 'stores' && (
              <StoresManagement
                isOpsManager={isOpsManager}
                onNotify={notify}
                onOpenStoreInvoices={(restaurantId) => {
                  setInvoiceRestaurantFilter(restaurantId);
                  setActiveTab('invoices');
                }}
                onOpenStoreOrders={(restaurantName) => {
                  setOrdersSearchShortcut(restaurantName);
                  setActiveTab('orders');
                }}
                onOpenStoreSupport={(ownerQuery) => {
                  setSupportSearchShortcut(ownerQuery);
                  setSupportRoleShortcut('MERCHANT');
                  setActiveTab('support');
                }}
              />
            )}
            {activeTab === 'invoices' && canApproveCash && (
              <VendorInvoicesPanel
                onNotify={notify}
                initialRestaurantId={invoiceRestaurantFilter}
                isOpsManager={isOpsManager}
              />
            )}
            {activeTab === 'pricing' && <ZonePricingManager onNotify={notify} canEdit={isOpsManager} />}
            {activeTab === 'users' && <UsersDirectoryPage onNotify={notify} />}
            {activeTab === 'reviews' && <ReviewsModerationPage onNotify={notify} />}
            {activeTab === 'agencies' && (
              <FleetAgenciesPage
                canEdit={true}
                canSettle={isOpsManager}
                onNotify={notify}
                onSelectDriver={(driverId) => setSelectedDriverProfile({ id: driverId, returnTab: 'drivers' })}
              />
            )}
            {activeTab === 'map_settings' && <MapSettingsPage onNotify={notify} />}
            {activeTab === 'coupons' && <CouponsManagement onNotify={notify} />}
            {activeTab === 'notifications' && <PushNotificationsPanel onNotify={notify} />}
            {activeTab === 'dispatch' && (
              <DispatchBoard
                orders={liveOrders}
                drivers={radarDrivers}
                onAssignOrder={handleAssignOrder}
                onRefresh={() => loadFleetData('dispatch')}
              />
            )}
            {activeTab === 'cash' && (
              <CashManagement
                data={cashData}
                isLoading={isLoading && !cashData}
                onSettle={handleSettleCash}
                onDecideSettlement={handleDecideSettlement}
                onDecidePayout={handleDecidePayout}
                onRefresh={() => loadFleetData('cash')}
                onSelectDriver={(driverId) => setSelectedDriverProfile({ id: driverId, returnTab: 'cash' })}
              />
            )}
            {activeTab === 'driver_applications' && (
              <DriverApplications
                stats={stats}
                onDriverAction={handleDriverAction}
              />
            )}
            {activeTab === 'store_applications' && (
              <StoreApplications
                onRefreshStats={() => loadFleetData('store_applications')}
              />
            )}
            {activeTab === 'drivers' && (
              <DriversRoster
                stats={stats}
                isOpsManager={isOpsManager}
                onDriverAction={handleDriverAction}
                onSelectDriver={(driverId) => setSelectedDriverProfile({ id: driverId, returnTab: 'drivers' })}
              />
            )}
            {activeTab === 'support' && (
              <SupportDesk
                currentUser={currentUser}
                onOpenTicketsCountChange={setOpenSupportTicketsCount}
                initialSearch={supportSearchShortcut}
                initialRoleFilter={supportRoleShortcut}
              />
            )}
            {activeTab === 'approvals' && canApproveCash && (
              <PendingApprovals onNotify={notify} onRefreshBadge={() => loadFleetData('approvals')} />
            )}
            {activeTab === 'team' && isOpsManager && <SupervisorsManagement onNotify={notify} />}
            {activeTab === 'audit' && isOpsManager && <AuditLogViewer />}
            {activeTab === 'analytics' && isOpsManager && <OpsAnalytics onNotify={notify} />}
              </>
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default App;
