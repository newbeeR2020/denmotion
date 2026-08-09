import { useEffect, useState } from 'react';
import { store } from '../store/index.js';
import LoopPlayer from '../components/LoopPlayer.jsx';

export default function Results({ code, room, uid, onLeave }) {
  const [chains, setChains] = useState(null);
  const [at, setAt] = useState(0);          // 表示中のチェーン
  const [err, setErr] = useState(null);
  const nameOf = (u) => (room.players.find((p) => p.uid === u) || {}).name || '?';

  useEffect(() => {
    store.loadAllChains(code).then(setChains).catch((e) => setErr(e.message || String(e)));
  }, [code]);

  if (err) return <div className="card error">{err}</div>;
  if (!chains) return <div className="card muted">結果を集めています…</div>;

  const chain = chains[at];
  const loops = chain.steps.filter((s) => s.kind === 'loop');

  return (
    <div className="card wide">
      <div className="round-head">
        <span className="pill">結果発表</span>
        <span className="spacer" />
        <button className="ghost" onClick={onLeave}>トップへ</button>
      </div>

      <div className="chain-tabs">
        {chains.map((c, i) => (
          <button key={c.ownerUid} className={i === at ? 'on' : ''} onClick={() => setAt(i)}>
            {c.ownerName}のお題
          </button>
        ))}
      </div>

      <h2>「{chain.steps[0] ? chain.steps[0].text : '—'}」がどう化けたか</h2>

      <ol className="chain">
        {chain.steps.map((s) => (
          <li key={s.index} className={s.kind}>
            <div className="who">
              {s.index === 0 ? 'お題' : `${s.index}`}・{nameOf(s.authorUid)}
            </div>
            {s.kind === 'text'
              ? <div className="said">{s.text}</div>
              : <div className="loop-cell"><LoopPlayer tracks={s.tracks} /></div>}
          </li>
        ))}
      </ol>

      {loops.length > 1 && (
        <>
          <h2>運動だけを並べて同時再生</h2>
          <p className="muted">同じチェーンの運動が、どこで別物になったかが見えます。</p>
          <div className="loop-grid">
            {loops.map((s) => (
              <figure key={s.index}>
                <LoopPlayer tracks={s.tracks} />
                <figcaption>{s.index}・{nameOf(s.authorUid)}</figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
