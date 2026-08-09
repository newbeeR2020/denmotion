import { useEffect, useState, useMemo, useRef } from 'react';
import { store } from '../store/index.js';
import { chainIndexFor, stepKind, totalSteps, roundLabel, MAX_TEXT } from '../lib/game.js';
import MotionRecorder from '../components/MotionRecorder.jsx';
import LoopPlayer from '../components/LoopPlayer.jsx';

export default function Play({ code, room, uid }) {
  const n = room.players.length;
  const round = room.round;
  const myIndex = room.players.findIndex((p) => p.uid === uid);
  const chainOwner = room.players[chainIndexFor(myIndex, round, n)];
  const kind = stepKind(round);
  const submitted = (room.submitted || []).includes(uid);

  const [prev, setPrev] = useState(undefined);   // undefined=読込中
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  // I8: 受け手に見せるのは直前の1ステップだけ。ここでしか読まない。
  useEffect(() => {
    let alive = true;
    setPrev(undefined);
    setText('');
    setErr(null);
    if (round === 0) { setPrev(null); return; }
    store.getStep(code, chainOwner.uid, round - 1)
      .then((s) => { if (alive) setPrev(s); })
      .catch((e) => { if (alive) setErr(e.message || String(e)); });
    return () => { alive = false; };
  }, [code, round, chainOwner.uid]);

  // 全員の提出が揃ったら次のラウンドへ。取引で守られているので誰が呼んでもよい。
  useEffect(() => {
    if ((room.submitted || []).length >= n) store.advanceIfReady(code).catch(() => {});
  }, [code, n, room.submitted]);

  const submitText = async () => {
    const t = text.trim();
    if (!t) return setErr('言葉を入れてください。');
    setBusy(true); setErr(null);
    try { await store.submitStep(code, chainOwner.uid, round, { kind: 'text', text: t }, uid); }
    catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  };

  // IME の変換確定 Enter を「送信」と取り違えないようにする。
  // Chrome は変換中の keydown に isComposing=true が立つが、
  // Safari は compositionend の直後に Enter の keydown を投げてくるので、
  // 直前に変換を終えたばかりかどうかも見る。
  const composing = useRef(false);
  const composedAt = useRef(0);

  const onTextKeyDown = (e) => {
    if (e.key !== 'Enter') return;
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (Date.now() - composedAt.current < 120) return;
    submitText();
  };

  const submitLoop = async (tracks) => {
    setBusy(true); setErr(null);
    try { await store.submitStep(code, chainOwner.uid, round, { kind: 'loop', tracks }, uid); }
    catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  };

  const done = (room.submitted || []).length;
  const waiting = useMemo(
    () => room.players.filter((p) => !(room.submitted || []).includes(p.uid)).map((p) => p.name),
    [room.players, room.submitted],
  );

  const head = (
    <div className="round-head">
      <span className="pill">{roundLabel(round, n)}</span>
      <span className="muted small">{round + 1} / {totalSteps(n)} ステップ目</span>
      <span className="spacer" />
      <span className="muted small">提出 {done} / {n}</span>
    </div>
  );

  if (submitted) {
    return (
      <div className="card">
        {head}
        <h2>提出しました</h2>
        <p className="muted">ほかの人を待っています…</p>
        <ul className="players">
          {waiting.map((w) => <li key={w}>{w}<span className="badge pending">まだ</span></li>)}
        </ul>
        {waiting.length === 0 && <p className="muted">全員そろいました。次へ進みます…</p>}
      </div>
    );
  }

  if (prev === undefined) {
    return <div className="card">{head}<p className="muted">読み込んでいます…</p></div>;
  }

  /* お題（ラウンド0）と、運動を見て言葉を当てるラウンド */
  if (kind === 'text') {
    return (
      <div className="card">
        {head}
        {round === 0 ? (
          <>
            <h2>お題を書いてください</h2>
            <p className="muted">これがあなたのチェーンの出発点になります。次の人がこれを運動にします。</p>
          </>
        ) : (
          <>
            <h2>この運動は、何を表していますか？</h2>
            <p className="muted">見えるのはこの5秒だけです。ループしています。</p>
            <div className="prev-loop">
              {prev && prev.kind === 'loop'
                ? <LoopPlayer tracks={prev.tracks} />
                : <p className="error">前のステップを読み込めませんでした。</p>}
            </div>
          </>
        )}

        <label className="field">
          <span>言葉（{text.length}/{MAX_TEXT}）</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))}
            placeholder={round === 0 ? '例: 猫が飼い主に甘える' : '見えたとおりに'}
            maxLength={MAX_TEXT}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; composedAt.current = Date.now(); }}
            onKeyDown={onTextKeyDown}
          />
        </label>
        <div className="row">
          <button className="primary" onClick={submitText} disabled={busy}>{busy ? '送信中…' : '決定'}</button>
          {err && <span className="error">{err}</span>}
        </div>
      </div>
    );
  }

  /* 言葉を運動にするラウンド */
  return (
    <div className="card wide">
      {head}
      <h2>この言葉を、5秒の運動にしてください</h2>
      <div className="prompt-text">{prev && prev.kind === 'text' ? prev.text : '（読み込めませんでした）'}</div>
      <MotionRecorder onSubmit={submitLoop} submitting={busy} />
      {err && <p className="error">{err}</p>}
    </div>
  );
}
