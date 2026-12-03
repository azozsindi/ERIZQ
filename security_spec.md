# ERIZQ Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Deterministic Report Uniqueness**: Every document in `/dailyReports/{reportId}` MUST have `reportId == branchId + '_' + reportDate`, preventing more than one daily report per branch per calendar day.
2. **Exact Integer Financial Calculations**: All monetary fields are validated in integer halalas (`cashHalalas`, `cardHalalas`, `expensesHalalas`, `depositHalalas` >= 0). Rules enforce:
   - `totalSalesHalalas == cashHalalas + cardHalalas`
   - `netSalesHalalas == totalSalesHalalas - expensesHalalas`
   - `depositDifferenceHalalas == cashHalalas - depositHalalas`
3. **Strict Branch Isolation**: Employees and branch managers can only submit reports for their assigned active branch (`users/{uid}.branchId == incoming().branchId`), and can never read or modify reports from other branches.
4. **Role Immutability & No Self-Elevation**: Non-admin users can never assign themselves `role: 'admin'` or change their `branchId`, `role`, or `accountStatus`. First-time user creation for non-admins MUST match a pre-provisioned `/userInvites/{inviteId}` document.
5. **Immutable Audit Trail**: Documents in `/auditLogs/{auditId}` are strictly append-only (`allow update, delete: if false;`), require `actorId == request.auth.uid`, and enforce `timestamp == request.time`.
6. **Verified Identity Enforcement**: Every write operation and admin privilege check requires `request.auth != null && request.auth.token.email_verified == true`.
7. **PII Isolation**: User profiles (`/users/{userId}`) and invitations (`/userInvites/{inviteId}`) restrict `get` to the owner or administrator and restrict `list` exclusively to administrators.
8. **Temporal Integrity**: `createdAt`, `submittedAt`, and `timestamp` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on update.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Privilege Escalation on Profile Create**: Non-admin submits `{ role: "admin", branchId: "br_1", ... }` to `/users/{uid}` without an admin invite -> `PERMISSION_DENIED`.
2. **Role Self-Update**: Employee sends `{ role: "admin" }` update to `/users/{uid}` -> `PERMISSION_DENIED`.
3. **Branch Hopping on Report Create**: Employee assigned to `br_arab` attempts to create `/dailyReports/br_redsea_2026-12-03` -> `PERMISSION_DENIED`.
4. **Tampered Financial Totals**: Employee submits `cashHalalas: 300000, cardHalalas: 500000, totalSalesHalalas: 999999` -> `PERMISSION_DENIED`.
5. **Negative Financial Amount**: User submits `expensesHalalas: -5000` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: User injects undocumented field `{ isApprovedBypass: true }` on `/dailyReports/{id}` -> `PERMISSION_DENIED`.
7. **Employee Direct Report Overwrite**: Employee attempts `update` on an already-submitted `/dailyReports/{id}` -> `PERMISSION_DENIED`.
8. **Audit Log Tampering / Deletion**: Even an admin attempts `update` or `delete` on `/auditLogs/{id}` -> `PERMISSION_DENIED`.
9. **Audit Actor Spoofing**: User creates `/auditLogs/{id}` with `actorId: "another_uid"` -> `PERMISSION_DENIED`.
10. **PII Cross-User Read**: Employee attempts `get` on `/users/{otherUid}` -> `PERMISSION_DENIED`.
11. **Unverified Admin Email Spoof**: Caller has `email: "AzozSindi23@gmail.com"` with `email_verified: false` -> `PERMISSION_DENIED`.
12. **Resource Poisoning / Invalid ID**: Caller writes to `/branches/` with a 500-char junk ID or 10KB `notes` field -> `PERMISSION_DENIED`.
