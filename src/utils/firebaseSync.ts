import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
} from 'firebase/firestore';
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

// --------------------------------------------------------------------------
// VEHICLES (Stored individually in /vehicles collection for unlimited capacity)
// --------------------------------------------------------------------------

export async function loadCloudVehicles(): Promise<Vehicle[] | null> {
  if (!db) return null;
  try {
    const colRef = collection(db, 'vehicles');
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return null;
    const list: Vehicle[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as Vehicle);
    });
    return list;
  } catch (err) {
    console.warn('Failed to load vehicles from Firestore:', err);
    return null;
  }
}

export async function saveVehiclesToCloudBatch(vehicles: Vehicle[]): Promise<void> {
  if (!db || vehicles.length === 0) return;
  try {
    // Firestore batch limit is 500 operations
    const BATCH_SIZE = 400;
    for (let i = 0; i < vehicles.length; i += BATCH_SIZE) {
      const slice = vehicles.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const v of slice) {
        if (!v.id) continue;
        const vRef = doc(db, 'vehicles', v.id);
        batch.set(vRef, v, { merge: true });
      }
      await batch.commit();
    }
  } catch (err) {
    console.warn('Failed to batch save vehicles to Firestore:', err);
  }
}

export async function saveSingleVehicleToCloud(vehicle: Vehicle): Promise<void> {
  if (!db || !vehicle.id) return;
  try {
    const vRef = doc(db, 'vehicles', vehicle.id);
    await setDoc(vRef, vehicle, { merge: true });
  } catch (err) {
    console.warn('Failed to save vehicle to Firestore:', err);
  }
}

export async function deleteVehicleFromCloud(vehicleId: string): Promise<void> {
  if (!db || !vehicleId) return;
  try {
    const vRef = doc(db, 'vehicles', vehicleId);
    await deleteDoc(vRef);
  } catch (err) {
    console.warn('Failed to delete vehicle from Firestore:', err);
  }
}

export function subscribeToCloudVehicles(onUpdate: (vehicles: Vehicle[]) => void): () => void {
  if (!db) return () => {};
  try {
    const colRef = collection(db, 'vehicles');
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        if (snapshot.empty) return;
        const list: Vehicle[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data() as Vehicle);
        });
        onUpdate(list);
      },
      (err) => {
        console.warn('Vehicles subscription error:', err);
      }
    );
    return unsubscribe;
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// LEADS (Stored in /leads collection)
// --------------------------------------------------------------------------

export async function loadCloudLeads(): Promise<BuyerLead[] | null> {
  if (!db) return null;
  try {
    const colRef = collection(db, 'leads');
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return null;
    const list: BuyerLead[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as BuyerLead);
    });
    return list;
  } catch {
    return null;
  }
}

export async function saveLeadToCloud(lead: BuyerLead): Promise<void> {
  if (!db || !lead.id) return;
  try {
    await setDoc(doc(db, 'leads', lead.id), lead, { merge: true });
  } catch (err) {
    console.warn('Failed to save lead to Firestore:', err);
  }
}

export async function batchSaveLeadsToCloud(leads: BuyerLead[]): Promise<void> {
  if (!db || leads.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const l of leads.slice(0, 400)) {
      if (l.id) batch.set(doc(db, 'leads', l.id), l, { merge: true });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Failed to batch save leads to Firestore:', err);
  }
}

export function subscribeToCloudLeads(onUpdate: (leads: BuyerLead[]) => void): () => void {
  if (!db) return () => {};
  try {
    return onSnapshot(collection(db, 'leads'), (snapshot) => {
      if (snapshot.empty) return;
      const list: BuyerLead[] = [];
      snapshot.forEach((docSnap) => list.push(docSnap.data() as BuyerLead));
      onUpdate(list);
    });
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// PROSPECTS (Stored in /prospects collection)
// --------------------------------------------------------------------------

export async function loadCloudProspects(): Promise<SellerProspect[] | null> {
  if (!db) return null;
  try {
    const colRef = collection(db, 'prospects');
    const snapshot = await getDocs(colRef);
    if (snapshot.empty) return null;
    const list: SellerProspect[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as SellerProspect);
    });
    return list;
  } catch {
    return null;
  }
}

export async function saveProspectToCloud(prospect: SellerProspect): Promise<void> {
  if (!db || !prospect.id) return;
  try {
    await setDoc(doc(db, 'prospects', prospect.id), prospect, { merge: true });
  } catch (err) {
    console.warn('Failed to save prospect to Firestore:', err);
  }
}

export async function batchSaveProspectsToCloud(prospects: SellerProspect[]): Promise<void> {
  if (!db || prospects.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const p of prospects.slice(0, 400)) {
      if (p.id) batch.set(doc(db, 'prospects', p.id), p, { merge: true });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Failed to batch save prospects to Firestore:', err);
  }
}

export function subscribeToCloudProspects(onUpdate: (prospects: SellerProspect[]) => void): () => void {
  if (!db) return () => {};
  try {
    return onSnapshot(collection(db, 'prospects'), (snapshot) => {
      if (snapshot.empty) return;
      const list: SellerProspect[] = [];
      snapshot.forEach((docSnap) => list.push(docSnap.data() as SellerProspect));
      onUpdate(list);
    });
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// BROKER PROFILE (Stored in /profile/main)
// --------------------------------------------------------------------------

export async function loadCloudProfile(): Promise<BrokerProfile | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'profile', 'main'));
    if (snap.exists()) return snap.data() as BrokerProfile;
    return null;
  } catch {
    return null;
  }
}

export async function saveProfileToCloud(profile: BrokerProfile): Promise<void> {
  if (!db) return;
  try {
    await setDoc(doc(db, 'profile', 'main'), profile, { merge: true });
  } catch (err) {
    console.warn('Failed to save profile to Firestore:', err);
  }
}
