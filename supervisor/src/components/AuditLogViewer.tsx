import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  FileText,
  Search,
  Filter,
  RefreshCw,
  Send,
  UserCheck,
  UserX,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  UserPlus,
  ShieldAlert,
  MapPin,
  Clock,
  Layers,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  Globe,
} from 'lucide-react';
import { api } from '../api/client';
import type { AuditLogEntry } from '../types';
import { formatRoleAr, formatDateEG } from '../utils/format';

export function AuditLogViewer() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actionTypes, setActionTypes] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [hasNext, setHasNext] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const isFirstSearchEffect = useRef(true);
  const pageSize = 50;

  const loadLogs = useCallback(async (targetPage = page, targetSearch = search, targetFilter = actionFilter) => {
    setLoading(true);
    setError(null);
    const res = await api.getAuditLogs({
      action_type: targetFilter,
      search: targetSearch.trim(),
      page: targetPage,
      page_size: pageSize,
    });
    if (res.data) {
      const rows = res.data.logs || [];
      setLogs(rows);
      setTotalCount(res.data.total_count ?? res.data.count ?? rows.length);
      setHasNext(Boolean(res.data.has_next));
      if (res.data.action_types) {
        setActionTypes(res.data.action_types);
      }
    } else {
      setError(res.error || 'تعذر تحميل سجل التدقيق');
    }
    setLoading(false);
  }, [page, search, actionFilter]);

  useEffect(() => {
    loadLogs(page, search, actionFilter);
  }, [actionFilter, page]);

  useEffect(() => {
    if (isFirstSearchEffect.current) {
      isFirstSearchEffect.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      if (page !== 1) {
        setPage(1);
      } else {
        loadLogs(1, search, actionFilter);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (page !== 1) {
      setPage(1);
    } else {
      loadLogs(1, search, actionFilter);
    }
  };

  const getActionBadge = (actionType: string) => {
    switch (actionType) {
      case 'MANUAL_DISPATCH':
        return {
          icon: <Send className="w-3.5 h-3.5" />,
          badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
        };
      case 'DRIVER_APPROVED':
        return {
          icon: <UserCheck className="w-3.5 h-3.5" />,
          badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        };
      case 'DRIVER_REJECTED':
        return {
          icon: <UserX className="w-3.5 h-3.5" />,
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        };
      case 'DRIVER_DEACTIVATED':
        return {
          icon: <UserX className="w-3.5 h-3.5" />,
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        };
      case 'STORE_APPROVED':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        };
      case 'STORE_REJECTED':
        return {
          icon: <XCircle className="w-3.5 h-3.5" />,
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        };
      case 'CASH_SETTLED':
        return {
          icon: <DollarSign className="w-3.5 h-3.5" />,
          badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
        };
      case 'CASH_APPROVAL_REQUESTED':
        return {
          icon: <AlertTriangle className="w-3.5 h-3.5" />,
          badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        };
      case 'CASH_APPROVED':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        };
      case 'CASH_REJECTED':
        return {
          icon: <XCircle className="w-3.5 h-3.5" />,
          badgeClass: 'bg-red-50 text-red-700 border-red-200',
        };
      case 'SUPERVISOR_CREATED':
      case 'SUPERVISOR_STATUS_TOGGLE':
        return {
          icon: <UserPlus className="w-3.5 h-3.5" />,
          badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
        };
      case 'ZONE_CREATED':
      case 'ZONE_ASSIGNED':
      case 'ZONE_PRICING_UPDATED':
      case 'MAP_SETTINGS_UPDATED':
        return {
          icon: <MapPin className="w-3.5 h-3.5" />,
          badgeClass: 'bg-primary/10 text-primary border-primary/20',
        };
      case 'ZONE_DELETED':
        return {
          icon: <XCircle className="w-3.5 h-3.5" />,
          badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        };
      default:
        return {
          icon: <Layers className="w-3.5 h-3.5" />,
          badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
        };
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-primary flex items-center justify-center text-white shadow-md shadow-primary/20 shrink-0">
            <FileText className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 flex flex-wrap items-center gap-2">
              سجل تدقيق ورقابة العمليات
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                البث الرقابي الحي
              </span>
            </h1>
            <p className="text-sm text-slate-500">
              تتبع فوري ومفصل لكافة الإجراءات المتخذة بواسطة المشرفين ومديري العمليات
            </p>
          </div>
        </div>

        <button
          onClick={() => loadLogs(page, search, actionFilter)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-3 rounded-2xl border border-slate-200">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالهدف، اسم المشرف، أو المعرف..."
              className="w-full pl-4 pr-10 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold shrink-0 transition"
          >
            بحث
          </button>
        </form>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <select
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
            className="w-full sm:w-auto max-w-full min-w-0 flex-1 sm:flex-initial px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="ALL">جميع أنواع الإجراءات</option>
            {actionTypes.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Log Feed */}
      {loading ? (
        <div className="py-20 text-center">
          <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto mb-3" />
          <p className="text-slate-500 text-sm">جاري جلب سجل التدقيق...</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="text-sm font-bold text-rose-700">{error}</p>
          <button
            onClick={() => loadLogs(page, search, actionFilter)}
            className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark transition"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <ShieldAlert className="w-12 h-12 text-slate-400 mx-auto mb-3 opacity-60" />
          <h3 className="text-lg font-bold text-slate-800">لا توجد حركات مسجلة</h3>
          <p className="text-sm text-slate-500 mt-1">
            لم يتم تسجيل أي عمليات تطابق معايير الفلترة الحالية.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {logs.map((log) => {
            const badge = getActionBadge(log.action_type);
            const isExpanded = expandedLogId === log.id;
            const hasDetails = log.details && Object.keys(log.details).length > 0;

            return (
              <div
                key={log.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 transition-all hover:border-slate-300 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-3">
                  <div className="flex flex-col sm:flex-row items-start gap-2 sm:gap-3 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold border ${badge.badgeClass} shrink-0 mt-0.5`}
                    >
                      {badge.icon}
                      <span>{log.action_label}</span>
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">
                          {log.actor_name}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold">
                          {formatRoleAr(log.actor_role)}
                        </span>
                        <span className="text-xs text-slate-400">نفّذ على:</span>
                        <span className="text-xs font-semibold text-slate-800 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200 break-all">
                          {log.target_name || log.target_type || 'نظام'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDateEG(log.created_at)}
                        </span>
                        {log.ip_address && (
                          <span className="flex items-center gap-1 font-mono">
                            <Globe className="w-3 h-3" />
                            {log.ip_address}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {hasDetails && (
                    <button
                      onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                      className="text-xs font-medium text-primary hover:underline flex items-center gap-1 cursor-pointer shrink-0 self-end sm:self-center"
                    >
                      <span>{isExpanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                {/* Collapsible details payload */}
                {isExpanded && hasDetails && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs">
                    <span className="text-slate-400 block mb-1">البيانات التفصيلية للعملية:</span>
                    <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto" dir="ltr">
                      {JSON.stringify(log.details, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}

          {(totalCount > pageSize || page > 1 || hasNext) && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-slate-200 px-4 py-3 text-xs">
              <span className="text-slate-500">
                صفحة <strong className="text-slate-900">{page}</strong> • الإجمالي {totalCount} سجل
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  السابق
                </button>
                <button
                  type="button"
                  disabled={!hasNext || loading}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
                >
                  التالي
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
