import { createLocalStore } from './local.js';
import { createFirestoreStore, isConfigured } from './firestore.js';

/* Firebase の設定（.env.local の VITE_FIREBASE_*）があれば Firestore、
   無ければ同一ブラウザ内だけで動く代替に落ちる。切り替えは画面に表示する。 */
export const store = isConfigured ? createFirestoreStore() : createLocalStore();
export const isOnline = isConfigured;
