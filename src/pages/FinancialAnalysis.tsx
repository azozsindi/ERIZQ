import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { parseArabicError } from '../services/firestoreError';
import { fetchReportsForUser } from '../services/reportService';
import { DailyReport } from '../types/erizq';
import {
  ARABIC_MONTHS,
  computeBranchCashLedger,
  formatSARFromHalalas,
  getRiyadhYear,
} from '../utils/finance';

export function FinancialAnalysis() {
  const { profile } = useAuth();
  const { notify } = useToast();

  const [reports, setReports] = useState<DailyReport[]>([]);
  const [selectedYear, setSelectedYear] = useState(String(getRiyadhYear()));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setLoading(true);
    fetchReportsForUser(profile, { maxResults: 1000 })
      .then((list) => {
        if (active) setReports(list);
      })
      .catch((err) => {
        if (active) notify('error', 'تعذر تحميل التحليل المالي', parseArabicError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid]);

  const yearReports = useMemo(
    () => reports.filter((r) => String(r.reportYear) === selectedYear),
    [reports, selectedYear],
  );

  const availableYears = useMemo(() => {
    const set = new Set<number>([getRiyadhYear()]);
    reports.forEach((r) => set.add(r.reportYear));
    return Array.from(set).sort((a, b) => b - a);
  }, [reports]);

  // 12-month sales & expenses trend
  const monthlyTrend = useMemo(() => {
    return ARABIC_MONTHS.map((m) => {
      const key = `${selectedYear}-${m.value}`;
      const rows = yearReports.filter((r) => r.reportMonth === key);
      const total = rows.reduce((s, r) => s + r.totalSalesHalalas, 0);
      const expenses = rows.reduce((s, r) => s + r.expensesHalalas, 0);
      const net = rows.reduce((s, r) => s + r.netSalesHalalas, 0);
      return {
        month: m.label,
        totalSales: Number((total / 100).toFixed(2)),
        expenses: Number((expenses / 100).toFixed(2)),
        netSales: Number((net / 100).toFixed(2)),
      };
    });
  }, [yearReports, selectedYear]);

  // Cash vs Card mix
  const paymentMix = useMemo(() => {
    const cash = yearReports.reduce((s, r) => s + r.cashHalalas, 0);
    const card = yearReports.reduce((s, r) => s + r.cardHalalas, 0);
    return {
      cash,
      card,
      total: cash + card,
      chart: [
        { name: 'مبيعات الكاش', value: Number((cash / 100).toFixed(2)), color: '#111111' },
        { name: 'مبيعات الشبكة', value: Number((card / 100).toFixed(2)), color: '#C6B697' },
      ],
    };
  }, [yearReports]);

  // Expenses ratio by branch
  const expenseRatioByBranch = useMemo(() => {
    const map = new Map<string, { branchName: string; totalSales: number; expenses: number }>();
    yearReports.forEach((r) => {
      const cur = map.get(r.branchId) || { branchName: r.branchName, totalSales: 0, expenses: 0 };
      cur.totalSales += r.totalSalesHalalas;
      cur.expenses += r.expensesHalalas;
      map.set(r.branchId, cur);
    });
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        ratio: item.totalSales > 0 ? Number(((item.expenses / item.totalSales) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.ratio - a.ratio);
  }, [yearReports]);

  const ledgerMap = useMemo(() => computeBranchCashLedger(reports), [reports]);

  // Carried-over cash balance log
  const carriedOverLog = useMemo(() => {
    return yearReports
      .map((r) => {
        const entry = ledgerMap.get(r.reportId);
        const requiredDepositHalalas =
          entry?.requiredDepositHalalas ?? r.cashHalalas - r.expensesHalalas;
        const carriedOverBalanceHalalas =
          entry?.carriedOverBalanceHalalas ?? requiredDepositHalalas - r.depositHalalas;
        return {
          report: r,
          requiredDepositHalalas,
          carriedOverBalanceHalalas,
        };
      })
      .filter((item) => item.carriedOverBalanceHalalas !== 0)
      .sort((a, b) => Math.abs(b.carriedOverBalanceHalalas) - Math.abs(a.carriedOverBalanceHalalas));
  }, [yearReports, ledgerMap]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#161513]">التحليل المالي المتقدم — عام {selectedYear}</h2>
          <p className="mt-1 text-xs text-[#6E6A63]">
            تحليل اتجاهات المبيعات الشهرية، نسب المصروفات، وتوزيع الكاش مقابل الشبكة، ورصد فوارق الإيداع البنكي.
          </p>
        </div>
        <select
          value={selectedYear}
          onChange={(e) => setSelectedYear(e.target.value)}
          className="rounded-lg border border-[#E6E3DC] bg-white px-3.5 py-2 font-mono text-xs font-semibold text-[#161513]"
        >
          {availableYears.map((y) => (
            <option key={y} value={String(y)}>
              السنة المالية {y}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-10 text-center text-sm text-[#6E6A63]">
          جاري تحليل البيانات المالية...
        </div>
      ) : yearReports.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-12 text-center text-sm text-[#6E6A63]">
          لا توجد تقارير مبيعات مسجلة لعام {selectedYear} حتى الآن.
        </div>
      ) : (
        <>
          {/* Yearly Trend + Payment Mix */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-8">
              <h3 className="text-sm font-bold text-[#161513]">الاتجاه الشهري للمبيعات والمصروفات ({selectedYear})</h3>
              <div className="mt-4 h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6E3DC" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6E6A63' }} />
                    <Tooltip
                      formatter={(v: unknown) => [`${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="totalSales" name="إجمالي المبيعات" fill="#111111" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" name="المصروفات" fill="#D69E2E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-4">
              <h3 className="text-sm font-bold text-[#161513]">توزيع وسائل الدفع (كاش مقابل شبكة)</h3>
              <div className="mt-2 h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentMix.chart}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {paymentMix.chart.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: unknown) => [`${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 space-y-2 border-t border-[#E6E3DC] pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6A63]">
                    مبيعات الكاش ({paymentMix.total > 0 ? ((paymentMix.cash / paymentMix.total) * 100).toFixed(1) : 0}%)
                  </span>
                  <span className="font-mono font-bold text-[#111111] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(paymentMix.cash)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6E6A63]">
                    مبيعات الشبكة ({paymentMix.total > 0 ? ((paymentMix.card / paymentMix.total) * 100).toFixed(1) : 0}%)
                  </span>
                  <span className="font-mono font-bold text-[#B45309] tabular-nums" dir="ltr">
                    {formatSARFromHalalas(paymentMix.card)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Expenses Analysis + Deposit Discrepancy Analysis */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
              <h3 className="text-sm font-bold text-[#161513]">تحليل نسبة المصروفات إلى المبيعات</h3>
              <p className="mt-0.5 text-xs text-[#6E6A63]">مقارنة كفاءة التحكم بالمصروفات لكل فرع</p>
              <div className="mt-4 space-y-4">
                {expenseRatioByBranch.map((b) => (
                  <div key={b.branchName}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#161513]">{b.branchName}</span>
                      <span className="font-mono text-[#6E6A63] tabular-nums">
                        {b.ratio}% · {formatSARFromHalalas(b.expenses)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#F6F5F2]">
                      <div
                        className="h-full rounded-full bg-[#262421]"
                        style={{ width: `${Math.min(100, b.ratio)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
              <h3 className="text-sm font-bold text-[#161513]">
                سجل الأرصدة المرحّلة للإيداع ({carriedOverLog.length} تقرير)
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6A63]">
                التقارير التي تبقى فيها رصيد نقدي مرحّل لليوم التالي (الإيداع المطلوب − الإيداع الفعلي)
              </p>

              {carriedOverLog.length === 0 ? (
                <div className="mt-4 rounded-lg bg-[#F6F5F2] py-8 text-center text-xs font-medium text-[#15803D]">
                  ممتاز — جميع تقارير عام {selectedYear} تم إيداع أرصدتها النقدية بالكامل دون ترحيل.
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E3DC] text-[#6E6A63]">
                        <th className="py-2 font-semibold">التاريخ</th>
                        <th className="py-2 font-semibold">الفرع</th>
                        <th className="py-2 font-semibold">المطلوب للإيداع</th>
                        <th className="py-2 font-semibold">الإيداع الفعلي</th>
                        <th className="py-2 font-semibold">الرصيد المرحّل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E3DC]">
                      {carriedOverLog.slice(0, 10).map(({ report: r, requiredDepositHalalas, carriedOverBalanceHalalas }) => (
                        <tr key={r.reportId} className="hover:bg-[#F6F5F2]/70">
                          <td className="py-2.5 font-mono text-[#6E6A63]">{r.reportDate}</td>
                          <td className="py-2.5 font-medium text-[#161513]">
                            <Link to={`/reports/${r.reportId}`} className="hover:text-[#111111] hover:underline">
                              {r.branchName}
                            </Link>
                          </td>
                          <td className="py-2.5 font-mono font-semibold text-[#111111] tabular-nums" dir="ltr">
                            {formatSARFromHalalas(requiredDepositHalalas, false)}
                          </td>
                          <td className="py-2.5 font-mono tabular-nums" dir="ltr">
                            {formatSARFromHalalas(r.depositHalalas, false)}
                          </td>
                          <td
                            className={`py-2.5 font-mono font-bold tabular-nums ${
                              carriedOverBalanceHalalas > 0 ? 'text-[#8F7748]' : 'text-[#B91C1C]'
                            }`}
                            dir="ltr"
                          >
                            {formatSARFromHalalas(carriedOverBalanceHalalas)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
