import { useEffect, useRef } from 'react';
import { LOGICAL, drawLoopFrame } from '../lib/shapes.js';

/* 5秒ループの再生専用キャンバス。
   時刻は performance.now() をそのまま使うので、画面上の複数の LoopPlayer は
   自動的に同位相で回る（SPEC 第4章「並べて同時再生」）。 */
export default function LoopPlayer({ tracks, className = '', paused = false }) {
  const wrapRef = useRef(null);
  const cvRef = useRef(null);
  const tracksRef = useRef(tracks);
  const pausedRef = useRef(paused);
  tracksRef.current = tracks;
  pausedRef.current = paused;

  useEffect(() => {
    const wrap = wrapRef.current;
    const cv = cvRef.current;
    const ctx = cv.getContext('2d');
    let raf = 0;
    let last = { s: 0, dpr: 0 };

    const resize = () => {
      const s = Math.max(40, Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight || wrap.clientWidth)));
      const dpr = window.devicePixelRatio || 1;
      if (s === last.s && dpr === last.dpr) return;
      last = { s, dpr };
      cv.style.width = s + 'px';
      cv.style.height = s + 'px';
      cv.width = Math.round(s * dpr);
      cv.height = Math.round(s * dpr);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const tick = (now) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const k = cv.width / LOGICAL;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      drawLoopFrame(ctx, tracksRef.current || [], pausedRef.current ? 0 : now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <div className={`loop-player ${className}`} ref={wrapRef}>
      <canvas ref={cvRef} />
    </div>
  );
}
