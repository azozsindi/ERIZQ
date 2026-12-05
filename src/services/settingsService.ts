import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AppNotification, SystemSettings, UserProfile } from '../types/erizq';
import { createAuditLog } from './auditService';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export const DEFAULT_SYSTEM_SETTINGS: Omit<SystemSettings, 'updatedAt'> = {
  applicationName: 'ERIZQ – نظام إدارة تقارير المبيعات اليومية',
  timezone: 'Asia/Riyadh',
  currency: 'SAR',
  allowBackdatedReports: true,
  maxBackdateDays: 7,
  requireNotesOnDepositDiff: false,
  depositDiffThresholdHalalas: 5000, // 50 SAR
  defaultOperatingDays: [0, 1, 2, 3, 4, 5, 6],
};

export async function fetchSystemSettings(): Promise<SystemSettings | null> {
  const path = 'systemSettings/global';
  try {
    const snap = await getDoc(doc(db, 'systemSettings', 'global'));
    return snap.exists() ? (snap.data() as SystemSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSystemSettings(
  next: Omit<SystemSettings, 'updatedAt'>,
  previous: SystemSettings | null,
  actor: UserProfile,
): Promise<void> {
  const path = 'systemSettings/global';
  const payload = {
    applicationName: next.applicationName.trim().slice(0, 100),
    timezone: next.timezone.trim().slice(0, 60) || 'Asia/Riyadh',
    currency: next.currency.trim().slice(0, 10) || 'SAR',
    allowBackdatedReports: Boolean(next.allowBackdatedReports),
    maxBackdateDays: Math.min(90, Math.max(0, Math.round(next.maxBackdateDays))),
    requireNotesOnDepositDiff: Boolean(next.requireNotesOnDepositDiff),
    depositDiffThresholdHalalas: Math.max(0, Math.round(next.depositDiffThresholdHalalas)),
    defaultOperatingDays:
      next.defaultOperatingDays.length > 0 ? next.defaultOperatingDays : [0, 1, 2, 3, 4, 5, 6],
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'systemSettings', 'global'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  await createAuditLog({
    action: 'settings_updated',
    actorId: actor.uid,
    actorName: actor.fullName,
    previousValues: previous
      ? {
          allowBackdatedReports: previous.allowBackdatedReports,
          maxBackdateDays: previous.maxBackdateDays,
          requireNotesOnDepositDiff: previous.requireNotesOnDepositDiff,
          depositDiffThresholdHalalas: previous.depositDiffThresholdHalalas,
        }
      : {},
    newValues: {
      allowBackdatedReports: payload.allowBackdatedReports,
      maxBackdateDays: payload.maxBackdateDays,
      requireNotesOnDepositDiff: payload.requireNotesOnDepositDiff,
      depositDiffThresholdHalalas: payload.depositDiffThresholdHalalas,
    },
    reason: 'تحديث إعدادات وضوابط التقارير اليومية',
  });
}

export async function fetchNotificationsForUser(profile: UserProfile): Promise<AppNotification[]> {
  const path = 'notifications';
  try {
    const targetRecipient = profile.role === 'admin' ? 'admins' : profile.uid;
    const q = query(
      collection(db, path),
      where('recipientId', '==', targetRecipient),
      limit(50),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as AppNotification);
    return items.sort((a, b) => {
      const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
      const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch {
    return [];
  }
}

export function subscribeToNotificationsForUser(
  profile: UserProfile,
  onUpdate: (items: AppNotification[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = 'notifications';
  const targetRecipient = profile.role === 'admin' ? 'admins' : profile.uid;
  const q = query(
    collection(db, path),
    where('recipientId', '==', targetRecipient),
    limit(50),
  );

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as AppNotification)
        .sort((a, b) => {
          const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
          return tb - ta;
        });
      onUpdate(items);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(items: AppNotification[]): Promise<void> {
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  await Promise.allSettled(
    unread.map((n) => updateDoc(doc(db, 'notifications', n.notificationId), { read: true })),
  );
}
