import React from 'react';
import {
  Menu,
  Radio,
  RefreshCw,
  LogOut,
  Bell,
  Crown,
  Shield,
  AlertCircle,
  X,
} from 'lucide-react';
import type { User } from '../types';
import { LiveClock } from './LiveClock';
import { formatRoleAr } from '../utils/format';

interface NavbarProps {
  user: User;
  tabTitle: string;
  tabSubtitle?: string;
  isManagerOnlyTab?: boolean;
  wsConnected: boolean;
  onRefresh: () => void;
  isLoading: boolean;
  onLogout: () => void;
  onOpenMobileSidebar: () => void;
  pendingApprovalsCount: number;
  pendingStoreApprovalsCount?: number;
  pendingCashApprovalsCount?: number;
  onNavigateToDrivers?: () => void;
  onNavigateToStoreApplications?: () => void;
  onNavigateToApprovals?: () => void;
  errorNotice?: string | null;
  onDismissError?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  tabTitle,
  tabSubtitle,
  isManagerOnlyTab = false,
  wsConnected,
  onRefresh,
  isLoading,
  onLogout,
  onOpenMobileSidebar,
  pendingApprovalsCount,
  pendingStoreApprovalsCount = 0,
  pendingCashApprovalsCount = 0,
  onNavigateToDrivers,
  onNavigateToStoreApplications,
  onNavigateToApprovals,
  errorNotice,
  onDismissError,
}) => {
  const isOpsManager = user.role === 'OPS_MANAGER' || user.role === 'ADMIN' || user.is_superuser;

  return (
    <header className="bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-4 lg:px-6 py-2.5 sm:py-3 shadow-sm shrink-0 z-30">
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        {/* Right side: Mobile menu + Active Tab Title */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden relative p-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition shrink-0"
            aria-label="فتح القائمة"
          >
            <Menu className="w-5 h-5" />
            {(pendingApprovalsCount + pendingStoreApprovalsCount + (isOpsManager ? pendingCashApprovalsCount : 0)) > 0 && (
              <span className="absolute -top-0.5 -left-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
            )}
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                {tabTitle}
              </h1>
              {isManagerOnlyTab && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold border border-amber-200 shrink-0">
                  خاص بمدير العمليات
                </span>
              )}
            </div>
            {tabSubtitle && (
              <p className="text-xs text-slate-500 hidden sm:block truncate">{tabSubtitle}</p>
            )}
          </div>
        </div>

        {/* Left side: Live status, clock, alerts, refresh, user */}
        <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-3 shrink-0">
          {errorNotice && (
            <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold max-w-xs">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{errorNotice}</span>
              {onDismissError && (
                <button type="button" onClick={onDismissError} className="hover:text-rose-900">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Real Live Centrifugo Connection Badge */}
          <div
            className={`flex items-center gap-1.5 p-2 md:px-2.5 md:py-1.5 rounded-xl border text-xs font-semibold ${
              wsConnected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border-amber-200 text-amber-700'
            }`}
            title={wsConnected ? 'اتصال البث اللحظي نشط' : 'جاري إعادة الاتصال بالبث اللحظي'}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              {wsConnected && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  wsConnected ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
            </span>
            <Radio className="hidden md:block w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">
              {wsConnected ? 'بث مباشر متصل' : 'جاري الاتصال...'}
            </span>
          </div>

          <LiveClock className="hidden lg:flex" />

          {pendingApprovalsCount > 0 && (
            <button
              type="button"
              onClick={onNavigateToDrivers}
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition"
            >
              <Bell className="w-3.5 h-3.5 text-amber-600" />
              <span>{pendingApprovalsCount} كابتن جديد</span>
            </button>
          )}

          {pendingStoreApprovalsCount > 0 && (
            <button
              type="button"
              onClick={onNavigateToStoreApplications}
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 text-xs font-bold transition"
            >
              <Bell className="w-3.5 h-3.5 text-violet-600" />
              <span>{pendingStoreApprovalsCount} متجر جديد</span>
            </button>
          )}

          {isOpsManager && pendingCashApprovalsCount > 0 && (
            <button
              type="button"
              onClick={onNavigateToApprovals}
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold transition"
            >
              <Crown className="w-3.5 h-3.5 text-rose-600" />
              <span>{pendingCashApprovalsCount} اعتمادات كاش</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition border border-slate-200 shadow-sm disabled:opacity-50"
            title="تحديث البيانات"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-primary' : 'text-slate-500'}`} />
            <span className="hidden sm:inline">تحديث</span>
          </button>

          {/* Compact User Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-50 p-1 sm:p-1.5 sm:pr-2.5 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  isOpsManager
                    ? 'bg-amber-50 text-amber-600 border border-amber-200'
                    : 'bg-primary-50 text-primary border border-primary-200'
                }`}
              >
                {isOpsManager ? <Crown className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />}
              </div>
              <div className="text-right hidden sm:block leading-tight">
                <div className="text-xs font-bold text-slate-900 max-w-[110px] truncate">{user.username}</div>
                <div className="text-[10px] font-semibold text-slate-500">{formatRoleAr(user.role)}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition"
              title="تسجيل الخروج"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Error Banner (xl pill is hidden below 1280px) */}
      {errorNotice && (
        <div className="mt-2 flex xl:hidden items-center justify-between gap-2 px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="break-words min-w-0">{errorNotice}</span>
          </div>
          {onDismissError && (
            <button type="button" onClick={onDismissError} className="hover:text-rose-900 shrink-0 p-0.5">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </header>
  );
};
