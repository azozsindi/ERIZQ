import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ReportStatusText } from '../components/common/StatusLabel';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchBranchesForUser } from '../services/branchService';
import {
  exportReportsToCsv,
  exportReportsToExcel,
  printReportsAsPdf,
} from '../services/exportService';
import { parseArabicError } from '../services/firestoreError';
import { deleteDailyReport, fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport, ReportStatus } from '../types/erizq';
import {
  ARABIC_MONTHS,
  computeBranchCashLedger,
  formatRiyadhDateTime,
  formatSARFromHalalas,
} from '../utils/finance';

type SortKey = 'reportDate' | 'totalSalesHalalas' | 'netSalesHalalas' | 'carriedOverBalanceHalalas';
const PAGE_SIZE = 15;

export function DailyReports() {
  const { profile } = useAuth();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DailyReport | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [branchFilter, setBranchFilter] = useState(searchParams.get('branch') || 'all');
  const [statusFilter, setStatusFilter] = useState<ReportStatus | 'all'>(
    (searchParams.get('status') as ReportStatus) || 'all',
  );
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('reportDate');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchReportsForUser(profile, { maxResults: 500 }),
      fetchBranchesForUser(profile),
    ])
      .then(([repList, brList]) => {
        if (!active) return;
        setReports(repList);
        setBranches(brList);
      })
      .catch((err) => {
        if (active) notify('error', 'تعذر تحميل التقارير اليومية', parseArabicError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const uniqueEmployees = useMemo(() => {
    const map = new Map<string, string>();
    reports.forEach((r) => map.set(r.employeeId, r.employeeName));
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [reports]);

  const uniqueYears = useMemo(() => {
    return Array.from(new Set(reports.map((r) => r.reportYear))).sort((a, b) => b - a);
  }, [reports]);

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return reports
      .filter((r) => {
        if (branchFilter !== 'all' && r.branchId !== branchFilter) return false;
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (employeeFilter !== 'all' && r.employeeId !== employeeFilter) return false;
        if (yearFilter !== 'all' && String(r.reportYear) !== yearFilter) return false;
        if (monthFilter !== 'all' && r.reportDate.slice(5, 7) !== monthFilter) return false;
        if (fromDate && r.reportDate < fromDate) return false;
        if (toDate && r.reportDate > toDate) return false;
        if (q) {
          const hay = `${r.reportId} ${r.branchName} ${r.employeeName} ${r.notes} ${r.reportDate}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'carriedOverBalanceHalalas') {
          const av = ledgerMap.get(a.reportId)?.carriedOverBalanceHalalas ?? 0;
          const bv = ledgerMap.get(b.reportId)?.carriedOverBalanceHalalas ?? 0;
          return sortDir === 'desc' ? bv - av : av - bv;
        }
        const av = a[sortBy];
        const bv = b[sortBy];
        if (typeof av === 'string' && typeof bv === 'string') {
          return sortDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
        }
        return sortDir === 'desc' ? Number(bv) - Number(av) : Number(av) - Number(bv);
      });
  }, [
    reports,
    ledgerMap,
    searchTerm,
    branchFilter,
    statusFilter,
    employeeFilter,
    yearFilter,
    monthFilter,
    fromDate,
    toDate,
    sortBy,
    sortDir,
  ]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, branchFilter, statusFilter, employeeFilter, yearFilter, monthFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const summary = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        cash: acc.cash + r.cashHalalas,
        card: acc.card + r.cardHalalas,
        expenses: acc.expenses + r.expensesHalalas,
        deposit: acc.deposit + r.depositHalalas,
        total: acc.total + r.totalSalesHalalas,
        net: acc.net + r.netSalesHalalas,
      }),
      { cash: 0, card: 0, expenses: 0, deposit: 0, total: 0, net: 0 },
    );
  }, [filtered]);

  const exportMeta = {
    title: 'سجل التقارير اليومية — ERIZQ',
    dateRangeLabel:
      fromDate || toDate
        ? `${fromDate || 'البداية'} إلى ${toDate || 'اليوم'}`
        : yearFilter !== 'all'
          ? `${monthFilter !== 'all' ? `${yearFilter}-${monthFilter}` : yearFilter}`
          : 'كافة الفترات',
    branchLabel:
      branchFilter === 'all'
        ? 'جميع الفروع'
        : branches.find((b) => b.branchId === branchFilter)?.branchName || 'فرع محدد',
    reports: filtered,
    allReports: reports,
  };

  const handleExcel = async () => {
    setExporting(true);
    try {
      await exportReportsToExcel(exportMeta);
      notify('success', 'تم تصدير التقارير إلى Excel (.xlsx)');
    } catch (err) {
      notify('error', 'فشل التصدير', parseArabicError(err));
    } finally {
      setExporting(false);
    }
  };

  const handleCsv = async () => {
    setExporting(true);
    try {
      await exportReportsToCsv(exportMeta);
      notify('success', 'تم تصدير التقارير إلى CSV');
    } catch (err) {
      notify('error', 'فشل التصدير', parseArabicError(err));
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () => {
    setSearchTerm('');
    setBranchFilter('all');
    setStatusFilter('all');
    setEmployeeFilter('all');
    setMonthFilter('all');
    setYearFilter('all');
    setFromDate('');
    setToDate('');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !profile || deleting) return;
    setDeleting(true);
    try {
      await deleteDailyReport(deleteTarget, profile);
      setReports((prev) => prev.filter((item) => item.reportId !== deleteTarget.reportId));
      notify(
        'success',
        'تم حذف التقرير بنجاح',
        `تم حذف تقرير ${deleteTarget.branchName} بتاريخ ${deleteTarget.reportDate} وتوثيق العملية في سجل التدقيق.`,
      );
      setDeleteTarget(null);
    } catch (err) {
      notify('error', 'تعذر حذف التقرير', parseArabicError(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filters Card */}
      <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث برقم التقرير، الفرع، الموظف، أو الملاحظات..."
              className="w-full rounded-lg border border-[#E6E3DC] bg-white py-2 pl-3 pr-9 text-xs text-[#161513] placeholder:text-[#A8A298] focus:border-[#111111] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExcel}
              disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handleCsv}
              disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => printReportsAsPdf(exportMeta)}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111111] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262421] disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>PDF / طباعة</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
          {profile?.role === 'admin' && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
            >
              <option value="all">كل الفروع</option>
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.branchName}
                </option>
              ))}
            </select>
          )}

          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            <option value="all">كل الموظفين</option>
            {uniqueEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ReportStatus | 'all')}
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            <option value="all">كل الحالات</option>
            <option value="submitted">تم الإرسال</option>
            <option value="approved">معتمد</option>
            <option value="pending_approval">بانتظار الاعتماد</option>
            <option value="needs_amendment">يحتاج إلى تعديل</option>
          </select>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            <option value="all">كل الأشهر</option>
            {ARABIC_MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          >
            <option value="all">كل السنوات</option>
            {uniqueYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title="من تاريخ"
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          />

          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title="إلى تاريخ"
            className="rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-2 font-mono text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E3DC] pt-3 text-xs text-[#6E6A63]">
          <div className="flex items-center gap-3">
            <span>النتائج: <strong className="text-[#161513]">{filtered.length}</strong> تقرير</span>
            <span>·</span>
            <span>إجمالي المبيعات: <strong className="font-mono text-[#111111]" dir="ltr">{formatSARFromHalalas(summary.total)}</strong></span>
            <span>·</span>
            <span>صافي المبيعات: <strong className="font-mono text-[#15803D]" dir="ltr">{formatSARFromHalalas(summary.net)}</strong></span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-md border border-[#E6E3DC] bg-white px-2 py-1 text-xs text-[#161513]"
            >
              <option value="reportDate">ترتيب حسب التاريخ</option>
              <option value="totalSalesHalalas">ترتيب حسب إجمالي المبيعات</option>
              <option value="netSalesHalalas">ترتيب حسب صافي المبيعات</option>
              <option value="carriedOverBalanceHalalas">ترتيب حسب الرصيد المرحّل</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex items-center gap-1 rounded-md border border-[#E6E3DC] px-2 py-1 text-xs text-[#161513] hover:bg-[#F6F5F2]"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              <span>{sortDir === 'desc' ? 'تنازلي' : 'تصاعدي'}</span>
            </button>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#262421] hover:underline"
            >
              إعادة ضبط
            </button>
          </div>
        </div>
      </section>

      {/* Reports Data Grid (Mobile Cards + PC Table) */}
      <section className="overflow-hidden rounded-2xl border border-[#E6E3DC] bg-white">
        {/* Mobile Card View (< md) */}
        <div className="divide-y divide-[#E6E3DC] md:hidden">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2.5 p-4">
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#F6F5F2]" />
                <div className="h-3 w-full animate-pulse rounded bg-[#F6F5F2]" />
              </div>
            ))
          ) : paginated.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[#6E6A63]">
              لا توجد تقارير مطابقة لمعايير البحث والتصفية الحالية.
            </div>
          ) : (
            paginated.map((r) => {
              const entry = ledgerMap.get(r.reportId);
              const reqDep = entry?.requiredDepositHalalas ?? r.cashHalalas - r.expensesHalalas;
              const carried = entry?.carriedOverBalanceHalalas ?? reqDep - r.depositHalalas;
              return (
              <div key={r.reportId} className="p-4">
                <Link to={`/reports/${r.reportId}`} className="block">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#161513]">{r.branchName}</p>
                      <p className="mt-0.5 font-mono text-xs text-[#6E6A63] tabular-nums">
                        {r.reportDate} · {r.employeeName}
                      </p>
                    </div>
                    <ReportStatusText status={r.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#F6F5F2] p-2.5 text-xs">
                    <div>
                      <span className="block text-[10px] text-[#6E6A63]">إجمالي المبيعات</span>
                      <span className="mt-0.5 block font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(r.totalSalesHalalas, false)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#6E6A63]">المطلوب للإيداع</span>
                      <span className="mt-0.5 block font-mono font-bold text-[#161513] tabular-nums" dir="ltr">
                        {formatSARFromHalalas(reqDep, false)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-[#6E6A63]">المرحّل للتالي</span>
                      <span
                        className={`mt-0.5 block font-mono font-semibold tabular-nums ${
                          carried > 0 ? 'text-[#8F7748]' : carried < 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                        }`}
                        dir="ltr"
                      >
                        {formatSARFromHalalas(carried, false)}
                      </span>
                    </div>
                  </div>
                </Link>
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <Link
                    to={`/reports/${r.reportId}`}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-[#E6E3DC] px-3 py-1.5 text-xs font-medium text-[#161513]"
                  >
                    عرض
                  </Link>
                  {(profile?.role === 'admin' || r.status !== 'pending_approval') && (
                    <Link
                      to={`/reports/${r.reportId}?edit=1`}
                      className="inline-flex min-h-[36px] items-center rounded-lg bg-[#8F7748] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      تعديل
                    </Link>
                  )}
                  {profile?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#B91C1C]/5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>
              );
            })
          )}
        </div>

        {/* Desktop Table View (md+) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1180px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">التاريخ / الرقم</th>
                <th className="px-3 py-3 font-semibold">الفرع</th>
                <th className="px-3 py-3 font-semibold">الحساب</th>
                <th className="px-3 py-3 font-semibold">الكاش</th>
                <th className="px-3 py-3 font-semibold">الشبكة</th>
                <th className="px-3 py-3 font-semibold">إجمالي المبيعات</th>
                <th className="px-3 py-3 font-semibold">المصروفات</th>
                <th className="px-3 py-3 font-semibold">صافي المبيعات</th>
                <th className="px-3 py-3 font-semibold">السابق (مرحّل)</th>
                <th className="px-3 py-3 font-semibold">المطلوب للإيداع</th>
                <th className="px-3 py-3 font-semibold">الإيداع</th>
                <th className="px-3 py-3 font-semibold">المرحّل للتالي</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={14} className="px-4 py-4">
                      <div className="h-4 w-full animate-pulse rounded bg-[#F6F5F2]" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-4 py-12 text-center text-sm text-[#6E6A63]">
                    لا توجد تقارير مطابقة لمعايير البحث والتصفية الحالية.
                  </td>
                </tr>
              ) : (
                paginated.map((r) => {
                  const entry = ledgerMap.get(r.reportId);
                  const prevBal = entry?.previousCashBalanceHalalas ?? 0;
                  const reqDep = entry?.requiredDepositHalalas ?? r.cashHalalas - r.expensesHalalas;
                  const carried = entry?.carriedOverBalanceHalalas ?? reqDep - r.depositHalalas;
                  return (
                  <tr key={r.reportId} className="transition-colors hover:bg-[#F6F5F2]/80">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold text-[#161513] tabular-nums">{r.reportDate}</div>
                      <div className="mt-0.5 max-w-[140px] truncate font-mono text-[10px] text-[#6E6A63]" title={r.reportId}>
                        {r.reportId}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-medium text-[#161513]">{r.branchName}</td>
                    <td className="px-3 py-3 text-[#6E6A63]">
                      <div>{r.employeeName}</div>
                      <div className="mt-0.5 font-mono text-[10px]">{formatRiyadhDateTime(r.submittedAt)}</div>
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#161513]" dir="ltr">
                      {formatSARFromHalalas(r.cashHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#161513]" dir="ltr">
                      {formatSARFromHalalas(r.cardHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold tabular-nums text-[#111111]" dir="ltr">
                      {formatSARFromHalalas(r.totalSalesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#B45309]" dir="ltr">
                      {formatSARFromHalalas(r.expensesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold tabular-nums text-[#15803D]" dir="ltr">
                      {formatSARFromHalalas(r.netSalesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#6E6A63]" dir="ltr">
                      {formatSARFromHalalas(prevBal, false)}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold tabular-nums text-[#111111]" dir="ltr">
                      {formatSARFromHalalas(reqDep, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#161513]" dir="ltr">
                      {formatSARFromHalalas(r.depositHalalas, false)}
                    </td>
                    <td
                      className={`px-3 py-3 font-mono tabular-nums ${
                        carried > 0
                          ? 'font-semibold text-[#8F7748]'
                          : carried < 0
                            ? 'font-semibold text-[#B91C1C]'
                            : 'text-[#15803D]'
                      }`}
                      dir="ltr"
                    >
                      {formatSARFromHalalas(carried, false)}
                    </td>
                    <td className="px-3 py-3">
                      <ReportStatusText status={r.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 whitespace-nowrap">
                        <Link
                          to={`/reports/${r.reportId}`}
                          className="font-semibold text-[#111111] hover:underline"
                        >
                          عرض
                        </Link>
                        {(profile?.role === 'admin' || r.status !== 'pending_approval') && (
                          <Link
                            to={`/reports/${r.reportId}?edit=1`}
                            className="font-semibold text-[#8F7748] hover:underline"
                          >
                            تعديل
                          </Link>
                        )}
                        {profile?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="inline-flex items-center gap-1 font-semibold text-[#B91C1C] hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>حذف</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-[#E6E3DC] px-4 py-3 text-xs text-[#6E6A63]">
            <span>
              صفحة {page} من {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DC] px-2.5 py-1.5 text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>السابق</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DC] px-2.5 py-1.5 text-[#161513] hover:bg-[#F6F5F2] disabled:opacity-40"
              >
                <span>التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        variant="danger"
        title="تأكيد حذف التقرير اليومي"
        description={
          deleteTarget
            ? `هل أنت متأكد من حذف تقرير فرع "${deleteTarget.branchName}" بتاريخ ${deleteTarget.reportDate} بإجمالي مبيعات ${formatSARFromHalalas(deleteTarget.totalSalesHalalas)}؟ لا يمكن التراجع عن هذا الإجراء بعد الحذف، وسيتم توثيقه في سجل التدقيق.`
            : ''
        }
        confirmLabel="حذف التقرير نهائياً"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
