import React from 'react';
import { NavLink } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface SidebarNavItem {
  id: string;
  to: string;
  label: string;
  icon: React.ElementType;
  badge?: number;
  badgeColor?: string;
}

interface SidebarProps {
  items: SidebarNavItem[];
  activeId: string | null;
  collapsed: boolean;
  mobileOpen: boolean;
  onSelect: (id: string) => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  items,
  activeId,
  collapsed,
  mobileOpen,
  onSelect,
  onToggleCollapsed,
  onCloseMobile,
}) => {
  return (
    <>
      {mobileOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[90] lg:hidden" onClick={onCloseMobile} />
      )}
      <aside
        className={`flex-shrink-0 h-[100dvh] lg:h-full flex flex-col bg-white border-l border-slate-200 shadow-sm transition-all duration-300 ease-in-out z-[100] fixed top-0 right-0 lg:static ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } w-64 max-w-[85vw] ${mobileOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'}`}
      >
        <div className={`flex items-center border-b border-slate-100 ${collapsed ? 'lg:justify-center p-3' : 'gap-3 px-4 py-4'}`}>
          <div className="w-10 h-10 rounded-xl overflow-hidden shadow-md shadow-primary/20 shrink-0">
            <img src="/nawlny-logo.png" alt="ناولني" className="w-full h-full object-cover" />
          </div>
          <div className={`overflow-hidden flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
            <div className="font-black text-base text-slate-900 tracking-tight whitespace-nowrap">ناولني</div>
            <div className="text-[11px] text-primary font-bold whitespace-nowrap">غرفة العمليات المركزية</div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="إغلاق القائمة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = activeId === item.id;
            const hasBadge = item.badge !== undefined && item.badge > 0;
            return (
              <NavLink
                key={item.id}
                to={item.to}
                onClick={() => onSelect(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center rounded-xl transition-all duration-150 group relative ${
                  collapsed ? 'lg:justify-center lg:p-2.5 gap-3 px-3 py-2.5' : 'gap-3 px-3 py-2.5'
                } ${
                  isActive
                    ? 'bg-primary text-white shadow-md shadow-primary/25'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-700'}`} />
                <span className={`flex-1 text-right text-sm font-semibold truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
                {hasBadge && (
                  <span
                    className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-none ${
                      collapsed ? 'lg:absolute lg:-top-1 lg:-left-1' : ''
                    } ${item.badgeColor || (isActive ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-700')}`}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="hidden lg:block border-t border-slate-100 p-2">
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="w-full flex items-center justify-center gap-2 rounded-xl p-2 text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
            title={collapsed ? 'توسيع القائمة' : 'تصغير القائمة'}
          >
            {collapsed ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            {!collapsed && <span>تصغير القائمة</span>}
          </button>
        </div>
      </aside>
    </>
  );
};
