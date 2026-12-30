import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  Users,
  Shield,
  ShieldAlert,
  Ban,
  CheckCircle2,
  X,
  ShoppingBag,
  Store,
  Bike,
  MessageSquare,
  History,
  Loader2,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { API_BASE_URL, api } from '../api/client';

interface UserRow {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  full_name: string;
  email: string;
  phone_number: string;
  role: string;
  role_label: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  date_joined: string;
  last_login: string | null;
  orders_count: number;
  stores_count: number;
  trips_count: number;
  reviews_count: number;
}

interface UsersResponse {
  actor_tier: 'SUPERVISOR' | 'OPS_MANAGER' | 'ADMIN';
  total: number;
  page: number;
  page_size: number;
  role_counts: Record<string, number>;
  users: UserRow[];
}

interface UserDetailResponse {
  user: UserRow;
  permissions: {
    actor_tier: string;
    can_toggle_active: boolean;
    can_edit_role: boolean;
    allowed_roles: string[];
    can_edit_profile: boolean;
  };
  recent_orders: any[];
  stores: any[];
  recent_trips: any[];
  order_reviews: any[];
  public_reviews: any[];
  audit_logs: any[];
}

const ROLE_TABS = [
  { id: 'ALL', label: 'الكل' },
  { id: 'CUSTOMER', label: 'عملاء' },
  { id: 'DRIVER', label: 'كباتن' },
  { id: 'MERCHANT', label: 'تجار' },
  { id: 'SUPERVISOR', label: 'مشرفون' },
  { id: 'OPS_MANAGER', label: 'مديرو عمليات' },
  { id: 'ADMIN', label: 'أدمن' },
];

const ROLE_BADGE_CLASS: Record<string, string> = {
  CUSTOMER: 'bg-slate-100 text-slate-700',
  DRIVER: 'bg-sky-50 text-sky-700',
  MERCHANT: 'bg-violet-50 text-violet-700',
  SUPERVISOR: 'bg-amber-50 text-amber-800',
  OPS_MANAGER: 'bg-rose-50 text-rose-700',
  ADMIN: 'bg-slate-900 text-white',
};

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: 'عميل',
  DRIVER: 'كابتن',
  MERCHANT: 'تاجر',
  SUPERVISOR: 'مشرف',
  OPS_MANAGER: 'مدير عمليات',
  ADMIN: 'أدمن',
};

async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = api.getToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  return data as T;
}

function fmtDate(val?: string | null) {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return val;
  }
}

export const UsersDirectoryPage: React.FC<{
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onNotify }) => {
  const { userId: routeUserId } = useParams<{ userId?: string }>();
  const navigate = useNavigate();
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<UsersResponse | null>(null);

  // Drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<UserDetailResponse | null>(null);
  const [drawerTab, setDrawerTab] = useState<'orders' | 'stores' | 'trips' | 'reviews' | 'audit'>('orders');
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const [editRole, setEditRole] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        role: roleFilter,
        status: statusFilter,
        page: String(page),
        page_size: '25',
      });
      if (searchQuery) params.set('q', searchQuery);
      const res = await authFetch<UsersResponse>(`/api/v1/supervisor/ops/users/?${params.toString()}`);
      setData(res);
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تحميل دليل المستخدمين', 'error');
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, page, searchQuery, onNotify]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openDetail = useCallback(
    async (userId: string, syncUrl = true) => {
      if (syncUrl && routeUserId !== userId) {
        navigate(`/users/${userId}`);
      }
      setSelectedId(userId);
      setDetailLoading(true);
      setReason('');
      setDrawerTab('orders');
      try {
        const res = await authFetch<UserDetailResponse>(`/api/v1/supervisor/ops/users/${userId}/`);
        setDetail(res);
        setEditRole(res.user.role);
      } catch (e: any) {
        onNotify(e?.message || 'تعذّر تحميل ملف المستخدم', 'error');
        setSelectedId(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [navigate, routeUserId, onNotify]
  );

  useEffect(() => {
    if (routeUserId && routeUserId !== selectedId) {
      void openDetail(routeUserId, false);
    } else if (!routeUserId && selectedId) {
      setSelectedId(null);
      setDetail(null);
    }
  }, [routeUserId]);

  const handleToggleActive = async () => {
    if (!detail) return;
    const nextActive = !detail.user.is_active;
    if (!nextActive && !reason.trim()) {
      onNotify('يرجى كتابة سبب الإيقاف أولاً لتسجيله في سجل الرقابة.', 'error');
      return;
    }
    setSaving(true);
    try {
      await authFetch(`/api/v1/supervisor/ops/users/${detail.user.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: nextActive, reason: reason.trim() }),
      });
      onNotify(nextActive ? 'تم تفعيل الحساب بنجاح.' : 'تم إيقاف الحساب وتسجيل السبب.', 'success');
      await openDetail(detail.user.id);
      await loadUsers();
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تحديث حالة الحساب', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleUpdate = async () => {
    if (!detail || !editRole || editRole === detail.user.role) return;
    setSaving(true);
    try {
      await authFetch(`/api/v1/supervisor/ops/users/${detail.user.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ role: editRole, reason: reason.trim() || 'تعديل الدور من لوحة العمليات' }),
      });
      onNotify('تم تحديث دور المستخدم بنجاح.', 'success');
      await openDetail(detail.user.id);
      await loadUsers();
    } catch (e: any) {
      onNotify(e?.message || 'تعذّر تغيير الدور', 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.page_size || 25)));

  return (
    <div className="space-y-4">
      {/* Header & Role Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">دليل مستخدمي المنصة</h2>
              <p className="text-xs text-slate-500">
                إدارة موحّدة بأسلوب Django Admin مع حماية الصلاحيات ({data?.total ?? 0} مستخدم)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data?.actor_tier && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                <Shield className="w-3.5 h-3.5" />
                <span>صلاحيتك: {ROLE_LABELS[data.actor_tier] || data.actor_tier}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadUsers()}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
              title="تحديث"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Role filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {ROLE_TABS.map((t) => {
            const count = data?.role_counts?.[t.id] ?? 0;
            const active = roleFilter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setRoleFilter(t.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                    active ? 'bg-white/20 text-white' : 'bg-white text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Status */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="ابحث بالاسم، الهاتف، البريد الإلكتروني، أو المعرّف..."
              className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            {([
              { id: 'all', label: 'الكل' },
              { id: 'active', label: 'نشط' },
              { id: 'inactive', label: 'موقوف' },
            ] as const).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setStatusFilter(s.id);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  statusFilter === s.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
              <tr>
                <th className="py-3 px-4">المستخدم</th>
                <th className="py-3 px-3">الدور</th>
                <th className="py-3 px-3">الهاتف</th>
                <th className="py-3 px-3">الحالة</th>
                <th className="py-3 px-3 text-center">الطلبات</th>
                <th className="py-3 px-3 text-center">المتاجر / الرحلات</th>
                <th className="py-3 px-3 text-center">التقييمات</th>
                <th className="py-3 px-3">تاريخ الانضمام</th>
                <th className="py-3 px-3">آخر دخول</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin inline-block ml-2 text-primary" />
                    جارٍ التحميل...
                  </td>
                </tr>
              ) : (data?.users || []).length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 font-semibold">
                    لا توجد حسابات مطابقة للبحث الحالي
                  </td>
                </tr>
              ) : (
                data!.users.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => void openDetail(u.id)}
                    className="hover:bg-slate-50 cursor-pointer transition"
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{u.full_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{u.email || u.username}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          ROLE_BADGE_CLASS[u.role] || 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ROLE_LABELS[u.role] || u.role_label}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700" dir="ltr">
                      {u.phone_number || '—'}
                    </td>
                    <td className="py-3 px-3">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          نشط
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-600 font-bold">
                          <Ban className="w-3.5 h-3.5" />
                          موقوف
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-slate-700">{u.orders_count}</td>
                    <td className="py-3 px-3 text-center text-slate-600">
                      {u.stores_count > 0 ? `${u.stores_count} متجر` : u.trips_count > 0 ? `${u.trips_count} رحلة` : '—'}
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-slate-700">{u.reviews_count}</td>
                    <td className="py-3 px-3 text-slate-500 whitespace-nowrap">{fmtDate(u.date_joined)}</td>
                    <td className="py-3 px-3 text-slate-500 whitespace-nowrap">{fmtDate(u.last_login)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
          <span>
            صفحة <strong>{page}</strong> من <strong>{totalPages}</strong> (إجمالي {data?.total || 0})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 360° Slide-Over Drawer */}
      {selectedId && (
        <div className="fixed inset-0 z-[120] flex justify-start bg-slate-900/40 backdrop-blur-[1px]">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {detail?.user.full_name || 'جارٍ التحميل...'}
                </h3>
                <p className="text-[11px] font-mono text-slate-400">{selectedId}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                  navigate('/users');
                }}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Summary */}
                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <div>
                    <div className="text-slate-400 font-semibold">الهاتف</div>
                    <div className="font-mono font-bold text-slate-800 mt-0.5" dir="ltr">
                      {detail.user.phone_number || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-semibold">البريد الإلكتروني</div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5 truncate">
                      {detail.user.email || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 font-semibold">الدور الحالي</div>
                    <span
                      className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        ROLE_BADGE_CLASS[detail.user.role] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {ROLE_LABELS[detail.user.role] || detail.user.role}
                    </span>
                  </div>
                  <div>
                    <div className="text-slate-400 font-semibold">الحالة</div>
                    <div className={`font-bold mt-1 ${detail.user.is_active ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {detail.user.is_active ? 'نشط' : 'موقوف'}
                    </div>
                  </div>
                </div>

                {/* RBAC Action Controls */}
                {(detail.permissions.can_toggle_active || detail.permissions.can_edit_role) ? (
                  <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
                      <ShieldAlert className="w-4 h-4 text-primary" />
                      <span>إجراءات الإدارة (تُسجَّل تلقائياً في سجل الرقابة)</span>
                    </div>

                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="سبب الإجراء (مطلوب عند إيقاف الحساب)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-primary/20"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      {detail.permissions.can_toggle_active && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleToggleActive()}
                          className={`px-3.5 py-2 rounded-lg text-xs font-bold transition disabled:opacity-50 ${
                            detail.user.is_active
                              ? 'bg-rose-600 hover:bg-rose-700 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {detail.user.is_active ? 'إيقاف الحساب مؤقتاً' : 'إعادة تفعيل الحساب'}
                        </button>
                      )}

                      {detail.permissions.can_edit_role && (
                        <div className="flex items-center gap-1.5 mr-auto">
                          <select
                            value={editRole}
                            onChange={(e) => setEditRole(e.target.value)}
                            className="px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-bold bg-white"
                          >
                            {detail.permissions.allowed_roles.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r] || r}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={saving || editRole === detail.user.role}
                            onClick={() => void handleRoleUpdate()}
                            className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-40"
                          >
                            حفظ الدور
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600">
                    وضع القراءة فقط: صلاحياتك لا تسمح بتعديل هذا الحساب.
                  </div>
                )}

                {/* Related tabs */}
                <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
                  {([
                    { id: 'orders', label: 'الطلبات', icon: ShoppingBag, count: detail.recent_orders.length },
                    { id: 'stores', label: 'المتاجر', icon: Store, count: detail.stores.length },
                    { id: 'trips', label: 'الرحلات', icon: Bike, count: detail.recent_trips.length },
                    {
                      id: 'reviews',
                      label: 'التقييمات',
                      icon: MessageSquare,
                      count: detail.order_reviews.length + detail.public_reviews.length,
                    },
                    { id: 'audit', label: 'السجل', icon: History, count: detail.audit_logs.length },
                  ] as const).map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDrawerTab(t.id)}
                        className={`px-3 py-2 text-xs font-bold flex items-center gap-1.5 border-b-2 transition whitespace-nowrap ${
                          drawerTab === t.id
                            ? 'border-primary text-primary'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{t.label}</span>
                        <span className="text-[10px] opacity-70">({t.count})</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab body */}
                <div className="space-y-2 text-xs">
                  {drawerTab === 'orders' &&
                    (detail.recent_orders.length === 0 ? (
                      <div className="text-center py-6 text-slate-400">لا توجد طلبات</div>
                    ) : (
                      detail.recent_orders.map((o) => (
                        <div key={o.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex justify-between">
                          <div>
                            <div className="font-mono font-bold text-slate-800">#{o.order_number}</div>
                            <div className="text-[11px] text-slate-500">{o.restaurant__name} • {o.status}</div>
                          </div>
                          <div className="text-left">
                            <div className="font-bold text-slate-900">{o.total_amount} ج.م</div>
                            <div className="text-[10px] text-slate-400">{fmtDate(o.created_at)}</div>
                          </div>
                        </div>
                      ))
                    ))}

                  {drawerTab === 'stores' &&
                    (detail.stores.length === 0 ? (
                      <div className="text-center py-6 text-slate-400">لا يملك متاجر</div>
                    ) : (
                      detail.stores.map((s) => (
                        <div key={s.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex justify-between">
                          <div>
                            <div className="font-bold text-slate-800">{s.name}</div>
                            <div className="text-[11px] text-slate-500">{s.store_type}</div>
                          </div>
                          <div className="text-left text-[11px] font-bold">
                            {s.rating_count > 0 ? `${s.rating} ★ (${s.rating_count})` : 'جديد'}
                          </div>
                        </div>
                      ))
                    ))}

                  {drawerTab === 'trips' &&
                    (detail.recent_trips.length === 0 ? (
                      <div className="text-center py-6 text-slate-400">لا توجد رحلات كابتن</div>
                    ) : (
                      detail.recent_trips.map((tr) => (
                        <div key={tr.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex justify-between">
                          <div>
                            <div className="font-bold text-slate-800">{tr.status}</div>
                            <div className="text-[10px] text-slate-400">{fmtDate(tr.offered_at)}</div>
                          </div>
                          <div className="font-bold text-emerald-700">{tr.driver_earnings} ج.م</div>
                        </div>
                      ))
                    ))}

                  {drawerTab === 'reviews' && (
                    <>
                      {detail.order_reviews.length === 0 && detail.public_reviews.length === 0 ? (
                        <div className="text-center py-6 text-slate-400">لا توجد تقييمات أو تعليقات</div>
                      ) : (
                        <>
                          {detail.order_reviews.map((r) => (
                            <div key={r.id} className="p-3 rounded-xl border border-slate-100 space-y-1">
                              <div className="flex justify-between font-bold text-slate-800">
                                <span>{r.restaurant__name}</span>
                                <span>{r.food_rating}/5</span>
                              </div>
                              {r.restaurant_comment && <p className="text-slate-600">{r.restaurant_comment}</p>}
                            </div>
                          ))}
                          {detail.public_reviews.map((r) => (
                            <div key={r.id} className="p-3 rounded-xl border border-slate-100 space-y-1">
                              <div className="flex justify-between font-bold text-slate-800">
                                <span>{r.menu_item__name || r.restaurant__name}</span>
                                <span>{r.rating ? `${r.rating}/5` : 'تعليق عام'}</span>
                              </div>
                              {r.comment && <p className="text-slate-600">{r.comment}</p>}
                            </div>
                          ))}
                        </>
                      )}
                    </>
                  )}

                  {drawerTab === 'audit' &&
                    (detail.audit_logs.length === 0 ? (
                      <div className="text-center py-6 text-slate-400">لا توجد إجراءات مسجلة</div>
                    ) : (
                      detail.audit_logs.map((l) => (
                        <div key={l.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 space-y-1">
                          <div className="flex justify-between font-bold text-slate-800">
                            <span>{l.action_type}</span>
                            <span className="text-[10px] text-slate-400">{fmtDate(l.created_at)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            بواسطة: {l.actor__first_name || l.actor__username || 'النظام'}
                          </div>
                        </div>
                      ))
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
