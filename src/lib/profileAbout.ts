import { collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '@/src/firebase';

// One document per field, so Firestore rules can enforce each field's privacy.
export const ABOUT_FIELDS = {
  hometown: 'Hometown', birthday: 'Birthday', relationship: 'Relationship', family: 'Family',
  gender: 'Gender', languages: 'Languages', communities: 'Favorite communities', offers: 'Offers and affiliate links',
} as const;
export type AboutKey = keyof typeof ABOUT_FIELDS;
export type AboutValue = { value: string; visibility: 'public' | 'only_me' };

export async function loadAbout(uid: string, owner: boolean): Promise<Partial<Record<AboutKey, AboutValue>>> {
  const ref = collection(db, 'users', uid, 'about');
  const snap = await getDocs(owner ? ref : query(ref, where('visibility', '==', 'public')));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as AboutValue]));
}

export async function saveAbout(uid: string, key: AboutKey, data: AboutValue) {
  const ref = doc(db, 'users', uid, 'about', key);
  if (!data.value.trim()) return deleteDoc(ref);
  return setDoc(ref, { value: data.value.trim().slice(0, 500), visibility: data.visibility, updatedAt: serverTimestamp() });
}

export const deleteAbout = (uid: string) =>
  Promise.all(Object.keys(ABOUT_FIELDS).map((k) => deleteDoc(doc(db, 'users', uid, 'about', k)).catch(() => {})));
