import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BellRing,
  BriefcaseBusiness,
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
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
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
import { formatArabicDate, formatRiyadhDateTime, getRiyadhTodayIso, getRoleLabel } from '../../utils/finance';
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
  labelAr: string;
  labelEn: string;
  shortAr: string;
  shortEn: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', shortAr: 'الرئيسية', shortEn: 'Home', icon: LayoutDashboard, roles: ['admin'] },
  { to: '/reports', labelAr: 'التقارير اليومية', labelEn: 'Daily Reports', shortAr: 'التقارير', shortEn: 'Reports', icon: FileText, roles: ['admin'] },
  { to: '/submit-report', labelAr: 'إضافة تقرير', labelEn: 'Add Report', shortAr: 'تقرير جديد', shortEn: 'New', icon: FilePlus2, roles: ['admin'] },
  { to: '/branches', labelAr: 'الفروع', labelEn: 'Branches', shortAr: 'الفروع', shortEn: 'Branches', icon: Building2, roles: ['admin'] },
  { to: '/monthly-reports', labelAr: 'التقارير الشهرية', labelEn: 'Monthly Reports', shortAr: 'الشهري', shortEn: 'Monthly', icon: CalendarRange, roles: ['admin'] },
  { to: '/analytics', labelAr: 'التحليل المالي', labelEn: 'Financial Analysis', shortAr: 'التحليل', shortEn: 'Analytics', icon: BarChart3, roles: ['admin'] },
  { to: '/audit-log', labelAr: 'سجل التدقيق', labelEn: 'Audit Log', shortAr: 'التدقيق', shortEn: 'Audit', icon: History, roles: ['admin'] },
  { to: '/settings', labelAr: 'الإعدادات', labelEn: 'Settings', shortAr: 'الإعدادات', shortEn: 'Settings', icon: Settings, roles: ['admin'] },
];

const BRANCH_NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', labelAr: 'بوابة الفرع', labelEn: 'Branch Portal', shortAr: 'الرئيسية', shortEn: 'Home', icon: Home, roles: ['branch', 'employee'] },
  { to: '/submit-report', labelAr: 'إرسال تقرير', labelEn: 'Submit Report', shortAr: 'إرسال تقرير', shortEn: 'Submit', icon: FilePlus2, roles: ['branch', 'employee'] },
  { to: '/reports', labelAr: 'سجل التقارير', labelEn: 'Reports Log', shortAr: 'السجل', shortEn: 'Log', icon: FileText, roles: ['branch', 'employee'] },
  { to: '/monthly-reports', labelAr: 'الملخص الشهري', labelEn: 'Monthly Summary', shortAr: 'الشهري', shortEn: 'Monthly', icon: CalendarRange, roles: ['branch'] },
];

const VAT_NAV_ITEM: NavItem = {
  to: '/vat-report',
  labelAr: 'تقرير الضريبة VAT',
  labelEn: 'VAT 15% Report',
  shortAr: 'الضريبة',
  shortEn: 'VAT',
  icon: ReceiptText,
  roles: ['admin'],
};

const ANALYST_NAV_ITEM: NavItem = {
  to: '/report-analyst',
  labelAr: 'موظف تحليل التقارير',
  labelEn: 'Report Analyst',
  shortAr: 'المحلل',
  shortEn: 'Analyst',
  icon: BriefcaseBusiness,
  roles: ['admin'],
};

const ADMIN_ROUTE_TITLES: Record<string, { ar: string; en: string }> = {
  '/dashboard': { ar: 'لوحة التحكم التنفيذية', en: 'Executive Dashboard' },
  '/reports': { ar: 'التقارير اليومية', en: 'Daily Reports' },
  '/submit-report': { ar: 'إضافة تقرير يومي', en: 'Add Daily Report' },
  '/branches': { ar: 'الفروع', en: 'Branches' },
  '/monthly-reports': { ar: 'التقارير الشهرية', en: 'Monthly Reports' },
  '/vat-report': { ar: 'تقرير ضريبة القيمة المضافة (VAT)', en: 'VAT 15% Report' },
  '/analytics': { ar: 'التحليل المالي', en: 'Financial Analysis' },
  '/report-analyst': { ar: 'موظف تحليل التقارير', en: 'Report Analyst' },
  '/audit-log': { ar: 'سجل التدقيق', en: 'Audit Log' },
  '/settings': { ar: 'الإعدادات', en: 'Settings' },
};

const BRANCH_ROUTE_TITLES: Record<string, { ar: string; en: string }> = {
  '/dashboard': { ar: 'بوابة الفرع', en: 'Branch Portal' },
  '/reports': { ar: 'سجل تقارير الفرع', en: 'Branch Reports Log' },
  '/submit-report': { ar: 'إرسال تقرير المبيعات اليومي', en: 'Submit Daily Sales Report' },
  '/monthly-reports': { ar: 'الملخص الشهري للفرع', en: 'Branch Monthly Summary' },
  '/analytics': { ar: 'تحليل مبيعات الفرع', en: 'Branch Sales Analytics' },
};

export function AppLayout() {
  const { profile, assignedBranch, logout } = useAuth();
  const { lang, isAr, bi } = useLanguage();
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

  useEffect(() => {
    if (!profile || profile.role !== 'admin') return;
    if (!featureSettings.dailyMissingAlertEnabled) return;

    const runCheck = () => {
      void checkAndNotifyMissingBranchReports(profile, featureSettingsRef.current).catch(() => {});
    };

    const initialTimer = window.setTimeout(runCheck, 1800);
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
      notify('success', bi('تم تفعيل صوت الإشعارات والتنبيهات', 'Notification sounds enabled'));
    } else {
      notify('info', bi('تم كتم صوت الإشعارات', 'Notification sounds muted'));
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
      notify('success', bi('تم تفعيل إشعارات الجهاز بنجاح', 'Device notifications enabled'));
      void showDeviceNotification(
        bi('إشعارات عماد رزق مفعّلة', 'EMAD RIZQ Notifications Active'),
        bi(
          'ستصلك تنبيهات فورية مع الصوت عند وصول أي تقرير أو تنبيه من الفروع.',
          'You will receive instant alerts with sound whenever a branch submits a report or alert.',
        ),
        '/dashboard',
        'erizq-test-notif',
      );
    } else if (perm === 'denied') {
      notify(
        'warning',
        bi('إشعارات الجهاز محظورة من المتصفح', 'Device notifications blocked by browser'),
        bi(
          'يمكنك تفعيلها من إعدادات الموقع في المتصفح، بينما يستمر الصوت داخل التطبيق.',
          'You can enable them in your browser site settings; in-app sounds will continue to work.',
        ),
      );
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
        aria-label={bi('الإشعارات', 'Notifications')}
        className={buttonClass}
      >
        {bellRinging ? (
          <BellRing className="h-[18px] w-[18px] text-[#8F7748] animate-bounce" />
        ) : (
          <Bell className="h-[18px] w-[18px]" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B91C1C] px-1 font-mono text-[10px] font-semibold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {notifOpen && (
        <>
          <button
            type="button"
            aria-label={bi('إغلاق الإشعارات', 'Close notifications')}
            onClick={() => setNotifOpen(false)}
            className="fixed inset-0 z-30 cursor-default"
          />
          <div className="absolute end-0 top-12 z-40 w-[340px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#E6E3DC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E6E3DC] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#161513]">
                  {bi('الإشعارات والتنبيهات', 'Notifications & Alerts')}
                </span>
                <span className="text-[11px] text-[#6E6A63]">
                  · {unreadCount} {bi('غير مقروء', 'unread')}
                </span>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8F7748] hover:underline whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{bi('قراءة الكل', 'Mark all read')}</span>
                </button>
              )}
            </div>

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
                  <span>
                    {soundEnabled
                      ? bi('الصوت مفعّل', 'Sound On')
                      : bi('الصوت مكتوم', 'Muted')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleTestSound}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-[#6E6A63] hover:bg-white hover:text-[#111111] whitespace-nowrap"
                >
                  {bi('تجربة الصوت', 'Test Sound')}
                </button>
              </div>

              {devicePermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleEnableDeviceNotifications()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#111111] px-2.5 py-1 text-[11px] font-semibold text-[#EAE6DF] hover:bg-[#262421] whitespace-nowrap"
                >
                  <BellRing className="h-3 w-3 text-[#C6B697]" />
                  <span>{bi('إشعارات الجهاز', 'Device Alerts')}</span>
                </button>
              )}
              {devicePermission === 'granted' && (
                <span className="text-[10px] font-medium text-[#15803D]">
                  {bi('إشعارات الجهاز مفعّلة', 'Device Alerts On')}
                </span>
              )}
            </div>

            <div className="max-h-80 divide-y divide-[#E6E3DC] overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[#6E6A63]">
                  {bi('لا توجد إشعارات جديدة حالياً.', 'No new notifications right now.')}
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.notificationId}
                    type="button"
                    onClick={() => handleMarkRead(n)}
                    className={`block w-full px-4 py-3 text-start transition-colors hover:bg-[#F6F5F2] ${
                      n.read ? 'opacity-70' : 'bg-[#FAF7F0]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#161513]">{n.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#6E6A63]">{n.message}</p>
                    <p className="mt-1 font-mono text-[10px] text-[#6E6A63]">
                      {formatRiyadhDateTime(n.createdAt, lang)}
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

  // ==================== 1. BRANCH PORTAL SHELL ====================
  if (!isAdmin) {
    const branchNav = BRANCH_NAV_ITEMS.filter((item) => item.roles.includes(profile.role));
    const branchTitle = profile.branchName || assignedBranch?.branchName || bi('فرع عماد رزق', 'EMAD RIZQ Branch');
    const branchRouteTitle = BRANCH_ROUTE_TITLES[baseRoute];
    const branchPageTitle = isReportDetail
      ? bi('تفاصيل التقرير المالي', 'Financial Report Details')
      : branchRouteTitle
        ? branchRouteTitle[lang]
        : bi('بوابة الفرع', 'Branch Portal');

    return (
      <div className="flex min-h-screen flex-col bg-[#F6F5F2] text-[#161513]">
        <header className="no-print sticky top-0 z-30 border-b border-[#DFD8CA] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <Link to="/dashboard" className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#111111] p-1.5">
                <BrandLogo compact className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-wide text-[#8F7748]">
                  {bi('بوابة الفروع', 'Branch Portal')}
                </p>
                <p className="truncate text-sm font-bold text-[#161513] sm:text-base">{branchTitle}</p>
              </div>
            </Link>

            <nav aria-label={bi('تنقل الفرع', 'Branch navigation')} className="hidden items-center gap-1 md:flex">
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
                        <span>{isAr ? item.labelAr : item.labelEn}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              {location.pathname !== '/submit-report' && (
                <Link
                  to="/submit-report"
                  className="hidden min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#8F7748] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7A643B] whitespace-nowrap sm:inline-flex"
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  <span>{bi('تقرير اليوم', "Today's Report")}</span>
                </Link>
              )}

              <LanguageSwitcher variant="header" />

              <PWAInstallButton variant="header" />

              {renderNotificationsControl(
                'relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DFD8CA] bg-white text-[#161513] transition-colors hover:bg-[#FAF7F0]',
              )}

              <button
                type="button"
                onClick={handleLogout}
                title={bi('تسجيل الخروج', 'Sign Out')}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#DFD8CA] bg-white px-2.5 text-xs font-medium text-[#5A564F] transition-colors hover:bg-[#FAF7F0] hover:text-[#161513] sm:px-3 whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 shrink-0 text-[#8F7748]" />
                <span className="hidden sm:inline">{bi('خروج', 'Logout')}</span>
              </button>
            </div>
          </div>
        </header>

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
                {formatArabicDate(getRiyadhTodayIso(), lang)}
              </span>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-7 sm:pb-24 md:pb-10 lg:px-8">
          <Outlet />
        </main>

        <nav
          aria-label={bi('تنقل بوابة الفرع', 'Branch portal navigation')}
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
                      <span className="truncate">{isAr ? item.shortAr : item.shortEn}</span>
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

  // ==================== 2. ADMIN EXECUTIVE CONSOLE SHELL ====================
  const adminMobilePrimaryTabs = ADMIN_NAV_ITEMS.filter((i) =>
    ['/dashboard', '/reports', '/submit-report', '/branches'].includes(i.to),
  );
  const adminRouteTitle = ADMIN_ROUTE_TITLES[baseRoute];
  const adminCurrentTitle = isReportDetail
    ? bi('تفاصيل التقرير المالي', 'Financial Report Details')
    : adminRouteTitle
      ? adminRouteTitle[lang]
      : bi('لوحة التحكم التنفيذية', 'Executive Dashboard');

  const CollapseIcon = isAr
    ? collapsed
      ? ChevronLeft
      : ChevronRight
    : collapsed
      ? ChevronRight
      : ChevronLeft;

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-[#111111] text-[#EAE6DF]">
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
            aria-label={bi('إغلاق القائمة', 'Close menu')}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-[#CFC9BE] hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={
              collapsed
                ? bi('توسيع القائمة الجانبية', 'Expand sidebar')
                : bi('طي القائمة الجانبية', 'Collapse sidebar')
            }
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#CFC9BE] transition-colors hover:bg-white/10 hover:text-white lg:inline-flex"
          >
            <CollapseIcon className="h-4 w-4" />
          </button>
        )}
      </div>

      {(!collapsed || isMobile) && (
        <div className="border-b border-white/10 px-4 py-2.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-[#C6B697]">
            <Shield className="h-3.5 w-3.5 shrink-0" />
            <span>{bi('الإدارة العامة · جميع الفروع', 'Headquarters · All Branches')}</span>
          </div>
        </div>
      )}

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {[
          ...ADMIN_NAV_ITEMS.slice(0, 5),
          ...(featureSettings.vatEnabled ? [VAT_NAV_ITEM] : []),
          ADMIN_NAV_ITEMS[5],
          ...(featureSettings.reportAnalystEnabled ? [ANALYST_NAV_ITEM] : []),
          ...ADMIN_NAV_ITEMS.slice(6),
        ].map((item) => {
          const Icon = item.icon;
          const label = isAr ? item.labelAr : item.labelEn;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={collapsed && !isMobile ? label : undefined}
              className={({ isActive }) =>
                `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#262421] text-[#EAE6DF] ring-1 ring-[#C6B697]/35'
                    : 'text-[#BDB7AC] hover:bg-white/6 hover:text-[#EAE6DF]'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px] shrink-0 text-[#C6B697]" />
              {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-white/10 p-3 pb-safe">
        {(!collapsed || isMobile) && (
          <div className="rounded-xl bg-white/5 px-3 py-2.5">
            <p className="truncate text-xs font-semibold text-[#EAE6DF]">{profile.fullName}</p>
            <p className="mt-0.5 truncate text-[11px] text-[#A8A298]">
              {getRoleLabel(profile.role, lang)} · {bi('الإدارة العامة', 'General Management')}
            </p>
          </div>
        )}
        <LanguageSwitcher variant="sidebar" collapsed={collapsed && !isMobile} />
        <PWAInstallButton variant="sidebar" collapsed={collapsed && !isMobile} />
        <button
          type="button"
          onClick={handleLogout}
          title={collapsed && !isMobile ? bi('تسجيل الخروج', 'Sign Out') : undefined}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-medium text-[#EAE6DF] transition-colors hover:bg-white/10"
        >
          <LogOut className="h-4 w-4 shrink-0 text-[#C6B697]" />
          {(!collapsed || isMobile) && <span>{bi('تسجيل الخروج', 'Sign Out')}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F5F2] text-[#161513]">
      <aside
        className={`no-print hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[280px] max-w-[85vw] shadow-2xl">{sidebarContent(true)}</div>
          <button
            type="button"
            aria-label={bi('إغلاق الخلفية', 'Close backdrop')}
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/55 backdrop-blur-[2px]"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#E6E3DC] bg-white/95 px-3 backdrop-blur-md sm:px-5 lg:h-16 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={bi('فتح القائمة', 'Open menu')}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6E3DC] bg-[#111111] text-[#EAE6DF] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <nav aria-label={bi('مسار الصفحة', 'Breadcrumb')} className="hidden items-center gap-1.5 text-xs text-[#6E6A63] sm:flex">
                <span>{bi('عماد رزق', 'EMAD RIZQ')}</span>
                <span>/</span>
                <span className="font-medium text-[#8F7748]">{bi('الإدارة العامة', 'Admin')}</span>
                <span>/</span>
                {isReportDetail ? (
                  <>
                    <Link to="/reports" className="hover:text-[#111111]">
                      {bi('التقارير اليومية', 'Daily Reports')}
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
              {formatArabicDate(getRiyadhTodayIso(), lang)}
            </span>

            <LanguageSwitcher variant="header" />

            {renderNotificationsControl(
              'relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E6E3DC] bg-white text-[#161513] transition-colors hover:bg-[#F6F5F2] lg:h-10 lg:w-10',
            )}

            {location.pathname !== '/submit-report' && (
              <Link
                to="/submit-report"
                className="hidden items-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2.5 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] whitespace-nowrap sm:inline-flex"
              >
                <FilePlus2 className="h-4 w-4 shrink-0 text-[#C6B697]" />
                <span>{bi('إضافة تقرير', 'Add Report')}</span>
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3.5 py-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label={bi('التنقل السريع للإدارة', 'Admin quick navigation')}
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
                    <span className="truncate">{isAr ? item.shortAr : item.shortEn}</span>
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
            <span>{bi('المزيد', 'More')}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
