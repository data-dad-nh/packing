import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

// Firebase web config for project packing-c4136 (safe to commit; Firestore rules do the protecting).
const firebaseConfig = {
  apiKey: 'AIzaSyCmIBEDtGQzQeRvsJAFO6AE_gT73HajgD4',
  authDomain: 'packing-c4136.firebaseapp.com',
  projectId: 'packing-c4136',
  storageBucket: 'packing-c4136.firebasestorage.app',
  messagingSenderId: '976840099537',
  appId: '1:976840099537:web:3afecd00e9365250c967f0',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();
// Offline cache: check-offs made without signal sync when the connection returns.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
