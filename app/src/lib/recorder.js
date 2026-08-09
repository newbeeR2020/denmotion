/* Phase 0（../../index.html）の記録エンジンをそのまま移植したもの。
   挙動を変えないこと。React 側は生成された API を叩くだけにする。 */

import {
  LOGICAL, DURATION_MS, FPS, N_SAMPLES, FRAME_MS, MAX_TRACKS, COUNT_IN_MS,
  RADIUS, FG, drawShape, drawGhost, sampleAt, visibleAt, resample, uid,
} from './shapes.js';

const GUTTER_RATIO = 0.10;
const GAP_RATIO    = 0.02;

export function createRecorder({ stage, frame, canvas, gutterCanvas, onChange, onCountdown }) {
  const ctx  = canvas.getContext('2d');
  const pctx = gutterCanvas.getContext('2d');

  const state = {
    mode: 'idle',        // idle | placed | countin | recording
    shape: 'circle',
    size: 2,
    pending: null,
    tracks: [],
    loopStart: performance.now(),
    countInStart: 0,
    recStart: 0,
    raw: [],
    pointerId: null,
  };

  const prog = { w: 0, h: 0, r: 0 };
  let rafId = 0;
  let lastCount = null;

  const emit = () => onChange && onChange(snapshot());
  const snapshot = () => ({
    mode: state.mode,
    shape: state.shape,
    size: state.size,
    hasPending: !!state.pending,
    tracks: state.tracks.map((t) => ({
      id: t.id, shape: t.shape, size: t.size,
      hiddenFrames: t.visible ? t.visible.filter((v) => v === 0).length : 0,
    })),
  });

  /* ---------- レイアウト ---------- */
  function resize() {
    const availW = Math.max(80, stage.clientWidth - 8);
    const availH = Math.max(80, stage.clientHeight - 8);
    const s = Math.max(80, Math.floor(Math.min(availH, availW / (1 + GUTTER_RATIO + GAP_RATIO))));
    const dpr = window.devicePixelRatio || 1;
    if (s === resize.last && dpr === resize.lastDpr) return;
    resize.last = s; resize.lastDpr = dpr;

    canvas.style.width = s + 'px';
    canvas.style.height = s + 'px';
    canvas.width  = Math.round(s * dpr);
    canvas.height = Math.round(s * dpr);

    prog.w = Math.round(s * GUTTER_RATIO);
    prog.h = s;
    prog.r = s * (RADIUS[1] / LOGICAL);      // 「小」の円と同じ見かけの大きさ
    frame.style.gap = Math.round(s * GAP_RATIO) + 'px';
    gutterCanvas.style.width  = prog.w + 'px';
    gutterCanvas.style.height = prog.h + 'px';
    gutterCanvas.width  = Math.round(prog.w * dpr);
    gutterCanvas.height = Math.round(prog.h * dpr);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  resize();

  // 画面座標 -> 論理座標（クランプ）。inside はクランプ前に矩形内だったか。
  function toLogical(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * LOGICAL;
    const y = ((clientY - r.top) / r.height) * LOGICAL;
    const inside = x >= 0 && x <= LOGICAL && y >= 0 && y <= LOGICAL;
    return [Math.min(LOGICAL, Math.max(0, x)), Math.min(LOGICAL, Math.max(0, y)), inside];
  }

  /* ---------- 経過インジケータ（キャンバス外） ---------- */
  function drawProgress(u) {
    const dpr = gutterCanvas.width / (prog.w || 1);
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, gutterCanvas.width, gutterCanvas.height);
    if (u === null) return;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = prog.w / 2;
    const r = prog.r;
    const y0 = r;
    const y1 = prog.h - r;
    const y = y0 + (y1 - y0) * Math.min(1, Math.max(0, u));   // 等速

    pctx.beginPath();
    pctx.moveTo(cx, y0);
    pctx.lineTo(cx, y1);
    pctx.strokeStyle = FG;
    pctx.globalAlpha = 0.16;
    pctx.lineWidth = Math.max(2, prog.w * 0.12);
    pctx.lineCap = 'round';
    pctx.stroke();
    pctx.globalAlpha = 1;

    pctx.beginPath();
    pctx.arc(cx, y, r, 0, Math.PI * 2);
    pctx.fillStyle = FG;
    pctx.fill();
  }

  /* ---------- 描画ループ ---------- */
  function render(now) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const k = canvas.width / LOGICAL;
    ctx.setTransform(k, 0, 0, k, 0, 0);

    const rec = state.mode === 'recording';
    const frozen = state.mode === 'countin';
    const ms = now - state.loopStart;

    for (const t of state.tracks) {
      if (!frozen && !visibleAt(t, ms)) continue;
      if (frozen && t.visible && t.visible[0] !== 1) continue;
      const [x, y, rot] = frozen ? t.samples[0] : sampleAt(t, ms);
      drawShape(ctx, t.shape, x, y, RADIUS[t.size], rot);
    }

    if (state.pending) {
      const p = state.pending;
      if (rec) { if (p.inside !== false) drawShape(ctx, p.shape, p.x, p.y, RADIUS[p.size], 0); }
      else drawGhost(ctx, p.shape, p.x, p.y, RADIUS[p.size]);
    }

    drawProgress(rec ? (now - state.recStart) / DURATION_MS : frozen ? 0 : null);
  }

  function tick(now) {
    if (state.mode === 'countin') {
      const left = COUNT_IN_MS - (now - state.countInStart);
      if (left <= 0) startRecording(now);
      else {
        const n = Math.ceil(left / 1000);
        if (n !== lastCount) { lastCount = n; onCountdown && onCountdown(n); }
      }
    }
    if (state.mode === 'recording' && now - state.recStart >= DURATION_MS) finishRecording();
    render(now);
    rafId = requestAnimationFrame(tick);
  }
  rafId = requestAnimationFrame(tick);

  /* ---------- 記録（I5: ドラッグ軌跡の実時間記録のみ） ---------- */
  function hitPending(x, y) {
    const p = state.pending;
    if (!p) return false;
    const r = RADIUS[p.size] + 40;
    return (x - p.x) ** 2 + (y - p.y) ** 2 <= r * r;
  }

  function onPointerDown(e) {
    if (state.mode === 'countin' || state.mode === 'recording') return;
    const [x, y] = toLogical(e.clientX, e.clientY);

    if (!state.pending) {
      if (state.tracks.length >= MAX_TRACKS) return;   // I4
      state.pending = { shape: state.shape, size: state.size, x, y, inside: true };
      state.mode = 'placed';
      emit();
      return;
    }
    if (!hitPending(x, y)) {            // 図形から離れた場所 = 置き直し
      state.pending.x = x; state.pending.y = y;
      return;
    }

    // キャプチャできない環境でも記録自体は続行できるようにする
    try { canvas.setPointerCapture(e.pointerId); } catch { /* noop */ }
    state.pointerId = e.pointerId;
    state.mode = 'countin';
    state.countInStart = performance.now();
    lastCount = null;
    onCountdown && onCountdown(COUNT_IN_MS / 1000);
    emit();
  }

  function onPointerMove(e) {
    if (e.pointerId !== state.pointerId) return;
    const p = state.pending;
    if (!p) return;

    if (state.mode === 'countin') {      // 位置決め（記録はまだ始まっていない）
      const [x, y] = toLogical(e.clientX, e.clientY);
      p.x = x; p.y = y;
      return;
    }
    if (state.mode !== 'recording') return;

    const coalesced = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const events = coalesced.length ? coalesced : [e];
    for (const ce of events) {
      const [x, y, inside] = toLogical(ce.clientX, ce.clientY);
      const t = Math.min(DURATION_MS, Math.max(0, (ce.timeStamp || performance.now()) - state.recStart));
      // 画面外では座標を縁にクランプしたまま保持する。再入場した位置から現れる。
      p.x = x; p.y = y; p.inside = inside;
      state.raw.push({ t, x, y, v: inside ? 1 : 0 });
    }
  }

  function onPointerEnd(e) {
    if (e.pointerId !== state.pointerId) return;
    if (state.mode === 'countin') cancelCountIn();
    // 記録中に離した場合は入力終了。残り時間は最後の位置と可視状態を保持する。
    state.pointerId = null;
  }

  function cancelCountIn() {
    state.mode = 'placed';
    onCountdown && onCountdown(null);
    emit();
  }

  function startRecording(now) {
    state.mode = 'recording';
    state.recStart = now;
    state.loopStart = now;              // 既存トラックを同時発進させる（重ね録り）
    state.pending.inside = true;
    state.raw = [{ t: 0, x: state.pending.x, y: state.pending.y, v: 1 }];
    onCountdown && onCountdown(null);
    emit();
  }

  function finishRecording() {
    const p = state.pending;
    const { samples, visible } = resample(state.raw, p.x, p.y);
    state.tracks.push({ id: uid(), shape: p.shape, size: p.size, samples, visible });
    state.pending = null;
    state.raw = [];
    state.pointerId = null;
    state.mode = 'idle';
    emit();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);

  /* ---------- API ---------- */
  return {
    setShape(s) { state.shape = s; if (state.pending) state.pending.shape = s; emit(); },
    setSize(n)  { state.size = n;  if (state.pending) state.pending.size = n;  emit(); },
    removeTrack(id) {
      if (state.mode !== 'idle' && state.mode !== 'placed') return;
      state.tracks = state.tracks.filter((t) => t.id !== id);
      emit();
    },
    redoTrack(id) {
      if (state.mode !== 'idle' && state.mode !== 'placed') return;
      const t = state.tracks.find((x) => x.id === id);
      if (!t) return;
      state.tracks = state.tracks.filter((x) => x.id !== id);
      const [x, y] = t.samples[0];
      state.pending = { shape: t.shape, size: t.size, x, y, inside: true };
      state.mode = 'placed';
      emit();
    },
    clear() {
      if (state.mode !== 'idle' && state.mode !== 'placed') return;
      state.tracks = [];
      state.pending = null;
      state.mode = 'idle';
      emit();
    },
    // 提出用。samples は必ず 150 点固定長（SPEC 第2章）。
    getTracks() { return state.tracks.map((t) => ({ ...t })); },
    destroy() {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerEnd);
    },
  };
}

export { N_SAMPLES, FPS, MAX_TRACKS };
