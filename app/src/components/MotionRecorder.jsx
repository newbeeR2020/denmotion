import { useEffect, useRef, useState } from 'react';
import { createRecorder } from '../lib/recorder.js';
import { MAX_TRACKS, SHAPES, SHAPE_NAME, SIZE_NAME, FPS } from '../lib/shapes.js';

/* Phase 0 の記録UIをそのまま React に載せたもの。
   記録中は操作パネルを visibility:hidden にする（キャンバスの寸法を変えないため）。 */
export default function MotionRecorder({ onSubmit, submitting }) {
  const stageRef = useRef(null);
  const frameRef = useRef(null);
  const cvRef = useRef(null);
  const gutterRef = useRef(null);
  const recRef = useRef(null);

  const [ui, setUi] = useState({ mode: 'idle', shape: 'circle', size: 2, hasPending: false, tracks: [] });
  const [count, setCount] = useState(null);

  useEffect(() => {
    const rec = createRecorder({
      stage: stageRef.current,
      frame: frameRef.current,
      canvas: cvRef.current,
      gutterCanvas: gutterRef.current,
      onChange: setUi,
      onCountdown: setCount,
    });
    recRef.current = rec;
    return () => rec.destroy();
  }, []);

  const busy = ui.mode === 'countin' || ui.mode === 'recording';
  const full = ui.tracks.length >= MAX_TRACKS;

  const hint = ui.hasPending
    ? '図形を押し込むと 3 秒後に記録開始。離れた場所を押すと置き直し。記録中にキャンバスの外へ出すと、その間だけ図形は退場する。'
    : full
      ? `図形は最大 ${MAX_TRACKS} 個です。`
      : ui.tracks.length === 0
        ? 'かたちとおおきさを選び、キャンバスを押して図形を置く。'
        : 'キャンバスを押して次の図形を置く（既存の動きを見ながら重ね録り）。';

  return (
    <div className="recorder">
      <div className="stage" ref={stageRef}>
        <div className="frame" ref={frameRef}>
          <div className="canvas-wrap">
            <canvas ref={cvRef} className="rec-canvas" />
            {count !== null && <div className="countdown">{count}</div>}
          </div>
          <canvas ref={gutterRef} className="gutter" />
        </div>
      </div>

      <div className={`panel ${busy ? 'busy' : ''}`}>
        <div className="row">
          <span className="label">かたち</span>
          {SHAPES.map((s) => (
            <button
              key={s}
              className={`swatch ${ui.shape === s ? 'on' : ''}`}
              disabled={full && !ui.hasPending}
              onClick={() => recRef.current.setShape(s)}
              aria-label={SHAPE_NAME[s]}
            >
              <i className={`glyph ${s}`} />
            </button>
          ))}
          <span className="label ml">おおきさ</span>
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              className={`size-btn ${ui.size === n ? 'on' : ''}`}
              disabled={full && !ui.hasPending}
              onClick={() => recRef.current.setSize(n)}
            >
              {SIZE_NAME[n]}
            </button>
          ))}
        </div>

        {ui.tracks.length > 0 && (
          <div className="tracks">
            {ui.tracks.map((t, i) => (
              <div className="track" key={t.id}>
                <span>
                  トラック {i + 1} — <b>{SHAPE_NAME[t.shape]}・{SIZE_NAME[t.size]}</b>
                  {t.hiddenFrames > 0 && `　退場 ${(t.hiddenFrames / FPS).toFixed(1)}秒`}
                </span>
                <span className="spacer" />
                <button onClick={() => recRef.current.redoTrack(t.id)}>録り直し</button>
                <button onClick={() => recRef.current.removeTrack(t.id)}>削除</button>
              </div>
            ))}
          </div>
        )}

        <div className="row">
          <button
            className="primary"
            disabled={ui.tracks.length === 0 || busy || submitting}
            onClick={() => onSubmit(recRef.current.getTracks())}
          >
            {submitting ? '送信中…' : 'この運動で決定'}
          </button>
          <span className="hint">{hint}</span>
        </div>
      </div>
    </div>
  );
}
