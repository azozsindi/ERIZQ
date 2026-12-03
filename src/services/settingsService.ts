import { AppNotification, SystemSettings, UserProfile } from '../types/erizq';
import { apiGetJson, apiPostJson, apiPutJson } from './apiClient';

export const DEFAULT_SYSTEM_SETTINGS: Omit<SystemSettings, 'updatedAt'> = {
  applicationName: 'ERIZQ – نظام إدارة تقارير المبيعات اليومية',
  timezone: 'Asia/Riyadh',
  currency: 'SAR',
  allowBackdatedReports: true,
  maxBackdateDays: 7,
  requireNotesOnDepositDiff: true,
  depositDiffThresholdHalalas: 5000, // 50 SAR
  defaultOperatingDays: [0, 1, 2, 3, 4, 5, 6],
};

export async function fetchSystemSettings(): Promise<SystemSettings | null> {
  const data = await apiGetJson<{ settings: SystemSettings }>('/api/settings');
  return data.settings;
}

export async function saveSystemSettings(
  next: Omit<SystemSettings, 'updatedAt'>,
  _previous: SystemSettings | null,
  _actor: UserProfile,
): Promise<void> {
  await apiPutJson<{ settings: SystemSettings }>('/api/settings', next);
}

export async function fetchNotificationsForUser(_profile: UserProfile): Promise<AppNotification[]> {
  try {
    const data = await apiGetJson<{ notifications: AppNotification[] }>('/api/notifications');
    return data.notifications;
  } catch {
    return [];
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await apiPostJson<{ ok: boolean }>(
    `/api/notifications/${encodeURIComponent(notificationId)}/read`,
  );
}
