import { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'branch' | 'employee';
export type AccountStatus = 'active' | 'inactive';
export type BranchStatus = 'active' | 'inactive';
export type ReportStatus = 'submitted' | 'pending_approval' | 'needs_amendment' | 'approved';

export type AuditAction =
  | 'report_created'
  | 'report_amended'
  | 'report_deleted'
  | 'amendment_requested'
  | 'amendment_approved'
  | 'amendment_rejected'
  | 'branch_created'
  | 'branch_updated'
  | 'branch_deleted'
  | 'branch_status_changed'
  | 'employee_created'
  | 'employee_updated'
  | 'employee_deleted'
  | 'employee_status_changed'
  | 'role_changed'
  | 'settings_updated';

export interface UserProfile {
  uid: string;
  fullName: string;
  username: string;
  email: string;
  branchId: string;
  branchName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastLoginAt?: Timestamp;
}

export interface Branch {
  branchId: string;
  branchName: string;
  branchCode: string;
  location: string;
  managerId: string;
  managerName: string;
  status: BranchStatus;
  operatingDays: number[]; // 0=Sun .. 6=Sat
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FinancialSnapshot {
  cashHalalas: number;
  cardHalalas: number;
  expensesHalalas: number;
  depositHalalas: number;
  totalSalesHalalas: number;
  netSalesHalalas: number;
  depositDifferenceHalalas: number;
  notes?: string;
  reason?: string;
  requestedBy?: string;
  requestedByName?: string;
  requestedAt?: string;
}

export interface DailyReport {
  reportId: string;
  reportDate: string; // YYYY-MM-DD (Asia/Riyadh)
  reportMonth: string; // YYYY-MM
  reportYear: number;
  branchId: string;
  branchName: string;
  branchManagerId: string;
  employeeId: string;
  employeeName: string;
  cashHalalas: number;
  cardHalalas: number;
  expensesHalalas: number;
  depositHalalas: number;
  totalSalesHalalas: number;
  netSalesHalalas: number;
  depositDifferenceHalalas: number;
  cash: number;
  card: number;
  expenses: number;
  deposit: number;
  totalSales: number;
  netSales: number;
  depositDifference: number;
  notes: string;
  status: ReportStatus;
  amendmentVersion: number;
  amendmentReason: string;
  originalValues: FinancialSnapshot;
  pendingAmendment?: FinancialSnapshot | null;
  createdAt: Timestamp;
  submittedAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AuditLog {
  auditId: string;
  action: AuditAction;
  actorId: string;
  actorName: string;
  branchId: string;
  branchName: string;
  reportId: string;
  previousValues: Record<string, unknown>;
  newValues: Record<string, unknown>;
  reason: string;
  timestamp: Timestamp;
}

export interface AppNotification {
  notificationId: string;
  recipientId: string;
  title: string;
  message: string;
  type: 'report' | 'amendment' | 'missing' | 'system';
  read: boolean;
  link: string;
  createdAt: Timestamp;
}

export interface SystemSettings {
  applicationName: string;
  timezone: string;
  currency: string;
  allowBackdatedReports: boolean;
  maxBackdateDays: number;
  requireNotesOnDepositDiff: boolean;
  depositDiffThresholdHalalas: number;
  defaultOperatingDays: number[];
  updatedAt: Timestamp;
}

export interface CalculatedFinancials {
  cashHalalas: number;
  cardHalalas: number;
  expensesHalalas: number;
  depositHalalas: number;
  totalSalesHalalas: number;
  netSalesHalalas: number;
  depositDifferenceHalalas: number;
  cash: number;
  card: number;
  expenses: number;
  deposit: number;
  totalSales: number;
  netSales: number;
  depositDifference: number;
}
