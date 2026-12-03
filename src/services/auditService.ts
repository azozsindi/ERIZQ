import { AuditAction, AuditLog } from '../types/erizq';
import { apiGetJson } from './apiClient';

export async function fetchAuditLogs(options?: {
  action?: AuditAction | 'all';
  maxResults?: number;
}): Promise<AuditLog[]> {
  const params = new URLSearchParams();
  if (options?.action && options.action !== 'all') {
    params.set('action', options.action);
  }
  if (options?.maxResults) {
    params.set('limit', String(options.maxResults));
  }
  const qs = params.toString();
  const data = await apiGetJson<{ logs: AuditLog[] }>(`/api/audit-logs${qs ? `?${qs}` : ''}`);
  return data.logs;
}

export async function fetchAuditLogsForReport(reportId: string): Promise<AuditLog[]> {
  try {
    const params = new URLSearchParams({ reportId, limit: '50' });
    const data = await apiGetJson<{ logs: AuditLog[] }>(`/api/audit-logs?${params.toString()}`);
    return data.logs;
  } catch {
    // Non-admins do not have access to global audit logs; return empty gracefully in report detail view
    return [];
  }
}
