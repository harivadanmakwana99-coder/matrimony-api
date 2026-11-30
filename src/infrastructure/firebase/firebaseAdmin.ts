import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import type { Env } from '@/config/env';

export interface FirebaseServices {
  app: App;
  firestore: Firestore;
  auth: Auth;
  bucket: ReturnType<ReturnType<typeof getStorage>['bucket']>;
}

/**
 * The ONLY place firebase-admin is initialised. Credentials never leave the server.
 * Credential resolution order:
 *  1. FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (env / secret manager)
 *  2. Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS, Cloud Run SA)
 *  3. Emulators (FIRESTORE_EMULATOR_HOST etc.) need no credentials.
 */
export function initFirebase(env: Env): FirebaseServices {
  const app =
    getApps()[0] ??
    initializeApp({
      projectId: env.FIREBASE_PROJECT_ID,
      storageBucket: env.FIREBASE_STORAGE_BUCKET,
      ...(env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
        ? {
            credential: cert({
              projectId: env.FIREBASE_PROJECT_ID,
              clientEmail: env.FIREBASE_CLIENT_EMAIL,
              // .env files usually store the key with literal "\n"
              privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
            }),
          }
        : {}),
    });

  const firestore = getFirestore(app);
  firestore.settings({ ignoreUndefinedProperties: true });

  return { app, firestore, auth: getAuth(app), bucket: getStorage(app).bucket() };
}
