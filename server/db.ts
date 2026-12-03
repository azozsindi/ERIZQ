import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.resolve(__dirname, '..', 'erizq.db');

export const db = new DatabaseSync(DB_PATH);

// Enable WAL mode and foreign key integrity
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    branch_id TEXT NOT NULL DEFAULT '',
    branch_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('admin', 'branch_manager', 'employee')),
    account_status TEXT NOT NULL DEFAULT 'active' CHECK(account_status IN ('active', 'inactive')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS branches (
    branch_id TEXT PRIMARY KEY,
    branch_name TEXT NOT NULL,
    branch_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    location TEXT NOT NULL,
    manager_id TEXT NOT NULL DEFAULT '',
    manager_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    operating_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS daily_reports (
    report_id TEXT PRIMARY KEY,
    report_date TEXT NOT NULL,
    report_month TEXT NOT NULL,
    report_year INTEGER NOT NULL,
    branch_id TEXT NOT NULL,
    branch_name TEXT NOT NULL,
    branch_manager_id TEXT NOT NULL DEFAULT '',
    employee_id TEXT NOT NULL,
    employee_name TEXT NOT NULL,
    cash_halalas INTEGER NOT NULL CHECK(cash_halalas >= 0),
    card_halalas INTEGER NOT NULL CHECK(card_halalas >= 0),
    expenses_halalas INTEGER NOT NULL CHECK(expenses_halalas >= 0),
    deposit_halalas INTEGER NOT NULL CHECK(deposit_halalas >= 0),
    total_sales_halalas INTEGER NOT NULL,
    net_sales_halalas INTEGER NOT NULL,
    deposit_difference_halalas INTEGER NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted', 'pending_approval', 'needs_amendment', 'approved')),
    amendment_version INTEGER NOT NULL DEFAULT 0,
    amendment_reason TEXT NOT NULL DEFAULT '',
    original_values TEXT NOT NULL,
    pending_amendment TEXT,
    created_at TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(branch_id, report_date)
  );

  CREATE INDEX IF NOT EXISTS idx_reports_date ON daily_reports(report_date DESC);
  CREATE INDEX IF NOT EXISTS idx_reports_branch_date ON daily_reports(branch_id, report_date DESC);
  CREATE INDEX IF NOT EXISTS idx_reports_month ON daily_reports(report_month);

  CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    branch_id TEXT NOT NULL DEFAULT '',
    branch_name TEXT NOT NULL DEFAULT '',
    report_id TEXT NOT NULL DEFAULT '',
    previous_values TEXT NOT NULL DEFAULT '{}',
    new_values TEXT NOT NULL DEFAULT '{}',
    reason TEXT NOT NULL DEFAULT '',
    timestamp TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_report ON audit_logs(report_id);

  CREATE TABLE IF NOT EXISTS notifications (
    notification_id TEXT PRIMARY KEY,
    recipient_id TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('report', 'amendment', 'missing', 'system')),
    read INTEGER NOT NULL DEFAULT 0,
    link TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notif_recipient ON notifications(recipient_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS system_settings (
    setting_id TEXT PRIMARY KEY,
    application_name TEXT NOT NULL,
    timezone TEXT NOT NULL,
    currency TEXT NOT NULL,
    allow_backdated_reports INTEGER NOT NULL DEFAULT 1,
    max_backdate_days INTEGER NOT NULL DEFAULT 7,
    require_notes_on_deposit_diff INTEGER NOT NULL DEFAULT 1,
    deposit_diff_threshold_halalas INTEGER NOT NULL DEFAULT 5000,
    default_operating_days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
    updated_at TEXT NOT NULL
  );
`);

// Ensure default system settings row exists
const existingSettings = db
  .prepare('SELECT setting_id FROM system_settings WHERE setting_id = ?')
  .get('global');
if (!existingSettings) {
  db.prepare(
    `INSERT INTO system_settings (
      setting_id, application_name, timezone, currency,
      allow_backdated_reports, max_backdate_days,
      require_notes_on_deposit_diff, deposit_diff_threshold_halalas,
      default_operating_days, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'global',
    'ERIZQ – نظام إدارة تقارير المبيعات اليومية',
    'Asia/Riyadh',
    'SAR',
    1,
    7,
    1,
    5000,
    '[0,1,2,3,4,5,6]',
    new Date().toISOString(),
  );
}

// ==================== PASSWORD HASHING (SCRYPT) ====================

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ==================== SIGNED SESSION TOKENS (HMAC-SHA256) ====================

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const revokedTokenIds = new Set<string>();

export interface SessionPayload {
  jti: string;
  uid: string;
  exp: number;
}

export function signSessionToken(uid: string): string {
  const payload: SessionPayload = {
    jti: crypto.randomBytes(12).toString('hex'),
    uid,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.uid || !parsed.jti || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  const payload = verifySessionToken(token);
  if (payload?.jti) {
    revokedTokenIds.add(payload.jti);
  }
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}
