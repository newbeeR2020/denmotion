/* 不変条件（SPEC 第1章）由来の定数と、描画・再生の共通ルーチン。
   Phase 0 の index.html と同一の値・同一の意味を保つこと。 */

export const LOGICAL     = 1000;                       // I7: 論理座標 1000x1000 固定
export const DURATION_MS = 5000;                       // I1: 1ループ 5.0 秒固定
export const FPS         = 30;                         // I1
export const N_SAMPLES   = (DURATION_MS / 1000) * FPS; // 150 点固定長
export const FRAME_MS    = DURATION_MS / N_SAMPLES;
export const MAX_TRACKS  = 4;                          // I4
export const COUNT_IN_MS = 3000;
export const RADIUS      = { 1: 40, 2: 70, 3: 110 };   // I2: サイズ3段階
export const SHAPES      = ['circle', 'triangle', 'square']; // I2: 3種のみ
export const FG          = '#e8eaee';                  // I2: 前景1色
export const BG          = '#14161b';

export const SHAPE_NAME = { circle: '円', triangle: '三角', square: '正方形' };
export const SIZE_NAME  = { 1: '小', 2: '中', 3: '大' };

/* ---------- 描画（I3: 図形以外は描かない・変形しない） ---------- */
export function pathShape(ctx, kind, x, y, r, rot) {
  ctx.beginPath();
  if (kind === 'circle') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    return;
  }
  const n = kind === 'triangle' ? 3 : 4;
  const base = kind === 'triangle' ? -Math.PI / 2 : -Math.PI / 4;
  for (let i = 0; i < n; i++) {
    const a = base + rot + i * ((Math.PI * 2) / n);
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

export function drawShape(ctx, kind, x, y, r, rot) {
  pathShape(ctx, kind, x, y, r, rot);
  ctx.fillStyle = FG;
  ctx.fill();
}

export function drawGhost(ctx, kind, x, y, r) {
  pathShape(ctx, kind, x, y, r, 0);
  ctx.strokeStyle = FG;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/* ---------- 再生（時間からインデックスを算出。フレーム加算はしない） ---------- */
export function sampleAt(track, ms) {
  const p = ((((ms % DURATION_MS) + DURATION_MS) % DURATION_MS) / FRAME_MS);
  const i = Math.floor(p);
  const u = p - i;
  const a = track.samples[i % N_SAMPLES];
  const b = track.samples[(i + 1) % N_SAMPLES];
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

// 可視フラグは補間しない（段階関数）。visible を持たないトラックは常に可視。
export function visibleAt(track, ms) {
  if (!track.visible) return true;
  const i = Math.floor(((((ms % DURATION_MS) + DURATION_MS) % DURATION_MS)) / FRAME_MS);
  return track.visible[i % N_SAMPLES] === 1;
}

/* 1ループ分の全トラックを描く。ctx は論理座標系（0..1000）へ変換済みであること。 */
export function drawLoopFrame(ctx, tracks, ms) {
  for (const t of tracks) {
    if (!visibleAt(t, ms)) continue;
    const [x, y, rot] = sampleAt(t, ms);
    drawShape(ctx, t.shape, x, y, RADIUS[t.size], rot);
  }
}

/* ---------- リサンプル（SPEC 第2章） ----------
   生の不定間隔サンプルを 1/30 秒グリッドへ。座標は線形補間、
   可視フラグは直前サンプルの値を保持する段階関数。                */
export function resample(rawInput, x0, y0) {
  const raw = rawInput.slice();
  if (!raw.length) raw.push({ t: 0, x: x0, y: y0, v: 1 });
  if (raw[0].t > 0) raw.unshift({ t: 0, x: x0, y: y0, v: 1 });

  const samples = [];
  const visible = [];
  let j = 0;
  for (let i = 0; i < N_SAMPLES; i++) {
    const t = i * FRAME_MS;
    while (j < raw.length - 2 && raw[j + 1].t <= t) j++;
    const a = raw[j];
    const b = raw[j + 1];
    let x, y;
    let v = a.v;
    if (!b || t <= a.t) { x = a.x; y = a.y; }
    else if (t >= b.t)  { x = b.x; y = b.y; v = b.v; }
    else {
      const u = (t - a.t) / (b.t - a.t);
      x = a.x + (b.x - a.x) * u;
      y = a.y + (b.y - a.y) * u;
    }
    samples.push([+x.toFixed(2), +y.toFixed(2), 0]);   // rotation は第1版では 0 固定
    visible.push(v === 0 ? 0 : 1);
  }
  return { samples, visible };
}

/* ---------- Firestore 用エンコード ----------
   Firestore は入れ子配列を保存できないため、samples を平坦な数値配列に、
   visible を '0'/'1' の文字列に変換する。長さは常に固定。          */
export function encodeTracks(tracks) {
  return tracks.map((t) => {
    const flat = new Array(N_SAMPLES * 3);
    for (let i = 0; i < N_SAMPLES; i++) {
      flat[i * 3]     = t.samples[i][0];
      flat[i * 3 + 1] = t.samples[i][1];
      flat[i * 3 + 2] = t.samples[i][2];
    }
    return { id: t.id, shape: t.shape, size: t.size, flat, visible: t.visible.join('') };
  });
}

export function decodeTracks(encoded) {
  if (!Array.isArray(encoded)) return [];
  return encoded.map((e) => {
    const samples = new Array(N_SAMPLES);
    for (let i = 0; i < N_SAMPLES; i++) {
      samples[i] = [e.flat[i * 3], e.flat[i * 3 + 1], e.flat[i * 3 + 2]];
    }
    return {
      id: e.id,
      shape: e.shape,
      size: e.size,
      samples,
      visible: Array.from(e.visible || '', (c) => (c === '0' ? 0 : 1)),
    };
  });
}

export function uid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
