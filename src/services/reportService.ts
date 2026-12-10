import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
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

function isExplicitValidationRejection(err: unknown): boolean {
  return (
    err instanceof ApiHttpError &&
    err.status === 400 &&
    err.code !== 'API_UNAVAILABLE'
  );
}

export async function submitDailyReport(
  input: SubmitDailyReportInput,
  actor: UserProfile,
): Promise<DailyReport> {
  // Authoritative server-side financial validation when Express API is reachable;
  // seamlessly falls back to local integer-halalas validation (also enforced by Firestore rules) on static hosting.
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
    if (isExplicitValidationRejection(err)) {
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

  const safeBranchName =
    (input.branch.branchName || '').trim().slice(0, 120).length >= 2
      ? (input.branch.branchName || '').trim().slice(0, 120)
      : 'فرع ERIZQ';
  const safeEmployeeName =
    (actor.fullName || actor.username || '').trim().slice(0, 120).length >= 2
      ? (actor.fullName || actor.username || '').trim().slice(0, 120)
      : safeBranchName;

  const cashHalalas = Math.trunc(Math.round(validated.cashHalalas));
  const cardHalalas = Math.trunc(Math.round(validated.cardHalalas));
  const expensesHalalas = Math.trunc(Math.round(validated.expensesHalalas));
  const depositHalalas = Math.trunc(Math.round(validated.depositHalalas));
  const totalSalesHalalas = cashHalalas + cardHalalas;
  const netSalesHalalas = totalSalesHalalas - expensesHalalas;
  const depositDifferenceHalalas = cashHalalas - depositHalalas;

  const originalValues: FinancialSnapshot = {
    cashHalalas,
    cardHalalas,
    expensesHalalas,
    depositHalalas,
    totalSalesHalalas,
    netSalesHalalas,
    depositDifferenceHalalas,
    notes: validated.notes,
  };

  const reportPayload = {
    reportId,
    reportDate: validated.reportDate,
    reportMonth: validated.reportMonth,
    reportYear: Math.trunc(Number(validated.reportDate.slice(0, 4))),
    branchId: input.branch.branchId,
    branchName: safeBranchName,
    branchManagerId: (input.branch.managerId || '').slice(0, 128),
    employeeId: actor.uid,
    employeeName: safeEmployeeName,
    cashHalalas,
    cardHalalas,
    expensesHalalas,
    depositHalalas,
    totalSalesHalalas,
    netSalesHalalas,
    depositDifferenceHalalas,
    cash: cashHalalas / 100,
    card: cardHalalas / 100,
    expenses: expensesHalalas / 100,
    deposit: depositHalalas / 100,
    totalSales: totalSalesHalalas / 100,
    netSales: netSalesHalalas / 100,
    depositDifference: depositDifferenceHalalas / 100,
    notes: validated.notes,
    status: 'submitted' as ReportStatus,
    amendmentVersion: 0,
    amendmentReason: '',
    originalValues,
    createdAt: serverTimestamp(),
    submittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // Safe duplicate check: if the document exists for this branch/employee, getDoc succeeds and flags DUPLICATE_REPORT.
  // If it does not exist yet, Firestore rules with existing() on allow get may throw permission-denied — ignore and proceed to setDoc (allow create).
  let existsAlready = false;
  try {
    const existingSnap = await getDoc(reportRef);
    existsAlready = existingSnap.exists();
  } catch {
    existsAlready = false;
  }
  if (existsAlready) {
    throw new Error('DUPLICATE_REPORT');
  }

  try {
    await setDoc(reportRef, reportPayload);
  } catch (error) {
    // If another submission raced and created the document first, confirm whether it now exists
    try {
      const checkSnap = await getDoc(reportRef);
      if (checkSnap.exists()) {
        throw new Error('DUPLICATE_REPORT');
      }
    } catch (dupErr) {
      if (dupErr instanceof Error && dupErr.message === 'DUPLICATE_REPORT') {
        throw dupErr;
      }
    }
    handleFirestoreError(error, OperationType.CREATE, `dailyReports/${reportId}`);
  }

  try {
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
  } catch (auditErr) {
    console.warn('Non-blocking audit log error after report creation:', auditErr);
  }

  try {
    const notifId = generateRecordId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      recipientId: 'admins',
      title: `تقرير مبيعات جديد — ${input.branch.branchName}`,
      message: `تم استلام تقرير فرع ${input.branch.branchName} ليوم ${validated.reportDate} بإجمالي مبيعات ${validated.totalSales.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س · الإيداع: ${validated.deposit.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
      type: 'report',
      read: false,
      link: `/reports/${reportId}`,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification
  }

  try {
    const savedSnap = await getDoc(reportRef);
    if (savedSnap.exists()) {
      return savedSnap.data() as DailyReport;
    }
  } catch {
    // Return locally constructed report if immediate readback fails
  }
  return {
    ...reportPayload,
    createdAt: new Date(),
    submittedAt: new Date(),
    updatedAt: new Date(),
  } as unknown as DailyReport;
}

function sortReportsDesc(reports: DailyReport[]): DailyReport[] {
  return [...reports].sort((a, b) => b.reportDate.localeCompare(a.reportDate));
}

export async function fetchReportsForUser(
  profile: UserProfile,
  options?: { maxResults?: number },
): Promise<DailyReport[]> {
  const path = 'dailyReports';
  const maxItems = options?.maxResults ?? 500;
  try {
    if (profile.role === 'admin') {
      const q = query(collection(db, path), orderBy('reportDate', 'desc'), limit(maxItems));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as DailyReport);
    }

    if (profile.role === 'branch' || profile.role === 'employee') {
      if (profile.branchId) {
        // Query without orderBy to avoid requiring composite Firestore indexes
        try {
          const q = query(
            collection(db, path),
            where('branchId', '==', profile.branchId),
            limit(maxItems),
          );
          const snap = await getDocs(q);
          return sortReportsDesc(snap.docs.map((d) => d.data() as DailyReport));
        } catch {
          // Fallback to direct ownership/manager filters that never depend on rules get()
        }
      }

      const [mgrSnap, empSnap] = await Promise.all([
        getDocs(query(collection(db, path), where('branchManagerId', '==', profile.uid), limit(maxItems))).catch(
          () => null,
        ),
        getDocs(query(collection(db, path), where('employeeId', '==', profile.uid), limit(maxItems))).catch(
          () => null,
        ),
      ]);
      const merged = new Map<string, DailyReport>();
      mgrSnap?.docs.forEach((d) => {
        const item = d.data() as DailyReport;
        merged.set(item.reportId, item);
      });
      empSnap?.docs.forEach((d) => {
        const item = d.data() as DailyReport;
        merged.set(item.reportId, item);
      });
      return sortReportsDesc(Array.from(merged.values()));
    }

    return [];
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

/**
 * Fetches chronological reports for a single branch to compute exact carried-over cash balances.
 * Uses only where('branchId', '==', branchId) to avoid composite Firestore index requirements.
 */
export async function fetchBranchReportsForCarryover(
  branchId: string,
  maxResults = 500,
): Promise<DailyReport[]> {
  if (!branchId) return [];
  try {
    const q = query(
      collection(db, 'dailyReports'),
      where('branchId', '==', branchId),
      limit(maxResults),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DailyReport)
      .sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  } catch {
    return [];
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
    if (isExplicitValidationRejection(err)) {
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

export async function branchEditReport(
  report: DailyReport,
  input: AmendReportInput,
  actor: UserProfile,
): Promise<void> {
  if (actor.role !== 'admin' && report.status === 'approved') {
    throw new Error('لا يمكن للفرع تعديل التقرير بعد اعتماده من الإدارة. التعديل متاح للإدارة فقط.');
  }
  if (actor.role !== 'admin' && report.status !== 'submitted' && report.status !== 'needs_amendment') {
    throw new Error('لا يمكن تعديل هذا التقرير في حالته الحالية.');
  }

  const reasonText = input.reason.trim() || 'تعديل بيانات التقرير اليومي من قِبل الفرع';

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
    if (isExplicitValidationRejection(err)) {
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

  const cashHalalas = Math.trunc(Math.round(validated.cashHalalas));
  const cardHalalas = Math.trunc(Math.round(validated.cardHalalas));
  const expensesHalalas = Math.trunc(Math.round(validated.expensesHalalas));
  const depositHalalas = Math.trunc(Math.round(validated.depositHalalas));
  const totalSalesHalalas = cashHalalas + cardHalalas;
  const netSalesHalalas = totalSalesHalalas - expensesHalalas;
  const depositDifferenceHalalas = cashHalalas - depositHalalas;

  const path = `dailyReports/${report.reportId}`;
  try {
    await updateDoc(doc(db, 'dailyReports', report.reportId), {
      cashHalalas,
      cardHalalas,
      expensesHalalas,
      depositHalalas,
      totalSalesHalalas,
      netSalesHalalas,
      depositDifferenceHalalas,
      cash: cashHalalas / 100,
      card: cardHalalas / 100,
      expenses: expensesHalalas / 100,
      deposit: depositHalalas / 100,
      totalSales: totalSalesHalalas / 100,
      netSales: netSalesHalalas / 100,
      depositDifference: depositDifferenceHalalas / 100,
      notes: validated.notes,
      status: 'submitted' as ReportStatus,
      amendmentVersion: report.amendmentVersion + 1,
      amendmentReason: reasonText.slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  try {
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
        cash: cashHalalas / 100,
        card: cardHalalas / 100,
        expenses: expensesHalalas / 100,
        deposit: depositHalalas / 100,
        totalSales: totalSalesHalalas / 100,
        netSales: netSalesHalalas / 100,
        depositDifference: depositDifferenceHalalas / 100,
        notes: validated.notes,
      },
      reason: reasonText,
    });
  } catch {
    // non-blocking audit log
  }

  try {
    const notifId = generateRecordId('ntf');
    await setDoc(doc(db, 'notifications', notifId), {
      notificationId: notifId,
      recipientId: 'admins',
      title: `تعديل تقرير يومي — ${report.branchName}`,
      message: `تم تعديل تقرير فرع ${report.branchName} ليوم ${report.reportDate}: ${reasonText.slice(0, 120)}`,
      type: 'amendment',
      read: false,
      link: `/reports/${report.reportId}`,
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-blocking notification
  }
}

export async function requestReportAmendment(
  report: DailyReport,
  input: AmendReportInput,
  actor: UserProfile,
): Promise<void> {
  if (actor.role !== 'admin' && report.status === 'approved') {
    throw new Error('لا يمكن للفرع تعديل التقرير بعد اعتماده من الإدارة. التعديل متاح للإدارة فقط.');
  }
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
      message: `طلب فرع ${report.branchName} تعديل تقرير ${report.reportDate}: ${input.reason.trim().slice(0, 120)}`,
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

  if (report.employeeId && report.employeeId !== actor.uid) {
    try {
      const notifId = generateRecordId('ntf');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        recipientId: report.employeeId,
        title: `تم اعتماد تعديل تقرير ${report.reportDate}`,
        message: `اعتمدت الإدارة طلب تعديل تقرير فرع ${report.branchName} ليوم ${report.reportDate}.`,
        type: 'amendment',
        read: false,
        link: `/reports/${report.reportId}`,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-blocking
    }
  }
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

  if (report.employeeId && report.employeeId !== actor.uid) {
    try {
      const notifId = generateRecordId('ntf');
      const reasonMsg = rejectionReason.trim().slice(0, 140) || 'يرجى مراجعة التقرير وإعادة التعديل';
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        recipientId: report.employeeId,
        title: `ملاحظة على تقرير ${report.reportDate}`,
        message: `أعادت الإدارة تقرير ${report.reportDate} للتعديل: ${reasonMsg}`,
        type: 'amendment',
        read: false,
        link: `/reports/${report.reportId}`,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-blocking
    }
  }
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

  if (report.employeeId && report.employeeId !== actor.uid) {
    try {
      const notifId = generateRecordId('ntf');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        recipientId: report.employeeId,
        title: `تم اعتماد تقرير ${report.reportDate}`,
        message: `اعتمدت الإدارة التقرير المالي لفرع ${report.branchName} ليوم ${report.reportDate}.`,
        type: 'report',
        read: false,
        link: `/reports/${report.reportId}`,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-blocking
    }
  }
}

export async function deleteDailyReport(
  report: DailyReport,
  actor: UserProfile,
): Promise<void> {
  const path = `dailyReports/${report.reportId}`;
  try {
    await deleteDoc(doc(db, 'dailyReports', report.reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  try {
    await createAuditLog({
      action: 'report_deleted',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: report.branchId,
      branchName: report.branchName,
      reportId: report.reportId,
      previousValues: {
        reportDate: report.reportDate,
        cash: report.cash,
        card: report.card,
        expenses: report.expenses,
        deposit: report.deposit,
        totalSales: report.totalSales,
        netSales: report.netSales,
        depositDifference: report.depositDifference,
        notes: report.notes,
        status: report.status,
      },
      newValues: { deleted: true },
      reason: 'حذف تقرير يومي من لوحة الإدارة',
    });
  } catch (auditErr) {
    console.warn('Non-blocking audit log error after report deletion:', auditErr);
  }
}
