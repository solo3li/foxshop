import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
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
  Route as RouteIcon,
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
import { NotFoundPage } from './components/NotFoundPage';
import { centrifugo } from './api/centrifugo';
import { registerSupervisorWebPush, unregisterSupervisorWebPush } from './utils/webPush';
import {
  TAB_SUBTITLES,
  TAB_TO_PATH,
  pathnameToTab,
  resolveLegacyTabParam,
  type TabId,
} from './routes';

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

const RootRedirect: React.FC = () => {
  const [searchParams] = useSearchParams();
  const legacyTab = searchParams.get('tab');
  return <Navigate to={resolveLegacyTabParam(legacyTab)} replace />;
};

const DriverProfileRoute: React.FC<{
  isOpsManager: boolean;
  onDriverAction: (
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => Promise<{ success: boolean; message: string }>;
  onSettleCash: (driver_id: string, amount?: number | string, notes?: string) => Promise<{ success: boolean; message: string }>;
}> = ({ isOpsManager, onDriverAction, onSettleCash }) => {
  const { driverId } = useParams<{ driverId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const fromTab = (location.state as { fromTab?: TabId } | null)?.fromTab;

  if (!driverId) return <Navigate to="/drivers" replace />;

  const backLabel =
    fromTab === 'drivers'
      ? 'العودة لسجل الكباتن'
      : fromTab === 'cash'
        ? 'العودة لإدارة الكاش'
        : fromTab === 'orders'
          ? 'العودة للطلبات والمرتجعات'
          : fromTab === 'agencies'
            ? 'العودة للمكاتب والأساطيل'
            : 'العودة لسجل الكباتن';

  return (
    <DriverProfilePage
      driverId={driverId}
      backLabel={backLabel}
      isOpsManager={isOpsManager}
      onBack={() => {
        if (window.history.length > 1) navigate(-1);
        else navigate('/drivers');
      }}
      onNotify={notify}
      onDriverAction={onDriverAction}
      onSettleCash={onSettleCash}
      onTrackOnRadar={(id) => navigate(`/radar?driver=${encodeURIComponent(id)}`)}
      onOpenDriverSupport={(driverQuery) =>
        navigate(`/support?role=DRIVER&q=${encodeURIComponent(driverQuery)}`)
      }
    />
  );
};

export function App() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [currentUser, setCurrentUser] = useState<User | null>(api.getCurrentUser());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(centrifugo.isConnected());

  const [stats, setStats] = useState<FleetStats | null>(null);
  const [radarDrivers, setRadarDrivers] = useState<DriverRadarItem[]>([]);
  const [codCeiling, setCodCeiling] = useState<number>(500);
  const [liveOrders, setLiveOrders] = useState<LiveOrderItem[]>([]);
  const [cashData, setCashData] = useState<CashReconciliationData | null>(null);
  const [openSupportTicketsCount, setOpenSupportTicketsCount] = useState(0);
  const [settlementRefreshTrigger, setSettlementRefreshTrigger] = useState(0);

  const [isLoading, setIsLoading] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const activeTab: TabId | null = pathnameToTab(location.pathname);
  const activeTabRef = useRef<TabId>(activeTab || 'radar');
  useEffect(() => {
    if (activeTab) activeTabRef.current = activeTab;
  }, [activeTab]);

  const isDriverDetailRoute = /^\/drivers\/[^/]+/.test(location.pathname);

  const handleUnauthorized = useCallback(() => {
    api.logout();
    centrifugo.close();
    setCurrentUser(null);
  }, []);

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
            onClick: () => navigate('/applications/drivers'),
          },
        });
      } else if (ev === 'STORE_REGISTERED') {
        toast(`طلب انضمام ${payload?.business_kind_display || 'متجر'} جديد: ${payload?.store_name || ''}`, {
          description: `${payload?.owner_name || ''} — بانتظار مراجعة المستندات والاعتماد`,
          action: {
            label: 'مراجعة الطلب',
            onClick: () => navigate('/applications/stores'),
          },
        });
      } else if (ev === 'AGENCY_SETTLEMENT_SUBMITTED') {
        toast(payload?.message || 'طلب تسوية/سحب جديد من مكتب خارجي', {
          action: {
            label: 'فتح التسويات',
            onClick: () => navigate('/agencies/settlements'),
          },
        });
      }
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
  }, [userId, loadFleetData, refreshSupportCount, navigate, queryClient]);

  // Initial load and reload whenever the active section changes
  useEffect(() => {
    if (!userId || !api.getToken() || !activeTab) return;
    loadFleetData(activeTab);
  }, [userId, activeTab, loadFleetData]);

  const handleAssignOrder = async (data: {
    order_id?: string;
    order_ids?: string[];
    driver_id?: string;
    driver_ids?: string[];
    mode: 'offer' | 'direct';
    timeout_seconds?: number;
  }) => {
    const res = await api.assignOrder(data);
    if (res.data) {
      await loadFleetData();
      return { success: true, message: res.data.message || 'تم التعيين بنجاح' };
    }
    return { success: false, message: res.error || 'فشل التعيين' };
  };

  const handleSettleCash = async (driver_id: string, amount?: number | string, notes?: string) => {
    const res = await api.recordSettlement(driver_id, amount, notes);
    if (res.data) {
      await loadFleetData();
      return { success: true, message: res.data.message };
    }
    return { success: false, message: res.error || 'فشل تسجيل التوريد' };
  };

  const handleDriverAction = async (
    driver_id: string,
    action: 'approve' | 'reject' | 'deactivate' | 'suspend' | 'unsuspend' | 'toggle_approve' | 'toggle_online' | 'toggle_busy' | 'lock_shift_today' | 'unlock_shift' | 'delete_account' | 'cancel_delete',
    reason?: string
  ) => {
    const res = await api.driverAction(driver_id, action, reason);
    if (res.data) {
      await loadFleetData();
      return { success: true, message: res.data.message };
    }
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
    navigate('/login', { replace: true });
  };

  const isOpsManager =
    !!currentUser &&
    (currentUser.role === 'OPS_MANAGER' || currentUser.role === 'ADMIN' || !!currentUser.is_superuser);
  const canApproveCash =
    !!currentUser &&
    (['SUPERVISOR', 'OPS_MANAGER', 'ADMIN'].includes(currentUser.role) ||
      !!currentUser.is_superuser ||
      !!currentUser.is_staff);

  const pendingApprovalsCount = stats?.fleet.pending_approval || 0;
  const pendingStoreApprovalsCount = stats?.stores?.pending_approval || 0;
  const unassignedOrdersCount = stats?.orders.unassigned_orders || 0;
  const overCeilingCount = stats?.cash.drivers_over_ceiling || 0;
  const pendingCashApprovalsCount = cashData?.pending_approvals_count || 0;
  const pendingPayoutsCount = cashData?.pending_payouts_count || 0;
  const totalCashActionsCount = overCeilingCount + pendingCashApprovalsCount + pendingPayoutsCount;

  const navItems: {
    id: TabId;
    to: string;
    label: string;
    icon: React.ElementType;
    badge?: number;
    badgeColor?: string;
    managerOnly?: boolean;
  }[] = [
    { id: 'radar', to: TAB_TO_PATH.radar, label: 'رادار العمليات', icon: Radio, badge: radarDrivers.length || undefined },
    { id: 'orders', to: TAB_TO_PATH.orders, label: 'الطلبات والمرتجعات', icon: Package },
    {
      id: 'dispatch',
      to: TAB_TO_PATH.dispatch,
      label: 'توزيع الطلبات',
      icon: Send,
      badge: unassignedOrdersCount > 0 ? unassignedOrdersCount : undefined,
      badgeColor: unassignedOrdersCount > 0 ? 'bg-rose-500 text-white' : undefined,
    },
    {
      id: 'cash',
      to: TAB_TO_PATH.cash,
      label: 'إدارة الكاش',
      icon: DollarSign,
      badge: totalCashActionsCount > 0 ? totalCashActionsCount : undefined,
      badgeColor: totalCashActionsCount > 0 ? 'bg-rose-500 text-white' : undefined,
    },
    { id: 'settlements', to: TAB_TO_PATH.settlements, label: 'تصفية العهد', icon: RouteIcon },
    { id: 'stores', to: TAB_TO_PATH.stores, label: 'المتاجر والإحصائيات', icon: Store },
    { id: 'users', to: TAB_TO_PATH.users, label: 'مستخدمو المنصة', icon: Users },
    { id: 'reviews', to: TAB_TO_PATH.reviews, label: 'التقييمات والتعليقات', icon: MessageSquare },
    { id: 'agencies', to: TAB_TO_PATH.agencies, label: 'المكاتب والأساطيل الخاصة', icon: Building2 },
    { id: 'pricing', to: TAB_TO_PATH.pricing, label: 'المناطق والتسعير', icon: Sliders },
    { id: 'map_settings', to: TAB_TO_PATH.map_settings, label: 'إعدادات الخرائط', icon: MapIcon },
    { id: 'coupons', to: TAB_TO_PATH.coupons, label: 'الكوبونات والعروض', icon: Ticket },
    { id: 'notifications', to: TAB_TO_PATH.notifications, label: 'إرسال الإشعارات', icon: Megaphone },
    ...(canApproveCash ? [{ id: 'invoices' as TabId, to: TAB_TO_PATH.invoices, label: 'فواتير المتاجر', icon: Receipt }] : []),
    {
      id: 'driver_applications',
      to: TAB_TO_PATH.driver_applications,
      label: 'طلبات الكباتن',
      icon: UserPlus,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
      badgeColor: pendingApprovalsCount > 0 ? 'bg-amber-500 text-white' : undefined,
    },
    {
      id: 'store_applications',
      to: TAB_TO_PATH.store_applications,
      label: 'طلبات المتاجر',
      icon: Store,
      badge: pendingStoreApprovalsCount > 0 ? pendingStoreApprovalsCount : undefined,
      badgeColor: pendingStoreApprovalsCount > 0 ? 'bg-violet-600 text-white' : undefined,
    },
    { id: 'drivers', to: TAB_TO_PATH.drivers, label: 'سجل الكباتن', icon: Users },
    {
      id: 'support',
      to: TAB_TO_PATH.support,
      label: 'مركز الدعم والتذاكر',
      icon: Headphones,
      badge: openSupportTicketsCount > 0 ? openSupportTicketsCount : undefined,
      badgeColor: openSupportTicketsCount > 0 ? 'bg-primary text-white' : undefined,
    },
    ...(canApproveCash
      ? [
          {
            id: 'approvals' as TabId,
            to: TAB_TO_PATH.approvals,
            label: 'صندوق الاعتمادات',
            icon: CheckSquare,
            badge: pendingCashApprovalsCount > 0 ? pendingCashApprovalsCount : undefined,
            badgeColor: 'bg-rose-500 text-white',
          },
        ]
      : []),
    ...(isOpsManager
      ? [
          { id: 'team' as TabId, to: TAB_TO_PATH.team, label: 'فريق المشرفين', icon: Crown, managerOnly: true },
          { id: 'audit' as TabId, to: TAB_TO_PATH.audit, label: 'سجل الرقابة', icon: FileText, managerOnly: true },
          { id: 'analytics' as TabId, to: TAB_TO_PATH.analytics, label: 'مؤشرات العمليات', icon: BarChart3, managerOnly: true },
        ]
      : []),
  ];

  // Unauthenticated gate with redirect-back memory
  if (!currentUser) {
    const returnTo =
      (location.state as { from?: string } | null)?.from ||
      (location.pathname !== '/login' ? `${location.pathname}${location.search}` : '/radar');
    const safeReturnTo = returnTo && returnTo !== '/login' ? returnTo : '/radar';

    if (location.pathname !== '/login') {
      return <Navigate to="/login" replace state={{ from: safeReturnTo }} />;
    }

    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4" dir="rtl">
        <LoginModal
          isOpen={true}
          canClose={false}
          onClose={() => {}}
          onSuccess={(user) => {
            setCurrentUser(user);
            navigate(safeReturnTo, { replace: true });
          }}
        />
      </div>
    );
  }

  // Already logged in visiting /login -> redirect back
  if (location.pathname === '/login') {
    const returnTo = (location.state as { from?: string } | null)?.from || '/radar';
    return <Navigate to={returnTo === '/login' ? '/radar' : returnTo} replace />;
  }

  const activeNav = activeTab ? navItems.find((n) => n.id === activeTab) : undefined;
  const focusRadarDriverId = searchParams.get('driver');
  const ordersSearchShortcut = searchParams.get('q');
  const invoiceRestaurantFilter = searchParams.get('restaurant');
  const supportSearchShortcut = searchParams.get('q');
  const rawSupportRole = searchParams.get('role');
  const supportRoleShortcut =
    rawSupportRole && ['ALL', 'CUSTOMER', 'DRIVER', 'MERCHANT'].includes(rawSupportRole)
      ? (rawSupportRole as 'ALL' | 'CUSTOMER' | 'DRIVER' | 'MERCHANT')
      : undefined;

  const showStatsBanner =
    !isDriverDetailRoute &&
    (activeTab === 'radar' || activeTab === 'dispatch' || activeTab === 'cash' || activeTab === 'drivers');

  const openDriverProfile = (driverId: string, fromTab?: TabId) => {
    navigate(`/drivers/${driverId}`, { state: { fromTab: fromTab || activeTab || 'drivers' } });
  };

  return (
    <div className="h-[100dvh] bg-slate-50 text-slate-900 flex font-sans overflow-hidden" dir="rtl">
      <Sidebar
        items={navItems}
        activeId={activeTab}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onSelect={() => setMobileSidebarOpen(false)}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full">
        <Navbar
          user={currentUser}
          tabTitle={activeNav?.label || 'غرفة العمليات'}
          tabSubtitle={activeTab ? TAB_SUBTITLES[activeTab] : ''}
          isManagerOnlyTab={!!activeNav?.managerOnly}
          wsConnected={wsConnected}
          onRefresh={() => loadFleetData()}
          isLoading={isLoading}
          onLogout={handleLogout}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          pendingApprovalsCount={pendingApprovalsCount}
          pendingStoreApprovalsCount={pendingStoreApprovalsCount}
          pendingCashApprovalsCount={pendingCashApprovalsCount}
          onNavigateToDrivers={() => navigate('/applications/drivers')}
          onNavigateToStoreApplications={() => navigate('/applications/stores')}
          onNavigateToApprovals={() => navigate('/approvals')}
          errorNotice={errorNotice}
          onDismissError={() => setErrorNotice(null)}
        />

        <main className="flex-1 min-h-0 p-3 sm:p-4 md:p-6 overflow-y-auto overflow-x-hidden">
          {showStatsBanner && (
            <StatsOverview
              stats={stats}
              isLoading={isLoading && !stats}
              onNavigateTab={(tab) => {
                const target = TAB_TO_PATH[tab as TabId] || '/radar';
                navigate(target);
              }}
            />
          )}

          <Suspense fallback={<TabFallback />}>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route
                path="/radar"
                element={
                  <RadarMap
                    drivers={radarDrivers}
                    codCeiling={codCeiling}
                    focusDriverId={focusRadarDriverId}
                    onSelectDriverForDispatch={() => navigate('/dispatch')}
                    onOpenMapSettings={() => navigate('/map-settings')}
                  />
                }
              />
              <Route
                path="/orders"
                element={
                  <OrdersManagement
                    radarDrivers={radarDrivers}
                    initialSearch={ordersSearchShortcut}
                    onSelectDriver={(driverId) => openDriverProfile(driverId, 'orders')}
                  />
                }
              />
              <Route
                path="/dispatch"
                element={
                  <DispatchBoard
                    orders={liveOrders}
                    drivers={radarDrivers}
                    onAssignOrder={handleAssignOrder}
                    onRefresh={() => loadFleetData('dispatch')}
                  />
                }
              />
              <Route
                path="/cash/:tab?"
                element={
                  <CashManagement
                    data={cashData}
                    isLoading={isLoading && !cashData}
                    onSettle={handleSettleCash}
                    onDecideSettlement={handleDecideSettlement}
                    onDecidePayout={handleDecidePayout}
                    onRefresh={() => loadFleetData('cash')}
                    onSelectDriver={(driverId) => openDriverProfile(driverId, 'cash')}
                  />
                }
              />
              <Route
                path="/settlements"
                element={
                  <SettlementRoutesPanel
                    refreshTrigger={settlementRefreshTrigger}
                    onTrackDriverOnRadar={(driverId) => navigate(`/radar?driver=${encodeURIComponent(driverId)}`)}
                  />
                }
              />
              <Route
                path="/stores/*"
                element={
                  <StoresManagement
                    isOpsManager={isOpsManager}
                    onNotify={notify}
                    onOpenStoreInvoices={(restaurantId) =>
                      navigate(`/invoices?restaurant=${encodeURIComponent(restaurantId)}`)
                    }
                    onOpenStoreOrders={(restaurantName) =>
                      navigate(`/orders?q=${encodeURIComponent(restaurantName)}`)
                    }
                    onOpenStoreSupport={(ownerQuery) =>
                      navigate(`/support?role=MERCHANT&q=${encodeURIComponent(ownerQuery)}`)
                    }
                  />
                }
              />
              <Route
                path="/users/:userId?"
                element={<UsersDirectoryPage onNotify={notify} />}
              />
              <Route
                path="/reviews"
                element={<ReviewsModerationPage onNotify={notify} />}
              />
              <Route
                path="/agencies/*"
                element={
                  <FleetAgenciesPage
                    canEdit={true}
                    canSettle={isOpsManager}
                    onNotify={notify}
                    onSelectDriver={(driverId) => openDriverProfile(driverId, 'agencies')}
                  />
                }
              />
              <Route
                path="/pricing"
                element={<ZonePricingManager onNotify={notify} canEdit={isOpsManager} />}
              />
              <Route
                path="/map-settings"
                element={<MapSettingsPage onNotify={notify} />}
              />
              <Route
                path="/coupons"
                element={<CouponsManagement onNotify={notify} />}
              />
              <Route
                path="/notifications"
                element={<PushNotificationsPanel onNotify={notify} />}
              />
              <Route
                path="/invoices"
                element={
                  canApproveCash ? (
                    <VendorInvoicesPanel
                      onNotify={notify}
                      initialRestaurantId={invoiceRestaurantFilter}
                      isOpsManager={isOpsManager}
                    />
                  ) : (
                    <Navigate to="/radar" replace />
                  )
                }
              />
              <Route
                path="/applications/drivers"
                element={<DriverApplications stats={stats} onDriverAction={handleDriverAction} />}
              />
              <Route
                path="/applications/stores"
                element={<StoreApplications onRefreshStats={() => loadFleetData('store_applications')} />}
              />
              <Route
                path="/drivers"
                element={
                  <DriversRoster
                    stats={stats}
                    isOpsManager={isOpsManager}
                    onDriverAction={handleDriverAction}
                    onSelectDriver={(driverId) => openDriverProfile(driverId, 'drivers')}
                  />
                }
              />
              <Route
                path="/drivers/:driverId"
                element={
                  <DriverProfileRoute
                    isOpsManager={isOpsManager}
                    onDriverAction={handleDriverAction}
                    onSettleCash={handleSettleCash}
                  />
                }
              />
              <Route
                path="/support/:ticketId?"
                element={
                  <SupportDesk
                    currentUser={currentUser}
                    onOpenTicketsCountChange={setOpenSupportTicketsCount}
                    initialSearch={supportSearchShortcut}
                    initialRoleFilter={supportRoleShortcut}
                  />
                }
              />
              <Route
                path="/approvals"
                element={
                  canApproveCash ? (
                    <PendingApprovals onNotify={notify} onRefreshBadge={() => loadFleetData('approvals')} />
                  ) : (
                    <Navigate to="/radar" replace />
                  )
                }
              />
              <Route
                path="/team"
                element={isOpsManager ? <SupervisorsManagement onNotify={notify} /> : <Navigate to="/radar" replace />}
              />
              <Route
                path="/audit"
                element={isOpsManager ? <AuditLogViewer /> : <Navigate to="/radar" replace />}
              />
              <Route
                path="/analytics"
                element={isOpsManager ? <OpsAnalytics onNotify={notify} /> : <Navigate to="/radar" replace />}
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default App;
