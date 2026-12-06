import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  initializeAuth, 
  browserLocalPersistence, 
  browserSessionPersistence, 
  inMemoryPersistence, 
  GoogleAuthProvider 
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  getDocFromServer 
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize primary Firebase App singleton
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Initialize Firebase Auth with localStorage & memory persistence to bypass IndexedDB FILE_ERROR_NO_SPACE leveldb crashes
let authInstance;
try {
  authInstance = initializeAuth(app, {
    persistence: [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence],
  });
} catch {
  authInstance = getAuth(app);
}
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
export { firebaseConfig };

// Error handling conforming to Firebase skill specs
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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection verification
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Please check your Firebase configuration or internet connection.");
      return false;
    }
    // "permission-denied" is expected on /test/connection since rules block unknown paths, meaning connection is live
    return true;
  }
}

// Run test on boot
testFirestoreConnection();

const QUOTA_EXHAUSTED_STORAGE_KEY = `isepadu_fs_write_quota_exhausted_until_${firebaseConfig.firestoreDatabaseId || 'default'}`;
const DEFAULT_QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour fallback if Intl timeZone lookup fails
let memoryQuotaExhaustedUntil = 0;

function computeNextMidnightPacificMs(): number {
  const now = Date.now();
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(now));

    const getNum = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value || '0');
    const hour = getNum('hour') % 24;
    const minute = getNum('minute');
    const second = getNum('second');

    const elapsedTodayMs = ((hour * 60 + minute) * 60 + second) * 1000;
    const remainingUntilMidnightMs = 24 * 60 * 60 * 1000 - elapsedTodayMs + 60 * 1000; // +1 min buffer
    if (remainingUntilMidnightMs > 5 * 60 * 1000 && remainingUntilMidnightMs <= 25 * 60 * 60 * 1000) {
      return now + remainingUntilMidnightMs;
    }
  } catch {
    // Fallback below
  }
  return now + DEFAULT_QUOTA_COOLDOWN_MS;
}

export function isQuotaExhaustedError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as { code?: string; message?: string };
  const code = String(errObj?.code || '').toLowerCase();
  const msg = String(errObj?.message || error || '').toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('free daily write units')
  );
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  const now = Date.now();
  if (memoryQuotaExhaustedUntil > now) return true;
  if (typeof window !== 'undefined') {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        const raw = storage.getItem(QUOTA_EXHAUSTED_STORAGE_KEY);
        const until = raw ? Number(raw) : 0;
        if (until > now) {
          memoryQuotaExhaustedUntil = until;
          return true;
        }
        if (raw) {
          storage.removeItem(QUOTA_EXHAUSTED_STORAGE_KEY);
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }
  return false;
}

export function markFirestoreWriteQuotaExhausted(error?: unknown): boolean {
  if (error !== undefined && !isQuotaExhaustedError(error)) {
    return false;
  }
  const until = computeNextMidnightPacificMs();
  memoryQuotaExhaustedUntil = until;
  if (typeof window !== 'undefined') {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        storage.setItem(QUOTA_EXHAUSTED_STORAGE_KEY, String(until));
      } catch {
        // Ignore storage access errors
      }
    }
  }
  return true;
}

export function clearFirestoreWriteQuotaExhausted(): void {
  memoryQuotaExhaustedUntil = 0;
  if (typeof window !== 'undefined') {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        storage.removeItem(QUOTA_EXHAUSTED_STORAGE_KEY);
      } catch {
        // Ignore storage access errors
      }
    }
  }
}
