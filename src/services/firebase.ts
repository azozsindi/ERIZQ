import { getApp, getApps, initializeApp, FirebaseOptions } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';

function cleanEnv(value: unknown): string {
  if (typeof value !== 'string') return '';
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
  cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID) || 'erizq-9de0c';

const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-ba73a5cc-a20c-4b57-a783-215199770f03';
const envDatabaseId = cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_ID);
export const FIREBASE_DATABASE_ID =
  envDatabaseId && !isDefaultDatabaseId(envDatabaseId)
    ? envDatabaseId
    : DEFAULT_FIRESTORE_DATABASE_ID;

// Public Firebase Web SDK configuration for project erizq-9de0c (env vars override defaults if present)
export const firebaseConfig: FirebaseOptions = {
  apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY) || 'AIzaSyApFuj0cvhThiaCdzvtaUeDwxXtdgLVcVA',
  authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) || 'erizq-9de0c.firebaseapp.com',
  projectId: FIREBASE_PROJECT_ID,
  storageBucket: cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) || 'erizq-9de0c.firebasestorage.app',
  messagingSenderId: cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID) || '796434516343',
  appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID) || '1:796434516343:web:7bc4545d98fd966da1b972',
  measurementId: cleanEnv(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID) || 'G-NCBSESME1B',
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.appId);

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function initFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      FIREBASE_DATABASE_ID,
    );
  } catch {
    return getFirestore(app, FIREBASE_DATABASE_ID);
  }
}

export const db = initFirestoreClient();

export const auth = getAuth(app);

export const BOOTSTRAPPED_ADMIN_UID = 'r2xJhkyC9QTS3eiPV1izvnvIWaD2';

export const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'erizq@users.erizq.sa',
  'admin@users.erizq.sa',
  'azozsindi23@gmail.com',
]);

let connectionTested = false;

export async function testFirestoreConnection(): Promise<{ offline: boolean }> {
  if (connectionTested || !isFirebaseConfigured) return { offline: false };
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { offline: false };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn(
        `Cloud Firestore database (${FIREBASE_DATABASE_ID}) is not reachable yet for project ${FIREBASE_PROJECT_ID}.`,
      );
      return { offline: true };
    }
    return { offline: false };
  }
}

export default app;
