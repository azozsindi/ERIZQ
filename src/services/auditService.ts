import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { AuditAction, AuditLog } from '../types/erizq';
import { generateRecordId } from '../utils/finance';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export interface CreateAuditInput {
  action: AuditAction;
  actorId: string;
  actorName: string;
  branchId?: string;
  branchName?: string;
  reportId?: string;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  reason?: string;
}

export async function createAuditLog(input: CreateAuditInput): Promise<void> {
  const auditId = generateRecordId('aud');
  const path = `auditLogs/${auditId}`;
  try {
    await setDoc(doc(db, 'auditLogs', auditId), {
      auditId,
      action: input.action,
      actorId: input.actorId,
      actorName: input.actorName.slice(0, 120),
      branchId: (input.branchId || '').slice(0, 128),
      branchName: (input.branchName || '').slice(0, 120),
      reportId: (input.reportId || '').slice(0, 128),
      previousValues: input.previousValues || {},
      newValues: input.newValues || {},
      reason: (input.reason || '').slice(0, 500),
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function sortAuditLogsDesc(logs: AuditLog[]): AuditLog[] {
  return [...logs].sort((a, b) => {
    const ta = (a.timestamp as { toMillis?: () => number })?.toMillis?.() ?? 0;
    const tb = (b.timestamp as { toMillis?: () => number })?.toMillis?.() ?? 0;
    return tb - ta;
  });
}

export async function fetchAuditLogs(options?: {
  action?: AuditAction | 'all';
  maxResults?: number;
}): Promise<AuditLog[]> {
  const path = 'auditLogs';
  try {
    const max = options?.maxResults ?? 250;
    const q =
      options?.action && options.action !== 'all'
        ? query(collection(db, path), where('action', '==', options.action), limit(max))
        : query(collection(db, path), orderBy('timestamp', 'desc'), limit(max));

    const snap = await getDocs(q);
    return sortAuditLogsDesc(snap.docs.map((d) => d.data() as AuditLog));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAuditLogsForReport(reportId: string): Promise<AuditLog[]> {
  const path = 'auditLogs';
  try {
    const q = query(collection(db, path), where('reportId', '==', reportId), limit(50));
    const snap = await getDocs(q);
    return sortAuditLogsDesc(snap.docs.map((d) => d.data() as AuditLog));
  } catch {
    // Non-admins cannot read global auditLogs; return empty gracefully for report detail view
    return [];
  }
}
