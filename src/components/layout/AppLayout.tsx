import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';
import { fetchNotificationsForUser, markNotificationRead } from '../../services/settingsService';
import { AppNotification, UserRole } from '../../types/erizq';
import { formatArabicDate, formatRiyadhDateTime, getRiyadhTodayIso, ROLE_LABELS } from '../../utils/finance';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'لوحة التحكم', shortLabel: 'الرئيسية', icon: LayoutDashboard, roles: ['admin', 'branch'] },
  { to: '/reports', label: 'التقارير اليومية', shortLabel: 'التقارير', icon: FileText, roles: ['admin', 'branch'] },
  { to: '/submit-report', label: 'إضافة تقرير', shortLabel: 'تقرير جديد', icon: FilePlus2, roles: ['admin', 'branch', 'employee'] },
  { to: '/branches', label: 'الفروع وحساباتها', shortLabel: 'الفروع', icon: Building2, roles: ['admin'] },
  { to: '/employees', label: 'حسابات الفروع', shortLabel: 'الحسابات', icon: Users, roles: ['admin'] },
  { to: '/monthly-reports', label: 'التقارير الشهرية', shortLabel: 'الشهري', icon: CalendarRange, roles: ['admin', 'branch'] },
  { to: '/analytics', label: 'التحليل المالي', shortLabel: 'التحليل', icon: BarChart3, roles: ['admin', 'branch'] },
  { to: '/audit-log', label: 'سجل التدقيق', shortLabel: 'التدقيق', icon: History, roles: ['admin'] },
  { to: '/settings', label: 'الإعدادات', shortLabel: 'الإعدادات', icon: Settings, roles: ['admin'] },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'لوحة التحكم',
  '/reports': 'التقارير اليومية',
  '/submit-report': 'إضافة تقرير يومي',
  '/branches': 'الفروع وحساباتها',
  '/employees': 'حسابات الفروع',
  '/monthly-reports': 'التقارير الشهرية',
  '/analytics': 'التحليل المالي',
  '/audit-log': 'سجل التدقيق',
  '/settings': 'الإعدادات',
};

export function AppLayout() {
  const { profile, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    fetchNotificationsForUser(profile).then((list) => {
      if (active) setNotifications(list);
    });
    return () => {
      active = false;
    };
  }, [profile, location.pathname]);

  if (!profile) return null;

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
  const unreadCount = notifications.filter((n) => !n.read).length;

  // Primary mobile bottom tabs (thumb-zone)
  const mobilePrimaryTabs: NavItem[] =
    profile.role === 'admin'
      ? allowedNav.filter((i) => ['/dashboard', '/reports', '/submit-report', '/branches'].includes(i.to))
      : profile.role === 'branch'
        ? allowedNav.filter((i) => ['/dashboard', '/submit-report', '/reports', '/monthly-reports'].includes(i.to))
        : allowedNav;

  const baseRoute = `/${location.pathname.split('/')[1] || 'dashboard'}`;
  const isReportDetail = location.pathname.startsWith('/reports/') && location.pathname !== '/reports';
  const currentTitle = isReportDetail ? 'تفاصيل التقرير المالي' : ROUTE_TITLES[baseRoute] || 'لوحة التحكم';

  const handleMarkRead = async (item: AppNotification) => {
    if (!item.read) {
      try {
        await markNotificationRead(item.notificationId);
        setNotifications((prev) =>
          prev.map((n) => (n.notificationId === item.notificationId ? { ...n, read: true } : n)),
        );
      } catch {
        // ignore
      }
    }
    setNotifOpen(false);
    if (item.link) navigate(item.link);
  };

  const handleLogout = async () => {
    await logout();
    navigate(profile.role === 'admin' ? '/login' : '/branch', { replace: true });
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[#111111] text-[#EAE6DF]">
      {/* Brand mark */}
      <div className="flex min-h-[72px] items-center justify-between border-b border-white/10 px-4 py-3">
        <Link
          to={profile.role === 'employee' ? '/submit-report' : '/dashboard'}
          className="flex items-center gap-2.5 overflow-hidden"
        >
          <BrandLogo
            compact={collapsed && !isMobile}
            className={collapsed && !isMobile ? 'h-9 w-9' : 'h-12 w-auto'}
          />
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="إغلاق القائمة"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#CFC9BE] hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#CFC9BE] transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
          >
            {collapsed ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        )}
      </div>

      {/* Role-aware navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {allowedNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={collapsed && !isMobile ? item.label : undefined}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#262421] text-[#EAE6DF] ring-1 ring-[#C6B697]/35'
                    : 'text-[#BDB7AC] hover:bg-white/6 hover:text-[#EAE6DF]'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0 text-[#C6B697]" />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* User identity footer */}
      <div className="border-t border-white/10 p-3 pb-safe">
        {(!collapsed || isMobile) && (
          <div className="mb-2.5 rounded-xl bg-white/5 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-[#EAE6DF]">{profile.fullName}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#A8A298]">
              {ROLE_LABELS[profile.role]} · {profile.branchName || 'الإدارة العامة'}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title={collapsed && !isMobile ? 'تسجيل الخروج' : undefined}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-medium text-[#EAE6DF] transition-colors hover:bg-white/10"
        >
          <LogOut className="h-4 w-4 shrink-0 text-[#C6B697]" />
          {(!collapsed || isMobile) && <span>تسجيل الخروج</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F5F2] text-[#161513]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[280px] max-w-[85vw] shadow-2xl">{sidebarContent(true)}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/55 backdrop-blur-[2px]"
          />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar — 56px compact on mobile, 64px on desktop */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#E6E3DC] bg-white/95 px-3 backdrop-blur-md sm:px-5 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="فتح القائمة"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6E3DC] bg-[#111111] text-[#EAE6DF] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <nav aria-label="مسار الصفحة" className="hidden items-center gap-1.5 text-xs text-[#6E6A63] sm:flex">
                <span>عماد رزق</span>
                <span>/</span>
                {isReportDetail ? (
                  <>
                    <Link to="/reports" className="hover:text-[#111111]">
                      التقارير اليومية
                    </Link>
                    <span>/</span>
                    <span className="truncate font-medium text-[#111111]">{currentTitle}</span>
                  </>
                ) : (
                  <span className="truncate font-medium text-[#111111]">{currentTitle}</span>
                )}
              </nav>
              <h1 className="truncate text-sm font-bold text-[#161513] sm:text-base lg:text-lg">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden text-xs text-[#6E6A63] md:inline">
              {formatArabicDate(getRiyadhTodayIso())} · توقيت الرياض
            </span>

            {/* Notifications popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="الإشعارات"
                className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E6E3DC] bg-white text-[#161513] transition-colors hover:bg-[#F6F5F2] lg:h-10 lg:w-10"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -left-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B91C1C] px-1 font-mono text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <button
                    type="button"
                    aria-label="إغلاق الإشعارات"
                    onClick={() => setNotifOpen(false)}
                    className="fixed inset-0 z-30 cursor-default"
                  />
                  <div className="absolute left-0 top-12 z-40 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#E6E3DC] bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-[#E6E3DC] px-4 py-3">
                      <span className="text-xs font-bold text-[#161513]">الإشعارات والتنبيهات</span>
                      <span className="text-[11px] text-[#6E6A63]">{unreadCount} غير مقروء</span>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E6E3DC]">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-[#6E6A63]">
                          لا توجد إشعارات جديدة حالياً.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.notificationId}
                            type="button"
                            onClick={() => handleMarkRead(n)}
                            className={`block w-full px-4 py-3 text-right transition-colors hover:bg-[#F6F5F2] ${
                              n.read ? 'opacity-70' : 'bg-[#111111]/[0.03]'
                            }`}
                          >
                            <p className="text-xs font-semibold text-[#161513]">{n.title}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#6E6A63]">{n.message}</p>
                            <p className="mt-1 font-mono text-[10px] text-[#6E6A63]">
                              {formatRiyadhDateTime(n.createdAt)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {profile.role !== 'employee' && location.pathname !== '/submit-report' && (
              <Link
                to="/submit-report"
                className="hidden items-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2.5 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] whitespace-nowrap sm:inline-flex"
              >
                <FilePlus2 className="h-4 w-4 shrink-0 text-[#C6B697]" />
                <span>إضافة تقرير</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Content — bottom padding reserves space for mobile tab bar */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3.5 py-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (Thumb-Zone Navigation) */}
      {mobilePrimaryTabs.length > 1 && (
        <nav
          aria-label="التنقل السريع"
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#111111]/95 backdrop-blur-md pb-safe lg:hidden"
        >
          <div
            className={`grid h-16 items-center ${
              profile.role === 'admin' ? 'grid-cols-5' : 'grid-cols-4'
            }`}
          >
            {mobilePrimaryTabs.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex h-full flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors ${
                      isActive ? 'text-[#EAE6DF]' : 'text-[#9A948A]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`flex h-7 w-10 items-center justify-center rounded-lg transition-colors ${
                          isActive ? 'bg-[#262421] text-[#C6B697]' : ''
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <span className="truncate">{item.shortLabel}</span>
                    </>
                  )}
                </NavLink>
              );
            })}

            {profile.role === 'admin' && (
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex h-full flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium text-[#9A948A] transition-colors active:text-[#EAE6DF]"
              >
                <span className="flex h-7 w-10 items-center justify-center rounded-lg">
                  <MoreHorizontal className="h-[18px] w-[18px]" />
                </span>
                <span>المزيد</span>
              </button>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
