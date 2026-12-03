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
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { fetchNotificationsForUser, markNotificationRead } from '../../services/settingsService';
import { AppNotification, UserRole } from '../../types/erizq';
import { formatArabicDate, formatRiyadhDateTime, getRiyadhTodayIso, ROLE_LABELS } from '../../utils/finance';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'لوحة التحكم', icon: LayoutDashboard, roles: ['admin', 'branch_manager'] },
  { to: '/reports', label: 'التقارير اليومية', icon: FileText, roles: ['admin', 'branch_manager'] },
  { to: '/submit-report', label: 'إضافة تقرير', icon: FilePlus2, roles: ['admin', 'branch_manager', 'employee'] },
  { to: '/branches', label: 'إدارة الفروع', icon: Building2, roles: ['admin'] },
  { to: '/employees', label: 'إدارة الموظفين', icon: Users, roles: ['admin'] },
  { to: '/monthly-reports', label: 'التقارير الشهرية', icon: CalendarRange, roles: ['admin', 'branch_manager'] },
  { to: '/analytics', label: 'التحليل المالي', icon: BarChart3, roles: ['admin', 'branch_manager'] },
  { to: '/audit-log', label: 'سجل التدقيق', icon: History, roles: ['admin'] },
  { to: '/settings', label: 'الإعدادات', icon: Settings, roles: ['admin'] },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'لوحة التحكم',
  '/reports': 'التقارير اليومية',
  '/submit-report': 'إضافة تقرير يومي',
  '/branches': 'إدارة الفروع',
  '/employees': 'إدارة الموظفين',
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
    navigate('/login', { replace: true });
  };

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[#123D2C] text-white">
      {/* Brand mark */}
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
        <Link to={profile.role === 'employee' ? '/submit-report' : '/dashboard'} className="flex items-center gap-3 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#C5A45A]/50 bg-[#1D5B40] font-mono text-base font-bold text-[#C5A45A]">
            E
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <span className="block truncate text-base font-bold tracking-wider text-white">ERIZQ</span>
              <span className="block truncate text-[11px] text-[#B9CFC5]">تقارير المبيعات اليومية</span>
            </div>
          )}
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="إغلاق القائمة"
            className="rounded-lg p-1.5 text-[#C8DBD2] hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
            className="hidden rounded-lg p-1.5 text-[#C8DBD2] transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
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
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#1D5B40] text-white shadow-xs ring-1 ring-[#C5A45A]/40'
                    : 'text-[#CFE0D8] hover:bg-white/8 hover:text-white'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0 text-[#C5A45A]" />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* User identity footer */}
      <div className="border-t border-white/10 p-3">
        {(!collapsed || isMobile) && (
          <div className="mb-2.5 rounded-lg bg-white/6 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-white">{profile.fullName}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#B9CFC5]">
              {ROLE_LABELS[profile.role]} · {profile.branchName || 'الإدارة العامة'}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title={collapsed && !isMobile ? 'تسجيل الخروج' : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-[#E4EFEA] transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>تسجيل الخروج</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F5F7F5] text-[#1E2923]">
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
          <div className="w-[272px] max-w-[85vw] shadow-2xl">{sidebarContent(true)}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-[#123D2C]/45 backdrop-blur-[1px]"
          />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E2E8E4] bg-white/95 px-4 backdrop-blur-xs lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="فتح القائمة"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8E4] text-[#1E2923] hover:bg-[#F5F7F5] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <nav aria-label="مسار الصفحة" className="flex items-center gap-1.5 text-xs text-[#64746C]">
                <span>ERIZQ</span>
                <span>/</span>
                {isReportDetail ? (
                  <>
                    <Link to="/reports" className="hover:text-[#123D2C]">
                      التقارير اليومية
                    </Link>
                    <span>/</span>
                    <span className="truncate font-medium text-[#123D2C]">{currentTitle}</span>
                  </>
                ) : (
                  <span className="truncate font-medium text-[#123D2C]">{currentTitle}</span>
                )}
              </nav>
              <h1 className="truncate text-base font-bold text-[#1E2923] sm:text-lg">{currentTitle}</h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs text-[#64746C] md:inline">
              {formatArabicDate(getRiyadhTodayIso())} · توقيت الرياض
            </span>

            {/* Notifications popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="الإشعارات"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8E4] bg-white text-[#1E2923] transition-colors hover:bg-[#F5F7F5]"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -left-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC3545] px-1 font-mono text-[10px] font-semibold text-white">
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
                  <div className="absolute left-0 top-12 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E2E8E4] bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-[#E2E8E4] px-4 py-3">
                      <span className="text-xs font-bold text-[#1E2923]">الإشعارات والتنبيهات</span>
                      <span className="text-[11px] text-[#64746C]">{unreadCount} غير مقروء</span>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8E4]">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-[#64746C]">
                          لا توجد إشعارات جديدة حالياً.
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.notificationId}
                            type="button"
                            onClick={() => handleMarkRead(n)}
                            className={`block w-full px-4 py-3 text-right transition-colors hover:bg-[#F5F7F5] ${
                              n.read ? 'opacity-70' : 'bg-[#123D2C]/[0.03]'
                            }`}
                          >
                            <p className="text-xs font-semibold text-[#1E2923]">{n.title}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#64746C]">{n.message}</p>
                            <p className="mt-1 font-mono text-[10px] text-[#64746C]">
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
                className="hidden items-center gap-1.5 rounded-lg bg-[#123D2C] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D5B40] whitespace-nowrap sm:inline-flex"
              >
                <FilePlus2 className="h-4 w-4 shrink-0" />
                <span>إضافة تقرير</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
