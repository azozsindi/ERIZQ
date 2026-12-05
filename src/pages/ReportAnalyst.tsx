import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUp,
  BriefcaseBusiness,
  Check,
  Copy,
  RefreshCw,
  RotateCcw,
  Settings,
  Square,
} from 'lucide-react';
import { AnalystMarkdown } from '../components/common/AnalystMarkdown';
import { useAuth } from '../contexts/AuthContext';
import { AppLanguage, useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import {
  FeatureSettings,
  fetchFeatureSettings,
  readLocalFeatureSettings,
  subscribeFeatureSettings,
} from '../services/featureSettingsService';
import { parseArabicError } from '../services/firestoreError';
import {
  AnalystChatTurn,
  AnalystPeriodScope,
  buildFinancialAnalystContext,
  streamReportAnalystChat,
} from '../services/reportAnalystService';
import { fetchReportsForUser } from '../services/reportService';
import { fetchMonthlyTargets } from '../services/targetService';
import { Branch, DailyReport } from '../types/erizq';
import { formatSARFromHalalas, getRiyadhMonthIso } from '../utils/finance';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  scopeLabel?: string;
}

interface QuickPrompt {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
}

function getExecutivePrompts(lang: AppLanguage): QuickPrompt[] {
  if (lang === 'en') {
    return [
      {
        id: 'exec-summary',
        title: 'Current Month Executive Summary',
        subtitle: 'Compare total sales, net sales, and expenses vs last month',
        prompt:
          'Give me a clear executive summary of branch performance this month compared to last month, with the top 3 insights and practical recommendations.',
      },
      {
        id: 'branch-ranking',
        title: 'Branch Ranking & Benchmark',
        subtitle: 'Comparative table of top and bottom branches by sales and growth',
        prompt:
          'Show a comparative Markdown table ranking all branches from highest to lowest sales in the selected scope, including expense ratio and month-over-month change.',
      },
      {
        id: 'cash-carryover',
        title: 'Cash & Carryover Balance Audit',
        subtitle: 'Branches with the highest accumulated undeposited cash',
        prompt:
          'Which branches currently have the highest undeposited cash carryover balance? Rank them in a table from highest to lowest with their latest report date.',
      },
      {
        id: 'expense-audit',
        title: 'Expense & Anomaly Review',
        subtitle: 'Spot branches with elevated expense ratios or recurring notes',
        prompt:
          'Analyze expenses across branches and identify any branch with an unusually high expense ratio or notes that require management review.',
      },
      {
        id: 'targets-forecast',
        title: 'Targets & Month-End Forecast',
        subtitle: 'Measure current pacing and projected closing by branch',
        prompt:
          'Compare each branch sales this month against its monthly target and forecast month-end closing at the current daily pace. Highlight branches ahead and behind schedule.',
      },
      {
        id: 'weekday-peak',
        title: 'Peak & Quiet Weekday Analysis',
        subtitle: 'Strongest and quietest days based on real branch reports',
        prompt:
          'What are our strongest and quietest days of the week based on actual reports? Provide an operational recommendation to maximize peak days and boost quieter days.',
      },
    ];
  }

  return [
    {
      id: 'exec-summary',
      title: 'الملخص التنفيذي للشهر الحالي',
      subtitle: 'مقارنة المبيعات والصافي والمصروفات مع الشهر الماضي',
      prompt:
        'أعطني ملخصاً تنفيذياً واضحاً لأداء الفروع في الشهر الحالي مقارنة بالشهر الماضي، مع أبرز 3 ملاحظات وتوصيات عملية.',
    },
    {
      id: 'branch-ranking',
      title: 'ترتيب ومقارنة أداء الفروع',
      subtitle: 'جدول مقارن لأعلى وأضعف الفروع في المبيعات والنمو',
      prompt:
        'اعرض جدولاً مقارناً يرتّب جميع الفروع من الأعلى للأقل حسب المبيعات في النطاق المختار، مع توضيح نسبة المصروفات ونسبة التغير الشهري.',
    },
    {
      id: 'cash-carryover',
      title: 'تقرير الكاش والرصيد المرحّل',
      subtitle: 'الفروع ذات أعلى كاش متراكم غير مودع حتى آخر تقرير',
      prompt:
        'ما هي الفروع التي لديها أعلى رصيد نقدي مرحّل غير مودع حالياً؟ رتّبها في جدول من الأعلى للأقل مع تاريخ آخر تقرير لكل فرع.',
    },
    {
      id: 'expense-audit',
      title: 'فحص المصروفات والانحرافات',
      subtitle: 'رصد الفروع ذات نسبة المصروفات المرتفعة أو الملاحظات المتكررة',
      prompt:
        'حلّل المصروفات عبر الفروع وحدّد أي فرع ارتفعت نسبة مصروفاته مقارنة ببقية الفروع أو وردت في تقاريره ملاحظات تستدعي المراجعة.',
    },
    {
      id: 'targets-forecast',
      title: 'الأهداف وتوقع إغلاق الشهر',
      subtitle: 'قياس وتيرة التحقيق الحالية والتوقع التقديري لنهاية الشهر',
      prompt:
        'قارن مبيعات كل فرع في الشهر الحالي مع هدفه الشهري المحدد وتوقّع إغلاق الشهر بالمعدل اليومي الحالي، وحدّد الفروع المتقدمة والمتأخرة عن المسار.',
    },
    {
      id: 'weekday-peak',
      title: 'تحليل أيام الذروة والهدوء',
      subtitle: 'أقوى وأضعف أيام الأسبوع بناءً على التقارير الفعلية',
      prompt:
        'ما هي أقوى وأضعف أيام الأسبوع في المبيعات بناءً على تقاريرنا الفعلية؟ وقدّم توصية تشغيلية للاستفادة من أيام الذروة وتنشيط الأيام الهادئة.',
    },
  ];
}

function nowRiyadhClock(lang: AppLanguage): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-SA', {
    timeZone: 'Asia/Riyadh',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
}

export function ReportAnalyst() {
  const { profile } = useAuth();
  const { lang, isAr, bi } = useLanguage();
  const { notify } = useToast();

  const [featureSettings, setFeatureSettings] = useState<FeatureSettings>(() =>
    readLocalFeatureSettings(),
  );
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [targetsCurrentMonth, setTargetsCurrentMonth] = useState<Record<string, number>>({});
  const [loadingData, setLoadingData] = useState(true);
  const [refreshingData, setRefreshingData] = useState(false);

  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');
  const [periodScope, setPeriodScope] = useState<AnalystPeriodScope>('all');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const executivePrompts = useMemo(() => getExecutivePrompts(lang), [lang]);
  const periodOptions: { value: AnalystPeriodScope; label: string }[] = useMemo(
    () => [
      { value: 'all', label: bi('كامل السجل', 'All Time') },
      { value: 'current_month', label: bi('الشهر الحالي', 'This Month') },
      { value: 'last_30_days', label: bi('آخر 30 يوماً', 'Last 30d') },
      { value: 'last_90_days', label: bi('آخر 90 يوماً', 'Last 90d') },
    ],
    [bi],
  );

  useEffect(() => {
    const unsub = subscribeFeatureSettings((next) => setFeatureSettings(next));
    if (profile?.role === 'admin') {
      fetchFeatureSettings(profile)
        .then((loaded) => setFeatureSettings(loaded))
        .catch(() => {});
    }
    return unsub;
  }, [profile?.uid, profile?.role]);

  const loadLiveData = async (isManualRefresh = false) => {
    if (!profile) return;
    if (isManualRefresh) setRefreshingData(true);
    else setLoadingData(true);
    try {
      const currentMonth = getRiyadhMonthIso();
      const [fetchedReports, fetchedBranches, fetchedTargets] = await Promise.all([
        fetchReportsForUser(profile, { maxResults: 1000 }),
        fetchBranchesForUser(profile),
        fetchMonthlyTargets(profile, currentMonth),
      ]);
      setReports(fetchedReports);
      setBranches(fetchedBranches);
      setTargetsCurrentMonth(fetchedTargets);
      if (isManualRefresh) {
        notify(
          'success',
          bi('تم تحديث بيانات التقارير', 'Report data refreshed'),
          bi(
            `تم تحميل ${fetchedReports.length} تقريراً فعلياً للتحليل.`,
            `Loaded ${fetchedReports.length} live reports for analysis.`,
          ),
        );
      }
    } catch (err) {
      notify('error', bi('تعذر تحميل التقارير للتحليل', 'Failed to load reports'), parseArabicError(err));
    } finally {
      setLoadingData(false);
      setRefreshingData(false);
    }
  };

  useEffect(() => {
    void loadLiveData(false);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const builtContext = useMemo(
    () =>
      buildFinancialAnalystContext({
        allReports: reports,
        branches,
        targetsCurrentMonth,
        selectedBranchId,
        periodScope,
        lang,
      }),
    [reports, branches, targetsCurrentMonth, selectedBranchId, periodScope, lang],
  );

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const handleResetChat = () => {
    if (isStreaming) handleStopStreaming();
    setMessages([]);
    setStreamError(null);
    inputRef.current?.focus();
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 2000);
    } catch {
      notify('warning', bi('تعذر النسخ إلى الحافظة', 'Could not copy to clipboard'));
    }
  };

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || isStreaming) return;

    setStreamError(null);
    setInputText('');

    const historyTurns: AnalystChatTurn[] = messages
      .filter((m) => m.text.trim().length > 0)
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsgId = `u_${Date.now()}`;
    const modelMsgId = `m_${Date.now() + 1}`;
    const clock = nowRiyadhClock(lang);

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', text: question, timestamp: clock },
      {
        id: modelMsgId,
        role: 'model',
        text: '',
        timestamp: clock,
        scopeLabel: builtContext.scopeLabel,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    try {
      await streamReportAnalystChat({
        message: question,
        history: historyTurns,
        financialContext: builtContext.contextText,
        scopeLabel: builtContext.scopeLabel,
        lang,
        signal: controller.signal,
        onDelta: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === modelMsgId ? { ...m, text: m.text + chunk } : m)),
          );
        },
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === modelMsgId && !m.text.trim()
              ? { ...m, text: bi('تم إيقاف التحليل بناءً على طلبك.', 'Analysis stopped as requested.') }
              : m,
          ),
        );
      } else {
        const message =
          err instanceof Error
            ? err.message
            : bi('حدث خطأ أثناء تحليل التقارير.', 'An error occurred while analyzing reports.');
        setStreamError(message);
        setMessages((prev) => prev.filter((m) => m.id !== modelMsgId || m.text.trim().length > 0));
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendQuestion(inputText);
    }
  };

  if (!featureSettings.reportAnalystEnabled) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-[#E6E3DC] bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#FAF8F4] text-[#8F7748]">
          <BriefcaseBusiness className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-bold text-[#161513]">
          {bi('موظف تحليل التقارير متوقف حالياً', 'Report Analyst is Currently Disabled')}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#6E6A63]">
          {bi(
            'تم إيقاف هذه الميزة الاختيارية من صفحة الإعدادات. يمكنك إعادة تفعيلها في أي وقت للعودة إلى تحليل تقارير فروعك مباشرة.',
            'This optional module is disabled in Settings. You can re-enable it anytime to analyze live branch reports.',
          )}
        </p>
        <Link
          to="/settings"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#111111] px-5 py-2.5 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421]"
        >
          <Settings className="h-4 w-4 text-[#C6B697]" />
          <span>{bi('الذهاب إلى الإعدادات', 'Go to Settings')}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Executive Header & Scope Toolbar */}
      <div className="rounded-xl border border-[#E6E3DC] bg-white">
        <div className="flex flex-col gap-4 border-b border-[#E6E3DC] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#111111] text-[#C6B697]">
                <BriefcaseBusiness className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#111111]">
                  {bi('موظف تحليل التقارير', 'Report Analyst')}
                </h2>
                <p className="mt-0.5 truncate text-xs text-[#6E6A63]">
                  {bi('للقراءة والتحليل فقط', 'Read-only analysis')} ·{' '}
                  {bi(`${builtContext.stats.totalReportsInScope} تقرير فعلي`, `${builtContext.stats.totalReportsInScope} live reports`)} ·{' '}
                  {builtContext.stats.dateRangeLabel}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Branch Filter */}
            <select
              aria-label={bi('نطاق الفرع', 'Branch scope')}
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-10 rounded-lg border border-[#E6E3DC] bg-white px-3 text-xs font-medium text-[#161513] focus:border-[#111111] focus:outline-none"
            >
              <option value="all">
                {bi(`جميع الفروع (${branches.length})`, `All Branches (${branches.length})`)}
              </option>
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.branchName}
                </option>
              ))}
            </select>

            {/* Period Segmented Buttons */}
            <div className="flex items-center gap-1 rounded-lg bg-[#F6F5F2] p-1">
              {periodOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPeriodScope(opt.value)}
                  className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    periodScope === opt.value
                      ? 'bg-[#111111] text-[#EAE6DF]'
                      : 'text-[#6E6A63] hover:text-[#111111]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadLiveData(true)}
              disabled={refreshingData || loadingData}
              title={bi('تحديث التقارير الفعلية', 'Refresh live reports')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 text-xs font-medium text-[#161513] transition-colors hover:bg-[#FAF8F4] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#8F7748] ${refreshingData ? 'animate-spin' : ''}`} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetChat}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 text-xs font-medium text-[#6E6A63] transition-colors hover:bg-[#FAF8F4] hover:text-[#111111] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{bi('محادثة جديدة', 'New Chat')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Grounded Live KPI Context Strip */}
        <div
          className={`grid grid-cols-2 divide-y divide-[#EFECE6] bg-[#FAF8F4]/60 sm:grid-cols-4 sm:divide-x sm:divide-y-0 ${
            isAr ? 'sm:divide-x-reverse' : ''
          }`}
        >
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-[#6E6A63]">{bi('مبيعات الشهر الحالي', 'Current Month Sales')}</p>
            <p className="mt-1 font-mono text-sm font-bold text-[#111111] tabular-nums" dir="ltr">
              {loadingData ? '—' : formatSARFromHalalas(builtContext.stats.currentMonthSalesHalalas, true, lang)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-[#6E6A63]">
              {bi('الكاش المرحّل غير المودع', 'Undeposited Cash Carryover')}
            </p>
            <p className="mt-1 font-mono text-sm font-bold text-[#8F7748] tabular-nums" dir="ltr">
              {loadingData ? '—' : formatSARFromHalalas(builtContext.stats.totalCarriedOverHalalas, true, lang)}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-[#6E6A63]">
              {bi('التقارير الجاهزة للتحليل', 'Reports Ready for Analysis')}
            </p>
            <p className="mt-1 font-mono text-sm font-bold text-[#111111] tabular-nums">
              {loadingData
                ? '—'
                : bi(
                    `${builtContext.stats.totalReportsInScope} تقرير · ${builtContext.stats.activeBranchesCount} فرع نشط`,
                    `${builtContext.stats.totalReportsInScope} reports · ${builtContext.stats.activeBranchesCount} active branches`,
                  )}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-[#6E6A63]">
              {bi('لم يرسل تقرير الأمس', 'Missing Yesterday Report')}
            </p>
            <p
              className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                builtContext.stats.missingYesterdayCount > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
              }`}
            >
              {loadingData
                ? '—'
                : builtContext.stats.missingYesterdayCount === 0
                  ? bi('مكتمل (0)', 'Complete (0)')
                  : bi(`${builtContext.stats.missingYesterdayCount} فرع`, `${builtContext.stats.missingYesterdayCount} branches`)}
            </p>
          </div>
        </div>
      </div>

      {/* Main Analyst Conversation Surface */}
      <div className="flex min-h-[540px] flex-col rounded-xl border border-[#E6E3DC] bg-white lg:min-h-[600px]">
        {/* Messages Viewport */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {loadingData ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 text-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#111111] border-t-transparent" />
              <p className="text-xs text-[#6E6A63]">
                {bi('جاري تجهيز تقارير الفروع الفعلية للتحليل...', 'Preparing live branch reports for analysis...')}
              </p>
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto max-w-4xl py-4 sm:py-6">
              <div className="text-center">
                <h3 className="text-lg font-bold text-[#111111]">
                  {bi('اسأل موظف تحليل التقارير عن أي رقم أو مقارنة', 'Ask Report Analyst About Any Metric or Comparison')}
                </h3>
                <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-[#6E6A63]">
                  {bi(
                    'يقرأ مباشرة من تقارير فروع عماد رزق الفعلية لحساب الفروقات والمقارنات الشهرية ورصد الكاش المرحّل والمصروفات دون تعديل أي بيانات.',
                    'Reads directly from live EMAD RIZQ branch reports to compute comparisons, track cash carryovers, and review expenses — strictly read-only.',
                  )}
                </p>
              </div>

              {/* 6 Executive Analysis Presets */}
              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {executivePrompts.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => void sendQuestion(item.prompt)}
                    className="group flex flex-col justify-between rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] p-4 text-start transition-colors hover:border-[#C6B697] hover:bg-white disabled:opacity-50"
                  >
                    <div>
                      <p className="text-xs font-bold text-[#111111] group-hover:text-[#8F7748]">
                        {item.title}
                      </p>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#6E6A63]">
                        {item.subtitle}
                      </p>
                    </div>
                    <span className="mt-3 text-[11px] font-semibold text-[#8F7748]">
                      {bi('تحليل فوري ←', 'Run Analysis →')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-5">
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-start">
                      <div className="max-w-[88%] rounded-2xl bg-[#111111] px-4 py-3 text-[#EAE6DF] sm:max-w-[75%]">
                        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{msg.text}</p>
                        <p className="mt-1.5 text-end font-mono text-[10px] text-[#A8A298]">
                          {msg.timestamp}
                        </p>
                      </div>
                    </div>
                  );
                }

                const isCurrentlyStreamingThis =
                  isStreaming && msg.id === messages[messages.length - 1]?.id;

                return (
                  <div key={msg.id} className="rounded-2xl border border-[#E6E3DC] bg-[#FAF9F6] p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#EFECE6] pb-2.5">
                      <div className="flex min-w-0 items-center gap-2 text-xs">
                        <BriefcaseBusiness className="h-4 w-4 shrink-0 text-[#8F7748]" />
                        <span className="font-bold text-[#111111]">
                          {bi('موظف تحليل التقارير', 'Report Analyst')}
                        </span>
                        {msg.scopeLabel && (
                          <span className="hidden truncate text-[11px] text-[#6E6A63] sm:inline">
                            · {msg.scopeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[10px] text-[#6E6A63]">{msg.timestamp}</span>
                        {msg.text.trim() && !isCurrentlyStreamingThis && (
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DC] bg-white px-2 py-1 text-[11px] font-medium text-[#6E6A63] transition-colors hover:text-[#111111]"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-[#15803D]" />
                                <span className="text-[#15803D]">{bi('تم النسخ', 'Copied')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>{bi('نسخ', 'Copy')}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {msg.text ? (
                      <AnalystMarkdown content={msg.text} />
                    ) : (
                      <div className="flex items-center gap-2.5 py-2 text-xs text-[#6E6A63]">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#8F7748] border-t-transparent" />
                        <span>{bi('جاري قراءة ومراجعة أرقام الفروع...', 'Reviewing live branch figures...')}</span>
                      </div>
                    )}

                    {isCurrentlyStreamingThis && msg.text && (
                      <div className="mt-3 flex items-center gap-2 text-[11px] text-[#8F7748]">
                        <div className="h-3 w-3 animate-spin rounded-full border-2 border-[#8F7748] border-t-transparent" />
                        <span>{bi('يكتب التحليل...', 'Writing analysis...')}</span>
                      </div>
                    )}
                  </div>
                );
              })}

              {streamError && (
                <div className="flex items-start gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{bi('تعذر إتمام التحليل', 'Analysis Could Not Complete')}</p>
                    <p className="mt-0.5 leading-relaxed">{streamError}</p>
                  </div>
                </div>
              )}

              <div ref={scrollAnchorRef} />
            </div>
          )}
        </div>

        {/* Composer Bar */}
        <div className="border-t border-[#E6E3DC] bg-[#FAF8F4] p-3 sm:p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(inputText);
            }}
            className="mx-auto max-w-4xl"
          >
            <div className="flex items-end gap-2 rounded-xl border border-[#DFD8CA] bg-white p-2 focus-within:border-[#111111]">
              <textarea
                ref={inputRef}
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                disabled={loadingData}
                placeholder={bi(
                  'اكتب سؤالك عن مبيعات الفروع، المصروفات، الكاش المرحّل، أو الأهداف... (اضغط Enter للإرسال)',
                  'Ask about branch sales, expenses, cash carryover, or targets... (Press Enter to send)',
                )}
                className="max-h-36 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-[#161513] placeholder:text-[#8E887E] focus:outline-none disabled:opacity-50"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopStreaming}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#B91C1C] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B] whitespace-nowrap"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{bi('إيقاف', 'Stop')}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!inputText.trim() || loadingData}
                  aria-label={bi('إرسال السؤال', 'Send question')}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#111111] px-4 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-[#262421] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                >
                  <ArrowUp className="h-4 w-4 text-[#C6B697]" />
                  <span>{bi('تحليل', 'Analyze')}</span>
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#6E6A63]">
              <span>
                {bi('النطاق النشط:', 'Active Scope:')} {builtContext.scopeLabel}
              </span>
              <span>{bi('Enter للإرسال · Shift+Enter لسطر جديد', 'Enter to send · Shift+Enter for new line')}</span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
