"use client";

import { useEffect, useRef } from "react";

// Падающий снег поверх блока. Canvas не перехватывает клики, останавливается на скрытой вкладке,
// а при prefers-reduced-motion рисует один статичный кадр.
export default function Snowfall({ density = 11000, className = "" }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, flakes = [], raf = 0, visible = true, last = 0;

    const make = (initial) => ({
      x: Math.random() * w,
      y: initial ? Math.random() * h : -10,
      r: 1 + Math.random() * 2.6,
      v: 0.35 + Math.random() * 0.9,
      sway: Math.random() * Math.PI * 2,
      amp: 0.3 + Math.random() * 0.7,
      o: 0.45 + Math.random() * 0.5,
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      w = rect.width; h = rect.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(Math.round((w * h) / density), 160);
      flakes = Array.from({ length: count }, () => make(true));
    };

    const draw = (t) => {
      ctx.clearRect(0, 0, w, h);
      ctx.shadowColor = "rgba(90,140,190,0.55)";
      ctx.shadowBlur = 3;
      for (const f of flakes) {
        ctx.globalAlpha = f.o;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(f.x + Math.sin(t / 1400 + f.sway) * 12 * f.amp, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const dt = Math.min((t - last) / 16.7 || 1, 3);
      last = t;
      for (const f of flakes) {
        f.y += f.v * dt;
        if (f.y > h + 8) Object.assign(f, make(false), { x: Math.random() * w });
      }
      draw(t);
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(canvas);
    if (!reduce) raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [density]);

  return <canvas ref={ref} className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} aria-hidden="true" />;
}
