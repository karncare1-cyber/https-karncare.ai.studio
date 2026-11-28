import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export const STORAGE_BUCKET =
  process.env.FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket;

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
    storageBucket: STORAGE_BUCKET,
  });
}

export const adminAuth = getAuth();
export const adminStorage = getStorage();
