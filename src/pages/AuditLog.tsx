import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, RefreshCw, Search, Shield } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { fetchAuditLogs } from '../services/auditService';
import { parseArabicError } from '../services/firestoreError';
import { AuditAction, AuditLog } from '../types/erizq';
import { AUDIT_ACTION_LABELS, formatRiyadhDateTime } from '../utils/finance';

export function AuditLogPage() {
  const { notify } = useToast();

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState<AuditAction | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const list = await fetchAuditLogs({ action: actionFilter, maxResults: 250 });
      setLogs(list);
    } catch (err) {
      notify('error', 'تعذر تحميل سجل التدقيق', parseArabicError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => {
      const hay = `${l.actorName} ${l.branchName} ${l.reportId} ${l.reason} ${AUDIT_ACTION_LABELS[l.action] || l.action}`.toLowerCase();
      return hay.includes(q);
    });
  }, [logs, searchTerm]);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#111111]" />
              <h2 className="text-base font-bold text-[#161513]">سجل التدقيق المالي والإداري (غير قابل للحذف)</h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              يتم توثيق كافة عمليات الإرسال والتعديل والاعتماد وإدارة الفروع والموظفين تلقائياً بالتاريخ والوقت.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث بالمستخدم، الفرع، التقرير، السبب..."
                className="w-full rounded-lg border border-[#E6E3DC] py-2 pl-3 pr-9 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as AuditAction | 'all')}
              className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513]"
            >
              <option value="all">جميع أنواع العمليات</option>
              {(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).map((key) => (
                <option key={key} value={key}>
                  {AUDIT_ACTION_LABELS[key]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-right text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 font-semibold">التاريخ والوقت</th>
                <th className="px-3 py-3 font-semibold">نوع العملية</th>
                <th className="px-3 py-3 font-semibold">المستخدم المنفّذ</th>
                <th className="px-3 py-3 font-semibold">الفرع / التقرير</th>
                <th className="px-3 py-3 font-semibold">السبب / التفاصيل</th>
                <th className="px-4 py-3 font-semibold">المقارنة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6E6A63]">
                    جاري تحميل سجل التدقيق...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6E6A63]">
                    لا توجد سجلات تدقيق مطابقة للتصفية الحالية.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => {
                  const isOpen = expandedId === log.auditId;
                  return (
                    <React.Fragment key={log.auditId}>
                      <tr className="hover:bg-[#F6F5F2]/70">
                        <td className="px-4 py-3 font-mono text-[#6E6A63] tabular-nums">
                          {formatRiyadhDateTime(log.timestamp)}
                        </td>
                        <td className="px-3 py-3 font-semibold text-[#111111]">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </td>
                        <td className="px-3 py-3 font-medium text-[#161513]">{log.actorName}</td>
                        <td className="px-3 py-3 text-[#6E6A63]">
                          <div>{log.branchName || 'الإدارة العامة'}</div>
                          {log.reportId && (
                            <Link
                              to={`/reports/${log.reportId}`}
                              className="font-mono text-[10px] text-[#262421] hover:underline"
                            >
                              {log.reportId}
                            </Link>
                          )}
                        </td>
                        <td className="max-w-xs truncate px-3 py-3 text-[#161513]" title={log.reason}>
                          {log.reason || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : log.auditId)}
                            className="inline-flex items-center gap-1 font-medium text-[#111111] hover:underline"
                          >
                            <span>{isOpen ? 'إخفاء' : 'عرض القيم'}</span>
                            {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#F6F5F2]/60">
                          <td colSpan={6} className="px-5 py-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                              <div className="rounded-lg border border-[#E6E3DC] bg-white p-3.5">
                                <p className="mb-2 text-[11px] font-bold text-[#6E6A63]">القيم السابقة</p>
                                <pre
                                  dir="ltr"
                                  className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#161513]"
                                >
                                  {JSON.stringify(log.previousValues || {}, null, 2)}
                                </pre>
                              </div>
                              <div className="rounded-lg border border-[#E6E3DC] bg-white p-3.5">
                                <p className="mb-2 text-[11px] font-bold text-[#111111]">القيم الجديدة</p>
                                <pre
                                  dir="ltr"
                                  className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#111111]"
                                >
                                  {JSON.stringify(log.newValues || {}, null, 2)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
