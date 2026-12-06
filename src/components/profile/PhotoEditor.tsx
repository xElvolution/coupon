"use client";
/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const P = 240, OUT = 256, TARGET = 60_000;

/** circle crop: drag to move, slider or wheel to zoom. Saves a 256px JPEG kept under about 60 KB. */
export default function PhotoEditor({ src, onBack, onDone }: { src: string; onBack: () => void; onDone: (dataUrl: string) => void }) {
  const [dim, setDim] = useState<[number, number] | null>(null);
  const [bad, setBad] = useState(false);
  const [z, setZ] = useState(1);
  const [o, setO] = useState({ x: 0, y: 0 });
  const img = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setDim(null); setBad(false); setZ(1); setO({ x: 0, y: 0 });
    const i = new Image();
    i.onload = () => { img.current = i; setDim([i.naturalWidth, i.naturalHeight]); };
    i.onerror = () => setBad(true);
    i.src = src;
    return () => { i.onload = null; i.onerror = null; };
  }, [src]);

  const s = dim ? Math.max(P / dim[0], P / dim[1]) * z : 1;
  const clamp = useCallback((x: number, y: number, sc: number) => {
    if (!dim) return { x: 0, y: 0 };
    const mx = Math.max(0, (dim[0] * sc - P) / 2), my = Math.max(0, (dim[1] * sc - P) / 2);
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  }, [dim]);
  const zoom = (nz: number) => {
    const v = Math.max(1, Math.min(4, nz));
    setZ(v);
    if (dim) { const sc = Math.max(P / dim[0], P / dim[1]) * v; setO((c) => clamp(c.x, c.y, sc)); }
  };

  const save = () => {
    if (!dim || !img.current) return;
    const c = document.createElement("canvas");
    c.width = c.height = OUT;
    const g = c.getContext("2d");
    if (!g) return;
    const k = OUT / P, w = dim[0] * s * k, h = dim[1] * s * k;
    g.fillStyle = "#161615"; g.fillRect(0, 0, OUT, OUT);
    g.imageSmoothingQuality = "high";
    g.drawImage(img.current, (P / 2 + o.x) * k - w / 2, (P / 2 + o.y) * k - h / 2, w, h);
    let out = c.toDataURL("image/jpeg", 0.9);
    for (let q = 0.8; out.length > TARGET && q >= 0.45; q -= 0.1) out = c.toDataURL("image/jpeg", q);
    onDone(out);
  };

  return (
    <div className="flex flex-col items-center">
      {bad ? (
        <div className="grid place-items-center text-center text-[14px] text-dim" style={{ width: P, height: P }}>That file could not be opened as a picture.</div>
      ) : (
        <div role="img" aria-label="Drag to position your photo"
          className="relative cursor-grab touch-none select-none overflow-hidden rounded-full border-2 border-lime/70 bg-surface-3 active:cursor-grabbing" style={{ width: P, height: P }}
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; drag.current = { x: e.clientX, y: e.clientY }; setO((c) => clamp(c.x + dx, c.y + dy, s)); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
          onWheel={(e) => zoom(z - e.deltaY * 0.002)}>
          {dim && <img src={src} alt="" draggable={false} className="pointer-events-none absolute left-1/2 top-1/2" style={{ width: dim[0] * s, height: dim[1] * s, maxWidth: "none", transform: `translate(-50%, -50%) translate(${o.x}px, ${o.y}px)` }} />}
        </div>
      )}
      <label className="mt-5 flex w-full items-center gap-3 text-[12.5px] text-dim">
        <span className="w-12">Zoom</span>
        <input type="range" min={1} max={4} step={0.01} value={z} disabled={!dim} aria-label="Zoom" onChange={(e) => zoom(+e.target.value)} className="flex-1 accent-[#9945FF]" style={{ ["--fill" as string]: `${((z - 1) / 3) * 100}%` }} />
      </label>
      <div className="mt-5 grid w-full grid-cols-2 gap-3">
        <button type="button" onClick={onBack} className="h-[52px] rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Back</button>
        <button type="button" onClick={save} disabled={!dim || bad} className="btn btn-lime h-[52px] rounded-full text-[15px]">Use photo</button>
      </div>
    </div>
  );
}
