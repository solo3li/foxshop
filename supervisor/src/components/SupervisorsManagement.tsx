import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  Crown,
  Search,
  Filter,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Phone,
  MapPin,
  Sliders,
  AlertCircle,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { SupervisorMember, DeliveryZoneItem } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface SupervisorsManagementProps {
  onNotify?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export function SupervisorsManagement({ onNotify }: SupervisorsManagementProps) {
  const [members, setMembers] = useState<SupervisorMember[]>([]);
  const [zones, setZones] = useState<DeliveryZoneItem[]>([]);
  const [totalAllCount, setTotalAllCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'SUPERVISOR' | 'OPS_MANAGER'>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Edit Role & Zones Modal
  const [selectedMemberForEdit, setSelectedMemberForEdit] = useState<SupervisorMember | null>(null);
  const [editRole, setEditRole] = useState<'SUPERVISOR' | 'OPS_MANAGER'>('SUPERVISOR');
  const [editZoneIds, setEditZoneIds] = useState<string[]>([]);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Confirm Activate / Deactivate Modal
  const [togglingMember, setTogglingMember] = useState<SupervisorMember | null>(null);
  const [toggleSubmitting, setToggleSubmitting] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    first_name: '',
    last_name: '',
    email: '',
    phone_number: '',
    role: 'SUPERVISOR' as 'SUPERVISOR' | 'OPS_MANAGER',
    zone_ids: [] as string[],
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    const [teamRes, zonesRes] = await Promise.all([
      api.getSupervisors(roleFilter, search),
      api.getDeliveryZones(),
    ]);

    if (teamRes.data) {
      const list = teamRes.data.members || [];
      setMembers(list);
      if (roleFilter === 'all' && !search.trim()) {
        setTotalAllCount(list.length);
      }
    } else {
      const msg = teamRes.error || 'تعذر تحميل بيانات فريق العمليات';
      setError(msg);
      onNotify?.(msg, 'error');
    }
    if (zonesRes.data) {
      setZones(zonesRes.data.zones || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [roleFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  const handleConfirmToggleActive = async () => {
    if (!togglingMember) return;
    const member = togglingMember;
    const nextStatus = !member.is_active;

    setToggleSubmitting(true);
    const res = await api.updateSupervisor(member.id, { is_active: nextStatus });
    setToggleSubmitting(false);

    if (res.data) {
      onNotify?.(res.data.message || 'تم تحديث حالة الحساب بنجاح', 'success');
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, is_active: nextStatus } : m))
      );
      setTogglingMember(null);
    } else {
      onNotify?.(res.error || 'فشل تحديث حالة الحساب', 'error');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormSubmitting(true);

    const res = await api.createSupervisor(formData);
    setFormSubmitting(false);

    if (res.data) {
      onNotify?.(res.data.message, 'success');
      setIsAddModalOpen(false);
      setFormData({
        username: '',
        password: '',
        first_name: '',
        last_name: '',
        email: '',
        phone_number: '',
        role: 'SUPERVISOR',
        zone_ids: [],
      });
      loadData();
    } else {
      setFormError(res.error || 'فشل في إنشاء الحساب');
    }
  };

  const openEditModal = (member: SupervisorMember) => {
    setSelectedMemberForEdit(member);
    setEditRole(member.role === 'OPS_MANAGER' ? 'OPS_MANAGER' : 'SUPERVISOR');
    setEditZoneIds((member.assigned_zones || []).map((z) => z.id));
  };

  const toggleCreateZone = (zoneId: string) => {
    setFormData((prev) => ({
      ...prev,
      zone_ids: prev.zone_ids.includes(zoneId)
        ? prev.zone_ids.filter((id) => id !== zoneId)
        : [...prev.zone_ids, zoneId],
    }));
  };

  const toggleEditZone = (zoneId: string) => {
    setEditZoneIds((prev) =>
      prev.includes(zoneId) ? prev.filter((id) => id !== zoneId) : [...prev, zoneId]
    );
  };

  const handleSaveEditMember = async () => {
    if (!selectedMemberForEdit) return;
    setEditSubmitting(true);
    const res = await api.updateSupervisor(selectedMemberForEdit.id, {
      role: editRole,
      zone_ids: editZoneIds,
    });
    setEditSubmitting(false);
    if (res.data) {
      onNotify?.('تم تحديث صلاحيات ومناطق المشرف بنجاح', 'success');
      setSelectedMemberForEdit(null);
      loadData();
    } else {
      onNotify?.(res.error || 'فشل تحديث بيانات المشرف', 'error');
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center text-white shadow-md shadow-primary/20 shrink-0">
            <Users className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 flex flex-wrap items-center gap-2">
              إدارة فريق المشرفين والعمليات
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                مركز إدارة العمليات
              </span>
            </h1>
            <p className="text-sm text-slate-500">
              إضافة المشرفين، إدارة صلاحياتهم، توزيع الزونات ومراقبة نشاطهم
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            onClick={() => loadData()}
            className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white font-medium shadow-md shadow-primary/20 transition-all cursor-pointer"
          >
            <UserPlus className="w-5 h-5" />
            <span>إضافة مشرف جديد</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <form onSubmit={handleSearchSubmit} className="relative flex-1">
          <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، اسم المستخدم، رقم الهاتف أو البريد..."
            className="w-full pl-4 pr-10 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </form>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <div className="flex gap-1 bg-slate-100 p-1 rounded-xl shrink-0 [&_button]:whitespace-nowrap">
            <button
              onClick={() => setRoleFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                roleFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {totalAllCount !== null ? `الكل (${totalAllCount})` : 'الكل'}
            </button>
            <button
              onClick={() => setRoleFilter('OPS_MANAGER')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1 ${
                roleFilter === 'OPS_MANAGER'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>مديرو العمليات</span>
            </button>
            <button
              onClick={() => setRoleFilter('SUPERVISOR')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all flex items-center gap-1 ${
                roleFilter === 'SUPERVISOR'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>المشرفون</span>
            </button>
          </div>
        </div>
      </div>

      {/* Supervisors Grid */}
      {loading ? (
        <div className="py-20 text-center">
          <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
          <p className="text-slate-500 text-sm">جاري تحميل بيانات الفريق...</p>
        </div>
      ) : error && members.length === 0 ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-700">{error}</p>
          <button
            onClick={() => loadData()}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark transition"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : members.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <Users className="w-12 h-12 text-slate-400 mx-auto mb-3 opacity-60" />
          <h3 className="text-lg font-bold text-slate-800">لا يوجد مشرفون مسجلون</h3>
          <p className="text-sm text-slate-500 mt-1">
            اضغط على زر "إضافة مشرف جديد" لإنشاء أول حساب للمشرف أو مدير العمليات.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((member) => {
            const isManager = member.role === 'OPS_MANAGER' || member.role === 'ADMIN';
            return (
              <div
                key={member.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col justify-between"
              >
                <div className="p-5 space-y-4">
                  {/* Top Bar with Role & Status */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {isManager ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          <Crown className="w-3.5 h-3.5" />
                          <span>مدير عمليات</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                          <Shield className="w-3.5 h-3.5" />
                          <span>مشرف تشغيل</span>
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        member.is_active
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {member.is_active ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          <span>حساب نشط</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3 h-3" />
                          <span>معطل / مجمد</span>
                        </>
                      )}
                    </span>
                  </div>

                  {/* Profile Info */}
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 font-bold text-lg border border-slate-200 shrink-0">
                      {member.full_name?.charAt(0) || member.username?.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold text-slate-900 truncate text-base">
                        {member.full_name}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono">
                        @{member.username}
                      </p>
                      {member.phone_number && (
                        <p className="text-xs text-slate-600 flex items-center gap-1 mt-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span dir="ltr">{member.phone_number}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Assigned Zones */}
                  <div>
                    <span className="text-xs text-slate-400 flex items-center gap-1 mb-1.5">
                      <MapPin className="w-3 h-3" />
                      الزونات المسندة:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {member.assigned_zones && member.assigned_zones.length > 0 ? (
                        member.assigned_zones.map((z) => (
                          <span
                            key={z.id}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono"
                          >
                            {z.name} ({z.code})
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400 italic">نطاق عام (كل المنصة)</span>
                      )}
                    </div>
                  </div>

                  {/* Metrics Today */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                    <div className="bg-slate-50 p-2.5 rounded-xl text-center">
                      <span className="text-xs text-slate-500 block">إرسال يدوي اليوم</span>
                      <span className="font-bold text-slate-900 text-base">
                        {member.metrics?.dispatches_today ?? 0}
                      </span>
                    </div>
                    <div className="bg-slate-50 p-2.5 rounded-xl text-center">
                      <span className="text-xs text-slate-500 block">تسويات كاش</span>
                      <span className="font-bold text-emerald-600 text-base">
                        {member.metrics?.settlements_today ?? 0}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="bg-slate-50 p-3 px-5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => openEditModal(member)}
                    className="text-xs font-medium text-slate-600 hover:text-primary flex items-center gap-1 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>تعديل الصلاحيات</span>
                  </button>

                  <button
                    onClick={() => setTogglingMember(member)}
                    className={`text-xs font-medium px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                      member.is_active
                        ? 'text-rose-600 hover:bg-rose-50'
                        : 'text-emerald-600 hover:bg-emerald-50'
                    }`}
                  >
                    {member.is_active ? 'تجميد الحساب' : 'إلغاء التجميد'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Supervisor Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2 min-w-0">
                <UserPlus className="w-5 h-5 text-primary shrink-0" />
                <span className="truncate">إضافة حساب مشرف / مدير جديد</span>
              </h2>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    الاسم الأول *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.first_name}
                    onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                    placeholder="أحمد"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    اسم العائلة *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.last_name}
                    onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                    placeholder="محمود"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  اسم المستخدم *
                </label>
                <input
                  type="text"
                  required
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 font-mono"
                  placeholder="ahmed_ops"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  كلمة المرور * (6 أحرف على الأقل)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  placeholder="••••••••"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    رقم الهاتف
                  </label>
                  <input
                    type="text"
                    value={formData.phone_number}
                    onChange={(e) => setFormData({ ...formData, phone_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                    placeholder="01012345678"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    البريد الإلكتروني
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                    placeholder="ops@nawlny.com"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  الرتبة والدور الصلاحياتي *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, role: 'SUPERVISOR' })}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      formData.role === 'SUPERVISOR'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Shield className="w-4 h-4 text-primary" />
                      <span>مشرف تشغيل</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      إرسال الطلبات، رادار الكباتن وتسوية الكاش بسقف محدد
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, role: 'OPS_MANAGER' })}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      formData.role === 'OPS_MANAGER'
                        ? 'border-amber-500 bg-amber-50/50 text-amber-900'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-amber-600">
                      <Crown className="w-4 h-4" />
                      <span>مدير العمليات</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      إدارة المشرفين، سجل التدقيق، واعتماد التسويات الكبرى
                    </p>
                  </button>
                </div>
              </div>

              {zones.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-2">
                    تعيين مناطق التشغيل (اختياري)
                  </label>
                  <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-1">
                    {zones.map((z) => {
                      const selected = formData.zone_ids.includes(z.id);
                      return (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => toggleCreateZone(z.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                            selected
                              ? 'bg-primary text-white border-primary shadow-sm'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {z.name} ({z.code})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50 transition-colors"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="flex-1 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-sm font-medium shadow-md shadow-primary/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>إنشاء الحساب الآن</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Role & Zones Modal */}
      {selectedMemberForEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  تعديل صلاحيات ({selectedMemberForEdit.full_name})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  الرتبة الحالية: {selectedMemberForEdit.role_display || selectedMemberForEdit.role}
                </p>
              </div>
              <button
                type="button"
                disabled={editSubmitting}
                onClick={() => setSelectedMemberForEdit(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-700 block">الرتبة الإدارية</span>
              <button
                type="button"
                onClick={() => setEditRole('SUPERVISOR')}
                className={`w-full p-3 rounded-xl border flex items-center justify-between text-right transition-colors cursor-pointer ${
                  editRole === 'SUPERVISOR'
                    ? 'border-primary bg-primary/10'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  <div>
                    <span className="font-bold text-xs text-slate-800 block">مشرف تشغيل</span>
                    <span className="text-[11px] text-slate-400">صلاحيات غرفة الإرسال والرادار والتسويات</span>
                  </div>
                </div>
                {editRole === 'SUPERVISOR' && (
                  <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setEditRole('OPS_MANAGER')}
                className={`w-full p-3 rounded-xl border flex items-center justify-between text-right transition-colors cursor-pointer ${
                  editRole === 'OPS_MANAGER'
                    ? 'border-amber-500 bg-amber-50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-500" />
                  <div>
                    <span className="font-bold text-xs text-slate-800 block">مدير عمليات</span>
                    <span className="text-[11px] text-slate-400">إدارة الفريق، سجل الرقابة والاعتمادات المالية</span>
                  </div>
                </div>
                {editRole === 'OPS_MANAGER' && (
                  <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0" />
                )}
              </button>
            </div>

            {zones.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="text-xs font-semibold text-slate-700 block">
                  مناطق التشغيل المسندة
                </span>
                <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto p-1">
                  {zones.map((z) => {
                    const selected = editZoneIds.includes(z.id);
                    return (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => toggleEditZone(z.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                          selected
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {z.name} ({z.code})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={editSubmitting}
                onClick={() => setSelectedMemberForEdit(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={editSubmitting}
                onClick={handleSaveEditMember}
                className="flex-1 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {editSubmitting ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <span>حفظ التغييرات</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(togglingMember)}
        title={togglingMember?.is_active ? 'تجميد حساب المشرف' : 'تفعيل حساب المشرف'}
        description={
          togglingMember
            ? togglingMember.is_active
              ? `هل أنت متأكد من تجميد حساب (${togglingMember.full_name})؟ لن يتمكن من تسجيل الدخول أو تنفيذ عمليات.`
              : `هل أنت متأكد من إعادة تفعيل حساب (${togglingMember.full_name})؟`
            : ''
        }
        confirmLabel={togglingMember?.is_active ? 'تجميد الحساب' : 'تفعيل الحساب'}
        variant={togglingMember?.is_active ? 'danger' : 'success'}
        isLoading={toggleSubmitting}
        onConfirm={handleConfirmToggleActive}
        onCancel={() => !toggleSubmitting && setTogglingMember(null)}
      />
    </div>
  );
}
