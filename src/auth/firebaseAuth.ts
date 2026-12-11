import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  include_granted_scopes: 'true',
});

let isSigningIn = false;
// Strict in-memory caching for the OAuth access token (never written to localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;

export interface AuthSession {
  user: User;
  accessToken: string;
  expiresAt: number;
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken && Date.now() < tokenExpiresAt - 30_000) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        tokenExpiresAt = 0;
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      tokenExpiresAt = 0;
      onAuthFailure?.(null);
    }
  });
}

export async function googleSignIn(forcePrompt = false): Promise<AuthSession> {
  try {
    isSigningIn = true;
    const signProvider = new GoogleAuthProvider();
    SCOPES.forEach((scope) => signProvider.addScope(scope));
    signProvider.setCustomParameters({
      include_granted_scopes: 'true',
      ...(forcePrompt ? { prompt: 'select_account' } : {}),
    });

    const result = await signInWithPopup(auth, signProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google Drive access token from sign-in.');
    }

    cachedAccessToken = credential.accessToken;
    // Standard Google OAuth access token lifetime is 3600 seconds (~1 hour).
    tokenExpiresAt = Date.now() + 3540 * 1000;

    return {
      user: result.user,
      accessToken: cachedAccessToken,
      expiresAt: tokenExpiresAt,
    };
  } finally {
    isSigningIn = false;
  }
}

export function getAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() >= tokenExpiresAt) return null;
  return cachedAccessToken;
}

export function getTokenRemainingSeconds(): number {
  if (!cachedAccessToken) return 0;
  return Math.max(0, Math.floor((tokenExpiresAt - Date.now()) / 1000));
}

/**
 * Ensures an in-memory Google Drive access token has at least `minLifetimeSeconds` remaining.
 * Must be triggered from a user tap if renewal popup is required (e.g., Play uses 35 minutes, Scanner uses 5 minutes).
 */
export async function ensureToken(minLifetimeSeconds = 300): Promise<string> {
  const remaining = getTokenRemainingSeconds();
  if (cachedAccessToken && remaining >= minLifetimeSeconds) {
    return cachedAccessToken;
  }
  const session = await googleSignIn(false);
  return session.accessToken;
}

export function clearCachedToken(): void {
  cachedAccessToken = null;
  tokenExpiresAt = 0;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  tokenExpiresAt = 0;
  await auth.signOut();
}

export function getCurrentUser(): User | null {
  return auth.currentUser;
}
