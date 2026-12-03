import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import {
  db,
  hashPassword,
  makeId,
  revokeSessionToken,
  signSessionToken,
  timingSafeStringEqual,
  verifyPassword,
  verifySessionToken,
} from './server/db.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type UserRole = 'admin' | 'branch_manager' | 'employee';

interface DbUserRow {
  uid: string;
  full_name: string;
  username: string;
  password_hash?: string;
  branch_id: string;
  branch_name: string;
  role: UserRole;
  account_status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

interface DbBranchRow {
  branch_id: string;
  branch_name: string;
  branch_code: string;
  location: string;
  manager_id: string;
  manager_name: string;
  status: 'active' | 'inactive';
  operating_days: string;
  created_at: string;
  updated_at: string;
}

interface DbReportRow {
  report_id: string;
  report_date: string;
  report_month: string;
  report_year: number;
  branch_id: string;
  branch_name: string;
  branch_manager_id: string;
  employee_id: string;
  employee_name: string;
  cash_halalas: number;
  card_halalas: number;
  expenses_halalas: number;
  deposit_halalas: number;
  total_sales_halalas: number;
  net_sales_halalas: number;
  deposit_difference_halalas: number;
  notes: string;
  status: 'submitted' | 'pending_approval' | 'needs_amendment' | 'approved';
  amendment_version: number;
  amendment_reason: string;
  original_values: string;
  pending_amendment: string | null;
  created_at: string;
  submitted_at: string;
  updated_at: string;
}

interface DbAuditRow {
  audit_id: string;
  action: string;
  actor_id: string;
  actor_name: string;
  branch_id: string;
  branch_name: string;
  report_id: string;
  previous_values: string;
  new_values: string;
  reason: string;
  timestamp: string;
}

interface DbNotifRow {
  notification_id: string;
  recipient_id: string;
  title: string;
  message: string;
  type: 'report' | 'amendment' | 'missing' | 'system';
  read: number;
  link: string;
  created_at: string;
}

interface DbSettingsRow {
  setting_id: string;
  application_name: string;
  timezone: string;
  currency: string;
  allow_backdated_reports: number;
  max_backdate_days: number;
  require_notes_on_deposit_diff: number;
  deposit_diff_threshold_halalas: number;
  default_operating_days: string;
  updated_at: string;
}

interface AuthenticatedRequest extends Request {
  actor?: {
    uid: string;
    fullName: string;
    username: string;
    branchId: string;
    branchName: string;
    role: UserRole;
    accountStatus: 'active' | 'inactive';
  };
  rawToken?: string;
}

// ==================== SERIALIZERS ====================

function serializeUser(row: DbUserRow) {
  return {
    uid: row.uid,
    fullName: row.full_name,
    username: row.username,
    email: `${row.username.toLowerCase()}@erizq.local`,
    branchId: row.branch_id,
    branchName: row.branch_name,
    role: row.role,
    accountStatus: row.account_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || undefined,
  };
}

function serializeBranch(row: DbBranchRow) {
  let operatingDays: number[] = [0, 1, 2, 3, 4, 5, 6];
  try {
    const parsed = JSON.parse(row.operating_days);
    if (Array.isArray(parsed)) operatingDays = parsed;
  } catch {
    // default
  }
  return {
    branchId: row.branch_id,
    branchName: row.branch_name,
    branchCode: row.branch_code,
    location: row.location,
    managerId: row.manager_id,
    managerName: row.manager_name,
    status: row.status,
    operatingDays,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeReport(row: DbReportRow) {
  let originalValues = {};
  let pendingAmendment = null;
  try {
    originalValues = JSON.parse(row.original_values);
  } catch {
    originalValues = {};
  }
  if (row.pending_amendment) {
    try {
      pendingAmendment = JSON.parse(row.pending_amendment);
    } catch {
      pendingAmendment = null;
    }
  }
  return {
    reportId: row.report_id,
    reportDate: row.report_date,
    reportMonth: row.report_month,
    reportYear: row.report_year,
    branchId: row.branch_id,
    branchName: row.branch_name,
    branchManagerId: row.branch_manager_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    cashHalalas: row.cash_halalas,
    cardHalalas: row.card_halalas,
    expensesHalalas: row.expenses_halalas,
    depositHalalas: row.deposit_halalas,
    totalSalesHalalas: row.total_sales_halalas,
    netSalesHalalas: row.net_sales_halalas,
    depositDifferenceHalalas: row.deposit_difference_halalas,
    cash: row.cash_halalas / 100,
    card: row.card_halalas / 100,
    expenses: row.expenses_halalas / 100,
    deposit: row.deposit_halalas / 100,
    totalSales: row.total_sales_halalas / 100,
    netSales: row.net_sales_halalas / 100,
    depositDifference: row.deposit_difference_halalas / 100,
    notes: row.notes,
    status: row.status,
    amendmentVersion: row.amendment_version,
    amendmentReason: row.amendment_reason,
    originalValues,
    pendingAmendment,
    createdAt: row.created_at,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
  };
}

function serializeAudit(row: DbAuditRow) {
  let previousValues = {};
  let newValues = {};
  try {
    previousValues = JSON.parse(row.previous_values);
  } catch {
    previousValues = {};
  }
  try {
    newValues = JSON.parse(row.new_values);
  } catch {
    newValues = {};
  }
  return {
    auditId: row.audit_id,
    action: row.action,
    actorId: row.actor_id,
    actorName: row.actor_name,
    branchId: row.branch_id,
    branchName: row.branch_name,
    reportId: row.report_id,
    previousValues,
    newValues,
    reason: row.reason,
    timestamp: row.timestamp,
  };
}

function serializeSettings(row: DbSettingsRow) {
  let defaultOperatingDays: number[] = [0, 1, 2, 3, 4, 5, 6];
  try {
    const parsed = JSON.parse(row.default_operating_days);
    if (Array.isArray(parsed)) defaultOperatingDays = parsed;
  } catch {
    // default
  }
  return {
    applicationName: row.application_name,
    timezone: row.timezone,
    currency: row.currency,
    allowBackdatedReports: Boolean(row.allow_backdated_reports),
    maxBackdateDays: row.max_backdate_days,
    requireNotesOnDepositDiff: Boolean(row.require_notes_on_deposit_diff),
    depositDiffThresholdHalalas: row.deposit_diff_threshold_halalas,
    defaultOperatingDays,
    updatedAt: row.updated_at,
  };
}

// ==================== HELPERS ====================

function getRiyadhTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getRiyadhTimestampFormatted(): string {
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function toHalalas(value: unknown, fieldName: string): number {
  const num = typeof value === 'string' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isFinite(num) || Number.isNaN(num)) {
    throw new Error(`قيمة غير صالحة في حقل ${fieldName}.`);
  }
  if (num < 0) {
    throw new Error(`لا يُسمح بالقيم السالبة في حقل ${fieldName}.`);
  }
  if (num > 1_000_000_000) {
    throw new Error(`القيمة المدخلة في حقل ${fieldName} تتجاوز الحد الأقصى المسموح.`);
  }
  return Math.round(num * 100);
}

function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) str = `"${str.replace(/"/g, '""')}"`;
  return str;
}

function insertAuditLog(params: {
  action: string;
  actorId: string;
  actorName: string;
  branchId?: string;
  branchName?: string;
  reportId?: string;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  reason?: string;
}) {
  db.prepare(
    `INSERT INTO audit_logs (
      audit_id, action, actor_id, actor_name, branch_id, branch_name,
      report_id, previous_values, new_values, reason, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    makeId('aud'),
    params.action,
    params.actorId,
    params.actorName.slice(0, 120),
    (params.branchId || '').slice(0, 128),
    (params.branchName || '').slice(0, 120),
    (params.reportId || '').slice(0, 128),
    JSON.stringify(params.previousValues || {}),
    JSON.stringify(params.newValues || {}),
    (params.reason || '').slice(0, 500),
    new Date().toISOString(),
  );
}

function createNotification(params: {
  recipientId: string;
  title: string;
  message: string;
  type: 'report' | 'amendment' | 'missing' | 'system';
  link: string;
}) {
  db.prepare(
    `INSERT INTO notifications (
      notification_id, recipient_id, title, message, type, read, link, created_at
    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    makeId('ntf'),
    params.recipientId,
    params.title.slice(0, 150),
    params.message.slice(0, 500),
    params.type,
    params.link.slice(0, 200),
    new Date().toISOString(),
  );
}

const STATUS_LABELS_AR: Record<string, string> = {
  submitted: 'تم الإرسال',
  approved: 'معتمد',
  pending_approval: 'بانتظار الاعتماد',
  needs_amendment: 'يحتاج إلى تعديل',
};

// Sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'تم تجاوز الحد المسموح من المحاولات. يرجى الانتظار قليلاً.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// ==================== AUTH & RBAC MIDDLEWARE ====================

function hasAnyAdminAccount(): boolean {
  const row = db.prepare("SELECT uid FROM users WHERE role = 'admin' LIMIT 1").get();
  return Boolean(row);
}

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  if (!password) return null;
  const username = (process.env.ADMIN_USERNAME || 'Erizq').trim();
  return { username, password };
}

function ensureEnvAdminRow(username: string): DbUserRow {
  const existing = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(username) as DbUserRow | undefined;
  if (existing) return existing;

  const now = new Date().toISOString();
  const uid = 'usr_env_admin';
  const existingByUid = db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as DbUserRow | undefined;
  if (existingByUid) return existingByUid;

  db.prepare(
    `INSERT INTO users (
      uid, full_name, username, password_hash, branch_id, branch_name,
      role, account_status, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, '', 'الإدارة العامة', 'admin', 'active', ?, ?, ?)`,
  ).run(uid, 'مدير النظام', username, 'env_override', now, now, now);

  return db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as unknown as DbUserRow;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'جلسة غير صالحة أو منتهية الصلاحية.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE uid = ?').get(payload.uid) as DbUserRow | undefined;
  if (!user || user.account_status !== 'active') {
    res.status(403).json({ error: 'تم تعطيل هذا الحساب أو لم يعد نشطاً.' });
    return;
  }

  req.rawToken = token;
  req.actor = {
    uid: user.uid,
    fullName: user.full_name,
    username: user.username,
    branchId: user.branch_id,
    branchName: user.branch_name,
    role: user.role,
    accountStatus: user.account_status,
  };
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.actor || !roles.includes(req.actor.role)) {
      res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ هذا الإجراء.' });
      return;
    }
    next();
  };
}

// ==================== EXPRESS APP ====================

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ERIZQ Daily Sales Report API',
      storage: 'SQLite',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      todayRiyadh: getRiyadhTodayIso(),
    });
  });

  // ==================== AUTH ROUTES ====================

  app.get('/api/auth/status', (_req, res) => {
    const envAdmin = getEnvAdminCredentials();
    const needsSetup = !envAdmin && !hasAnyAdminAccount();
    res.json({
      needsSetup,
      suggestedUsername: (process.env.ADMIN_USERNAME || 'Erizq').trim(),
    });
  });

  // One-time first-run admin bootstrap (locks permanently once claimed or when ADMIN_PASSWORD env is set)
  app.post('/api/auth/setup-admin', rateLimiter(15, 60_000), (req, res) => {
    if (getEnvAdminCredentials() || hasAnyAdminAccount()) {
      res.status(409).json({ error: 'تم تفعيل حساب المدير مسبقاً. يرجى تسجيل الدخول مباشرة.' });
      return;
    }

    const { username, password, fullName } = req.body ?? {};
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanName = typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim().slice(0, 100) : 'مدير النظام';

    if (!/^[a-zA-Z0-9._-]{2,60}$/.test(cleanUsername)) {
      res.status(400).json({ error: 'اسم المستخدم يجب أن يحتوي على أحرف إنجليزية أو أرقام فقط (2-60 حرفاً).' });
      return;
    }
    if (cleanPassword.length < 6) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    const now = new Date().toISOString();
    const uid = makeId('usr');
    const hashed = hashPassword(cleanPassword);

    try {
      db.exec('BEGIN IMMEDIATE');
      if (hasAnyAdminAccount()) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'تم تفعيل حساب المدير مسبقاً.' });
        return;
      }
      db.prepare(
        `INSERT INTO users (
          uid, full_name, username, password_hash, branch_id, branch_name,
          role, account_status, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, '', 'الإدارة العامة', 'admin', 'active', ?, ?, ?)`,
      ).run(uid, cleanName, cleanUsername, hashed, now, now, now);
      db.exec('COMMIT');
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      res.status(409).json({ error: 'تعذر تفعيل حساب المدير. يرجى المحاولة مرة أخرى.' });
      return;
    }

    insertAuditLog({
      action: 'employee_created',
      actorId: uid,
      actorName: cleanName,
      newValues: { username: cleanUsername, role: 'admin' },
      reason: 'تفعيل حساب مدير النظام الأول في ERIZQ',
    });

    const userRow = db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as unknown as DbUserRow;
    const token = signSessionToken(uid);
    res.status(201).json({ token, user: serializeUser(userRow), assignedBranch: null });
  });

  // Username + Password Login
  app.post('/api/auth/login', rateLimiter(25, 60_000), (req, res) => {
    const { username, password } = req.body ?? {};
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanUsername || !cleanPassword) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      return;
    }

    // Check env-configured admin override first (always takes precedence if configured)
    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && cleanUsername.toLowerCase() === envAdmin.username.toLowerCase()) {
      if (!timingSafeStringEqual(cleanPassword, envAdmin.password)) {
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
        return;
      }
      const adminRow = ensureEnvAdminRow(envAdmin.username);
      const now = new Date().toISOString();
      db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE uid = ?').run(now, now, adminRow.uid);
      const refreshed = db.prepare('SELECT * FROM users WHERE uid = ?').get(adminRow.uid) as unknown as DbUserRow;
      const token = signSessionToken(refreshed.uid);
      res.json({ token, user: serializeUser(refreshed), assignedBranch: null });
      return;
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(cleanUsername) as DbUserRow | undefined;

    if (!userRow || !userRow.password_hash || !verifyPassword(cleanPassword, userRow.password_hash)) {
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      return;
    }

    if (userRow.account_status !== 'active') {
      res.status(403).json({ error: 'تم تعطيل حسابك من قِبل الإدارة. يرجى التواصل مع مدير النظام.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE uid = ?').run(now, now, userRow.uid);
    const refreshed = db.prepare('SELECT * FROM users WHERE uid = ?').get(userRow.uid) as unknown as DbUserRow;

    let assignedBranch = null;
    if (refreshed.branch_id) {
      const br = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(refreshed.branch_id) as
        | DbBranchRow
        | undefined;
      if (br) assignedBranch = serializeBranch(br);
    }

    const token = signSessionToken(refreshed.uid);
    res.json({ token, user: serializeUser(refreshed), assignedBranch });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.rawToken) revokeSessionToken(req.rawToken);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const userRow = db.prepare('SELECT * FROM users WHERE uid = ?').get(req.actor!.uid) as unknown as DbUserRow;
    let assignedBranch = null;
    if (userRow.branch_id) {
      const br = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(userRow.branch_id) as
        | DbBranchRow
        | undefined;
      if (br) assignedBranch = serializeBranch(br);
    }
    res.json({ user: serializeUser(userRow), assignedBranch });
  });

  // ==================== BRANCHES ROUTES ====================

  app.get('/api/branches', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    if (actor.role === 'admin') {
      const rows = db.prepare('SELECT * FROM branches ORDER BY branch_name ASC').all() as unknown as DbBranchRow[];
      res.json({ branches: rows.map(serializeBranch) });
      return;
    }
    if (!actor.branchId) {
      res.json({ branches: [] });
      return;
    }
    const row = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(actor.branchId) as
      | DbBranchRow
      | undefined;
    res.json({ branches: row ? [serializeBranch(row)] : [] });
  });

  app.post('/api/branches', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { branchName, branchCode, location, managerId, managerName, operatingDays } = req.body ?? {};

    const cleanName = typeof branchName === 'string' ? branchName.trim().slice(0, 120) : '';
    const cleanCode =
      typeof branchCode === 'string'
        ? branchCode
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '')
            .slice(0, 30)
        : '';
    const cleanLocation = typeof location === 'string' ? location.trim().slice(0, 200) : '';

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'اسم الفرع يجب أن يكون حرفين على الأقل.' });
      return;
    }
    if (cleanCode.length < 2) {
      res.status(400).json({ error: 'رمز الفرع يجب أن يحتوي على حرفين أو رقمين إنجليزيين على الأقل.' });
      return;
    }
    if (cleanLocation.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال موقع الفرع.' });
      return;
    }

    const days =
      Array.isArray(operatingDays) && operatingDays.length > 0
        ? [...new Set(operatingDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
        : [0, 1, 2, 3, 4, 5, 6];

    const branchId = `br_${cleanCode.toLowerCase()}_${makeId('').slice(1, 7)}`;
    const now = new Date().toISOString();

    try {
      db.prepare(
        `INSERT INTO branches (
          branch_id, branch_name, branch_code, location, manager_id, manager_name,
          status, operating_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      ).run(
        branchId,
        cleanName,
        cleanCode,
        cleanLocation,
        typeof managerId === 'string' ? managerId.trim().slice(0, 128) : '',
        typeof managerName === 'string' ? managerName.trim().slice(0, 120) : '',
        JSON.stringify(days),
        now,
        now,
      );
    } catch {
      res.status(409).json({ error: 'رمز الفرع مستخدم مسبقاً. يرجى اختيار رمز آخر.' });
      return;
    }

    insertAuditLog({
      action: 'branch_created',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId,
      branchName: cleanName,
      newValues: { branchName: cleanName, branchCode: cleanCode, location: cleanLocation, status: 'active' },
      reason: 'إضافة فرع جديد إلى نظام ERIZQ',
    });

    const created = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(branchId) as unknown as DbBranchRow;
    res.status(201).json({ branch: serializeBranch(created) });
  });

  app.patch('/api/branches/:branchId', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { branchId } = req.params;
    const existing = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(branchId) as DbBranchRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'الفرع غير موجود.' });
      return;
    }

    const { branchName, branchCode, location, managerId, managerName, status, operatingDays } = req.body ?? {};
    const nextName = typeof branchName === 'string' && branchName.trim().length >= 2 ? branchName.trim().slice(0, 120) : existing.branch_name;
    const nextCode =
      typeof branchCode === 'string' && branchCode.trim().length >= 2
        ? branchCode
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '')
            .slice(0, 30)
        : existing.branch_code;
    const nextLoc = typeof location === 'string' && location.trim().length >= 2 ? location.trim().slice(0, 200) : existing.location;
    const nextMgrId = typeof managerId === 'string' ? managerId.trim().slice(0, 128) : existing.manager_id;
    const nextMgrName = typeof managerName === 'string' ? managerName.trim().slice(0, 120) : existing.manager_name;
    const nextStatus = status === 'inactive' ? 'inactive' : status === 'active' ? 'active' : existing.status;
    const nextDays =
      Array.isArray(operatingDays) && operatingDays.length > 0
        ? JSON.stringify(
            [...new Set(operatingDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(),
          )
        : existing.operating_days;

    const now = new Date().toISOString();
    try {
      db.prepare(
        `UPDATE branches
         SET branch_name = ?, branch_code = ?, location = ?, manager_id = ?,
             manager_name = ?, status = ?, operating_days = ?, updated_at = ?
         WHERE branch_id = ?`,
      ).run(nextName, nextCode, nextLoc, nextMgrId, nextMgrName, nextStatus, nextDays, now, branchId);

      // Sync branch_name and branch_manager_id on historical reports & assigned users
      if (nextName !== existing.branch_name || nextMgrId !== existing.manager_id) {
        db.prepare('UPDATE daily_reports SET branch_name = ?, branch_manager_id = ? WHERE branch_id = ?').run(
          nextName,
          nextMgrId,
          branchId,
        );
        db.prepare('UPDATE users SET branch_name = ? WHERE branch_id = ?').run(nextName, branchId);
      }
    } catch {
      res.status(409).json({ error: 'تعذر التحديث: رمز الفرع مستخدم لفرع آخر.' });
      return;
    }

    const statusChanged = nextStatus !== existing.status;
    insertAuditLog({
      action: statusChanged ? 'branch_status_changed' : 'branch_updated',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId,
      branchName: nextName,
      previousValues: {
        branchName: existing.branch_name,
        branchCode: existing.branch_code,
        managerName: existing.manager_name,
        status: existing.status,
      },
      newValues: {
        branchName: nextName,
        branchCode: nextCode,
        managerName: nextMgrName,
        status: nextStatus,
      },
      reason: statusChanged
        ? nextStatus === 'active'
          ? 'إعادة تفعيل الفرع'
          : 'إيقاف الفرع مؤقتاً مع الاحتفاظ بسجل التقارير'
        : 'تحديث بيانات الفرع',
    });

    const updated = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(branchId) as unknown as DbBranchRow;
    res.json({ branch: serializeBranch(updated) });
  });

  // ==================== EMPLOYEES ROUTES ====================

  app.get('/api/employees', requireAuth, requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT uid, full_name, username, branch_id, branch_name, role,
                account_status, created_at, updated_at, last_login_at
         FROM users ORDER BY created_at DESC`,
      )
      .all() as unknown as DbUserRow[];
    res.json({ employees: rows.map(serializeUser) });
  });

  app.post('/api/employees', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { fullName, username, password, role, branchId } = req.body ?? {};

    const cleanName = typeof fullName === 'string' ? fullName.trim().slice(0, 100) : '';
    const cleanUser = typeof username === 'string' ? username.trim().replace(/[^a-zA-Z0-9._-]/g, '') : '';
    const cleanPass = typeof password === 'string' ? password : '';
    const validRole: UserRole = role === 'admin' || role === 'branch_manager' || role === 'employee' ? role : 'employee';

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'الاسم الكامل يجب أن يكون حرفين على الأقل.' });
      return;
    }
    if (cleanUser.length < 2 || cleanUser.length > 60) {
      res.status(400).json({ error: 'اسم المستخدم يجب أن يحتوي على 2 إلى 60 حرفاً إنجليزياً أو رقماً.' });
      return;
    }
    if (cleanPass.length < 6) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    let resolvedBranchId = '';
    let resolvedBranchName = 'الإدارة العامة';
    if (validRole !== 'admin') {
      const br = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(String(branchId || '')) as
        | DbBranchRow
        | undefined;
      if (!br) {
        res.status(400).json({ error: 'يجب تعيين فرع صالح للموظف أو مدير الفرع.' });
        return;
      }
      resolvedBranchId = br.branch_id;
      resolvedBranchName = br.branch_name;
    }

    const uid = makeId('usr');
    const now = new Date().toISOString();
    const hashed = hashPassword(cleanPass);

    try {
      db.prepare(
        `INSERT INTO users (
          uid, full_name, username, password_hash, branch_id, branch_name,
          role, account_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      ).run(uid, cleanName, cleanUser, hashed, resolvedBranchId, resolvedBranchName, validRole, now, now);
    } catch {
      res.status(409).json({ error: 'اسم المستخدم مسجّل مسبقاً. يرجى اختيار اسم مستخدم آخر.' });
      return;
    }

    insertAuditLog({
      action: 'employee_created',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: resolvedBranchId,
      branchName: resolvedBranchName,
      newValues: { fullName: cleanName, username: cleanUser, role: validRole, branchName: resolvedBranchName },
      reason: 'إنشاء حساب موظف جديد باسم مستخدم وكلمة مرور',
    });

    const created = db
      .prepare(
        `SELECT uid, full_name, username, branch_id, branch_name, role,
                account_status, created_at, updated_at, last_login_at
         FROM users WHERE uid = ?`,
      )
      .get(uid) as unknown as DbUserRow;
    res.status(201).json({
      employee: serializeUser(created),
      message: `تم إنشاء حساب الموظف بنجاح. يمكنه الآن الدخول باسم المستخدم (${cleanUser}) وكلمة المرور المحددة.`,
    });
  });

  app.patch('/api/employees/:uid', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { uid } = req.params;
    const existing = db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as DbUserRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'الموظف غير موجود.' });
      return;
    }

    const { fullName, username, role, branchId, accountStatus } = req.body ?? {};
    const nextName = typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim().slice(0, 100) : existing.full_name;
    const nextUser =
      typeof username === 'string' && username.trim().length >= 2
        ? username.trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 60)
        : existing.username;
    const nextRole: UserRole =
      uid === actor.uid
        ? existing.role
        : role === 'admin' || role === 'branch_manager' || role === 'employee'
          ? role
          : existing.role;
    const nextStatus =
      uid === actor.uid
        ? existing.account_status
        : accountStatus === 'inactive'
          ? 'inactive'
          : accountStatus === 'active'
            ? 'active'
            : existing.account_status;

    let nextBranchId = '';
    let nextBranchName = 'الإدارة العامة';
    if (nextRole !== 'admin') {
      const br = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(String(branchId || existing.branch_id)) as
        | DbBranchRow
        | undefined;
      if (!br) {
        res.status(400).json({ error: 'يجب تحديد فرع صالح لهذا الموظف.' });
        return;
      }
      nextBranchId = br.branch_id;
      nextBranchName = br.branch_name;
    }

    const now = new Date().toISOString();
    try {
      db.prepare(
        `UPDATE users
         SET full_name = ?, username = ?, role = ?, branch_id = ?, branch_name = ?,
             account_status = ?, updated_at = ?
         WHERE uid = ?`,
      ).run(nextName, nextUser, nextRole, nextBranchId, nextBranchName, nextStatus, now, uid);
    } catch {
      res.status(409).json({ error: 'اسم المستخدم مستخدم لحساب آخر.' });
      return;
    }

    const action =
      nextRole !== existing.role
        ? 'role_changed'
        : nextStatus !== existing.account_status
          ? 'employee_status_changed'
          : 'employee_updated';

    insertAuditLog({
      action,
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: nextBranchId,
      branchName: nextBranchName,
      previousValues: {
        fullName: existing.full_name,
        username: existing.username,
        role: existing.role,
        branchName: existing.branch_name,
        accountStatus: existing.account_status,
      },
      newValues: {
        fullName: nextName,
        username: nextUser,
        role: nextRole,
        branchName: nextBranchName,
        accountStatus: nextStatus,
      },
      reason:
        action === 'role_changed'
          ? `تغيير الدور من ${existing.role} إلى ${nextRole}`
          : action === 'employee_status_changed'
            ? nextStatus === 'active'
              ? 'إعادة تفعيل حساب الموظف'
              : 'تعطيل حساب الموظف'
            : 'تحديث بيانات الموظف والفرع',
    });

    const updated = db
      .prepare(
        `SELECT uid, full_name, username, branch_id, branch_name, role,
                account_status, created_at, updated_at, last_login_at
         FROM users WHERE uid = ?`,
      )
      .get(uid) as unknown as DbUserRow;
    res.json({ employee: serializeUser(updated) });
  });

  app.post('/api/employees/:uid/reset-password', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const { uid } = req.params;
    const { newPassword } = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    const target = db.prepare('SELECT * FROM users WHERE uid = ?').get(uid) as DbUserRow | undefined;
    if (!target) {
      res.status(404).json({ error: 'الموظف غير موجود.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE uid = ?').run(
      hashPassword(newPassword),
      now,
      uid,
    );

    insertAuditLog({
      action: 'employee_updated',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: target.branch_id,
      branchName: target.branch_name,
      newValues: { username: target.username, passwordReset: true },
      reason: 'إعادة تعيين كلمة مرور الموظف من قِبل مدير النظام',
    });

    res.json({ ok: true });
  });

  // ==================== DAILY REPORTS ROUTES ====================

  app.get('/api/reports/check-duplicate', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const reportDate = String(req.query.reportDate || '');
    const requestedBranchId = String(req.query.branchId || '');
    const branchId = actor.role === 'admin' ? requestedBranchId : actor.branchId;

    if (!branchId || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
      res.json({ exists: false });
      return;
    }

    const existing = db
      .prepare('SELECT report_id FROM daily_reports WHERE branch_id = ? AND report_date = ?')
      .get(branchId, reportDate);
    res.json({ exists: Boolean(existing) });
  });

  app.get('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const maxLimit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));

    let rows: DbReportRow[];
    if (actor.role === 'admin') {
      rows = db
        .prepare('SELECT * FROM daily_reports ORDER BY report_date DESC, submitted_at DESC LIMIT ?')
        .all(maxLimit) as unknown as DbReportRow[];
    } else if (actor.role === 'branch_manager') {
      rows = db
        .prepare(
          'SELECT * FROM daily_reports WHERE branch_id = ? ORDER BY report_date DESC, submitted_at DESC LIMIT ?',
        )
        .all(actor.branchId, maxLimit) as unknown as DbReportRow[];
    } else {
      rows = db
        .prepare(
          'SELECT * FROM daily_reports WHERE employee_id = ? AND branch_id = ? ORDER BY report_date DESC, submitted_at DESC LIMIT ?',
        )
        .all(actor.uid, actor.branchId, maxLimit) as unknown as DbReportRow[];
    }

    res.json({ reports: rows.map(serializeReport) });
  });

  app.get('/api/reports/:reportId', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const row = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
      | DbReportRow
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }

    // Strict server-side branch isolation
    if (actor.role === 'branch_manager' && row.branch_id !== actor.branchId) {
      res.status(403).json({ error: 'لا تملك الصلاحية للاطلاع على تقارير فروع أخرى.' });
      return;
    }
    if (actor.role === 'employee' && (row.employee_id !== actor.uid || row.branch_id !== actor.branchId)) {
      res.status(403).json({ error: 'لا تملك الصلاحية للاطلاع على هذا التقرير.' });
      return;
    }

    res.json({ report: serializeReport(row) });
  });

  app.post('/api/reports', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    try {
      const { reportDate, branchId: reqBranchId, cash, card, expenses, deposit, notes } = req.body ?? {};
      if (typeof reportDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
        res.status(400).json({ error: 'صيغة تاريخ التقرير غير صالحة (YYYY-MM-DD).' });
        return;
      }

      const today = getRiyadhTodayIso();
      if (reportDate > today) {
        res.status(400).json({ error: 'لا يمكن إرسال تقرير مبيعات لتاريخ مستقبلي.' });
        return;
      }

      // Enforce backdating rules from system_settings for non-admins
      const sysRow = db.prepare('SELECT * FROM system_settings WHERE setting_id = ?').get('global') as unknown as DbSettingsRow;
      if (actor.role !== 'admin') {
        if (!sysRow.allow_backdated_reports && reportDate < today) {
          res.status(400).json({ error: 'غير مسموح بإرسال تقارير لتواريخ سابقة حسب إعدادات النظام.' });
          return;
        }
        const minDate = shiftIsoDate(today, -Math.max(0, sysRow.max_backdate_days));
        if (reportDate < minDate) {
          res.status(400).json({ error: `التاريخ المختار أقدم من الحد المسموح به (${minDate}).` });
          return;
        }
      }

      // Never trust branchId from browser for non-admins
      const targetBranchId = actor.role === 'admin' ? String(reqBranchId || '') : actor.branchId;
      const branch = db.prepare('SELECT * FROM branches WHERE branch_id = ?').get(targetBranchId) as
        | DbBranchRow
        | undefined;
      if (!branch) {
        res.status(400).json({ error: 'الفرع المحدد غير موجود.' });
        return;
      }
      if (branch.status !== 'active') {
        res.status(400).json({ error: 'هذا الفرع موقوف حالياً ولا يمكن إرسال تقارير جديدة له.' });
        return;
      }

      const cashHalalas = toHalalas(cash, 'مبيعات الكاش');
      const cardHalalas = toHalalas(card, 'مبيعات الشبكة');
      const expensesHalalas = toHalalas(expenses, 'المصروفات');
      const depositHalalas = toHalalas(deposit, 'الإيداع');

      const totalSalesHalalas = cashHalalas + cardHalalas;
      const netSalesHalalas = totalSalesHalalas - expensesHalalas;
      const depositDifferenceHalalas = cashHalalas - depositHalalas;
      const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';

      if (
        sysRow.require_notes_on_deposit_diff &&
        Math.abs(depositDifferenceHalalas) > sysRow.deposit_diff_threshold_halalas &&
        !cleanNotes
      ) {
        res.status(400).json({
          error: 'يوجد فرق إيداع يتجاوز الحد المسموح؛ يرجى توضيح السبب في خانة الملاحظات.',
        });
        return;
      }

      const reportId = `${branch.branch_id}_${reportDate}`;
      const now = new Date().toISOString();
      const originalValues = {
        cashHalalas,
        cardHalalas,
        expensesHalalas,
        depositHalalas,
        totalSalesHalalas,
        netSalesHalalas,
        depositDifferenceHalalas,
        notes: cleanNotes,
      };

      try {
        db.prepare(
          `INSERT INTO daily_reports (
            report_id, report_date, report_month, report_year,
            branch_id, branch_name, branch_manager_id,
            employee_id, employee_name,
            cash_halalas, card_halalas, expenses_halalas, deposit_halalas,
            total_sales_halalas, net_sales_halalas, deposit_difference_halalas,
            notes, status, amendment_version, amendment_reason,
            original_values, pending_amendment, created_at, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', 0, '', ?, NULL, ?, ?, ?)`,
        ).run(
          reportId,
          reportDate,
          reportDate.slice(0, 7),
          Number(reportDate.slice(0, 4)),
          branch.branch_id,
          branch.branch_name,
          branch.manager_id,
          actor.uid,
          actor.fullName,
          cashHalalas,
          cardHalalas,
          expensesHalalas,
          depositHalalas,
          totalSalesHalalas,
          netSalesHalalas,
          depositDifferenceHalalas,
          cleanNotes,
          JSON.stringify(originalValues),
          now,
          now,
          now,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE')) {
          res.status(409).json({ error: 'تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.' });
          return;
        }
        throw err;
      }

      insertAuditLog({
        action: 'report_created',
        actorId: actor.uid,
        actorName: actor.fullName,
        branchId: branch.branch_id,
        branchName: branch.branch_name,
        reportId,
        newValues: {
          reportDate,
          cash: cashHalalas / 100,
          card: cardHalalas / 100,
          expenses: expensesHalalas / 100,
          deposit: depositHalalas / 100,
          totalSales: totalSalesHalalas / 100,
          netSales: netSalesHalalas / 100,
          depositDifference: depositDifferenceHalalas / 100,
        },
        reason: 'إرسال تقرير المبيعات اليومي',
      });

      createNotification({
        recipientId: 'admins',
        title:
          depositDifferenceHalalas !== 0
            ? `تقرير جديد بفرق إيداع — ${branch.branch_name}`
            : `تقرير مبيعات جديد — ${branch.branch_name}`,
        message: `أرسل ${actor.fullName} تقرير يوم ${reportDate} بإجمالي مبيعات ${(totalSalesHalalas / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`,
        type: 'report',
        link: `/reports/${reportId}`,
      });

      const saved = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(reportId) as unknown as DbReportRow;
      res.status(201).json({ report: serializeReport(saved) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'فشل حفظ التقرير اليومي.' });
    }
  });

  // Admin direct amendment
  app.post('/api/reports/:reportId/amend', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const existing = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
      | DbReportRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }

    try {
      const { cash, card, expenses, deposit, notes, reason } = req.body ?? {};
      const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
      if (!cleanReason) {
        res.status(400).json({ error: 'يجب إدخال سبب التعديل بشكل إلزامي.' });
        return;
      }

      const cashHalalas = toHalalas(cash, 'مبيعات الكاش');
      const cardHalalas = toHalalas(card, 'مبيعات الشبكة');
      const expensesHalalas = toHalalas(expenses, 'المصروفات');
      const depositHalalas = toHalalas(deposit, 'الإيداع');
      const totalSalesHalalas = cashHalalas + cardHalalas;
      const netSalesHalalas = totalSalesHalalas - expensesHalalas;
      const depositDifferenceHalalas = cashHalalas - depositHalalas;
      const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 1000) : existing.notes;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE daily_reports
         SET cash_halalas = ?, card_halalas = ?, expenses_halalas = ?, deposit_halalas = ?,
             total_sales_halalas = ?, net_sales_halalas = ?, deposit_difference_halalas = ?,
             notes = ?, status = 'approved', amendment_version = amendment_version + 1,
             amendment_reason = ?, pending_amendment = NULL, updated_at = ?
         WHERE report_id = ?`,
      ).run(
        cashHalalas,
        cardHalalas,
        expensesHalalas,
        depositHalalas,
        totalSalesHalalas,
        netSalesHalalas,
        depositDifferenceHalalas,
        cleanNotes,
        cleanReason,
        now,
        existing.report_id,
      );

      insertAuditLog({
        action: 'report_amended',
        actorId: actor.uid,
        actorName: actor.fullName,
        branchId: existing.branch_id,
        branchName: existing.branch_name,
        reportId: existing.report_id,
        previousValues: {
          cash: existing.cash_halalas / 100,
          card: existing.card_halalas / 100,
          expenses: existing.expenses_halalas / 100,
          deposit: existing.deposit_halalas / 100,
          totalSales: existing.total_sales_halalas / 100,
          netSales: existing.net_sales_halalas / 100,
          notes: existing.notes,
        },
        newValues: {
          cash: cashHalalas / 100,
          card: cardHalalas / 100,
          expenses: expensesHalalas / 100,
          deposit: depositHalalas / 100,
          totalSales: totalSalesHalalas / 100,
          netSales: netSalesHalalas / 100,
          notes: cleanNotes,
        },
        reason: cleanReason,
      });

      const updated = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(existing.report_id) as unknown as DbReportRow;
      res.json({ report: serializeReport(updated) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'فشل تعديل التقرير.' });
    }
  });

  // Branch Manager requests amendment
  app.post(
    '/api/reports/:reportId/request-amendment',
    requireAuth,
    requireRole('branch_manager'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const existing = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
        | DbReportRow
        | undefined;
      if (!existing || existing.branch_id !== actor.branchId) {
        res.status(403).json({ error: 'لا تملك الصلاحية لطلب تعديل هذا التقرير.' });
        return;
      }

      try {
        const { cash, card, expenses, deposit, notes, reason } = req.body ?? {};
        const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
        if (!cleanReason) {
          res.status(400).json({ error: 'يجب توضيح سبب طلب التعديل.' });
          return;
        }

        const cashHalalas = toHalalas(cash, 'مبيعات الكاش');
        const cardHalalas = toHalalas(card, 'مبيعات الشبكة');
        const expensesHalalas = toHalalas(expenses, 'المصروفات');
        const depositHalalas = toHalalas(deposit, 'الإيداع');
        const totalSalesHalalas = cashHalalas + cardHalalas;
        const netSalesHalalas = totalSalesHalalas - expensesHalalas;
        const depositDifferenceHalalas = cashHalalas - depositHalalas;
        const now = new Date().toISOString();

        const pending = {
          cashHalalas,
          cardHalalas,
          expensesHalalas,
          depositHalalas,
          totalSalesHalalas,
          netSalesHalalas,
          depositDifferenceHalalas,
          notes: typeof notes === 'string' ? notes.trim().slice(0, 1000) : existing.notes,
          reason: cleanReason,
          requestedBy: actor.uid,
          requestedByName: actor.fullName,
          requestedAt: now,
        };

        db.prepare(
          `UPDATE daily_reports
           SET status = 'pending_approval', amendment_reason = ?, pending_amendment = ?, updated_at = ?
           WHERE report_id = ?`,
        ).run(cleanReason, JSON.stringify(pending), now, existing.report_id);

        insertAuditLog({
          action: 'amendment_requested',
          actorId: actor.uid,
          actorName: actor.fullName,
          branchId: existing.branch_id,
          branchName: existing.branch_name,
          reportId: existing.report_id,
          previousValues: {
            cash: existing.cash_halalas / 100,
            card: existing.card_halalas / 100,
            expenses: existing.expenses_halalas / 100,
            deposit: existing.deposit_halalas / 100,
          },
          newValues: {
            requestedCash: cashHalalas / 100,
            requestedCard: cardHalalas / 100,
            requestedExpenses: expensesHalalas / 100,
            requestedDeposit: depositHalalas / 100,
          },
          reason: cleanReason,
        });

        createNotification({
          recipientId: 'admins',
          title: `طلب تعديل تقرير — ${existing.branch_name}`,
          message: `طلب ${actor.fullName} تعديل تقرير ${existing.report_date}: ${cleanReason.slice(0, 120)}`,
          type: 'amendment',
          link: `/reports/${existing.report_id}`,
        });

        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'فشل إرسال طلب التعديل.' });
      }
    },
  );

  // Admin approve pending amendment
  app.post(
    '/api/reports/:reportId/approve-amendment',
    requireAuth,
    requireRole('admin'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const existing = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
        | DbReportRow
        | undefined;
      if (!existing || !existing.pending_amendment) {
        res.status(400).json({ error: 'لا يوجد طلب تعديل معلق لهذا التقرير.' });
        return;
      }

      const p = JSON.parse(existing.pending_amendment);
      const total = p.cashHalalas + p.cardHalalas;
      const net = total - p.expensesHalalas;
      const diff = p.cashHalalas - p.depositHalalas;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE daily_reports
         SET cash_halalas = ?, card_halalas = ?, expenses_halalas = ?, deposit_halalas = ?,
             total_sales_halalas = ?, net_sales_halalas = ?, deposit_difference_halalas = ?,
             notes = ?, status = 'approved', amendment_version = amendment_version + 1,
             amendment_reason = ?, pending_amendment = NULL, updated_at = ?
         WHERE report_id = ?`,
      ).run(
        p.cashHalalas,
        p.cardHalalas,
        p.expensesHalalas,
        p.depositHalalas,
        total,
        net,
        diff,
        p.notes ?? existing.notes,
        p.reason || existing.amendment_reason || 'اعتماد طلب التعديل',
        now,
        existing.report_id,
      );

      insertAuditLog({
        action: 'amendment_approved',
        actorId: actor.uid,
        actorName: actor.fullName,
        branchId: existing.branch_id,
        branchName: existing.branch_name,
        reportId: existing.report_id,
        previousValues: {
          cash: existing.cash_halalas / 100,
          card: existing.card_halalas / 100,
          expenses: existing.expenses_halalas / 100,
          deposit: existing.deposit_halalas / 100,
        },
        newValues: {
          cash: p.cashHalalas / 100,
          card: p.cardHalalas / 100,
          expenses: p.expensesHalalas / 100,
          deposit: p.depositHalalas / 100,
        },
        reason: p.reason || 'اعتماد طلب التعديل من مدير النظام',
      });

      res.json({ ok: true });
    },
  );

  // Admin reject pending amendment
  app.post(
    '/api/reports/:reportId/reject-amendment',
    requireAuth,
    requireRole('admin'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.actor!;
      const existing = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
        | DbReportRow
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'التقرير غير موجود.' });
        return;
      }

      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 500)
          : 'تم رفض طلب التعديل';
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE daily_reports
         SET status = 'needs_amendment', amendment_reason = ?, pending_amendment = NULL, updated_at = ?
         WHERE report_id = ?`,
      ).run(reason, now, existing.report_id);

      insertAuditLog({
        action: 'amendment_rejected',
        actorId: actor.uid,
        actorName: actor.fullName,
        branchId: existing.branch_id,
        branchName: existing.branch_name,
        reportId: existing.report_id,
        previousValues: { status: existing.status },
        newValues: { status: 'needs_amendment' },
        reason,
      });

      res.json({ ok: true });
    },
  );

  // Admin approve submitted report
  app.post('/api/reports/:reportId/approve', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const existing = db.prepare('SELECT * FROM daily_reports WHERE report_id = ?').get(req.params.reportId) as
      | DbReportRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }

    db.prepare("UPDATE daily_reports SET status = 'approved', updated_at = ? WHERE report_id = ?").run(
      new Date().toISOString(),
      existing.report_id,
    );

    insertAuditLog({
      action: 'amendment_approved',
      actorId: actor.uid,
      actorName: actor.fullName,
      branchId: existing.branch_id,
      branchName: existing.branch_name,
      reportId: existing.report_id,
      previousValues: { status: existing.status },
      newValues: { status: 'approved' },
      reason: 'اعتماد التقرير اليومي بعد المراجعة المالية',
    });

    res.json({ ok: true });
  });

  // ==================== AUDIT LOGS ROUTES ====================

  app.get('/api/audit-logs', requireAuth, requireRole('admin'), (req, res) => {
    const action = String(req.query.action || 'all');
    const reportId = String(req.query.reportId || '');
    const maxLimit = Math.min(500, Math.max(1, Number(req.query.limit) || 250));

    let rows: DbAuditRow[];
    if (reportId) {
      rows = db
        .prepare('SELECT * FROM audit_logs WHERE report_id = ? ORDER BY timestamp DESC LIMIT ?')
        .all(reportId, maxLimit) as unknown as DbAuditRow[];
    } else if (action && action !== 'all') {
      rows = db
        .prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY timestamp DESC LIMIT ?')
        .all(action, maxLimit) as unknown as DbAuditRow[];
    } else {
      rows = db
        .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?')
        .all(maxLimit) as unknown as DbAuditRow[];
    }

    res.json({ logs: rows.map(serializeAudit) });
  });

  // ==================== NOTIFICATIONS ROUTES ====================

  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const recipient = actor.role === 'admin' ? 'admins' : actor.uid;
    const rows = db
      .prepare('SELECT * FROM notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(recipient) as unknown as DbNotifRow[];
    res.json({
      notifications: rows.map((r) => ({
        notificationId: r.notification_id,
        recipientId: r.recipient_id,
        title: r.title,
        message: r.message,
        type: r.type,
        read: Boolean(r.read),
        link: r.link,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const recipient = actor.role === 'admin' ? 'admins' : actor.uid;
    db.prepare('UPDATE notifications SET read = 1 WHERE notification_id = ? AND recipient_id = ?').run(
      req.params.id,
      recipient,
    );
    res.json({ ok: true });
  });

  // ==================== SETTINGS ROUTES ====================

  app.get('/api/settings', requireAuth, (_req, res) => {
    const row = db.prepare('SELECT * FROM system_settings WHERE setting_id = ?').get('global') as unknown as DbSettingsRow;
    res.json({ settings: serializeSettings(row) });
  });

  app.put('/api/settings', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const prev = db.prepare('SELECT * FROM system_settings WHERE setting_id = ?').get('global') as unknown as DbSettingsRow;
    const body = req.body ?? {};

    const appName =
      typeof body.applicationName === 'string' && body.applicationName.trim().length >= 2
        ? body.applicationName.trim().slice(0, 100)
        : prev.application_name;
    const allowBackdated = body.allowBackdatedReports ? 1 : 0;
    const maxBackdate = Math.min(90, Math.max(0, Math.round(Number(body.maxBackdateDays) || 0)));
    const reqNotes = body.requireNotesOnDepositDiff ? 1 : 0;
    const threshold = Math.max(0, Math.round(Number(body.depositDiffThresholdHalalas) || 0));
    const days =
      Array.isArray(body.defaultOperatingDays) && body.defaultOperatingDays.length > 0
        ? JSON.stringify(
            [
              ...new Set(
                body.defaultOperatingDays
                  .map(Number)
                  .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6),
              ),
            ].sort(),
          )
        : prev.default_operating_days;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE system_settings
       SET application_name = ?, allow_backdated_reports = ?, max_backdate_days = ?,
           require_notes_on_deposit_diff = ?, deposit_diff_threshold_halalas = ?,
           default_operating_days = ?, updated_at = ?
       WHERE setting_id = 'global'`,
    ).run(appName, allowBackdated, maxBackdate, reqNotes, threshold, days, now);

    insertAuditLog({
      action: 'settings_updated',
      actorId: actor.uid,
      actorName: actor.fullName,
      previousValues: {
        allowBackdatedReports: Boolean(prev.allow_backdated_reports),
        maxBackdateDays: prev.max_backdate_days,
        requireNotesOnDepositDiff: Boolean(prev.require_notes_on_deposit_diff),
      },
      newValues: {
        allowBackdatedReports: Boolean(allowBackdated),
        maxBackdateDays: maxBackdate,
        requireNotesOnDepositDiff: Boolean(reqNotes),
      },
      reason: 'تحديث إعدادات وضوابط التقارير اليومية',
    });

    const updated = db.prepare('SELECT * FROM system_settings WHERE setting_id = ?').get('global') as unknown as DbSettingsRow;
    res.json({ settings: serializeSettings(updated) });
  });

  // ==================== EXPORTS (EXCEL & CSV) ====================

  interface ExportReportRow {
    reportId: string;
    reportDate: string;
    branchName: string;
    employeeName: string;
    cash: number;
    card: number;
    expenses: number;
    deposit: number;
    status: string;
    notes?: string;
  }

  app.post('/api/exports/excel', rateLimiter(30, 60_000), requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const {
        title = 'تقرير المبيعات اليومية - ERIZQ',
        dateRangeLabel = 'جميع الفترات',
        branchLabel = 'جميع الفروع',
        reports = [],
      } = req.body as {
        title?: string;
        dateRangeLabel?: string;
        branchLabel?: string;
        reports?: ExportReportRow[];
      };

      if (!Array.isArray(reports) || reports.length > 5000) {
        res.status(400).json({ error: 'بيانات التصدير غير صالحة.' });
        return;
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'ERIZQ Daily Sales System';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('تقارير المبيعات', {
        views: [{ rightToLeft: true, state: 'frozen', ySplit: 5 }],
      });

      sheet.mergeCells('A1:M1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = `ERIZQ — ${String(title).slice(0, 120)}`;
      titleCell.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF123D2C' } };
      titleCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      sheet.getRow(1).height = 36;

      sheet.mergeCells('A2:M2');
      const metaCell = sheet.getCell('A2');
      metaCell.value = `الفترة: ${String(dateRangeLabel).slice(0, 80)}   |   الفرع: ${String(branchLabel).slice(0, 80)}   |   تاريخ الإصدار (الرياض): ${getRiyadhTimestampFormatted()}`;
      metaCell.font = { name: 'Arial', size: 10, color: { argb: 'FF1E2923' } };
      metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F7F5' } };
      metaCell.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      sheet.getRow(2).height = 24;

      sheet.mergeCells('A3:M3');
      sheet.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC5A45A' } };
      sheet.getRow(3).height = 4;
      sheet.getRow(4).height = 10;

      const headers = [
        'رقم التقرير',
        'التاريخ',
        'الفرع',
        'الموظف',
        'مبيعات الكاش (ر.س)',
        'مبيعات الشبكة (ر.س)',
        'إجمالي المبيعات (ر.س)',
        'المصروفات (ر.س)',
        'صافي المبيعات (ر.س)',
        'الإيداع (ر.س)',
        'فرق الإيداع (ر.س)',
        'الحالة',
        'ملاحظات',
      ];
      const headerRow = sheet.getRow(5);
      headerRow.values = headers;
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D5B40' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF123D2C' } },
          bottom: { style: 'medium', color: { argb: 'FFC5A45A' } },
        };
      });

      [26, 14, 22, 20, 17, 17, 18, 16, 18, 16, 16, 16, 30].forEach((w, idx) => {
        sheet.getColumn(idx + 1).width = w;
      });

      let sumCash = 0, sumCard = 0, sumTotal = 0, sumExpenses = 0, sumNet = 0, sumDeposit = 0, sumDiff = 0;

      reports.forEach((r, idx) => {
        const cash = Math.round(Number(r.cash || 0) * 100);
        const card = Math.round(Number(r.card || 0) * 100);
        const expenses = Math.round(Number(r.expenses || 0) * 100);
        const deposit = Math.round(Number(r.deposit || 0) * 100);
        const total = cash + card;
        const net = total - expenses;
        const diff = cash - deposit;

        sumCash += cash; sumCard += card; sumTotal += total;
        sumExpenses += expenses; sumNet += net; sumDeposit += deposit; sumDiff += diff;

        const row = sheet.addRow([
          String(r.reportId || ''), String(r.reportDate || ''), String(r.branchName || ''),
          String(r.employeeName || ''), cash / 100, card / 100, total / 100,
          expenses / 100, net / 100, deposit / 100, diff / 100,
          STATUS_LABELS_AR[r.status] || String(r.status || ''), String(r.notes || ''),
        ]);
        row.height = 22;
        row.eachCell((cell, colNum) => {
          cell.font = { name: 'Arial', size: 10, color: { argb: 'FF1E2923' } };
          if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAF8' } };
          cell.border = { bottom: { style: 'thin', color: { argb: 'FFE5EAE6' } } };
          if (colNum >= 5 && colNum <= 11) {
            cell.numFmt = '#,##0.00';
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
          } else {
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
          }
        });
      });

      const totalRow = sheet.addRow([
        `الإجمالي (${reports.length} تقرير)`, '', '', '',
        sumCash / 100, sumCard / 100, sumTotal / 100,
        sumExpenses / 100, sumNet / 100, sumDeposit / 100, sumDiff / 100, '', '',
      ]);
      totalRow.height = 28;
      totalRow.eachCell((cell, colNum) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF123D2C' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECF2EE' } };
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF123D2C' } },
          bottom: { style: 'double', color: { argb: 'FF123D2C' } },
        };
        if (colNum >= 5 && colNum <= 11) {
          cell.numFmt = '#,##0.00';
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
        }
      });

      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="ERIZQ-Sales-${getRiyadhTodayIso()}.xlsx"`);
      res.send(Buffer.from(buffer));
    } catch {
      res.status(500).json({ error: 'تعذر إنشاء ملف Excel.' });
    }
  });

  app.post('/api/exports/csv', rateLimiter(30, 60_000), requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const { reports = [] } = req.body as { reports?: ExportReportRow[] };
      if (!Array.isArray(reports) || reports.length > 5000) {
        res.status(400).json({ error: 'بيانات التصدير غير صالحة.' });
        return;
      }

      const headers = [
        'رقم التقرير', 'التاريخ', 'الفرع', 'الموظف',
        'الكاش (ر.س)', 'الشبكة (ر.س)', 'إجمالي المبيعات (ر.س)',
        'المصروفات (ر.س)', 'صافي المبيعات (ر.س)', 'الإيداع (ر.س)', 'فرق الإيداع (ر.س)',
        'الحالة', 'ملاحظات',
      ];
      const lines = [headers.map(escapeCsvCell).join(',')];
      for (const r of reports) {
        const cash = Math.round(Number(r.cash || 0) * 100);
        const card = Math.round(Number(r.card || 0) * 100);
        const expenses = Math.round(Number(r.expenses || 0) * 100);
        const deposit = Math.round(Number(r.deposit || 0) * 100);
        const total = cash + card;
        const net = total - expenses;
        const diff = cash - deposit;
        lines.push(
          [
            r.reportId, r.reportDate, r.branchName, r.employeeName,
            (cash / 100).toFixed(2), (card / 100).toFixed(2), (total / 100).toFixed(2),
            (expenses / 100).toFixed(2), (net / 100).toFixed(2), (deposit / 100).toFixed(2), (diff / 100).toFixed(2),
            STATUS_LABELS_AR[r.status] || r.status, r.notes || '',
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ERIZQ-Sales-${getRiyadhTodayIso()}.csv"`);
      res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch {
      res.status(500).json({ error: 'تعذر إنشاء ملف CSV.' });
    }
  });

  // Vite dev middleware or static production build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ERIZQ server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ERIZQ server:', err);
  process.exit(1);
});
