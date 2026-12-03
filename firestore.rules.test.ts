/**
 * ERIZQ Firestore Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against local Firestore emulator.
 */

export interface AdversarialTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
    role: 'admin' | 'branch_manager' | 'employee' | 'unauthenticated';
  };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenSecurityCases: AdversarialTestCase[] = [
  {
    id: 'DD-01',
    name: 'Privilege escalation on user profile creation',
    collection: 'users/emp_1',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { uid: 'emp_1', role: 'admin', accountStatus: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Employee attempting to self-elevate role on update',
    collection: 'users/emp_1',
    operation: 'update',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { role: 'admin', branchId: 'br_other' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Employee submitting report for unauthorized branch',
    collection: 'dailyReports/br_redsea_2026-12-03',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { reportId: 'br_redsea_2026-12-03', branchId: 'br_redsea', reportDate: '2026-12-03' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Tampered totalSalesHalalas mismatching cash + card',
    collection: 'dailyReports/br_arab_2026-12-03',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { cashHalalas: 300000, cardHalalas: 500000, totalSalesHalalas: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Negative financial amount in expenses',
    collection: 'dailyReports/br_arab_2026-12-03',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { cashHalalas: 100000, cardHalalas: 100000, expensesHalalas: -5000, depositHalalas: 100000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Shadow field injection on dailyReports',
    collection: 'dailyReports/br_arab_2026-12-03',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { isVerifiedBypass: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Employee overwriting an already submitted report',
    collection: 'dailyReports/br_arab_2026-12-03',
    operation: 'update',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { cashHalalas: 100000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Deleting or modifying immutable audit log',
    collection: 'auditLogs/aud_1',
    operation: 'delete',
    actor: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true, role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Audit log actorId spoofing',
    collection: 'auditLogs/aud_fake',
    operation: 'create',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    payload: { auditId: 'aud_fake', actorId: 'admin_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'PII cross-user read by non-owner employee',
    collection: 'users/emp_2',
    operation: 'get',
    actor: { uid: 'emp_1', email: 'emp@erizq.sa', email_verified: true, role: 'employee' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Unverified admin email spoof attempt',
    collection: 'branches/br_new',
    operation: 'create',
    actor: { uid: 'spoof_1', email: 'AzozSindi23@gmail.com', email_verified: false, role: 'unauthenticated' },
    payload: { branchId: 'br_new', branchName: 'Spoof Branch' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Resource poisoning with oversized document ID and notes',
    collection: `branches/${'a'.repeat(300)}`,
    operation: 'create',
    actor: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true, role: 'admin' },
    payload: { branchId: 'a'.repeat(300), notes: 'x'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
];
