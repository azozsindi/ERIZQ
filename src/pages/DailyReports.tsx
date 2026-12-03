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
} from 'lucide-react';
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
import { fetchReportsForUser } from '../services/reportService';
import { Branch, DailyReport, ReportStatus } from '../types/erizq';
import {
  ARABIC_MONTHS,
  formatRiyadhDateTime,
  formatSARFromHalalas,
} from '../utils/finance';

type SortKey = 'reportDate' | 'totalSalesHalalas' | 'netSalesHalalas' | 'depositDifferenceHalalas';
const PAGE_SIZE = 15;

export function DailyReports() {
  const { profile } = useAuth();
  const { notify } = useToast();
  const [searchParams] = useSearchParams();

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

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
        const av = a[sortBy];
        const bv = b[sortBy];
        if (typeof av === 'string' && typeof bv === 'string') {
          return sortDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
        }
        return sortDir === 'desc' ? Number(bv) - Number(av) : Number(av) - Number(bv);
      });
  }, [
    reports,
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
        diff: acc.diff + r.depositDifferenceHalalas,
      }),
      { cash: 0, card: 0, expenses: 0, deposit: 0, total: 0, net: 0, diff: 0 },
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

  return (
    <div className="space-y-5">
      {/* Filters Card */}
      <section className="rounded-xl border border-[#E2E8E4] bg-white p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64746C]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث برقم التقرير، الفرع، الموظف، أو الملاحظات..."
              className="w-full rounded-lg border border-[#E2E8E4] bg-white py-2 pl-3 pr-9 text-xs text-[#1E2923] placeholder:text-[#9AA59F] focus:border-[#123D2C] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExcel}
              disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-xs font-medium text-[#123D2C] hover:bg-[#F5F7F5] disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={handleCsv}
              disabled={exporting || filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8E4] bg-white px-3 py-2 text-xs font-medium text-[#1E2923] hover:bg-[#F5F7F5] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => printReportsAsPdf(exportMeta)}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#123D2C] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1D5B40] disabled:opacity-50 whitespace-nowrap"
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
              className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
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
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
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
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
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
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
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
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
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
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 font-mono text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
          />

          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title="إلى تاريخ"
            className="rounded-lg border border-[#E2E8E4] bg-white px-2.5 py-2 font-mono text-xs text-[#1E2923] focus:border-[#123D2C] focus:outline-none"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8E4] pt-3 text-xs text-[#64746C]">
          <div className="flex items-center gap-3">
            <span>النتائج: <strong className="text-[#1E2923]">{filtered.length}</strong> تقرير</span>
            <span>·</span>
            <span>إجمالي المبيعات: <strong className="font-mono text-[#123D2C]" dir="ltr">{formatSARFromHalalas(summary.total)}</strong></span>
            <span>·</span>
            <span>صافي المبيعات: <strong className="font-mono text-[#198754]" dir="ltr">{formatSARFromHalalas(summary.net)}</strong></span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-md border border-[#E2E8E4] bg-white px-2 py-1 text-xs text-[#1E2923]"
            >
              <option value="reportDate">ترتيب حسب التاريخ</option>
              <option value="totalSalesHalalas">ترتيب حسب إجمالي المبيعات</option>
              <option value="netSalesHalalas">ترتيب حسب صافي المبيعات</option>
              <option value="depositDifferenceHalalas">ترتيب حسب فرق الإيداع</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E8E4] px-2 py-1 text-xs text-[#1E2923] hover:bg-[#F5F7F5]"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              <span>{sortDir === 'desc' ? 'تنازلي' : 'تصاعدي'}</span>
            </button>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[#1D5B40] hover:underline"
            >
              إعادة ضبط
            </button>
          </div>
        </div>
      </section>

      {/* Reports Data Grid */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E2E8E4] bg-[#F5F7F5] text-[#64746C]">
                <th className="px-4 py-3 font-semibold">التاريخ / الرقم</th>
                <th className="px-3 py-3 font-semibold">الفرع</th>
                <th className="px-3 py-3 font-semibold">الموظف</th>
                <th className="px-3 py-3 font-semibold">الكاش</th>
                <th className="px-3 py-3 font-semibold">الشبكة</th>
                <th className="px-3 py-3 font-semibold">إجمالي المبيعات</th>
                <th className="px-3 py-3 font-semibold">المصروفات</th>
                <th className="px-3 py-3 font-semibold">صافي المبيعات</th>
                <th className="px-3 py-3 font-semibold">الإيداع</th>
                <th className="px-3 py-3 font-semibold">فرق الإيداع</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E4]">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={12} className="px-4 py-4">
                      <div className="h-4 w-full animate-pulse rounded bg-[#F5F7F5]" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-12 text-center text-sm text-[#64746C]">
                    لا توجد تقارير مطابقة لمعايير البحث والتصفية الحالية.
                  </td>
                </tr>
              ) : (
                paginated.map((r) => (
                  <tr key={r.reportId} className="transition-colors hover:bg-[#F5F7F5]/80">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold text-[#1E2923] tabular-nums">{r.reportDate}</div>
                      <div className="mt-0.5 max-w-[140px] truncate font-mono text-[10px] text-[#64746C]" title={r.reportId}>
                        {r.reportId}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-medium text-[#1E2923]">{r.branchName}</td>
                    <td className="px-3 py-3 text-[#64746C]">
                      <div>{r.employeeName}</div>
                      <div className="mt-0.5 font-mono text-[10px]">{formatRiyadhDateTime(r.submittedAt)}</div>
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#1E2923]" dir="ltr">
                      {formatSARFromHalalas(r.cashHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#1E2923]" dir="ltr">
                      {formatSARFromHalalas(r.cardHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold tabular-nums text-[#123D2C]" dir="ltr">
                      {formatSARFromHalalas(r.totalSalesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#B7791F]" dir="ltr">
                      {formatSARFromHalalas(r.expensesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold tabular-nums text-[#198754]" dir="ltr">
                      {formatSARFromHalalas(r.netSalesHalalas, false)}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-[#1E2923]" dir="ltr">
                      {formatSARFromHalalas(r.depositHalalas, false)}
                    </td>
                    <td
                      className={`px-3 py-3 font-mono tabular-nums ${
                        r.depositDifferenceHalalas !== 0 ? 'font-semibold text-[#DC3545]' : 'text-[#64746C]'
                      }`}
                      dir="ltr"
                    >
                      {formatSARFromHalalas(r.depositDifferenceHalalas, false)}
                    </td>
                    <td className="px-3 py-3">
                      <ReportStatusText status={r.status} />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/reports/${r.reportId}`}
                        className="font-semibold text-[#123D2C] hover:underline whitespace-nowrap"
                      >
                        التفاصيل
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-[#E2E8E4] px-4 py-3 text-xs text-[#64746C]">
            <span>
              صفحة {page} من {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8E4] px-2.5 py-1.5 text-[#1E2923] hover:bg-[#F5F7F5] disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                <span>السابق</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8E4] px-2.5 py-1.5 text-[#1E2923] hover:bg-[#F5F7F5] disabled:opacity-40"
              >
                <span>التالي</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
