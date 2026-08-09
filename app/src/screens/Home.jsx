import { useState } from 'react';
import { store, isOnline } from '../store/index.js';

export default function Home({ uid, name, setName, onEnter }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const create = async () => {
    if (!name.trim()) return setErr('名前を入れてください。');
    setBusy(true); setErr(null);
    try {
      const c = await store.createRoom({ uid, name: name.trim() });
      onEnter(c);
    } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };

  const join = async () => {
    const c = code.trim().toUpperCase();
    if (!name.trim()) return setErr('名前を入れてください。');
    if (c.length !== 4) return setErr('部屋コードは4文字です。');
    setBusy(true); setErr(null);
    try {
      await store.joinRoom(c, { uid, name: name.trim() });
      onEnter(c);
    } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };

  return (
    <div className="card home">
      <h1>言葉を運動に、運動を言葉に。</h1>
      <p className="lead">
        お題を書く → 隣の人が <b>5秒の運動</b> にする → その隣の人が運動を見て言葉を当てる →
        またその隣が運動にする。一巡したら、お題がどう化けたかを全員で見ます。
      </p>

      <label className="field">
        <span>あなたの名前</span>
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 12))} placeholder="なまえ" maxLength={12} />
      </label>

      <div className="row">
        <button className="primary" onClick={create} disabled={busy}>部屋をつくる</button>
      </div>

      <div className="or">または</div>

      <div className="row">
        <input
          className="code-input"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
          placeholder="ABCD"
          maxLength={4}
        />
        <button onClick={join} disabled={busy}>部屋に入る</button>
      </div>

      {err && <p className="error">{err}</p>}

      {!isOnline && (
        <p className="note">
          Firebase が未設定のため<b>ローカルモード</b>で動いています。同じブラウザの別タブ同士でしか
          つながりません。複数の端末で遊ぶには Firebase の設定が必要です。
        </p>
      )}
    </div>
  );
}
