import { initializeApp } from 'firebase/app';
import {
  getAuth,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  getDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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
  path: string | null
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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export const QUIZ_LOCAL_DOMAIN = '@hoopiq.local';

export function normalizeQuizLoginIdentifier(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed;
  return `${trimmed}${QUIZ_LOCAL_DOMAIN}`;
}

export function isQuizLocalEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase().endsWith(QUIZ_LOCAL_DOMAIN);
}

export function formatLoginIdentifierForDisplay(email?: string | null): string {
  const normalized = (email || '').trim().toLowerCase();
  if (normalized.endsWith(QUIZ_LOCAL_DOMAIN)) {
    return normalized.slice(0, -QUIZ_LOCAL_DOMAIN.length);
  }
  return email || '';
}

export function isAccountAccessVerified(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  return isQuizLocalEmail(user.email);
}

export async function signInWithQuizCredentials(
  identifier: string,
  password: string
): Promise<User> {
  const loginEmail = normalizeQuizLoginIdentifier(identifier);
  if (!loginEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)) {
    throw new Error('Bitte gib einen gültigen Benutzernamen oder eine E-Mail-Adresse ein.');
  }
  try {
    const result = await signInWithEmailAndPassword(auth, loginEmail, password);
    return result.user;
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      throw new Error('Benutzername / E-Mail oder Passwort der Quiz-App stimmt nicht.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Bitte gib einen gültigen Benutzernamen oder eine gültige E-Mail-Adresse ein.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Zu viele Anmeldeversuche. Bitte kurz warten und erneut versuchen.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'E-Mail/Passwort-Anmeldung ist im gemeinsamen Firebase-Projekt noch nicht aktiviert. Bitte aktiviere den Anbieter E-Mail/Passwort in Firebase Authentication.'
      );
    }
    throw err instanceof Error ? err : new Error('Anmeldung fehlgeschlagen.');
  }
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  if (!auth.currentUser) throw new Error('Nicht angemeldet.');
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return auth.currentUser;
}

export const BOOTSTRAP_ADMIN_EMAIL = 'theveiter@gmail.com';

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email) return;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    const displayName = (user.displayName || user.email.split('@')[0] || 'Coach').slice(0, 100);
    const email = user.email.slice(0, 150);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data();
      if (existingData.displayName !== displayName || existingData.email !== email) {
        await updateDoc(userRef, {
          displayName,
          email,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}
