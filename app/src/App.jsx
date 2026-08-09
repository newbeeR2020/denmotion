import { useEffect, useState, useCallback } from 'react';
import { store, isOnline } from './store/index.js';
import Home from './screens/Home.jsx';
import Lobby from './screens/Lobby.jsx';
import Play from './screens/Play.jsx';
import Results from './screens/Results.jsx';

const readCode = () => {
  const m = window.location.hash.match(/^#\/r\/([A-Z0-9]{4})$/i);
  return m ? m[1].toUpperCase() : null;
};

export default function App() {
  const [uid, setUid] = useState(null);
  const [code, setCode] = useState(readCode);
  const [room, setRoom] = useState(undefined);   // undefined=読込中 / null=存在しない
  const [error, setError] = useState(null);
  const [name, setName] = useState(() => localStorage.getItem('denmotion:name') || '');

  useEffect(() => {
    store.signIn().then(setUid).catch((e) => setError(e.message || String(e)));
  }, []);

  useEffect(() => {
    const onHash = () => setCode(readCode());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // 部屋の購読。room のリセットもここに集約する
  // （hashchange 側でリセットすると、購読直後の初回スナップショットを消してしまう）
  //
  // uid が揃うまで購読を始めないこと。副作用は早期 return より前に走るので、
  // 待たないと匿名サインインの完了前に読みが飛び、ルールの request.auth != null で
  // 弾かれる。招待リンクを初めての端末で開いたときだけ失敗するのがこれ。
  useEffect(() => {
    setRoom(undefined);
    setError(null);
    if (!code || !uid) return;
    return store.watchRoom(code, setRoom, (e) => setError(e.message || String(e)));
  }, [code, uid]);

  const go = useCallback((next) => {
    window.location.hash = next ? `#/r/${next}` : '';
    setCode(next);
  }, []);

  const saveName = useCallback((n) => {
    setName(n);
    localStorage.setItem('denmotion:name', n);
  }, []);

  if (error) {
    return (
      <Shell>
        <div className="card">
          <p className="error">{error}</p>
          <button onClick={() => go(null)}>トップへ</button>
        </div>
      </Shell>
    );
  }
  if (!uid) {
    return <Shell><div className="card muted">接続中…</div></Shell>;
  }

  if (!code) {
    return <Shell><Home uid={uid} name={name} setName={saveName} onEnter={go} /></Shell>;
  }
  if (room === undefined) {
    return <Shell><div className="card muted">部屋を読み込んでいます…</div></Shell>;
  }
  if (room === null) {
    return (
      <Shell>
        <div className="card">
          <p>部屋 <b>{code}</b> は見つかりませんでした。</p>
          <button onClick={() => go(null)}>トップへ</button>
        </div>
      </Shell>
    );
  }

  const joined = room.players.some((p) => p.uid === uid);

  if (!joined || room.status === 'lobby') {
    return <Shell><Lobby code={code} room={room} uid={uid} name={name} setName={saveName} joined={joined} onLeave={() => go(null)} /></Shell>;
  }
  if (room.status === 'playing') {
    return <Shell><Play code={code} room={room} uid={uid} /></Shell>;
  }
  return <Shell><Results code={code} room={room} uid={uid} onLeave={() => go(null)} /></Shell>;
}

function Shell({ children }) {
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">DenMotion</span>
        <span className="tagline">運動伝言ゲーム</span>
        <span className="spacer" />
        {!isOnline && <span className="badge" title="Firebase 未設定のため、同じブラウザの複数タブ内でのみ通信します">ローカルモード</span>}
      </header>
      <main>{children}</main>
    </div>
  );
}
