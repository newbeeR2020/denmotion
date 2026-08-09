/* Firebase の設定が無いときに使う代替の保存層。
   localStorage + BroadcastChannel なので「同じブラウザの複数タブ」でだけ通信できる。
   本番用ではなく、動作確認と1台での回し打ちのためのもの。 */

import { totalSteps, makeRoomCode } from '../lib/game.js';

const KEY = (code) => `denmotion:room:${code}`;
const chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('denmotion') : null;

const read  = (code) => { try { return JSON.parse(localStorage.getItem(KEY(code))); } catch { return null; } };
const write = (code, data) => {
  localStorage.setItem(KEY(code), JSON.stringify(data));
  chan && chan.postMessage({ code });
};

export function createLocalStore() {
  return {
    kind: 'local',

    async signIn() {
      // タブごとに別人として扱う（sessionStorage はタブ単位）。
      // 1台で回し打ちするときも、タブを分ければ別プレイヤーになる。
      let id = sessionStorage.getItem('denmotion:uid');
      if (!id) { id = 'u-' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('denmotion:uid', id); }
      return id;
    },

    async createRoom({ uid, name }) {
      let code = makeRoomCode();
      while (read(code)) code = makeRoomCode();
      write(code, {
        room: { code, hostUid: uid, status: 'lobby', players: [{ uid, name }], round: 0, submitted: [] },
        chains: {},
      });
      return code;
    },

    async joinRoom(code, { uid, name }) {
      const db = read(code);
      if (!db) throw new Error('その部屋は見つかりません。');
      const players = db.room.players;
      const i = players.findIndex((p) => p.uid === uid);
      if (i >= 0) players[i] = { uid, name };
      else {
        if (db.room.status !== 'lobby') throw new Error('その部屋はもう始まっています。');
        players.push({ uid, name });
      }
      write(code, db);
    },

    watchRoom(code, cb) {
      let seen = null;
      const push = () => {
        const db = read(code);
        const room = db ? db.room : null;
        const key = JSON.stringify(room);
        if (key === seen) return;          // 変化がなければ通知しない（無駄な再描画を避ける）
        seen = key;
        cb(room);
      };
      const onMsg = (e) => { if (!e.data || e.data.code === code) push(); };
      chan && chan.addEventListener('message', onMsg);
      window.addEventListener('storage', push);
      const iv = setInterval(push, 400);          // 同一タブ内の変更も拾う保険
      push();
      return () => {
        chan && chan.removeEventListener('message', onMsg);
        window.removeEventListener('storage', push);
        clearInterval(iv);
      };
    },

    async startGame(code) {
      const db = read(code);
      db.room.players.forEach((p, i) => {
        db.chains[p.uid] = { ownerUid: p.uid, ownerName: p.name, index: i, steps: {} };
      });
      db.room.status = 'playing';
      db.room.round = 0;
      db.room.submitted = [];
      write(code, db);
    },

    async getStep(code, ownerUid, index) {
      const db = read(code);
      return (db && db.chains[ownerUid] && db.chains[ownerUid].steps[index]) || null;
    },

    async submitStep(code, ownerUid, index, payload, uid) {
      const db = read(code);
      const chain = db.chains[ownerUid];
      chain.steps[index] = payload.kind === 'loop'
        ? { kind: 'loop', authorUid: uid, tracks: payload.tracks, createdAt: Date.now() }
        : { kind: 'text', authorUid: uid, text: payload.text, createdAt: Date.now() };
      if (db.room.round === index && !db.room.submitted.includes(uid)) db.room.submitted.push(uid);
      write(code, db);
    },

    async advanceIfReady(code) {
      const db = read(code);
      if (!db || db.room.status !== 'playing') return;
      const n = db.room.players.length;
      if (db.room.submitted.length < n) return;
      const next = db.room.round + 1;
      if (next >= totalSteps(n)) { db.room.status = 'done'; db.room.submitted = []; }
      else { db.room.round = next; db.room.submitted = []; }
      write(code, db);
    },

    async loadAllChains(code) {
      const db = read(code);
      return Object.values(db.chains)
        .map((c) => ({
          ...c,
          steps: Object.keys(c.steps).map(Number).sort((a, b) => a - b).map((i) => ({ index: i, ...c.steps[i] })),
        }))
        .sort((a, b) => a.index - b.index);
    },
  };
}
