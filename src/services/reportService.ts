import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Branch,
  CalculatedFinancials,
  DailyReport,
  FinancialSnapshot,
  ReportStatus,
  UserProfile,
} from '../types/erizq';
import {
  calculateFinancialsFromHalalas,
  generateRecordId,
  getRiyadhTodayIso,
  parseMoneyToHalalas,
} from '../utils/finance';
import { ApiHttpError, apiPostJson } from './apiClient';
import { createAuditLog } from './auditService';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export function buildReportId(branchId: string, reportDate: string): string {
  return `${branchId}_${reportDate}`;
}

export async function checkDuplicateReport(branchId: string, reportDate: string): Promise<boolean> {
  const reportId = buildReportId(branchId, reportDate);
  try {
    const snap = await getDoc(doc(db, 'dailyReports', reportId));
    return snap.exists();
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

interface ServerValidationResponse extends CalculatedFinancials {
  valid: boolean;
  reportDate: string;
  reportMonth: string;
  reportYear: number;
  notes: string;
}

function validateLocally(
  reportDate: string,
  cash: number,
  card: number,
  expenses: number,
  deposit: number,
  notes: string,
): ServerValidationResponse {
  const today = getRiyadhTodayIso();
  if (reportDate > today) {
    throw new Error('لا يمكن إرسال تقرير مبيعات لتاريخ مستقبلي.');
  }
  const calc = calculateFinancialsFromHalalas(
    parseMoneyToHalalas(cash),
    parseMoneyToHalalas(card),
    parseMoneyToHalalas(expenses),
    parseMoneyToHalalas(deposit),
  );
  return {
    valid: true,
    reportDate,
    reportMonth: reportDate.slice(0, 7),
    reportYear: Number(reportDate.slice(0, 4)),
    ...calc,
    notes: notes.trim().slice(0, 1000),
  };
}

function isApiUnavailable(err: unknown): boolean {
  if (err instanceof ApiHttpError) {
    return (
      err.code === 'API_UNAVAILABLE' ||
      err.status === 404 ||
      err.status === 405 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504
    );
  }
  return (
    err instanceof TypeError ||
    err instanceof SyntaxError ||
    (err instanceof Error && err.message.includes('Failed to fetch'))
  );
}

export async function submitDailyReport(
  input: SubmitDailyReportInput,
  actor: UserProfile,
): Promise<DailyReport> {
  // Authoritative server-side financial validation (bound to erizq-9de0c token)
  let validated: ServerValidationResponse;
  try {
    validated = await apiPostJson<ServerValidationResponse>('/api/reports/validate', {
      reportDate: input.reportDate,
      cash: input.cash,
      card: input.card,
      expenses: input.expenses,
      deposit: input.deposit,
      notes: input.notes,
    });
  } catch (err) {
    if (!isApiUnavailable(err)) {
      throw err;
    }
    validated = validateLocally(
      input.reportDate,
      input.cash,
      input.card,
      input.expenses,
      input.deposit,
      input.notes,
    );
  }

  const reportId = buildReportId(input.branch.branchId, validated.reportDate);
  const reportRef = doc(db, 'dailyReports', reportId);

  const originalValues: FinancialSnapshot = {
    cashHalalas: validated.cashHalalas,
    cardHalalas: validated.cardHalalas,
    expensesHalalas: validated.expensesHalalas,
    depositHalalas: validated.depositHalalas,
    totalSalesHalalas: validated.totalSalesHalalas,
    netSalesHalalas: validated.netSalesHalalas,
    depositDifferenceHalalas: validated.depositDifferenceHalalas,
    notes: validated.notes,
  };

  try {
    await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(reportRef);
      if (existingSnap.exists()) {
        throw new Error('DUPLICATE_REPORT');
      }

      tx.set(reportRef, {
        reportId,
        reportDate: validated.reportDate,
        reportMonth: validated.reportMonth,
        reportYear: validated.reportYear,
        branchId: input.branch.branchId,
        branchName: input.branch.branchName,
        branchManagerId: input.branch.managerId || '',
        employeeId: actor.uid,
        employeeName: actor.fullName,
        cashHalalas: validated.cashHalalas,
        cardHalalas: validated.cardHalalas,
        expensesHalalas: validated.expensesHalalas,
        depositHalalas: validated.depositHalalas,
        totalSalesHalalas: validated.totalSalesHalalas,
        netSalesHalalas: validated.netSalesHalalas,
        depositDifferenceHalalas: validated.depositDifferenceHalalas,
        cash: validated.cash,
        card: validated.card,
        expenses: validated.expenses,
        deposit: validated.deposit,
        totalSales: validated.totalSales,
        netSales: validated.netSales,
        depositDifference: validated.depositDifference,
        notes: validated.notes,
        status: 'submitted' as ReportStatus,
        amendmentVersion: 0,
        amendmentReason: '',
        originalValues,
        pendingAmendment: null,
        createdAt: serverTimestamp(),
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_REPORT') {
      throw new Error('DUPLICATE_REPORT');
    }
    handleFirestoreError(error, OperationType.CREATE, `dailyReports/${reportId}`);
  }

  await createAuditLog({
    action: 'report_created',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: input.branch.branchId,
    branchName: input.branch.branchName,
    reportId,
    newValues: {
      reportDate: validated.reportDate,
      cash: validated.cash,
      card: validated.card,
      expenses: validated.expenses,
      deposit: validated.deposit,
      totalSales: validated.totalSales,
      netSales: validated.netSales,
      depositDifference: validated.depositDifference,
    },
    reason: 'إرسال تقرير المبيعات اليومي',
  });

  try {
    const notifId = generateRecordId('ntf');
    const hasDiff = validated.depositDifferenceHalalas !== 0;
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      recipientId: 'admins',
      title: hasDiff
        ? `تقرير جديد بفرق إيداع — ${input.branch.branchName}`
        : `تقرير مبيعات جديد — ${input.branch.branchName}`,
      message: `أرسل ${actor.fullName} تقرير يوم ${validated.reportDate} بإجمالي مبيعات ${validated.totalSales.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
      type: 'report',
      read: false,
      link: `/reports/${reportId}`,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification
  }

  const savedSnap = await getDoc(reportRef);
  if (!savedSnap.exists()) {
    throw new Error('تم الحفظ ولكن تعذر استرجاع التقرير.');
  }
  return savedSnap.data() as DailyReport;
}

export async function fetchReportsForUser(
  profile: UserProfile,
  options?: { maxResults?: number },
): Promise<DailyReport[]> {
  const path = 'dailyReports';
  const maxItems = options?.maxResults ?? 500;
  try {
    let q;
    if (profile.role === 'admin') {
      q = query(collection(db, path), orderBy('reportDate', 'desc'), limit(maxItems));
    } else if (profile.role === 'branch') {
      if (!profile.branchId) return [];
      q = query(
        collection(db, path),
        where('branchId', '==', profile.branchId),
        orderBy('reportDate', 'desc'),
        limit(maxItems),
      );
    } else {
      q = query(
        collection(db, path),
        where('employeeId', '==', profile.uid),
        orderBy('reportDate', 'desc'),
        limit(maxItems),
      );
    }
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DailyReport);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchReportById(reportId: string): Promise<DailyReport | null> {
  const path = `dailyReports/${reportId}`;
  try {
    const snap = await getDoc(doc(db, 'dailyReports', reportId));
    return snap.exists() ? (snap.data() as DailyReport) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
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
  actor: UserProfile,
): Promise<void> {
  if (!input.reason.trim()) {
    throw new Error('يجب إدخال سبب التعديل بشكل إلزامي.');
  }
  let validated: ServerValidationResponse;
  try {
    validated = await apiPostJson<ServerValidationResponse>('/api/reports/validate', {
      reportDate: report.reportDate,
      cash: input.cash,
      card: input.card,
      expenses: input.expenses,
      deposit: input.deposit,
      notes: input.notes,
    });
  } catch (err) {
    if (!isApiUnavailable(err)) {
      throw err;
    }
    validated = validateLocally(
      report.reportDate,
      input.cash,
      input.card,
      input.expenses,
      input.deposit,
      input.notes,
    );
  }

  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      cashHalalas: validated.cashHalalas,
      cardHalalas: validated.cardHalalas,
      expensesHalalas: validated.expensesHalalas,
      depositHalalas: validated.depositHalalas,
      totalSalesHalalas: validated.totalSalesHalalas,
      netSalesHalalas: validated.netSalesHalalas,
      depositDifferenceHalalas: validated.depositDifferenceHalalas,
      cash: validated.cash,
      card: validated.card,
      expenses: validated.expenses,
      deposit: validated.deposit,
      totalSales: validated.totalSales,
      netSales: validated.netSales,
      depositDifference: validated.depositDifference,
      notes: validated.notes,
      status: 'approved' as ReportStatus,
      amendmentVersion: report.amendmentVersion + 1,
      amendmentReason: input.reason.trim().slice(0, 500),
      pendingAmendment: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await createAuditLog({
    action: 'report_amended',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: report.branchId,
    branchName: report.branchName,
    reportId: report.reportId,
    previousValues: {
      cash: report.cash,
      card: report.card,
      expenses: report.expenses,
      deposit: report.deposit,
      totalSales: report.totalSales,
      netSales: report.netSales,
      depositDifference: report.depositDifference,
      notes: report.notes,
    },
    newValues: {
      cash: validated.cash,
      card: validated.card,
      expenses: validated.expenses,
      deposit: validated.deposit,
      totalSales: validated.totalSales,
      netSales: validated.netSales,
      depositDifference: validated.depositDifference,
      notes: validated.notes,
    },
    reason: input.reason.trim(),
  });
}

export async function requestReportAmendment(
  report: DailyReport,
  input: AmendReportInput,
  actor: UserProfile,
): Promise<void> {
  if (!input.reason.trim()) {
    throw new Error('يجب توضيح سبب طلب التعديل.');
  }

  const calc = calculateFinancialsFromHalalas(
    parseMoneyToHalalas(input.cash),
    parseMoneyToHalalas(input.card),
    parseMoneyToHalalas(input.expenses),
    parseMoneyToHalalas(input.deposit),
  );

  const pendingAmendment: FinancialSnapshot = {
    cashHalalas: calc.cashHalalas,
    cardHalalas: calc.cardHalalas,
    expensesHalalas: calc.expensesHalalas,
    depositHalalas: calc.depositHalalas,
    totalSalesHalalas: calc.totalSalesHalalas,
    netSalesHalalas: calc.netSalesHalalas,
    depositDifferenceHalalas: calc.depositDifferenceHalalas,
    notes: input.notes.trim().slice(0, 1000),
    reason: input.reason.trim().slice(0, 500),
    requestedBy: actor.uid,
    requestedByName: actor.fullName.slice(0, 120),
    requestedAt: new Date().toISOString(),
  };

  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      status: 'pending_approval' as ReportStatus,
      amendmentReason: input.reason.trim().slice(0, 500),
      pendingAmendment,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await createAuditLog({
    action: 'amendment_requested',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: report.branchId,
    branchName: report.branchName,
    reportId: report.reportId,
    previousValues: {
      cash: report.cash,
      card: report.card,
      expenses: report.expenses,
      deposit: report.deposit,
    },
    newValues: {
      requestedCash: calc.cash,
      requestedCard: calc.card,
      requestedExpenses: calc.expenses,
      requestedDeposit: calc.deposit,
    },
    reason: input.reason.trim(),
  });

  try {
    const notifId = generateRecordId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      recipientId: 'admins',
      title: `طلب تعديل تقرير — ${report.branchName}`,
      message: `طلب ${actor.fullName} تعديل تقرير ${report.reportDate}: ${input.reason.trim().slice(0, 120)}`,
      type: 'amendment',
      read: false,
      link: `/reports/${report.reportId}`,
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-blocking
  }
}

export async function approvePendingAmendment(
  report: DailyReport,
  actor: UserProfile,
): Promise<void> {
  if (!report.pendingAmendment) {
    throw new Error('لا يوجد طلب تعديل معلق لهذا التقرير.');
  }
  const p = report.pendingAmendment;
  const calc = calculateFinancialsFromHalalas(
    p.cashHalalas,
    p.cardHalalas,
    p.expensesHalalas,
    p.depositHalalas,
  );

  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      cashHalalas: calc.cashHalalas,
      cardHalalas: calc.cardHalalas,
      expensesHalalas: calc.expensesHalalas,
      depositHalalas: calc.depositHalalas,
      totalSalesHalalas: calc.totalSalesHalalas,
      netSalesHalalas: calc.netSalesHalalas,
      depositDifferenceHalalas: calc.depositDifferenceHalalas,
      cash: calc.cash,
      card: calc.card,
      expenses: calc.expenses,
      deposit: calc.deposit,
      totalSales: calc.totalSales,
      netSales: calc.netSales,
      depositDifference: calc.depositDifference,
      notes: (p.notes ?? report.notes).slice(0, 1000),
      status: 'approved' as ReportStatus,
      amendmentVersion: report.amendmentVersion + 1,
      amendmentReason: (p.reason || report.amendmentReason || 'اعتماد طلب التعديل').slice(0, 500),
      pendingAmendment: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await createAuditLog({
    action: 'amendment_approved',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: report.branchId,
    branchName: report.branchName,
    reportId: report.reportId,
    previousValues: {
      cash: report.cash,
      card: report.card,
      expenses: report.expenses,
      deposit: report.deposit,
      totalSales: report.totalSales,
      netSales: report.netSales,
    },
    newValues: {
      cash: calc.cash,
      card: calc.card,
      expenses: calc.expenses,
      deposit: calc.deposit,
      totalSales: calc.totalSales,
      netSales: calc.netSales,
    },
    reason: p.reason || 'اعتماد طلب التعديل من مدير النظام',
  });
}

export async function rejectPendingAmendment(
  report: DailyReport,
  rejectionReason: string,
  actor: UserProfile,
): Promise<void> {
  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      status: 'needs_amendment' as ReportStatus,
      amendmentReason: rejectionReason.trim().slice(0, 500) || 'تم رفض طلب التعديل',
      pendingAmendment: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await createAuditLog({
    action: 'amendment_rejected',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: report.branchId,
    branchName: report.branchName,
    reportId: report.reportId,
    previousValues: { pendingAmendment: report.pendingAmendment || {} },
    newValues: { status: 'needs_amendment' },
    reason: rejectionReason.trim() || 'تم رفض طلب التعديل',
  });
}

export async function approveSubmittedReport(
  report: DailyReport,
  actor: UserProfile,
): Promise<void> {
  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      status: 'approved' as ReportStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await createAuditLog({
    action: 'amendment_approved',
    actorId: actor.uid,
    actorName: actor.fullName,
    branchId: report.branchId,
    branchName: report.branchName,
    reportId: report.reportId,
    previousValues: { status: report.status },
    newValues: { status: 'approved' },
    reason: 'اعتماد التقرير اليومي بعد المراجعة المالية',
  });
}
