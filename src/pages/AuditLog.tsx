import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, RefreshCw, Search, Shield } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { fetchAuditLogs } from '../services/auditService';
import { parseArabicError } from '../services/firestoreError';
import { AuditAction, AuditLog } from '../types/erizq';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_LABELS_EN,
  formatRiyadhDateTime,
  getAuditActionLabel,
} from '../utils/finance';

export function AuditLogPage() {
  const { notify } = useToast();
  const { lang, bi } = useLanguage();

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
      notify(
        'error',
        bi('تعذر تحميل سجل التدقيق', 'Failed to load audit log'),
        parseArabicError(err),
      );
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
      const hay = `${l.actorName} ${l.branchName} ${l.reportId} ${l.reason} ${AUDIT_ACTION_LABELS[l.action] || ''} ${AUDIT_ACTION_LABELS_EN[l.action] || ''} ${l.action}`.toLowerCase();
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
              <h2 className="text-base font-bold text-[#161513]">
                {bi(
                  'سجل التدقيق المالي والإداري (غير قابل للحذف)',
                  'Financial & Administrative Audit Log (Immutable)',
                )}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              {bi(
                'يتم توثيق كافة عمليات الإرسال والتعديل والاعتماد وإدارة الفروع تلقائياً بالتاريخ والوقت.',
                'All report submissions, amendments, approvals, and branch updates are logged automatically with timestamps.',
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={bi(
                  'بحث بالمستخدم، الفرع، التقرير، السبب...',
                  'Search by user, branch, report, reason...',
                )}
                className="w-full rounded-lg border border-[#E6E3DC] py-2 pe-3 ps-9 text-xs text-[#161513] focus:border-[#111111] focus:outline-none"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as AuditAction | 'all')}
              className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2 text-xs text-[#161513]"
            >
              <option value="all">{bi('جميع أنواع العمليات', 'All Action Types')}</option>
              {(Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]).map((key) => (
                <option key={key} value={key}>
                  {getAuditActionLabel(key, lang)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#161513] hover:bg-[#F6F5F2]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-start text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#F6F5F2] text-[#6E6A63]">
                <th className="px-4 py-3 text-start font-semibold">
                  {bi('التاريخ والوقت', 'Date & Time')}
                </th>
                <th className="px-3 py-3 text-start font-semibold">
                  {bi('نوع العملية', 'Action Type')}
                </th>
                <th className="px-3 py-3 text-start font-semibold">
                  {bi('المستخدم المنفّذ', 'Performed By')}
                </th>
                <th className="px-3 py-3 text-start font-semibold">
                  {bi('الفرع / التقرير', 'Branch / Report')}
                </th>
                <th className="px-3 py-3 text-start font-semibold">
                  {bi('السبب / التفاصيل', 'Reason / Details')}
                </th>
                <th className="px-4 py-3 text-start font-semibold">
                  {bi('المقارنة', 'Diff')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E3DC]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6E6A63]">
                    {bi('جاري تحميل سجل التدقيق...', 'Loading audit log...')}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6E6A63]">
                    {bi(
                      'لا توجد سجلات تدقيق مطابقة للتصفية الحالية.',
                      'No audit records match the current filter.',
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((log) => {
                  const isOpen = expandedId === log.auditId;
                  return (
                    <React.Fragment key={log.auditId}>
                      <tr className="hover:bg-[#F6F5F2]/70">
                        <td className="px-4 py-3 font-mono text-[#6E6A63] tabular-nums">
                          {formatRiyadhDateTime(log.timestamp, lang)}
                        </td>
                        <td className="px-3 py-3 font-semibold text-[#111111]">
                          {getAuditActionLabel(log.action, lang)}
                        </td>
                        <td className="px-3 py-3 font-medium text-[#161513]">{log.actorName}</td>
                        <td className="px-3 py-3 text-[#6E6A63]">
                          <div>{log.branchName || bi('الإدارة العامة', 'Headquarters')}</div>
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
                            <span>
                              {isOpen ? bi('إخفاء', 'Hide') : bi('عرض القيم', 'View Values')}
                            </span>
                            {isOpen ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#F6F5F2]/60">
                          <td colSpan={6} className="px-5 py-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                              <div className="rounded-lg border border-[#E6E3DC] bg-white p-3.5">
                                <p className="mb-2 text-[11px] font-bold text-[#6E6A63]">
                                  {bi('القيم السابقة', 'Previous Values')}
                                </p>
                                <pre
                                  dir="ltr"
                                  className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#161513]"
                                >
                                  {JSON.stringify(log.previousValues || {}, null, 2)}
                                </pre>
                              </div>
                              <div className="rounded-lg border border-[#E6E3DC] bg-white p-3.5">
                                <p className="mb-2 text-[11px] font-bold text-[#111111]">
                                  {bi('القيم الجديدة', 'New Values')}
                                </p>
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
