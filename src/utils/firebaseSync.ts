import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import type { BrokerProfile, BuyerLead, SellerProspect, Vehicle } from '../types';

const firebaseConfig = {
  projectId: "gen-lang-client-0230582901",
  appId: "1:287583742337:web:6d623f290c065896656080",
  apiKey: "AIzaSyDIkFL-2rXfhwLcQADirBAY2TWnvnLgRgM",
  authDomain: "gen-lang-client-0230582901.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-rotaprimeconsign-4c5d1190-0d95-463c-abc3-8795cdb7049d",
  storageBucket: "gen-lang-client-0230582901.firebasestorage.app",
  messagingSenderId: "287583742337",
};

let db: ReturnType<typeof getFirestore> | null = null;
try {
  const apps = getApps();
  const app = apps.length === 0 ? initializeApp(firebaseConfig) : apps[0];
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
} catch (e) {
  console.warn('Firebase init warning:', e);
}

export interface CloudAppData {
  vehicles: Vehicle[];
  leads: BuyerLead[];
  prospects: SellerProspect[];
  profile: BrokerProfile;
  updatedAt?: number;
}

const DOC_REF = doc(db!, 'appData', 'paraiso_stock_v1');

export async function loadCloudAppData(): Promise<CloudAppData | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(DOC_REF);
    if (snap.exists()) {
      return snap.data() as CloudAppData;
    }
    return null;
  } catch (err) {
    console.warn('Failed to load cloud data:', err);
    return null;
  }
}

export async function saveCloudAppData(data: Omit<CloudAppData, 'updatedAt'>): Promise<void> {
  if (!db) return;
  try {
    await setDoc(DOC_REF, {
      ...data,
      updatedAt: Date.now(),
    }, { merge: true });
  } catch (err) {
    console.warn('Failed to save cloud data:', err);
  }
}

export function subscribeToCloudChanges(
  onUpdate: (data: CloudAppData) => void
): () => void {
  if (!db) return () => {};
  try {
    const unsubscribe = onSnapshot(DOC_REF, (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as CloudAppData);
      }
    }, (err) => {
      console.warn('Cloud snapshot error:', err);
    });
    return unsubscribe;
  } catch {
    return () => {};
  }
}
