import { auth, FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const OP_LABELS_AR: Record<string, string> = {
  create: 'إنشاء',
  update: 'تحديث',
  delete: 'حذف',
  list: 'استعلام',
  get: 'قراءة',
  write: 'حفظ',
};

export function parseArabicError(
  error: unknown,
  fallback = 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
): string {
  if (!error) return fallback;
  const raw = error instanceof Error ? error.message : String(error);

  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as FirestoreErrorInfo;
      const inner = parsed.error || '';
      if (inner.includes('DUPLICATE_REPORT')) {
        return 'تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.';
      }
      if (inner.includes('permission-denied') || inner.includes('Missing or insufficient permissions')) {
        const opAr = OP_LABELS_AR[parsed.operationType] || parsed.operationType;
        const target = parsed.path ? ` (${opAr}: ${parsed.path})` : '';
        return `لا تملك الصلاحية الكافية لتنفيذ هذا الإجراء${target} — يرجى التأكد من نشر أحدث قواعد firestore.rules في مشروع erizq-9de0c.`;
      }
      if (inner.toLowerCase().includes('quota exceeded') || inner.includes('resource-exhausted')) {
        return 'تم تجاوز حصة القراءة أو الكتابة اليومية لقاعدة البيانات. ستتجدد الحصة تلقائياً غداً.';
      }
      if (inner.includes('requires an index') || inner.includes('failed-precondition')) {
        return 'الاستعلام يتطلب فهرساً في قاعدة البيانات. يرجى تحديث الصفحة والمحاولة مجدداً.';
      }
      return inner || fallback;
    } catch {
      // fall through
    }
  }

  if (raw.includes('DUPLICATE_REPORT')) {
    return 'تم إرسال تقرير هذا الفرع لهذا اليوم مسبقاً.';
  }
  if (raw.includes('Free daily read units per project')) {
    return `تم تجاوز الحصة اليومية المجانية لقاعدة البيانات. يمكنك ترقية المشروع من لوحة Firebase: https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;
  }
  if (raw.toLowerCase().includes('quota exceeded') || raw.includes('resource-exhausted')) {
    return 'تم تجاوز حصة القراءة أو الكتابة اليومية لقاعدة البيانات. ستتجدد الحصة تلقائياً غداً.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'لا تملك الصلاحية الكافية لتنفيذ هذا الإجراء أو لم يتم نشر أحدث قواعد Firestore في مشروع erizq-9de0c بعد.';
  }
  if (
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'اسم المستخدم أو كلمة المرور غير صحيحة. يرجى التحقق والمحاولة مرة أخرى.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'اسم المستخدم مسجّل مسبقاً في النظام. يرجى اختيار اسم مستخدم آخر.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'كلمة المرور ضعيفة جداً. يجب أن تكون 6 أحرف على الأقل.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'ميزة الدخول باسم المستخدم وكلمة المرور غير مفعّلة بعد في مشروع erizq-9de0c. يرجى تفعيل Email/Password من Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'النطاق الحالي غير مضاف في Authorized domains داخل Firebase Authentication لمشروع erizq-9de0c.';
  }
  if (raw.includes('auth/api-key-not-valid')) {
    return 'مفتاح Firebase API غير مكتمل أو غير صالح. يرجى تزويد التطبيق بإعدادات firebaseConfig لمشروع erizq-9de0c.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'محاولات دخول متعددة. يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
  }
  return raw.length > 0 && raw.length <= 240 ? raw : fallback;
}
