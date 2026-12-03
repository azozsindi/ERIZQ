import { Branch, DailyReport, UserProfile } from '../types/erizq';
import { apiGetJson, apiPostJson } from './apiClient';

export function buildReportId(branchId: string, reportDate: string): string {
  return `${branchId}_${reportDate}`;
}

export async function checkDuplicateReport(branchId: string, reportDate: string): Promise<boolean> {
  if (!branchId || !reportDate) return false;
  try {
    const params = new URLSearchParams({ branchId, reportDate });
    const data = await apiGetJson<{ exists: boolean }>(`/api/reports/check-duplicate?${params.toString()}`);
    return data.exists;
  } catch {
    return false;
  }
}

export interface SubmitDailyReportInput {
  reportDate: string;
  branch: Branch;
  cash: number;
  card: number;
  expenses: number;
  deposit: number;
  notes: string;
}

export async function submitDailyReport(
  input: SubmitDailyReportInput,
  _actor: UserProfile,
): Promise<DailyReport> {
  const data = await apiPostJson<{ report: DailyReport }>('/api/reports', {
    reportDate: input.reportDate,
    branchId: input.branch.branchId,
    cash: input.cash,
    card: input.card,
    expenses: input.expenses,
    deposit: input.deposit,
    notes: input.notes,
  });
  return data.report;
}

export async function fetchReportsForUser(
  _profile: UserProfile,
  options?: { maxResults?: number },
): Promise<DailyReport[]> {
  const params = new URLSearchParams();
  if (options?.maxResults) {
    params.set('limit', String(options.maxResults));
  }
  const qs = params.toString();
  const data = await apiGetJson<{ reports: DailyReport[] }>(`/api/reports${qs ? `?${qs}` : ''}`);
  return data.reports;
}

export async function fetchReportById(reportId: string): Promise<DailyReport | null> {
  try {
    const data = await apiGetJson<{ report: DailyReport }>(
      `/api/reports/${encodeURIComponent(reportId)}`,
    );
    return data.report;
  } catch (err) {
    if (err instanceof Error && err.message.includes('غير موجود')) {
      return null;
    }
    throw err;
  }
}

export interface AmendReportInput {
  cash: number;
  card: number;
  expenses: number;
  deposit: number;
  notes: string;
  reason: string;
}

export async function adminAmendReport(
  report: DailyReport,
  input: AmendReportInput,
  _actor: UserProfile,
): Promise<void> {
  await apiPostJson<{ report: DailyReport }>(
    `/api/reports/${encodeURIComponent(report.reportId)}/amend`,
    input,
  );
}

export async function requestReportAmendment(
  report: DailyReport,
  input: AmendReportInput,
  _actor: UserProfile,
): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/reports/${encodeURIComponent(report.reportId)}/request-amendment`,
    input,
  );
}

export async function approvePendingAmendment(
  report: DailyReport,
  _actor: UserProfile,
): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/reports/${encodeURIComponent(report.reportId)}/approve-amendment`,
  );
}

export async function rejectPendingAmendment(
  report: DailyReport,
  rejectionReason: string,
  _actor: UserProfile,
): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/reports/${encodeURIComponent(report.reportId)}/reject-amendment`,
    { reason: rejectionReason },
  );
}

export async function approveSubmittedReport(
  report: DailyReport,
  _actor: UserProfile,
): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/reports/${encodeURIComponent(report.reportId)}/approve`,
  );
}
