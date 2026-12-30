import React, { Suspense, lazy, useEffect, useState, useRef, useCallback } from 'react';
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { useOrderStore } from './store/orderStore';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LoginPage } from './components/LoginPage';
import { RegisterStorePage } from './components/RegisterStorePage';
import { PendingApprovalPage } from './components/PendingApprovalPage';
import { NotFoundPage } from './components/NotFoundPage';
import { toast } from 'sonner';
import { centrifugo } from './api/centrifugo';
import { registerTagerWebPush } from './utils/webPush';
import { TAGER_TAB_TO_PATH, pathnameToTagerTab } from './routes';
import type { TagerTab } from './types';
import {
  Package,
  ClipboardList,
  ShoppingBag,
  Clock,
  Headphones,
  BarChart3,
  Settings,
  Receipt,
  Tag,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Truck,
  X,
  RefreshCw,
} from 'lucide-react';

// Lazy-loaded page views for code splitting
const KanbanBoard = lazy(() =>
  import('./components/KanbanBoard').then((m) => ({ default: m.KanbanBoard }))
);
const OrdersArchive = lazy(() =>
  import('./components/OrdersArchive').then((m) => ({ default: m.OrdersArchive }))
);
const OrderDetailPage = lazy(() =>
  import('./components/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage }))
);
const MenuManager = lazy(() =>
  import('./components/MenuManager').then((m) => ({ default: m.MenuManager }))
);
const OperatingHoursManager = lazy(() =>
  import('./components/OperatingHoursManager').then((m) => ({ default: m.OperatingHoursManager }))
);
const SupportCenter = lazy(() =>
  import('./components/SupportCenter').then((m) => ({ default: m.SupportCenter }))
);
const AnalyticsDashboard = lazy(() =>
  import('./components/AnalyticsDashboard').then((m) => ({ default: m.AnalyticsDashboard }))
);
const SettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const DriverSettlementsView = lazy(() =>
  import('./components/DriverSettlementsView').then((m) => ({ default: m.DriverSettlementsView }))
);
const MerchantInvoicesView = lazy(() =>
  import('./components/MerchantInvoicesView').then((m) => ({ default: m.MerchantInvoicesView }))
);
const PromotionsPage = lazy(() =>
  import('./components/PromotionsPage').then((m) => ({ default: m.PromotionsPage }))
);
const MerchantReviewsPage = lazy(() =>
  import('./components/MerchantReviewsPage').then((m) => ({ default: m.MerchantReviewsPage }))
);
const MerchantFleetPage = lazy(() =>
  import('./components/MerchantFleetPage').then((m) => ({ default: m.MerchantFleetPage }))
);
const AgencyPortalApp = lazy(() =>
  import('./components/AgencyPortalApp').then((m) => ({ default: m.AgencyPortalApp }))
);

const PageSkeleton: React.FC = () => (
  <div className="flex-1 p-6 space-y-5 max-w-7xl mx-auto w-full">
    <div className="h-8 w-56 rounded-xl bg-slate-200 animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
          <div className="h-4 w-24 bg-slate-200 rounded animate-pulse" />
          <div className="h-7 w-32 bg-slate-200 rounded animate-pulse" />
        </div>
      ))}
    </div>
    <div className="h-72 rounded-2xl bg-white border border-slate-200 animate-pulse" />
  </div>
);

const MORE_TABS: Array<{
  id: TagerTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: 'promotions', label: 'العروض والكوبونات', icon: Tag },
  { id: 'reviews', label: 'التقييمات والتعليقات', icon: MessageSquare },
  { id: 'hours', label: 'ساعات العمل', icon: Clock },
  { id: 'settlements', label: 'تسوية الكباتن', icon: Receipt },
  { id: 'invoices', label: 'الفواتير والمحاسبة', icon: FileText },
  { id: 'support', label: 'الدعم الفني', icon: Headphones },
  { id: 'settings', label: 'إعدادات المتجر', icon: Settings },
];

const OrderDetailRoute: React.FC<{
  onOrderStatusUpdated: (order: any) => void;
  onNavigateToSupport: () => void;
}> = ({ onOrderStatusUpdated, onNavigateToSupport }) => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();

  if (!orderId) return <Navigate to="/orders" replace />;

  return (
    <OrderDetailPage
      orderId={orderId}
      onBack={() => {
        if (window.history.length > 1) navigate(-1);
        else navigate('/orders');
      }}
      onOrderStatusUpdated={onOrderStatusUpdated}
      onNavigateToSupport={onNavigateToSupport}
    />
  );
};

export function App() {
  const location = useLocation();
  const navigate = useNavigate();

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const currentUserRole = useAuthStore((s) => s.user?.role);
  const deliveryMode = useAuthStore((s) => s.restaurant?.delivery_mode);
  const isLoading = useAuthStore((s) => s.isLoading);
  const authError = useAuthStore((s) => s.error);
  const token = useAuthStore((s) => s.token);
  const pendingToken = useAuthStore((s) => s.pendingToken);
  const loadStoredAuth = useAuthStore((s) => s.loadStoredAuth);
  const logout = useAuthStore((s) => s.logout);
  const userId = useAuthStore((s) => s.user?.id);
  const restaurantId = useAuthStore((s) => s.restaurant?.id);

  const orders = useOrderStore((s) => s.orders);
  const fetchLiveOrders = useOrderStore((s) => s.fetchLiveOrders);
  const upsertOrder = useOrderStore((s) => s.upsertOrder);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMoreDrawerOpen, setIsMoreDrawerOpen] = useState(false);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);

  const activeTab = pathnameToTagerTab(location.pathname);
  const isOrderDetail = /^\/orders\/[^/]+/.test(location.pathname);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTabRef = useRef<TagerTab | null>(activeTab);
  activeTabRef.current = activeTab;

  const handleTabChange = useCallback(
    (tab: TagerTab) => {
      setIsMoreDrawerOpen(false);
      if (tab === 'support') {
        setUnreadSupportCount(0);
      }
      const target = TAGER_TAB_TO_PATH[tab];
      if (location.pathname !== target) {
        navigate(target);
      }
    },
    [navigate, location.pathname]
  );

  // Initialize Auth once on mount
  useEffect(() => {
    loadStoredAuth();
  }, [loadStoredAuth]);

  // Clear unread support badge when opening /support
  useEffect(() => {
    if (activeTab === 'support' && unreadSupportCount > 0) {
      setUnreadSupportCount(0);
    }
  }, [activeTab, unreadSupportCount]);

  // Real-time Centrifugo order updates + debounced fetchLiveOrders (300ms) for Merchants
  useEffect(() => {
    if (!isAuthenticated || currentUserRole === 'AGENCY_MANAGER') return;

    void registerTagerWebPush((payload) => {
      const notif = payload?.notification || payload?.data || {};
      toast(notif.title || 'إشعار متجر جديد', {
        description: notif.body || '',
      });
    });

    fetchLiveOrders();

    centrifugo.connect();
    const merchantId = userId || restaurantId || 'all';
    const channel = `orders:merchant_${merchantId}`;
    const unsubscribe = centrifugo.subscribe(channel, () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        fetchLiveOrders();
      }, 300);
    });

    const unsubSupport = userId
      ? centrifugo.subscribe(`support:user_${userId}`, (data: any) => {
          if (!data) return;
          if (data.event === 'new_message' && data.sender_id && String(data.sender_id) !== String(userId)) {
            if (activeTabRef.current !== 'support') {
              setUnreadSupportCount((n) => n + 1);
            }
            toast(`رد من الدعم الفني — تذكرة #${data.ticket_number || ''}`, {
              description: (data.message_text || 'تم إرسال مرفق جديد').trim(),
              action: {
                label: 'عرض التذكرة',
                onClick: () =>
                  navigate(data.ticket_id ? `/support/${data.ticket_id}` : '/support'),
              },
            });
          } else if (data.event === 'ticket_status_changed') {
            toast(`تحديث تذكرة الدعم #${data.ticket_number || ''}`, {
              description: `الحالة الجديدة: ${data.status_display || data.status || ''}`,
              action: {
                label: 'عرض التذكرة',
                onClick: () =>
                  navigate(data.ticket_id ? `/support/${data.ticket_id}` : '/support'),
              },
            });
          }
        })
      : () => {};

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      unsubscribe();
      unsubSupport();
      centrifugo.close();
    };
  }, [isAuthenticated, currentUserRole, userId, restaurantId, fetchLiveOrders, navigate]);

  // Legacy ?register=1 or #register support
  const isLegacyRegisterLink =
    new URLSearchParams(location.search).get('register') === '1' ||
    location.hash.includes('register');

  if (isLoading && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-rose-50/50 flex flex-col items-center justify-center text-slate-800 p-4">
        <div className="w-16 h-16 rounded-2xl overflow-hidden shadow-xl shadow-primary/25 mb-4">
          <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
        </div>
        <div className="flex items-center gap-2 text-slate-500 font-bold text-sm">
          <RefreshCw size={16} className="animate-spin text-primary" />
          <span>جاري التحقق من بيانات التاجر...</span>
        </div>
      </div>
    );
  }

  // Transient server/network outage while token is still valid — allow retry instead of kicking user out
  if (!isAuthenticated && token && authError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-lg p-7 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-md mx-auto">
            <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
          </div>
          <h2 className="text-lg font-black text-slate-900">تعذر الاتصال بالخادم مؤقتاً</h2>
          <p className="text-xs text-slate-500 font-medium leading-relaxed">{authError}</p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => loadStoredAuth()}
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-extrabold flex items-center gap-2"
            >
              <RefreshCw size={15} />
              <span>إعادة المحاولة</span>
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold"
            >
              تسجيل الدخول مجدداً
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Guest / Unauthenticated routes with redirect-back memory
  if (!isAuthenticated) {
    if (isLegacyRegisterLink && location.pathname !== '/register') {
      return <Navigate to="/register" replace />;
    }
    if (pendingToken && location.pathname !== '/pending-approval') {
      return <Navigate to="/pending-approval" replace />;
    }

    const fromPath =
      (location.state as { from?: string } | null)?.from ||
      (!['/login', '/register', '/pending-approval', '/'].includes(location.pathname)
        ? `${location.pathname}${location.search}`
        : undefined);

    return (
      <Routes>
        <Route
          path="/login"
          element={<LoginPage onOpenRegister={() => navigate('/register')} />}
        />
        <Route
          path="/register"
          element={<RegisterStorePage onBackToLogin={() => navigate('/login')} />}
        />
        <Route
          path="/pending-approval"
          element={
            pendingToken ? (
              <PendingApprovalPage onBackToLogin={() => navigate('/login', { replace: true })} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="*"
          element={<Navigate to="/login" replace state={fromPath ? { from: fromPath } : undefined} />}
        />
      </Routes>
    );
  }

  // Post-login redirect away from guest paths, preserving intended `from` path within role boundary
  if (['/login', '/register', '/pending-approval'].includes(location.pathname)) {
    const requested = (location.state as { from?: string } | null)?.from;
    if (currentUserRole === 'AGENCY_MANAGER') {
      const target = requested && requested.startsWith('/agency') ? requested : '/agency/overview';
      return <Navigate to={target} replace />;
    }
    const target =
      requested && !requested.startsWith('/agency') && !['/login', '/register', '/pending-approval'].includes(requested)
        ? requested
        : '/orders';
    return <Navigate to={target} replace />;
  }

  // Isolated Partner Portal mode for External 3PL Fleet Agency Managers (/agency/*)
  if (currentUserRole === 'AGENCY_MANAGER') {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/agency/*" element={<AgencyPortalApp />} />
          <Route path="*" element={<Navigate to="/agency/overview" replace />} />
        </Routes>
      </Suspense>
    );
  }

  const activeOrdersCount = orders.filter(
    (o) => o.status === 'PENDING' || o.status === 'CONFIRMED' || o.status === 'PREPARING'
  ).length;

  const isMoreTabActive = activeTab ? MORE_TABS.some((t) => t.id === activeTab) : false;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col antialiased text-slate-800">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
        isMobileOpen={isMobileMenuOpen}
        setIsMobileOpen={setIsMobileMenuOpen}
        unreadSupportCount={unreadSupportCount}
      />

      <div
        className={`
          print-main flex-1 flex flex-col transition-all duration-300 ease-in-out pb-20 md:pb-0
          ${isSidebarCollapsed ? 'md:mr-20' : 'md:mr-64'}
        `}
      >
        <Header
          activeTab={activeTab}
          isOrderDetail={isOrderDetail}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          <Suspense fallback={<PageSkeleton />}>
            <Routes>
              <Route path="/" element={<Navigate to="/orders" replace />} />
              <Route path="/agency/*" element={<Navigate to="/orders" replace />} />
              <Route
                path="/orders"
                element={
                  <KanbanBoard
                    orders={orders}
                    onNavigateToSupport={() => navigate('/support')}
                    onSelectOrder={(id) => navigate(`/orders/${id}`)}
                  />
                }
              />
              <Route
                path="/orders/:orderId"
                element={
                  <OrderDetailRoute
                    onOrderStatusUpdated={upsertOrder}
                    onNavigateToSupport={() => navigate('/support')}
                  />
                }
              />
              <Route
                path="/all-orders"
                element={<OrdersArchive onSelectOrder={(id) => navigate(`/orders/${id}`)} />}
              />
              <Route path="/menu/:tab?" element={<MenuManager />} />
              <Route
                path="/fleet/:tab?"
                element={
                  deliveryMode === 'STORE_OWN_FLEET' ? (
                    <MerchantFleetPage />
                  ) : (
                    <Navigate to="/orders" replace />
                  )
                }
              />
              <Route path="/hours" element={<OperatingHoursManager />} />
              <Route path="/promotions" element={<PromotionsPage />} />
              <Route path="/reviews" element={<MerchantReviewsPage />} />
              <Route path="/settlements" element={<DriverSettlementsView />} />
              <Route path="/invoices" element={<MerchantInvoicesView />} />
              <Route path="/support/:ticketId?" element={<SupportCenter />} />
              <Route path="/analytics" element={<AnalyticsDashboard />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFoundPage homePath="/orders" homeLabel="لوحة الطلبات" />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      {/* Mobile "More" Drawer */}
      {isMoreDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => setIsMoreDrawerOpen(false)}
          />
          <div className="relative bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl p-5 pb-8 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-sm text-slate-800">أقسام لوحة التاجر</h3>
              <button
                type="button"
                onClick={() => setIsMoreDrawerOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"
                aria-label="إغلاق القائمة"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ...(deliveryMode === 'STORE_OWN_FLEET'
                  ? [{ id: 'fleet' as TagerTab, label: 'أسطولي الخاص', icon: Truck }]
                  : []),
                ...MORE_TABS,
              ].map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <NavLink
                    to={TAGER_TAB_TO_PATH[item.id]}
                    key={item.id}
                    onClick={() => {
                      setIsMoreDrawerOpen(false);
                      if (item.id === 'support') setUnreadSupportCount(0);
                    }}
                    className={`min-h-[52px] px-3.5 py-3 rounded-2xl border text-right flex items-center gap-3 text-xs font-extrabold transition-all ${
                      isActive
                        ? 'bg-pink-50 border-primary text-primary'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Primary Bottom Navigation Bar (5 comfortable >=44px touch targets) */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 px-2 py-1.5 grid grid-cols-5 gap-1 md:hidden shadow-lg">
        <NavLink
          to="/orders"
          className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all relative ${
            activeTab === 'orders' ? 'text-primary bg-pink-50/70 font-extrabold' : 'text-slate-500 font-bold'
          }`}
        >
          <Package size={20} />
          <span className="text-[10px]">الطلبات</span>
          {activeOrdersCount > 0 && (
            <span className="absolute top-1 right-3 min-w-[16px] h-4 px-1 bg-primary text-white text-[9px] font-black rounded-full flex items-center justify-center">
              {activeOrdersCount}
            </span>
          )}
        </NavLink>

        <NavLink
          to="/all-orders"
          className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all ${
            activeTab === 'all_orders' ? 'text-primary bg-pink-50/70 font-extrabold' : 'text-slate-500 font-bold'
          }`}
        >
          <ClipboardList size={20} />
          <span className="text-[10px]">السجل</span>
        </NavLink>

        <NavLink
          to="/menu"
          className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all ${
            activeTab === 'menu' ? 'text-primary bg-pink-50/70 font-extrabold' : 'text-slate-500 font-bold'
          }`}
        >
          <ShoppingBag size={20} />
          <span className="text-[10px]">المنتجات</span>
        </NavLink>

        <NavLink
          to="/analytics"
          className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all ${
            activeTab === 'analytics' ? 'text-primary bg-pink-50/70 font-extrabold' : 'text-slate-500 font-bold'
          }`}
        >
          <BarChart3 size={20} />
          <span className="text-[10px]">المبيعات</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setIsMoreDrawerOpen(true)}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-all ${
            isMoreTabActive || isMoreDrawerOpen
              ? 'text-primary bg-pink-50/70 font-extrabold'
              : 'text-slate-500 font-bold'
          }`}
        >
          <MoreHorizontal size={20} />
          <span className="text-[10px]">المزيد</span>
        </button>
      </nav>
    </div>
  );
}

export default App;
