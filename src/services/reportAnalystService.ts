import { Branch, DailyReport } from '../types/erizq';
import {
  ARABIC_WEEKDAYS,
  computeBranchCashLedger,
  getIsoWeekday,
  getLatestBranchCarryoverMap,
  getRiyadhMonthIso,
  getRiyadhTodayIso,
  REPORT_STATUS_LABELS,
  shiftIsoDate,
} from '../utils/finance';
import { getMonthProgressInfo, getPreviousMonthKey } from './targetService';
import { getAuthHeaders } from './apiClient';

export type AnalystPeriodScope = 'all' | 'current_month' | 'last_30_days' | 'last_90_days';

export interface AnalystChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface AnalystLiveStats {
  totalReportsInScope: number;
  activeBranchesCount: number;
  currentMonthSalesHalalas: number;
  totalCarriedOverHalalas: number;
  missingYesterdayCount: number;
  dateRangeLabel: string;
}

export interface BuiltAnalystContext {
  contextText: string;
  scopeLabel: string;
  stats: AnalystLiveStats;
}

function riyals(halalas: number): number {
  return Math.round(halalas) / 100;
}

function fmtNum(halalas: number): string {
  return riyals(halalas).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function pct(part: number, whole: number): string {
  if (!whole) return '0.0%';
  return `${((part / whole) * 100).toFixed(1)}%`;
}

function growthPct(current: number, previous: number): string {
  if (previous <= 0) return current > 0 ? '+100% (لا توجد مبيعات في الفترة السابقة)' : '0.0%';
  const delta = ((current - previous) / previous) * 100;
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
}

function filterReportsByScope(
  reports: DailyReport[],
  branchId: string,
  period: AnalystPeriodScope,
  todayIso: string,
): DailyReport[] {
  const currentMonth = todayIso.slice(0, 7);
  const cutoff30 = shiftIsoDate(todayIso, -29);
  const cutoff90 = shiftIsoDate(todayIso, -89);

  return reports.filter((r) => {
    if (branchId !== 'all' && r.branchId !== branchId) return false;
    if (period === 'current_month') return r.reportMonth === currentMonth;
    if (period === 'last_30_days') return r.reportDate >= cutoff30;
    if (period === 'last_90_days') return r.reportDate >= cutoff90;
    return true;
  });
}

export function buildFinancialAnalystContext(params: {
  allReports: DailyReport[];
  branches: Branch[];
  targetsCurrentMonth: Record<string, number>;
  selectedBranchId: string;
  periodScope: AnalystPeriodScope;
  lang?: 'ar' | 'en';
}): BuiltAnalystContext {
  const { allReports, branches, targetsCurrentMonth, selectedBranchId, periodScope, lang = 'ar' } = params;
  const isEn = lang === 'en';
  const todayIso = getRiyadhTodayIso();
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const currentMonth = getRiyadhMonthIso();
  const prevMonth = getPreviousMonthKey(currentMonth);
  const monthProgress = getMonthProgressInfo(currentMonth);

  // Full chronological carryover ledger computed from ALL real reports so balances are 100% exact
  const fullLedger = computeBranchCashLedger(allReports);
  const latestCarryMap = getLatestBranchCarryoverMap(allReports);

  const scopedReports = filterReportsByScope(allReports, selectedBranchId, periodScope, todayIso);
  const sortedScopedDesc = [...scopedReports].sort((a, b) => b.reportDate.localeCompare(a.reportDate));

  const branchNameById = new Map<string, string>();
  branches.forEach((b) => branchNameById.set(b.branchId, b.branchName));

  const selectedBranchName =
    selectedBranchId === 'all'
      ? isEn
        ? 'All Branches'
        : 'جميع الفروع'
      : branchNameById.get(selectedBranchId) || selectedBranchId;

  const periodLabels: Record<AnalystPeriodScope, string> = isEn
    ? {
        all: 'Full History',
        current_month: `Current Month (${currentMonth})`,
        last_30_days: 'Last 30 Days',
        last_90_days: 'Last 90 Days',
      }
    : {
        all: 'كامل السجل المتاح',
        current_month: `الشهر الحالي (${currentMonth})`,
        last_30_days: 'آخر 30 يوماً',
        last_90_days: 'آخر 90 يوماً',
      };
  const scopeLabel = `${selectedBranchName} · ${periodLabels[periodScope]}`;

  const scopedBranches =
    selectedBranchId === 'all'
      ? branches
      : branches.filter((b) => b.branchId === selectedBranchId);
  const activeBranches = scopedBranches.filter((b) => b.status === 'active');

  // Missing branch checks (today & yesterday)
  const submittedTodaySet = new Set(
    allReports.filter((r) => r.reportDate === todayIso).map((r) => r.branchId),
  );
  const submittedYesterdaySet = new Set(
    allReports.filter((r) => r.reportDate === yesterdayIso).map((r) => r.branchId),
  );
  const todayWeekday = getIsoWeekday(todayIso);
  const yesterdayWeekday = getIsoWeekday(yesterdayIso);

  const missingTodayBranches = activeBranches.filter(
    (b) => (b.operatingDays || [0, 1, 2, 3, 4, 5, 6]).includes(todayWeekday) && !submittedTodaySet.has(b.branchId),
  );
  const missingYesterdayBranches = activeBranches.filter(
    (b) =>
      (b.operatingDays || [0, 1, 2, 3, 4, 5, 6]).includes(yesterdayWeekday) &&
      !submittedYesterdaySet.has(b.branchId),
  );

  // Branch-filtered reports (ignoring period filter) for accurate MoM comparison
  const branchFilteredAll =
    selectedBranchId === 'all'
      ? allReports
      : allReports.filter((r) => r.branchId === selectedBranchId);

  const currentMonthReports = branchFilteredAll.filter((r) => r.reportMonth === currentMonth);
  const prevMonthReports = branchFilteredAll.filter((r) => r.reportMonth === prevMonth);

  const sumReports = (list: DailyReport[]) => {
    let cash = 0;
    let card = 0;
    let expenses = 0;
    let deposit = 0;
    let total = 0;
    let net = 0;
    for (const r of list) {
      cash += r.cashHalalas || 0;
      card += r.cardHalalas || 0;
      expenses += r.expensesHalalas || 0;
      deposit += r.depositHalalas || 0;
      total += r.totalSalesHalalas || 0;
      net += r.netSalesHalalas || 0;
    }
    return { count: list.length, cash, card, expenses, deposit, total, net };
  };

  const scopeTotals = sumReports(scopedReports);
  const curMonthTotals = sumReports(currentMonthReports);
  const prevMonthTotals = sumReports(prevMonthReports);

  // Total current month target for scoped branches
  const totalTargetHalalas = scopedBranches.reduce(
    (acc, b) => acc + (targetsCurrentMonth[b.branchId] || 0),
    0,
  );
  const projectedMonthEndHalalas =
    monthProgress.elapsedDays > 0
      ? Math.round((curMonthTotals.total / monthProgress.elapsedDays) * monthProgress.totalDays)
      : 0;

  // Total latest carried-over balance across scoped branches
  let totalCarriedOverHalalas = 0;
  scopedBranches.forEach((b) => {
    const entry = latestCarryMap.get(b.branchId);
    if (entry) totalCarriedOverHalalas += entry.carriedOverBalanceHalalas;
  });

  // Per-branch breakdown
  const branchSummaries = scopedBranches.map((b) => {
    const bScoped = scopedReports.filter((r) => r.branchId === b.branchId);
    const bCur = currentMonthReports.filter((r) => r.branchId === b.branchId);
    const bPrev = prevMonthReports.filter((r) => r.branchId === b.branchId);
    const sAll = sumReports(bScoped);
    const sCur = sumReports(bCur);
    const sPrev = sumReports(bPrev);
    const target = targetsCurrentMonth[b.branchId] || 0;
    const latestCarry = latestCarryMap.get(b.branchId);
    const projected =
      monthProgress.elapsedDays > 0
        ? Math.round((sCur.total / monthProgress.elapsedDays) * monthProgress.totalDays)
        : 0;
    const avgDailyScope = sAll.count > 0 ? Math.round(sAll.total / sAll.count) : 0;

    return {
      branchName: b.branchName,
      branchCode: b.branchCode,
      location: b.location || 'غير محدد',
      status: b.status === 'active' ? 'نشط' : 'موقوف',
      reportsInScope: sAll.count,
      scopeSales: fmtNum(sAll.total),
      scopeCash: fmtNum(sAll.cash),
      scopeCard: fmtNum(sAll.card),
      scopeExpenses: fmtNum(sAll.expenses),
      scopeNetSales: fmtNum(sAll.net),
      scopeDeposits: fmtNum(sAll.deposit),
      avgDailySales: fmtNum(avgDailyScope),
      expenseRatio: pct(sAll.expenses, sAll.total),
      cardShare: pct(sAll.card, sAll.total),
      currentMonthSales: fmtNum(sCur.total),
      currentMonthDaysReported: sCur.count,
      prevMonthSales: fmtNum(sPrev.total),
      momChange: growthPct(sCur.total, sPrev.total),
      monthlyTarget: target > 0 ? fmtNum(target) : 'غير محدد',
      targetAchievement: target > 0 ? pct(sCur.total, target) : '—',
      projectedMonthEnd: fmtNum(projected),
      latestCarriedOverCash: latestCarry ? fmtNum(latestCarry.carriedOverBalanceHalalas) : '0.00',
      lastReportDate: latestCarry ? latestCarry.reportDate : 'لا يوجد تقارير',
      submittedToday: submittedTodaySet.has(b.branchId) ? 'نعم' : 'لا',
      submittedYesterday: submittedYesterdaySet.has(b.branchId) ? 'نعم' : 'لا',
    };
  });

  // Monthly trends (up to last 12 months)
  const byMonth = new Map<string, DailyReport[]>();
  for (const r of branchFilteredAll) {
    const arr = byMonth.get(r.reportMonth);
    if (arr) arr.push(r);
    else byMonth.set(r.reportMonth, [r]);
  }
  const monthlyTrendLines = Array.from(byMonth.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([monthKey, list]) => {
      const t = sumReports(list);
      return `${monthKey}: تقارير=${t.count} | مبيعات=${fmtNum(t.total)} | كاش=${fmtNum(t.cash)} | شبكة=${fmtNum(t.card)} | مصروفات=${fmtNum(t.expenses)} | صافي=${fmtNum(t.net)} | إيداعات=${fmtNum(t.deposit)}`;
    });

  // Weekday intelligence
  const weekdayBuckets = new Map<number, { total: number; days: number }>();
  for (const r of scopedReports) {
    const wd = getIsoWeekday(r.reportDate);
    const cur = weekdayBuckets.get(wd) || { total: 0, days: 0 };
    cur.total += r.totalSalesHalalas || 0;
    cur.days += 1;
    weekdayBuckets.set(wd, cur);
  }
  const weekdayLines = ARABIC_WEEKDAYS.map((w) => {
    const b = weekdayBuckets.get(w.day);
    if (!b || b.days === 0) return `${w.label}: لا توجد تقارير`;
    return `${w.label}: عدد التقارير=${b.days} | متوسط المبيعات اليومي=${fmtNum(Math.round(b.total / b.days))} ر.س | الإجمالي=${fmtNum(b.total)} ر.س`;
  });

  // Recent detailed daily reports (up to 120 most recent in scope)
  const recentLines = sortedScopedDesc.slice(0, 120).map((r) => {
    const entry = fullLedger.get(r.reportId);
    const reqDep = entry ? fmtNum(entry.requiredDepositHalalas) : '—';
    const carry = entry ? fmtNum(entry.carriedOverBalanceHalalas) : '—';
    const statusLabel = REPORT_STATUS_LABELS[r.status] || r.status;
    const notePart = r.notes?.trim() ? ` | ملاحظة: ${r.notes.trim().slice(0, 120)}` : '';
    return `${r.reportDate} | ${r.branchName} | مبيعات:${fmtNum(r.totalSalesHalalas)} (كاش:${fmtNum(r.cashHalalas)}، شبكة:${fmtNum(r.cardHalalas)}) | مصروفات:${fmtNum(r.expensesHalalas)} | صافي:${fmtNum(r.netSalesHalalas)} | مطلوب إيداع:${reqDep} | إيداع فعلي:${fmtNum(r.depositHalalas)} | مرحّل:${carry} | حالة:${statusLabel}${notePart}`;
  });

  const firstDate =
    sortedScopedDesc.length > 0 ? sortedScopedDesc[sortedScopedDesc.length - 1].reportDate : '—';
  const lastDate = sortedScopedDesc.length > 0 ? sortedScopedDesc[0].reportDate : '—';
  const dateRangeLabel =
    sortedScopedDesc.length > 0
      ? isEn
        ? `${firstDate} to ${lastDate}`
        : `${firstDate} إلى ${lastDate}`
      : isEn
        ? 'No reports in this scope'
        : 'لا توجد تقارير في هذا النطاق';

  const sections: string[] = [
    `[معلومات عامة]`,
    `تاريخ اليوم (الرياض): ${todayIso} | الأمس: ${yesterdayIso}`,
    `الشهر الحالي: ${currentMonth} (انقضى ${monthProgress.elapsedDays} من ${monthProgress.totalDays} يوماً — نسبة الوقت المنقضي ${monthProgress.expectedPacePct.toFixed(1)}%، المتبقي ${monthProgress.remainingDays} يوماً)`,
    `الشهر السابق للمقارنة: ${prevMonth}`,
    `نطاق التحليل المختار: ${scopeLabel}`,
    `عدد التقارير في النطاق: ${scopedReports.length} (من ${firstDate} إلى ${lastDate})`,
    `إجمالي عدد التقارير الفعلية المحفوظة في النظام: ${allReports.length}`,
    '',
    `[حالة إرسال الفروع اليومية]`,
    `الفروع النشطة التي لم ترسل تقرير الأمس (${yesterdayIso}): ${
      missingYesterdayBranches.length > 0
        ? missingYesterdayBranches.map((b) => b.branchName).join('، ')
        : 'لا يوجد — جميع الفروع النشطة أرسلت تقرير الأمس'
    }`,
    `الفروع النشطة التي لم ترسل تقرير اليوم (${todayIso}) حتى الآن: ${
      missingTodayBranches.length > 0
        ? missingTodayBranches.map((b) => b.branchName).join('، ')
        : 'لا يوجد — جميع الفروع النشطة أرسلت تقرير اليوم'
    }`,
    '',
    `[ملخص النطاق المختار (${scopeLabel})]`,
    `إجمالي المبيعات: ${fmtNum(scopeTotals.total)} ر.س | الكاش: ${fmtNum(scopeTotals.cash)} ر.س (${pct(scopeTotals.cash, scopeTotals.total)}) | الشبكة: ${fmtNum(scopeTotals.card)} ر.س (${pct(scopeTotals.card, scopeTotals.total)})`,
    `المصروفات: ${fmtNum(scopeTotals.expenses)} ر.س (${pct(scopeTotals.expenses, scopeTotals.total)} من المبيعات) | صافي المبيعات: ${fmtNum(scopeTotals.net)} ر.س | إجمالي الإيداعات الفعلية: ${fmtNum(scopeTotals.deposit)} ر.س`,
    `إجمالي الرصيد النقدي المرحّل غير المودع حالياً للفروع: ${fmtNum(totalCarriedOverHalalas)} ر.س`,
    '',
    `[مقارنة الشهر الحالي (${currentMonth}) مقابل الشهر السابق (${prevMonth})]`,
    `الشهر الحالي (${curMonthTotals.count} تقرير): مبيعات=${fmtNum(curMonthTotals.total)} ر.س | كاش=${fmtNum(curMonthTotals.cash)} | شبكة=${fmtNum(curMonthTotals.card)} | مصروفات=${fmtNum(curMonthTotals.expenses)} (${pct(curMonthTotals.expenses, curMonthTotals.total)}) | صافي=${fmtNum(curMonthTotals.net)} | إيداعات=${fmtNum(curMonthTotals.deposit)}`,
    `الشهر السابق (${prevMonthTotals.count} تقرير): مبيعات=${fmtNum(prevMonthTotals.total)} ر.س | مصروفات=${fmtNum(prevMonthTotals.expenses)} (${pct(prevMonthTotals.expenses, prevMonthTotals.total)}) | صافي=${fmtNum(prevMonthTotals.net)}`,
    `نسبة التغير الشهري في المبيعات (MoM): ${growthPct(curMonthTotals.total, prevMonthTotals.total)}`,
    `إجمالي الهدف الشهري المحدد (${currentMonth}): ${totalTargetHalalas > 0 ? `${fmtNum(totalTargetHalalas)} ر.س (نسبة التحقق الحالية ${pct(curMonthTotals.total, totalTargetHalalas)})` : 'لم يتم تحديد أهداف بعد'}`,
    `التوقع التقديري لإغلاق الشهر الحالي بالمعدل اليومي: ${fmtNum(projectedMonthEndHalalas)} ر.س`,
    '',
    `[بطاقة أداء كل فرع]`,
    ...branchSummaries.map(
      (b) =>
        `- ${b.branchName} (${b.branchCode} · ${b.location} · ${b.status}): تقارير النطاق=${b.reportsInScope} | مبيعات النطاق=${b.scopeSales} ر.س (متوسط يومي=${b.avgDailySales}) | كاش=${b.scopeCash} | شبكة=${b.scopeCard} (${b.cardShare}) | مصروفات=${b.scopeExpenses} (${b.expenseRatio}) | صافي=${b.scopeNetSales} | إيداعات=${b.scopeDeposits} | مبيعات الشهر الحالي=${b.currentMonthSales} (${b.currentMonthDaysReported} يوم) مقابل الشهر السابق=${b.prevMonthSales} (${b.momChange}) | الهدف الشهري=${b.monthlyTarget} (التحقق=${b.targetAchievement}، التوقع=${b.projectedMonthEnd}) | الرصيد المرحّل الحالي=${b.latestCarriedOverCash} ر.س | آخر تقرير=${b.lastReportDate} | أرسل الأمس=${b.submittedYesterday} | أرسل اليوم=${b.submittedToday}`,
    ),
    '',
    `[الاتجاه الشهري (آخر 12 شهراً)]`,
    ...(monthlyTrendLines.length > 0 ? monthlyTrendLines : ['لا توجد بيانات شهرية بعد.']),
    '',
    `[أداء أيام الأسبوع في النطاق المختار]`,
    ...weekdayLines,
    '',
    `[أحدث التقارير اليومية التفصيلية (آخر ${recentLines.length} تقريراً في النطاق)]`,
    ...(recentLines.length > 0 ? recentLines : ['لا توجد تقارير يومية في هذا النطاق.']),
  ];

  return {
    contextText: sections.join('\n'),
    scopeLabel,
    stats: {
      totalReportsInScope: scopedReports.length,
      activeBranchesCount: activeBranches.length,
      currentMonthSalesHalalas: curMonthTotals.total,
      totalCarriedOverHalalas,
      missingYesterdayCount: missingYesterdayBranches.length,
      dateRangeLabel,
    },
  };
}

export async function streamReportAnalystChat(params: {
  message: string;
  history: AnalystChatTurn[];
  financialContext: string;
  scopeLabel: string;
  lang?: 'ar' | 'en';
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<string> {
  const isEn = params.lang === 'en';
  const headers = await getAuthHeaders();
  const response = await fetch('/api/analyst/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      financialContext: params.financialContext,
      scopeLabel: params.scopeLabel,
      lang: params.lang || 'ar',
    }),
    signal: params.signal,
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    let errorMsg = isEn
      ? 'Unable to connect to Report Analyst.'
      : 'تعذر الاتصال بموظف تحليل التقارير.';
    if (contentType.includes('application/json')) {
      try {
        const errData = (await response.json()) as { error?: string };
        if (errData.error) errorMsg = errData.error;
      } catch {
        // fallback message
      }
    }
    throw new Error(errorMsg);
  }

  if (!response.body) {
    throw new Error(
      isEn
        ? 'No response received from server. Please try again.'
        : 'لم تصل استجابة من الخادم. يرجى المحاولة مجدداً.',
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  const processEventBlock = (block: string) => {
    const lines = block.split('\n');
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const rawJson = line.slice(5).trim();
      if (!rawJson) continue;
      let parsed: { type?: string; text?: string; message?: string };
      try {
        parsed = JSON.parse(rawJson) as { type?: string; text?: string; message?: string };
      } catch {
        continue;
      }
      if (parsed.type === 'delta' && typeof parsed.text === 'string') {
        fullText += parsed.text;
        params.onDelta(parsed.text);
      } else if (parsed.type === 'error') {
        throw new Error(
          parsed.message ||
            (isEn ? 'An error occurred while analyzing reports.' : 'حدث خطأ أثناء تحليل التقارير.'),
        );
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) {
      processEventBlock(part);
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  return fullText;
}
