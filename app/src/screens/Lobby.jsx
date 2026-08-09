import { useState } from 'react';
import { store } from '../store/index.js';
import { MIN_PLAYERS, MAX_PLAYERS, totalSteps } from '../lib/game.js';

export default function Lobby({ code, room, uid, name, setName, joined, onLeave }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(null);   // 'code' | 'link'

  const n = room.players.length;
  const isHost = room.hostUid === uid;
  const link = `${window.location.origin}${window.location.pathname}#/r/${code}`;

  const join = async () => {
    if (!name.trim()) return setErr('名前を入れてください。');
    setBusy(true); setErr(null);
    try { await store.joinRoom(code, { uid, name: name.trim() }); }
    catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  };

  const start = async () => {
    setBusy(true); setErr(null);
    try { await store.startGame(code); }
    catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };

  const copy = async (what, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1600); }
    catch { /* クリップボードが使えない環境では下のリンクを手で選んでもらう */ }
  };

  return (
    <div className="card">
      <div className="room-head">
        <div>
          <div className="muted small">部屋コード</div>
          <div className="code-big">{code}</div>
        </div>
        <div className="spacer" />
        <button onClick={() => copy('code', code)}>{copied === 'code' ? 'コピーしました' : '部屋コードをコピー'}</button>
        <button onClick={() => copy('link', link)}>{copied === 'link' ? 'コピーしました' : '招待リンクをコピー'}</button>
      </div>
      <div className="link-line">{link}</div>

      <h2>参加者 {n}人</h2>
      <ul className="players">
        {room.players.map((p) => (
          <li key={p.uid}>
            {p.name}
            {p.uid === room.hostUid && <span className="badge">ホスト</span>}
            {p.uid === uid && <span className="badge you">あなた</span>}
          </li>
        ))}
      </ul>

      {!joined && (
        <>
          <label className="field">
            <span>あなたの名前</span>
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 12))} placeholder="なまえ" maxLength={12} />
          </label>
          <div className="row">
            <button className="primary" onClick={join} disabled={busy}>この部屋に入る</button>
          </div>
        </>
      )}

      {joined && (
        <>
          <p className="note">
            全員が揃ってからホストが開始します。参加人数 {n}人なら、各チェーンは
            <b> {totalSteps(n)}ステップ</b>（お題1 + 交互に{totalSteps(n) - 1}回）で一巡します。
            運動の記録は1回につき 5秒です。
          </p>
          {isHost ? (
            <div className="row">
              <button className="primary" onClick={start} disabled={busy || n < MIN_PLAYERS || n > MAX_PLAYERS}>
                はじめる
              </button>
              {n < MIN_PLAYERS && <span className="hint">あと {MIN_PLAYERS - n}人</span>}
              {n > MAX_PLAYERS && <span className="hint">{MAX_PLAYERS}人までです</span>}
            </div>
          ) : (
            <p className="muted">ホストが開始するのを待っています…</p>
          )}
        </>
      )}

      {err && <p className="error">{err}</p>}
      <div className="row"><button className="ghost" onClick={onLeave}>退出</button></div>
    </div>
  );
}
