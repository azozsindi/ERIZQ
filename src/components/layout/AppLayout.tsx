import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BellRing,
  Building2,
  CalendarRange,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  ReceiptText,
  Settings,
  Shield,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BrandLogo } from '../common/BrandLogo';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  FeatureSettings,
  fetchFeatureSettings,
  readLocalFeatureSettings,
  subscribeFeatureSettings,
} from '../../services/featureSettingsService';
import { checkAndNotifyMissingBranchReports } from '../../services/missingReportAlertService';
import {
  markAllNotificationsRead,
  markNotificationRead,
  subscribeToNotificationsForUser,
} from '../../services/settingsService';
import { AppNotification, UserRole } from '../../types/erizq';
import { formatArabicDate, formatRiyadhDateTime, getRiyadhTodayIso, ROLE_LABELS } from '../../utils/finance';
import {
  DeviceNotificationPermission,
  getDeviceNotificationPermission,
  installAudioUnlockListeners,
  isNotificationSoundEnabled,
  playNotificationSound,
  requestDeviceNotificationPermission,
  setNotificationSoundEnabled,
  showDeviceNotification,
} from '../../utils/notificationSound';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'لوحة التحكم', shortLabel: 'الرئيسية', icon: LayoutDashboard, roles: ['admin'] },
  { to: '/reports', label: 'التقارير اليومية', shortLabel: 'التقارير', icon: FileText, roles: ['admin'] },
  { to: '/submit-report', label: 'إضافة تقرير', shortLabel: 'تقرير جديد', icon: FilePlus2, roles: ['admin'] },
  { to: '/branches', label: 'الفروع', shortLabel: 'الفروع', icon: Building2, roles: ['admin'] },
  { to: '/monthly-reports', label: 'التقارير الشهرية', shortLabel: 'الشهري', icon: CalendarRange, roles: ['admin'] },
  { to: '/analytics', label: 'التحليل المالي', shortLabel: 'التحليل', icon: BarChart3, roles: ['admin'] },
  { to: '/audit-log', label: 'سجل التدقيق', shortLabel: 'التدقيق', icon: History, roles: ['admin'] },
  { to: '/settings', label: 'الإعدادات', shortLabel: 'الإعدادات', icon: Settings, roles: ['admin'] },
];

const BRANCH_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'بوابة الفرع', shortLabel: 'الرئيسية', icon: Home, roles: ['branch', 'employee'] },
  { to: '/submit-report', label: 'إرسال تقرير', shortLabel: 'إرسال تقرير', icon: FilePlus2, roles: ['branch', 'employee'] },
  { to: '/reports', label: 'سجل التقارير', shortLabel: 'السجل', icon: FileText, roles: ['branch', 'employee'] },
  { to: '/monthly-reports', label: 'الملخص الشهري', shortLabel: 'الشهري', icon: CalendarRange, roles: ['branch'] },
];

const VAT_NAV_ITEM: NavItem = {
  to: '/vat-report',
  label: 'تقرير الضريبة VAT',
  shortLabel: 'الضريبة',
  icon: ReceiptText,
  roles: ['admin'],
};

const ADMIN_ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'لوحة التحكم التنفيذية',
  '/reports': 'التقارير اليومية',
  '/submit-report': 'إضافة تقرير يومي',
  '/branches': 'الفروع',
  '/monthly-reports': 'التقارير الشهرية',
  '/vat-report': 'تقرير ضريبة القيمة المضافة (VAT)',
  '/analytics': 'التحليل المالي',
  '/audit-log': 'سجل التدقيق',
  '/settings': 'الإعدادات',
};

const BRANCH_ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'بوابة الفرع',
  '/reports': 'سجل تقارير الفرع',
  '/submit-report': 'إرسال تقرير المبيعات اليومي',
  '/monthly-reports': 'الملخص الشهري للفرع',
  '/analytics': 'تحليل مبيعات الفرع',
};

export function AppLayout() {
  const { profile, assignedBranch, logout } = useAuth();
  const { notify } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isNotificationSoundEnabled());
  const [devicePermission, setDevicePermission] = useState<DeviceNotificationPermission>(() =>
    getDeviceNotificationPermission(),
  );
  const [bellRinging, setBellRinging] = useState(false);
  const [featureSettings, setFeatureSettings] = useState<FeatureSettings>(() =>
    readLocalFeatureSettings(),
  );

  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const hasInitialSnapshotRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const featureSettingsRef = useRef(featureSettings);

  useEffect(() => {
    featureSettingsRef.current = featureSettings;
  }, [featureSettings]);

  useEffect(() => {
    const unsub = subscribeFeatureSettings((next) => setFeatureSettings(next));
    if (profile?.role === 'admin') {
      fetchFeatureSettings(profile)
        .then((loaded) => setFeatureSettings(loaded))
        .catch(() => {});
    }
    return unsub;
  }, [profile?.uid, profile?.role]);

  // Admin-only daily missing branch report check (default 07:00 AM Riyadh time).
  // Branches NEVER execute this check, and alerts are written exclusively to recipientId: 'admins'.
  useEffect(() => {
    if (!profile || profile.role !== 'admin') return;
    if (!featureSettings.dailyMissingAlertEnabled) return;

    const runCheck = () => {
      void checkAndNotifyMissingBranchReports(profile, featureSettingsRef.current).catch(() => {});
    };

    // Check shortly after mount so live onSnapshot listener is already attached to play chime + toast
    const initialTimer = window.setTimeout(runCheck, 1800);
    // Re-check clock once per minute (zero Firestore reads before scheduled hour or after today's check)
    const intervalId = window.setInterval(runCheck, 60 * 1000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [
    profile?.uid,
    profile?.role,
    featureSettings.dailyMissingAlertEnabled,
    featureSettings.dailyMissingAlertHour,
    featureSettings.dailyMissingAlertTarget,
  ]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    installAudioUnlockListeners();
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profile) return;
    hasInitialSnapshotRef.current = false;
    seenNotifIdsRef.current = new Set();

    const unsubscribe = subscribeToNotificationsForUser(profile, (list) => {
      setNotifications(list);

      if (!hasInitialSnapshotRef.current) {
        hasInitialSnapshotRef.current = true;
        list.forEach((n) => seenNotifIdsRef.current.add(n.notificationId));
        return;
      }

      const newlyArrived = list.filter(
        (n) => !seenNotifIdsRef.current.has(n.notificationId) && !n.read,
      );
      list.forEach((n) => seenNotifIdsRef.current.add(n.notificationId));

      if (newlyArrived.length > 0) {
        const latest = newlyArrived[0];
        if (soundEnabledRef.current) {
          void playNotificationSound(latest.type);
        }
        setBellRinging(true);
        setTimeout(() => setBellRinging(false), 2400);

        notify(
          latest.type === 'amendment' || latest.type === 'missing' ? 'warning' : 'info',
          latest.title,
          latest.message,
        );

        void showDeviceNotification(
          latest.title,
          latest.message,
          latest.link,
          latest.notificationId,
        );
      }
    });

    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, profile?.role]);

  if (!profile) return null;

  const isAdmin = profile.role === 'admin';
  const unreadCount = notifications.filter((n) => !n.read).length;

  const baseRoute = `/${location.pathname.split('/')[1] || 'dashboard'}`;
  const isReportDetail = location.pathname.startsWith('/reports/') && location.pathname !== '/reports';

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      void playNotificationSound('report');
      notify('success', 'تم تفعيل صوت الإشعارات والتنبيهات');
    } else {
      notify('info', 'تم كتم صوت الإشعارات');
    }
  };

  const handleTestSound = () => {
    void playNotificationSound('report');
  };

  const handleEnableDeviceNotifications = async () => {
    const perm = await requestDeviceNotificationPermission();
    setDevicePermission(perm);
    if (perm === 'granted') {
      void playNotificationSound('system');
      notify('success', 'تم تفعيل إشعارات الجهاز بنجاح');
      void showDeviceNotification(
        'إشعارات عماد رزق مفعّلة',
        'ستصلك تنبيهات فورية مع الصوت عند وصول أي تقرير أو تنبيه من الفروع.',
        '/dashboard',
        'erizq-test-notif',
      );
    } else if (perm === 'denied') {
      notify('warning', 'إشعارات الجهاز محظورة من المتصفح', 'يمكنك تفعيلها من إعدادات الموقع في المتصفح، بينما يستمر الصوت داخل التطبيق.');
    }
  };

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

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead(notifications);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate(isAdmin ? '/login' : '/branch', { replace: true });
  };

  const renderNotificationsControl = (buttonClass: string) => (
    <div className="relative">
      <button
        type="button"
        onClick={() => setNotifOpen((o) => !o)}
        aria-label="الإشعارات"
        className={buttonClass}
      >
        {bellRinging ? (
          <BellRing className="h-[18px] w-[18px] text-[#8F7748] animate-bounce" />
        ) : (
          <Bell className="h-[18px] w-[18px]" />
        )}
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
          <div className="absolute left-0 top-12 z-40 w-[340px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#E6E3DC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E6E3DC] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#161513]">الإشعارات والتنبيهات</span>
                <span className="text-[11px] text-[#6E6A63]">· {unreadCount} غير مقروء</span>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8F7748] hover:underline whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>قراءة الكل</span>
                </button>
              )}
            </div>

            {/* Sound & Device Alert Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E3DC] bg-[#FAF8F4] px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleSound}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    soundEnabled
                      ? 'border-[#DFD8CA] bg-white text-[#111111]'
                      : 'border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#8F7748]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-[#6E6A63]" />
                  )}
                  <span>{soundEnabled ? 'الصوت مفعّل' : 'الصوت مكتوم'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestSound}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#6E6A63] hover:bg-white hover:text-[#111111] whitespace-nowrap"
                >
                  تجربة الصوت
                </button>
              </div>

              {devicePermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleEnableDeviceNotifications()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#111111] px-2.5 py-1 text-[11px] font-semibold text-[#EAE6DF] hover:bg-[#262421] whitespace-nowrap"
                >
                  <BellRing className="h-3 w-3 text-[#C6B697]" />
                  <span>إشعارات الجهاز</span>
                </button>
              )}
              {devicePermission === 'granted' && (
                <span className="text-[10px] font-medium text-[#15803D]">إشعارات الجهاز مفعّلة</span>
              )}
            </div>

            <div className="max-h-80 divide-y divide-[#E6E3DC] overflow-y-auto">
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
                      n.read ? 'opacity-70' : 'bg-[#FAF7F0]'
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
  );

  // ==================== 1. BRANCH PORTAL SHELL (LIGHT TOP-NAV WORKSPACE) ====================
  if (!isAdmin) {
    const branchNav = BRANCH_NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
    const branchTitle = profile.branchName || assignedBranch?.branchName || 'فرع عماد رزق';
    const branchPageTitle = isReportDetail
      ? 'تفاصيل التقرير المالي'
      : BRANCH_ROUTE_TITLES[baseRoute] || 'بوابة الفرع';

    return (
      <div className="flex min-h-screen flex-col bg-[#F6F5F2] text-[#161513]">
        {/* Light Warm-Editorial Top Header — No Dark Sidebar */}
        <header className="no-print sticky top-0 z-30 border-b border-[#DFD8CA] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            {/* Branch Identity */}
            <Link to="/dashboard" className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#111111] p-1.5">
                <BrandLogo compact className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-wide text-[#8F7748]">بوابة الفروع</p>
                <p className="truncate text-sm font-bold text-[#161513] sm:text-base">{branchTitle}</p>
              </div>
            </Link>

            {/* Desktop Horizontal Navigation Tabs */}
            <nav aria-label="تنقل الفرع" className="hidden items-center gap-1 md:flex">
              {branchNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#FAF7F0] text-[#161513] ring-1 ring-[#DFD8CA]'
                          : 'text-[#6E6A63] hover:bg-[#F6F5F2] hover:text-[#161513]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#8F7748]' : 'text-[#8E887E]'}`} />
                        <span>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            {/* Right-end Utility & Quick Submit */}
            <div className="flex shrink-0 items-center gap-2">
              {location.pathname !== '/submit-report' && (
                <Link
                  to="/submit-report"
                  className="hidden min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#8F7748] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7A643B] whitespace-nowrap sm:inline-flex"
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  <span>تقرير اليوم</span>
                </Link>
              )}

              <PWAInstallButton variant="header" />

              {renderNotificationsControl(
                'relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DFD8CA] bg-white text-[#161513] transition-colors hover:bg-[#FAF7F0]',
              )}

              <button
                type="button"
                onClick={handleLogout}
                title="تسجيل الخروج"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#DFD8CA] bg-white px-2.5 text-xs font-medium text-[#5A564F] transition-colors hover:bg-[#FAF7F0] hover:text-[#161513] sm:px-3 whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 shrink-0 text-[#8F7748]" />
                <span className="hidden sm:inline">خروج</span>
              </button>
            </div>
          </div>
        </header>

        {/* Subtle Sub-header for inner branch pages */}
        {baseRoute !== '/dashboard' && (
          <div className="no-print border-b border-[#ECE7DD] bg-[#FAF8F4]">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
              <div className="flex items-center gap-2 text-[#6E6A63]">
                <Link to="/dashboard" className="font-medium text-[#8F7748] hover:underline">
                  {branchTitle}
                </Link>
                <span>/</span>
                <span className="font-semibold text-[#161513]">{branchPageTitle}</span>
              </div>
              <span className="hidden text-[#6E6A63] sm:inline">
                {formatArabicDate(getRiyadhTodayIso())}
              </span>
            </div>
          </div>
        )}

        {/* Branch Main Content Viewport */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-7 sm:pb-24 md:pb-10 lg:px-8">
          <Outlet />
        </main>

        {/* Light Warm Bottom Tab Bar on Mobile */}
        <nav
          aria-label="تنقل بوابة الفرع"
          className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#DFD8CA] bg-white/95 backdrop-blur-md pb-safe md:hidden"
        >
          <div className={`grid h-16 items-center ${branchNav.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
            {branchNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex h-full flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold transition-colors ${
                      isActive ? 'text-[#8F7748]' : 'text-[#7C776E]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={`flex h-7 w-11 items-center justify-center rounded-lg transition-colors ${
                          isActive ? 'bg-[#FAF7F0] text-[#8F7748]' : ''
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
          </div>
        </nav>
      </div>
    );
  }

  // ==================== 2. ADMIN EXECUTIVE CONSOLE SHELL (OBSIDIAN SIDEBAR) ====================
  const adminMobilePrimaryTabs = ADMIN_NAV_ITEMS.filter((i) =>
    ['/dashboard', '/reports', '/submit-report', '/branches'].includes(i.to),
  );
  const adminCurrentTitle = isReportDetail
    ? 'تفاصيل التقرير المالي'
    : ADMIN_ROUTE_TITLES[baseRoute] || 'لوحة التحكم التنفيذية';

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[#111111] text-[#EAE6DF]">
      {/* Brand mark & Executive Console Identity */}
      <div className="flex min-h-[76px] items-center justify-between border-b border-white/10 px-4 py-3">
        <Link to="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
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

      {/* Executive Mode Label */}
      {(!collapsed || isMobile) && (
        <div className="border-b border-white/10 px-4 py-2.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-[#C6B697]">
            <Shield className="h-3.5 w-3.5 shrink-0" />
            <span>الإدارة العامة · جميع الفروع</span>
          </div>
        </div>
      )}

      {/* Full Admin Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {(featureSettings.vatEnabled
          ? [
              ...ADMIN_NAV_ITEMS.slice(0, 5),
              VAT_NAV_ITEM,
              ...ADMIN_NAV_ITEMS.slice(5),
            ]
          : ADMIN_NAV_ITEMS
        ).map((item) => {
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

      {/* Admin Identity Footer */}
      <div className="space-y-2 border-t border-white/10 p-3 pb-safe">
        {(!collapsed || isMobile) && (
          <div className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-[#EAE6DF]">{profile.fullName}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#A8A298]">
              {ROLE_LABELS[profile.role]} · الإدارة العامة
            </p>
          </div>
        )}
        <PWAInstallButton variant="sidebar" collapsed={collapsed && !isMobile} />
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
      {/* Desktop Obsidian Sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile Admin Navigation Drawer */}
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
        {/* Top Bar — Executive Console */}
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
                <span className="font-medium text-[#8F7748]">الإدارة العامة</span>
                <span>/</span>
                {isReportDetail ? (
                  <>
                    <Link to="/reports" className="hover:text-[#111111]">
                      التقارير اليومية
                    </Link>
                    <span>/</span>
                    <span className="truncate font-medium text-[#111111]">{adminCurrentTitle}</span>
                  </>
                ) : (
                  <span className="truncate font-medium text-[#111111]">{adminCurrentTitle}</span>
                )}
              </nav>
              <h1 className="truncate text-sm font-bold text-[#161513] sm:text-base lg:text-lg">
                {adminCurrentTitle}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden text-xs text-[#6E6A63] md:inline">
              {formatArabicDate(getRiyadhTodayIso())}
            </span>

            {renderNotificationsControl(
              'relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E6E3DC] bg-white text-[#161513] transition-colors hover:bg-[#F6F5F2] lg:h-10 lg:w-10',
            )}

            {location.pathname !== '/submit-report' && (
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

        {/* Page Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3.5 py-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Fixed Dark Bottom Tab Bar (Admin Executive) */}
      <nav
        aria-label="التنقل السريع للإدارة"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#111111]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {adminMobilePrimaryTabs.map((item) => {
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
        </div>
      </nav>
    </div>
  );
}
