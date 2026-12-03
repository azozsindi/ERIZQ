import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function cleanEnv(value: string | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .replace(/[,;]+$/, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

function isDefaultDatabaseId(id: string): boolean {
  const lower = id.toLowerCase();
  return !lower || lower === '(default)' || lower === 'default';
}

export const FIREBASE_PROJECT_ID =
  cleanEnv(process.env.FIREBASE_PROJECT_ID) ||
  cleanEnv(process.env.VITE_FIREBASE_PROJECT_ID) ||
  'erizq-9de0c';

const rawDbId =
  cleanEnv(process.env.FIREBASE_DATABASE_ID) ||
  cleanEnv(process.env.VITE_FIREBASE_DATABASE_ID);

export const FIREBASE_DATABASE_ID = isDefaultDatabaseId(rawDbId) ? '(default)' : rawDbId;

export const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'admin@users.erizq.sa',
  'azozsindi23@gmail.com',
]);

// Uses Application Default Credentials (ADC) — never commit or place private keys in frontend code.
export const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: FIREBASE_PROJECT_ID,
    });

export const adminAuth = getAuth(adminApp);

export const adminDb = isDefaultDatabaseId(rawDbId)
  ? getFirestore(adminApp)
  : getFirestore(adminApp, rawDbId);

export async function verifyProjectIdToken(idToken: string): Promise<DecodedIdToken> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  if (decoded.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('INVALID_PROJECT_AUDIENCE');
  }
  return decoded;
}

export function isIamPermissionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('7 PERMISSION_DENIED') ||
    msg.includes('insufficient permission') ||
    msg.includes('auth/insufficient-permission') ||
    msg.includes('Could not load the default credentials') ||
    msg.includes('5 NOT_FOUND')
  );
}
