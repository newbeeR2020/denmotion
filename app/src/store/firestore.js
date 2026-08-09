import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import {
  getFirestore, doc, getDoc, setDoc, collection, getDocs, onSnapshot,
  runTransaction, serverTimestamp, writeBatch,
} from 'firebase/firestore';
import { encodeTracks, decodeTracks } from '../lib/shapes.js';
import { totalSteps, makeRoomCode } from '../lib/game.js';

const cfg = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isConfigured = !!(cfg.apiKey && cfg.projectId && cfg.appId);

let db = null;
let auth = null;

function init() {
  if (db) return;
  const app = initializeApp(cfg);
  db = getFirestore(app);
  auth = getAuth(app);
}

const roomRef  = (code) => doc(db, 'rooms', code);
const chainRef = (code, owner) => doc(db, 'rooms', code, 'chains', owner);
const stepRef  = (code, owner, i) => doc(db, 'rooms', code, 'chains', owner, 'steps', String(i));

export function createFirestoreStore() {
  init();

  return {
    kind: 'firestore',

    // 認証は匿名で十分（SPEC Phase 1）
    signIn() {
      return new Promise((resolve, reject) => {
        const off = onAuthStateChanged(auth, (u) => {
          if (u) { off(); resolve(u.uid); }
        }, reject);
        signInAnonymously(auth).catch(reject);
      });
    },

    async createRoom({ uid, name }) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const code = makeRoomCode();
        const ref = roomRef(code);
        const created = await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists()) return false;           // 衝突したら引き直す
          tx.set(ref, {
            code,
            hostUid: uid,
            status: 'lobby',
            players: [{ uid, name }],
            round: 0,
            submitted: [],
            createdAt: serverTimestamp(),
          });
          return true;
        });
        if (created) return code;
      }
      throw new Error('部屋コードを確保できませんでした。もう一度お試しください。');
    },

    async joinRoom(code, { uid, name }) {
      await runTransaction(db, async (tx) => {
        const ref = roomRef(code);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('その部屋は見つかりません。');
        const room = snap.data();
        const players = room.players || [];
        if (players.some((p) => p.uid === uid)) {     // 再入場は名前だけ更新
          tx.update(ref, { players: players.map((p) => (p.uid === uid ? { uid, name } : p)) });
          return;
        }
        if (room.status !== 'lobby') throw new Error('その部屋はもう始まっています。');
        tx.update(ref, { players: [...players, { uid, name }] });
      });
    },

    // 第3引数はリスナーが失敗したときの通知先。
    // これを渡さないとエラーが握り潰され、画面が「読み込み中」のまま固まる。
    watchRoom(code, cb, onError) {
      const ref = roomRef(code);
      let alive = true;
      let delivered = false;

      const deliver = (snap) => {
        if (!alive) return;
        delivered = true;
        cb(snap.exists() ? snap.data() : null);
      };

      // 監視の初回スナップショットを待たずに一度読む。
      // createRoom は runTransaction で書くためローカルキャッシュに残らず、
      // 直後に張った監視の初回配信が届かないことがある（作成直後だけ画面が進まない症状）。
      getDoc(ref).then((snap) => { if (!delivered) deliver(snap); }).catch((e) => {
        if (alive && !delivered) onError && onError(e);
      });

      const off = onSnapshot(ref, deliver, (e) => {
        console.error('[denmotion] watchRoom:', code, e);
        if (alive) onError && onError(e);
      });

      return () => { alive = false; off(); };
    },

    // お題入力フェーズへ。各プレイヤーのチェーンを1本ずつ作る。
    async startGame(code) {
      const snap = await getDoc(roomRef(code));
      if (!snap.exists()) throw new Error('部屋が見つかりません。');
      const room = snap.data();
      const batch = writeBatch(db);
      room.players.forEach((p, i) => {
        batch.set(chainRef(code, p.uid), { ownerUid: p.uid, ownerName: p.name, index: i });
      });
      batch.update(roomRef(code), { status: 'playing', round: 0, submitted: [] });
      await batch.commit();
    },

    async getStep(code, ownerUid, index) {
      const snap = await getDoc(stepRef(code, ownerUid, index));
      if (!snap.exists()) return null;
      const d = snap.data();
      return d.kind === 'loop' ? { ...d, tracks: decodeTracks(d.tracks) } : d;
    },

    async submitStep(code, ownerUid, index, payload, uid) {
      const data = payload.kind === 'loop'
        ? { kind: 'loop', authorUid: uid, tracks: encodeTracks(payload.tracks), createdAt: Date.now() }
        : { kind: 'text', authorUid: uid, text: payload.text, createdAt: Date.now() };

      await setDoc(stepRef(code, ownerUid, index), data);
      // 提出済みの記録はラウンド番号ごと。重複投入と巻き戻りを防ぐため取引で行う。
      await runTransaction(db, async (tx) => {
        const ref = roomRef(code);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const room = snap.data();
        if (room.round !== index) return;              // すでに進んでいたら何もしない
        const submitted = room.submitted || [];
        if (submitted.includes(uid)) return;
        tx.update(ref, { submitted: [...submitted, uid] });
      });
    },

    // 全員の提出が揃っていたら次のラウンドへ。どの端末から呼ばれても安全。
    async advanceIfReady(code) {
      await runTransaction(db, async (tx) => {
        const ref = roomRef(code);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const room = snap.data();
        if (room.status !== 'playing') return;
        const n = room.players.length;
        if ((room.submitted || []).length < n) return;
        const next = room.round + 1;
        if (next >= totalSteps(n)) tx.update(ref, { status: 'done', submitted: [] });
        else tx.update(ref, { round: next, submitted: [] });
      });
    },

    // 結果発表用。ここで初めて全チェーンを読む（I8: それまでは直前の1ステップのみ）
    async loadAllChains(code) {
      const chainSnap = await getDocs(collection(db, 'rooms', code, 'chains'));
      const chains = [];
      for (const c of chainSnap.docs) {
        const meta = c.data();
        const stepsSnap = await getDocs(collection(db, 'rooms', code, 'chains', c.id, 'steps'));
        const steps = stepsSnap.docs
          .map((s) => ({ index: Number(s.id), ...s.data() }))
          .sort((a, b) => a.index - b.index)
          .map((s) => (s.kind === 'loop' ? { ...s, tracks: decodeTracks(s.tracks) } : s));
        chains.push({ ownerUid: c.id, ownerName: meta.ownerName, index: meta.index, steps });
      }
      return chains.sort((a, b) => a.index - b.index);
    },
  };
}
