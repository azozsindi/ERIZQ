import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import { DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import {
  adminAuth,
  adminDb,
  BOOTSTRAPPED_ADMIN_EMAILS,
  BOOTSTRAPPED_ADMIN_UID,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  isIamPermissionError,
  verifyProjectIdToken,
} from './server/firebaseAdmin.ts';
import { handleReportAnalystChat } from './server/reportAnalyst.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const INTERNAL_USER_DOMAIN = 'users.erizq.sa';
type AllowedRole = 'admin' | 'branch' | 'employee';

interface AuthenticatedRequest extends Request {
  firebaseUser?: DecodedIdToken;
}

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

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 60);
}

function parseRole(raw: unknown): AllowedRole | null {
  if (raw === 'admin' || raw === 'branch' || raw === 'employee') {
    return raw;
  }
  return null;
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

const STATUS_LABELS_AR: Record<string, string> = {
  submitted: 'تم الإرسال',
  approved: 'معتمد',
  pending_approval: 'بانتظار الاعتماد',
  needs_amendment: 'يحتاج إلى تعديل',
};

const STATUS_LABELS_EN: Record<string, string> = {
  submitted: 'Submitted',
  approved: 'Approved',
  pending_approval: 'Pending Approval',
  needs_amendment: 'Needs Amendment',
};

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

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  try {
    const decoded = await verifyProjectIdToken(token);
    req.firebaseUser = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'رمز المصادقة غير صالح أو لا ينتمي إلى مشروع ERIZQ المعتمد.' });
  }
}

async function requireFirebaseAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const user = req.firebaseUser;
  if (!user) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }

  const emailLower = (user.email || '').toLowerCase();
  if (user.uid === BOOTSTRAPPED_ADMIN_UID || (user.email_verified && BOOTSTRAPPED_ADMIN_EMAILS.has(emailLower))) {
    next();
    return;
  }

  try {
    const adminMarker = await adminDb.doc(`admins/${user.uid}`).get();
    if (adminMarker.exists) {
      next();
      return;
    }
    res.status(403).json({ error: 'هذا الإجراء متاح لمدير النظام فقط.' });
  } catch (err) {
    if (isIamPermissionError(err)) {
      res.status(503).json({
        code: 'ADMIN_IAM_REQUIRED',
        error: 'لم يتم منح حساب خدمة الخادم صلاحيات IAM أو إنشاء قاعدة Firestore على مشروع erizq-9de0c بعد.',
      });
      return;
    }
    res.status(500).json({ error: 'تعذر التحقق من صلاحية المدير على الخادم.' });
  }
}

interface ExportReportRow {
  reportId: string;
  reportDate: string;
  branchName: string;
  employeeName: string;
  cash: number;
  card: number;
  expenses: number;
  deposit: number;
  previousCashBalance?: number;
  requiredDeposit?: number;
  carriedOverBalance?: number;
  status: string;
  notes?: string;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check confirming exclusive binding to erizq-9de0c
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ERIZQ Daily Sales Report API',
      storage: 'Cloud Firestore',
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      todayRiyadh: getRiyadhTodayIso(),
    });
  });

  // Authoritative server-side financial calculation & validation (integer halalas)
  app.post('/api/reports/validate', rateLimiter(60, 60_000), requireFirebaseAuth, (req, res) => {
    try {
      const { reportDate, cash, card, expenses, deposit, notes } = req.body ?? {};
      if (typeof reportDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
        res.status(400).json({ error: 'صيغة تاريخ التقرير غير صالحة (YYYY-MM-DD).' });
        return;
      }

      const today = getRiyadhTodayIso();
      if (reportDate > today) {
        res.status(400).json({ error: 'لا يمكن إرسال تقرير مبيعات لتاريخ مستقبلي.' });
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

      res.json({
        valid: true,
        reportDate,
        reportMonth: reportDate.slice(0, 7),
        reportYear: Number(reportDate.slice(0, 4)),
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
        notes: cleanNotes,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'فشل التحقق من القيم المالية.' });
    }
  });

  // Server-side Admin SDK: Create employee account (Firebase Auth + Firestore users/usernames/admins + Audit Log)
  app.post(
    '/api/admin/employees',
    rateLimiter(20, 60_000),
    requireFirebaseAuth,
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res) => {
      let createdUid: string | null = null;
      try {
        const { fullName, username, password, role, branchId, branchName } = req.body ?? {};
        const cleanName = typeof fullName === 'string' ? fullName.trim().slice(0, 100) : '';
        const cleanUser = normalizeUsername(username);
        const cleanPass = typeof password === 'string' ? password.trim() : '';
        const validRole = parseRole(role);

        if (cleanName.length < 2) {
          res.status(400).json({ error: 'الاسم الكامل يجب أن يكون حرفين على الأقل.' });
          return;
        }
        if (cleanUser.length < 2) {
          res.status(400).json({ error: 'اسم المستخدم يجب أن يحتوي على حرفين إنجليزيين على الأقل.' });
          return;
        }
        if (cleanPass.length < 6) {
          res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
          return;
        }
        if (!validRole) {
          res.status(400).json({ error: 'الدور الوظيفي غير صالح. الأدوار المعتمدة: admin، branch، employee.' });
          return;
        }
        if (validRole !== 'admin' && !branchId) {
          res.status(400).json({ error: 'يجب تعيين فرع لهذا الحساب.' });
          return;
        }

        // Enforce unique username before creating Auth account
        const usernameRef = adminDb.doc(`usernames/${cleanUser}`);
        const existingUsername = await usernameRef.get();
        if (existingUsername.exists) {
          res.status(409).json({ error: 'اسم المستخدم مسجّل مسبقاً. يرجى اختيار اسم آخر.' });
          return;
        }

        const internalEmail = `${cleanUser}@${INTERNAL_USER_DOMAIN}`;
        const userRecord = await adminAuth.createUser({
          email: internalEmail,
          password: cleanPass,
          displayName: cleanName,
          emailVerified: true,
          disabled: false,
        });
        createdUid = userRecord.uid;

        const resolvedBranchId = validRole === 'admin' ? '' : String(branchId).slice(0, 128);
        const resolvedBranchName =
          validRole === 'admin' ? 'الإدارة العامة' : String(branchName || '').slice(0, 120);

        const batch = adminDb.batch();
        batch.set(adminDb.doc(`users/${userRecord.uid}`), {
          uid: userRecord.uid,
          fullName: cleanName,
          username: cleanUser,
          email: internalEmail,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          role: validRole,
          accountStatus: 'active',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        batch.set(usernameRef, {
          username: cleanUser,
          uid: userRecord.uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (validRole === 'admin') {
          batch.set(adminDb.doc(`admins/${userRecord.uid}`), {
            uid: userRecord.uid,
            email: internalEmail,
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        const auditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(adminDb.doc(`auditLogs/${auditId}`), {
          auditId,
          action: 'employee_created',
          actorId: req.firebaseUser!.uid,
          actorName: (req.firebaseUser!.name || req.firebaseUser!.email || 'المدير').slice(0, 120),
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          reportId: '',
          previousValues: {},
          newValues: { fullName: cleanName, username: cleanUser, role: validRole, branchName: resolvedBranchName },
          reason: 'إنشاء حساب موظف عبر Firebase Admin SDK',
          timestamp: FieldValue.serverTimestamp(),
        });

        await batch.commit();
        createdUid = null;

        res.status(201).json({
          uid: userRecord.uid,
          message: `تم إنشاء حساب الموظف بنجاح. يمكنه الآن الدخول باسم المستخدم (${cleanUser}) وكلمة المرور المحددة.`,
        });
      } catch (err) {
        if (createdUid) {
          try {
            await adminAuth.deleteUser(createdUid);
          } catch {
            // ignore rollback error
          }
        }
        if (isIamPermissionError(err)) {
          res.status(503).json({
            code: 'ADMIN_IAM_REQUIRED',
            error: 'حساب خدمة الخادم يحتاج صلاحيات IAM (roles/firebaseauth.admin و roles/datastore.user) على erizq-9de0c.',
          });
          return;
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('email-already-exists')) {
          res.status(409).json({ error: 'اسم المستخدم مسجّل مسبقاً. يرجى اختيار اسم آخر.' });
          return;
        }
        res.status(400).json({ error: msg || 'تعذر إنشاء حساب الموظف.' });
      }
    },
  );

  // Server-side Admin SDK: Update employee details, role, branch, username, or active/inactive status
  app.patch(
    '/api/admin/employees/:uid',
    rateLimiter(30, 60_000),
    requireFirebaseAuth,
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        const uid = String(req.params.uid || '').trim();
        if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
          res.status(400).json({ error: 'معرّف الموظف غير صالح.' });
          return;
        }

        const { fullName, username, role, branchId, branchName, accountStatus, newPassword } = req.body ?? {};
        const cleanName = typeof fullName === 'string' ? fullName.trim().slice(0, 100) : '';
        const cleanUser = normalizeUsername(username);
        const validRole = parseRole(role);
        const validStatus = accountStatus === 'active' || accountStatus === 'inactive' ? accountStatus : null;
        const cleanNewPass = typeof newPassword === 'string' ? newPassword.trim() : '';
        const passwordChanged = cleanNewPass.length > 0;

        if (cleanName.length < 2) {
          res.status(400).json({ error: 'الاسم الكامل يجب أن يكون حرفين على الأقل.' });
          return;
        }
        if (cleanUser.length < 2) {
          res.status(400).json({ error: 'اسم المستخدم يجب أن يحتوي على حرفين إنجليزيين على الأقل.' });
          return;
        }
        if (passwordChanged && (cleanNewPass.length < 6 || cleanNewPass.length > 128)) {
          res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون بين 6 و 128 حرفاً.' });
          return;
        }
        if (!validRole) {
          res.status(400).json({ error: 'الدور الوظيفي غير صالح.' });
          return;
        }
        if (!validStatus) {
          res.status(400).json({ error: 'حالة الحساب غير صالحة.' });
          return;
        }
        if (validRole !== 'admin' && !branchId) {
          res.status(400).json({ error: 'يجب تعيين فرع لهذا الحساب.' });
          return;
        }

        const isSelf = uid === req.firebaseUser!.uid;
        if (isSelf && (validRole !== 'admin' || validStatus !== 'active')) {
          res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الشخصي أو سحب صلاحية المدير من نفسك.' });
          return;
        }

        const userRef = adminDb.doc(`users/${uid}`);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
          res.status(404).json({ error: 'حساب الموظف غير موجود.' });
          return;
        }

        const current = userSnap.data() as {
          fullName: string;
          username: string;
          email: string;
          role: AllowedRole;
          branchId: string;
          branchName: string;
          accountStatus: 'active' | 'inactive';
        };

        const usernameChanged = cleanUser !== current.username;
        const nextEmail = `${cleanUser}@${INTERNAL_USER_DOMAIN}`;

        if (usernameChanged) {
          const nextUsernameSnap = await adminDb.doc(`usernames/${cleanUser}`).get();
          if (nextUsernameSnap.exists && nextUsernameSnap.data()?.uid !== uid) {
            res.status(409).json({ error: 'اسم المستخدم الجديد مستخدم بالفعل.' });
            return;
          }
        }

        const disabled = validStatus === 'inactive';
        await adminAuth.updateUser(uid, {
          displayName: cleanName,
          disabled,
          ...(usernameChanged ? { email: nextEmail, emailVerified: true } : {}),
          ...(passwordChanged ? { password: cleanNewPass } : {}),
        });

        if (disabled || usernameChanged || passwordChanged) {
          await adminAuth.revokeRefreshTokens(uid);
        }

        const resolvedBranchId = validRole === 'admin' ? '' : String(branchId).slice(0, 128);
        const resolvedBranchName =
          validRole === 'admin' ? 'الإدارة العامة' : String(branchName || '').slice(0, 120);

        const batch = adminDb.batch();
        batch.update(userRef, {
          fullName: cleanName,
          username: cleanUser,
          email: usernameChanged ? nextEmail : current.email,
          role: validRole,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          accountStatus: validStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (usernameChanged) {
          if (current.username) {
            batch.delete(adminDb.doc(`usernames/${current.username}`));
          }
          batch.set(adminDb.doc(`usernames/${cleanUser}`), {
            username: cleanUser,
            uid,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        if (validRole === 'admin') {
          batch.set(adminDb.doc(`admins/${uid}`), {
            uid,
            email: usernameChanged ? nextEmail : current.email,
            createdAt: FieldValue.serverTimestamp(),
          });
        } else if (current.role === 'admin' && !isSelf) {
          batch.delete(adminDb.doc(`admins/${uid}`));
        }

        const action =
          validRole !== current.role
            ? 'role_changed'
            : validStatus !== current.accountStatus
              ? 'employee_status_changed'
              : 'employee_updated';

        const auditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(adminDb.doc(`auditLogs/${auditId}`), {
          auditId,
          action,
          actorId: req.firebaseUser!.uid,
          actorName: (req.firebaseUser!.name || req.firebaseUser!.email || 'المدير').slice(0, 120),
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          reportId: '',
          previousValues: {
            fullName: current.fullName,
            username: current.username,
            role: current.role,
            branchName: current.branchName,
            accountStatus: current.accountStatus,
          },
          newValues: {
            fullName: cleanName,
            username: cleanUser,
            role: validRole,
            branchName: resolvedBranchName,
            accountStatus: validStatus,
            ...(passwordChanged ? { passwordChanged: true } : {}),
          },
          reason:
            action === 'role_changed'
              ? `تغيير الدور من ${current.role} إلى ${validRole}`
              : action === 'employee_status_changed'
                ? validStatus === 'active'
                  ? 'إعادة تفعيل حساب الموظف عبر Firebase Admin SDK'
                  : 'تعطيل حساب الموظف وإلغاء الجلسات عبر Firebase Admin SDK'
                : passwordChanged || usernameChanged
                  ? 'تحديث بيانات الدخول (اسم المستخدم / كلمة المرور) عبر Firebase Admin SDK'
                  : 'تحديث بيانات الموظف والفرع عبر Firebase Admin SDK',
          timestamp: FieldValue.serverTimestamp(),
        });

        await batch.commit();
        res.json({ ok: true, uid });
      } catch (err) {
        if (isIamPermissionError(err)) {
          res.status(503).json({
            code: 'ADMIN_IAM_REQUIRED',
            error: 'تحديث حسابات الموظفين عبر الخادم يتطلب صلاحيات IAM (roles/firebaseauth.admin و roles/datastore.user) على erizq-9de0c.',
          });
          return;
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('email-already-exists')) {
          res.status(409).json({ error: 'اسم المستخدم الجديد مستخدم بالفعل.' });
          return;
        }
        res.status(400).json({ error: msg || 'تعذر تحديث بيانات الموظف.' });
      }
    },
  );

  // Server-side Admin SDK: Direct password reset + revoke active sessions
  app.post(
    '/api/admin/employees/:uid/reset-password',
    rateLimiter(20, 60_000),
    requireFirebaseAuth,
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        const uid = String(req.params.uid || '').trim();
        const { newPassword } = req.body ?? {};
        if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
          res.status(400).json({ error: 'معرّف الموظف غير صالح.' });
          return;
        }
        if (typeof newPassword !== 'string' || newPassword.length < 6) {
          res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.' });
          return;
        }

        await adminAuth.updateUser(uid, { password: newPassword });
        await adminAuth.revokeRefreshTokens(uid);

        const auditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        await adminDb.doc(`auditLogs/${auditId}`).set({
          auditId,
          action: 'employee_updated',
          actorId: req.firebaseUser!.uid,
          actorName: (req.firebaseUser!.name || req.firebaseUser!.email || 'المدير').slice(0, 120),
          branchId: '',
          branchName: '',
          reportId: '',
          previousValues: {},
          newValues: { targetUid: uid, passwordReset: true },
          reason: 'إعادة تعيين كلمة مرور الموظف عبر Firebase Admin SDK',
          timestamp: FieldValue.serverTimestamp(),
        });

        res.json({ ok: true });
      } catch (err) {
        if (isIamPermissionError(err)) {
          res.status(503).json({
            code: 'ADMIN_IAM_REQUIRED',
            error: 'إعادة تعيين كلمة المرور تتطلب منح حساب خدمة الخادم صلاحية roles/firebaseauth.admin على erizq-9de0c.',
          });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور.' });
      }
    },
  );

  // Server-side Admin SDK: Delete employee account (Auth + users + usernames + admins + unlink branch)
  app.delete(
    '/api/admin/employees/:uid',
    rateLimiter(20, 60_000),
    requireFirebaseAuth,
    requireFirebaseAdmin,
    async (req: AuthenticatedRequest, res) => {
      try {
        const uid = String(req.params.uid || '').trim();
        if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
          res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });
          return;
        }
        if (uid === req.firebaseUser!.uid) {
          res.status(400).json({ error: 'لا يمكنك حذف حسابك الشخصي.' });
          return;
        }

        const userRef = adminDb.doc(`users/${uid}`);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
          res.status(404).json({ error: 'حساب المستخدم غير موجود.' });
          return;
        }

        const current = userSnap.data() as {
          fullName?: string;
          username?: string;
          role?: AllowedRole;
          branchId?: string;
          branchName?: string;
        };

        try {
          await adminAuth.deleteUser(uid);
        } catch (authErr) {
          const code = (authErr as { code?: string })?.code;
          if (code !== 'auth/user-not-found') {
            throw authErr;
          }
        }

        const batch = adminDb.batch();
        batch.delete(userRef);
        if (current.username) {
          batch.delete(adminDb.doc(`usernames/${current.username}`));
        }
        if (current.role === 'admin') {
          batch.delete(adminDb.doc(`admins/${uid}`));
        }

        const managedBranches = await adminDb
          .collection('branches')
          .where('managerId', '==', uid)
          .get();
        managedBranches.docs.forEach((docSnap) => {
          batch.update(docSnap.ref, {
            managerId: '',
            managerName: '',
            updatedAt: FieldValue.serverTimestamp(),
          });
        });

        const auditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(adminDb.doc(`auditLogs/${auditId}`), {
          auditId,
          action: 'employee_deleted',
          actorId: req.firebaseUser!.uid,
          actorName: (req.firebaseUser!.name || req.firebaseUser!.email || 'المدير').slice(0, 120),
          branchId: current.branchId || '',
          branchName: current.branchName || '',
          reportId: '',
          previousValues: {
            fullName: current.fullName || '',
            username: current.username || '',
            role: current.role || '',
            branchName: current.branchName || '',
          },
          newValues: { deleted: true },
          reason: 'حذف حساب مستخدم عبر لوحة الإدارة',
          timestamp: FieldValue.serverTimestamp(),
        });

        await batch.commit();
        res.json({ ok: true });
      } catch (err) {
        if (isIamPermissionError(err)) {
          res.status(503).json({
            code: 'ADMIN_IAM_REQUIRED',
            error: 'حذف حسابات المستخدمين عبر الخادم يتطلب صلاحيات IAM على erizq-9de0c.',
          });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر حذف المستخدم.' });
      }
    },
  );

  // Branded ExcelJS Export (.xlsx)
  app.post('/api/exports/excel', rateLimiter(30, 60_000), requireFirebaseAuth, async (req, res) => {
    try {
      const body = req.body as {
        title?: string;
        dateRangeLabel?: string;
        branchLabel?: string;
        reports?: ExportReportRow[];
        lang?: 'ar' | 'en';
      };
      const isEn = body.lang === 'en';
      const title = body.title || (isEn ? 'Daily Sales Report - ERIZQ' : 'تقرير المبيعات اليومية - ERIZQ');
      const dateRangeLabel = body.dateRangeLabel || (isEn ? 'All Periods' : 'جميع الفترات');
      const branchLabel = body.branchLabel || (isEn ? 'All Branches' : 'جميع الفروع');
      const reports = body.reports || [];

      if (!Array.isArray(reports) || reports.length > 5000) {
        res.status(400).json({ error: isEn ? 'Invalid export data.' : 'بيانات التصدير غير صالحة.' });
        return;
      }

      const statusMap = isEn ? STATUS_LABELS_EN : STATUS_LABELS_AR;
      const textAlign: 'left' | 'right' = isEn ? 'left' : 'right';
      const numAlign: 'left' | 'right' = isEn ? 'right' : 'left';

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'ERIZQ Daily Sales System';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet(isEn ? 'Sales Reports' : 'تقارير المبيعات', {
        views: [{ rightToLeft: !isEn, state: 'frozen', ySplit: 5 }],
      });

      sheet.mergeCells('A1:N1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = isEn
        ? `EMAD RIZQ · ERIZQ — ${String(title).slice(0, 120)}`
        : `EMAD RIZQ · عماد رزق — ${String(title).slice(0, 120)}`;
      titleCell.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFEAE6DF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111111' } };
      titleCell.alignment = { vertical: 'middle', horizontal: textAlign, indent: 1 };
      sheet.getRow(1).height = 36;

      sheet.mergeCells('A2:N2');
      const metaCell = sheet.getCell('A2');
      metaCell.value = isEn
        ? `Period: ${String(dateRangeLabel).slice(0, 80)}   |   Branch: ${String(branchLabel).slice(0, 80)}   |   Issued: ${getRiyadhTimestampFormatted()}`
        : `الفترة: ${String(dateRangeLabel).slice(0, 80)}   |   الفرع: ${String(branchLabel).slice(0, 80)}   |   تاريخ الإصدار: ${getRiyadhTimestampFormatted()}`;
      metaCell.font = { name: 'Arial', size: 10, color: { argb: 'FF161513' } };
      metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F5F2' } };
      metaCell.alignment = { vertical: 'middle', horizontal: textAlign, indent: 1 };
      sheet.getRow(2).height = 24;

      sheet.mergeCells('A3:N3');
      sheet.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6B697' } };
      sheet.getRow(3).height = 4;
      sheet.getRow(4).height = 10;

      const headers = isEn
        ? [
            'Report ID',
            'Date',
            'Branch',
            'Cash Sales (SAR)',
            'Card Sales (SAR)',
            'Total Sales (SAR)',
            'Expenses (SAR)',
            'Net Sales (SAR)',
            'Previous Cash (SAR)',
            'Required Deposit (SAR)',
            'Actual Deposit (SAR)',
            'Carried Over (SAR)',
            'Status',
            'Notes',
          ]
        : [
            'رقم التقرير',
            'التاريخ',
            'الفرع',
            'مبيعات الكاش (ر.س)',
            'مبيعات الشبكة (ر.س)',
            'إجمالي المبيعات (ر.س)',
            'المصروفات (ر.س)',
            'صافي المبيعات (ر.س)',
            'كاش اليوم السابق (ر.س)',
            'المطلوب للإيداع (ر.س)',
            'الإيداع الفعلي (ر.س)',
            'المرحّل لليوم التالي (ر.س)',
            'الحالة',
            'ملاحظات',
          ];
      const headerRow = sheet.getRow(5);
      headerRow.values = headers;
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF262421' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF111111' } },
          bottom: { style: 'medium', color: { argb: 'FFC6B697' } },
        };
      });

      [26, 14, 24, 16, 16, 17, 15, 17, 17, 17, 16, 18, 16, 30].forEach((w, idx) => {
        sheet.getColumn(idx + 1).width = w;
      });

      let sumCash = 0, sumCard = 0, sumTotal = 0, sumExpenses = 0, sumNet = 0, sumDeposit = 0;

      reports.forEach((r, idx) => {
        const cash = Math.round(Number(r.cash || 0) * 100);
        const card = Math.round(Number(r.card || 0) * 100);
        const expenses = Math.round(Number(r.expenses || 0) * 100);
        const deposit = Math.round(Number(r.deposit || 0) * 100);
        const total = cash + card;
        const net = total - expenses;
        const prevCarry =
          typeof r.previousCashBalance === 'number' && Number.isFinite(r.previousCashBalance)
            ? Math.round(r.previousCashBalance * 100)
            : 0;
        const requiredDeposit =
          typeof r.requiredDeposit === 'number' && Number.isFinite(r.requiredDeposit)
            ? Math.round(r.requiredDeposit * 100)
            : prevCarry + cash - expenses;
        const carriedOver =
          typeof r.carriedOverBalance === 'number' && Number.isFinite(r.carriedOverBalance)
            ? Math.round(r.carriedOverBalance * 100)
            : requiredDeposit - deposit;

        sumCash += cash; sumCard += card; sumTotal += total;
        sumExpenses += expenses; sumNet += net; sumDeposit += deposit;

        const row = sheet.addRow([
          String(r.reportId || ''), String(r.reportDate || ''), String(r.branchName || ''),
          cash / 100, card / 100, total / 100,
          expenses / 100, net / 100, prevCarry / 100, requiredDeposit / 100,
          deposit / 100, carriedOver / 100,
          statusMap[r.status] || String(r.status || ''), String(r.notes || ''),
        ]);
        row.height = 22;
        row.eachCell((cell, colNum) => {
          cell.font = { name: 'Arial', size: 10, color: { argb: 'FF161513' } };
          if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF9F6' } };
          cell.border = { bottom: { style: 'thin', color: { argb: 'FFE6E3DC' } } };
          if (colNum >= 4 && colNum <= 12) {
            cell.numFmt = '#,##0.00';
            cell.alignment = { vertical: 'middle', horizontal: numAlign };
          } else {
            cell.alignment = { vertical: 'middle', horizontal: textAlign };
          }
        });
      });

      const totalRow = sheet.addRow([
        isEn ? `Total (${reports.length} reports)` : `الإجمالي (${reports.length} تقرير)`, '', '',
        sumCash / 100, sumCard / 100, sumTotal / 100,
        sumExpenses / 100, sumNet / 100, '—', '—', sumDeposit / 100, '—', '', '',
      ]);
      totalRow.height = 28;
      totalRow.eachCell((cell, colNum) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF111111' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFECE6' } };
        cell.border = {
          top: { style: 'medium', color: { argb: 'FF111111' } },
          bottom: { style: 'double', color: { argb: 'FF111111' } },
        };
        if (colNum >= 4 && colNum <= 12 && typeof cell.value === 'number') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { vertical: 'middle', horizontal: numAlign };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: textAlign };
        }
      });

      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="ERIZQ-Sales-${getRiyadhTodayIso()}.xlsx"`);
      res.send(Buffer.from(buffer));
    } catch {
      const isEn = (req.body as { lang?: string } | undefined)?.lang === 'en';
      res.status(500).json({ error: isEn ? 'Could not generate Excel file.' : 'تعذر إنشاء ملف Excel.' });
    }
  });

  // CSV Export (UTF-8 BOM + Formula Neutralization)
  app.post('/api/exports/csv', rateLimiter(30, 60_000), requireFirebaseAuth, (req, res) => {
    try {
      const { reports = [], lang } = req.body as { reports?: ExportReportRow[]; lang?: 'ar' | 'en' };
      const isEn = lang === 'en';
      if (!Array.isArray(reports) || reports.length > 5000) {
        res.status(400).json({ error: isEn ? 'Invalid export data.' : 'بيانات التصدير غير صالحة.' });
        return;
      }

      const statusMap = isEn ? STATUS_LABELS_EN : STATUS_LABELS_AR;
      const headers = isEn
        ? [
            'Report ID', 'Date', 'Branch',
            'Cash (SAR)', 'Card (SAR)', 'Total Sales (SAR)',
            'Expenses (SAR)', 'Net Sales (SAR)',
            'Previous Cash (SAR)', 'Required Deposit (SAR)',
            'Actual Deposit (SAR)', 'Carried Over (SAR)',
            'Status', 'Notes',
          ]
        : [
            'رقم التقرير', 'التاريخ', 'الفرع',
            'الكاش (ر.س)', 'الشبكة (ر.س)', 'إجمالي المبيعات (ر.س)',
            'المصروفات (ر.س)', 'صافي المبيعات (ر.س)',
            'كاش اليوم السابق (ر.س)', 'المطلوب للإيداع (ر.س)',
            'الإيداع الفعلي (ر.س)', 'المرحّل لليوم التالي (ر.س)',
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
        const prevCarry =
          typeof r.previousCashBalance === 'number' && Number.isFinite(r.previousCashBalance)
            ? Math.round(r.previousCashBalance * 100)
            : 0;
        const requiredDeposit =
          typeof r.requiredDeposit === 'number' && Number.isFinite(r.requiredDeposit)
            ? Math.round(r.requiredDeposit * 100)
            : prevCarry + cash - expenses;
        const carriedOver =
          typeof r.carriedOverBalance === 'number' && Number.isFinite(r.carriedOverBalance)
            ? Math.round(r.carriedOverBalance * 100)
            : requiredDeposit - deposit;
        lines.push(
          [
            r.reportId, r.reportDate, r.branchName,
            (cash / 100).toFixed(2), (card / 100).toFixed(2), (total / 100).toFixed(2),
            (expenses / 100).toFixed(2), (net / 100).toFixed(2),
            (prevCarry / 100).toFixed(2), (requiredDeposit / 100).toFixed(2),
            (deposit / 100).toFixed(2), (carriedOver / 100).toFixed(2),
            statusMap[r.status] || r.status, r.notes || '',
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ERIZQ-Sales-${getRiyadhTodayIso()}.csv"`);
      res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch {
      const isEn = (req.body as { lang?: string } | undefined)?.lang === 'en';
      res.status(500).json({ error: isEn ? 'Could not generate CSV file.' : 'تعذر إنشاء ملف CSV.' });
    }
  });

  // Admin-only AI Report Analyst (موظف تحليل التقارير) — read-only financial analysis over SSE
  app.post(
    '/api/analyst/chat',
    rateLimiter(25, 60_000),
    requireFirebaseAuth,
    requireFirebaseAdmin,
    handleReportAnalystChat,
  );

  // Explicit JSON 404 for any unmatched /api/* route
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'المسار المطلوب غير موجود.' });
  });

  const httpServer = http.createServer(app);

  // Vite dev middleware or static production build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server: httpServer },
      },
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
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ERIZQ server listening on http://0.0.0.0:${port} (Firebase project: ${FIREBASE_PROJECT_ID})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ERIZQ server:', err);
  process.exit(1);
});
